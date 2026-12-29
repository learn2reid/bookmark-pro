// Drives popup.html in an installed Chrome over the DevTools protocol, without dependencies.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png' };
const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];

export function findBrowser() {
	if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
	return [
		...(process.env.PATH || '').split(delimiter).flatMap(dir => names.map(name => join(dir, name))),
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
		'/Applications/Chromium.app/Contents/MacOS/Chromium',
		'/opt/pw-browsers/chromium',
		...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
			.filter(Boolean).map(dir => join(dir, 'Google/Chrome/Application/chrome.exe'))
	].find(existsSync);
}

// Runs in the popup before its own scripts. Keeps an in-memory bookmark tree.
function fakeChrome({ tree, tab, selection, storage }) {
	const root = { id: '0', title: '', children: tree };
	let nextId = 1000;
	const link = node => (node.children || []).forEach(child => {
		child.parentId = node.id;
		link(child);
	});
	link(root);
	const all = (node = root) => [node, ...(node.children || []).flatMap(all)];
	const find = id => {
		const node = all().find(item => item.id === id);
		if (!node) throw new Error("Can't find bookmark for id.");
		return node;
	};
	const copy = node => structuredClone(node);
	const detach = node => {
		const siblings = find(node.parentId).children;
		siblings.splice(siblings.indexOf(node), 1);
	};
	for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value);
	window.selectionRequests = [];
	window.closed_ = 0;
	window.close = () => { window.closed_++; };
	window.failNext = {};
	window.failIds = {};
	window.runBefore = {};
	const api = {
		getTree: () => [copy(root)],
		get: id => [copy(find(id))],
		search: ({ url }) => all().filter(item => item.url === new URL(url).href).map(copy),
		create({ parentId, title, url }) {
			const node = { id: String(nextId++), parentId, title, ...(url ? { url: new URL(url).href } : { children: [] }) };
			find(parentId).children.push(node);
			return copy(node);
		},
		update(id, { title, url }) {
			const node = find(id);
			if (title !== undefined) node.title = title;
			if (url !== undefined) node.url = new URL(url).href;
			return copy(node);
		},
		move(id, { parentId }) {
			const node = find(id);
			detach(node);
			node.parentId = parentId;
			find(parentId).children.push(node);
			return copy(node);
		},
		remove: id => detach(find(id))
	};
	window.chrome = {
		bookmarks: Object.fromEntries(Object.entries(api).map(([name, run]) => [name, async (...args) => {
			// Chrome answers from another process, so let the page render while the form is disabled.
			await new Promise(resolve => setTimeout(resolve, 30));
			// Lets a test change bookmarks between two steps of a save.
			const interrupt = window.runBefore[name];
			delete window.runBefore[name];
			interrupt?.();
			if (window.failIds[name]?.includes(args[0])) throw new Error(name + ' failed');
			if (window.failNext[name]) {
				window.failNext[name]--;
				throw new Error(name + ' failed');
			}
			return run(...args);
		}])),
		tabs: { query: async () => [tab] },
		scripting: {
			executeScript: ({ target, func }) => new Promise((resolve, reject) => {
				window.selectionRequests.push(target);
				if (selection.blocked) return reject(new Error('Cannot access this page'));
				if (selection.delay === null) return;
				setTimeout(() => {
					const getSelection = window.getSelection;
					try {
						window.getSelection = () => selection.text;
						resolve([{ frameId: 0, result: func() }]);
					} finally {
						window.getSelection = getSelection;
					}
				}, selection.delay);
			})
		}
	};
	// Changes made outside the popup, such as by sync or another tab.
	window.outside = (name, ...args) => { api[name](...args); };
	window.savedNodes = () => all().filter(item => item.url).map(copy);
	window.savedBookmarks = () => all().filter(item => item.url)
		.map(item => find(item.parentId).title + ' | ' + item.title + ' | ' + item.url);
}

const keys = {
	Enter: [13, '\r'], Tab: [9], Escape: [27], ArrowUp: [38], ArrowDown: [40], 1: [49], 2: [50], 3: [51]
};

// Rejects if the promise takes too long. Never leaves the timer running.
async function within(promise, timeout, message) {
	let timer;
	try {
		return await Promise.race([promise, new Promise((resolve, reject) => {
			timer = setTimeout(() => reject(new Error(typeof message === 'function' ? message() : message)), timeout);
		})]);
	} finally {
		clearTimeout(timer);
	}
}

export async function launch(browser, { port = 0, timeout = 20000 } = {}) {
	const server = http.createServer(async (request, response) => {
		const { pathname } = new URL(request.url, 'http://localhost');
		if (!/^\/(?:popup\.html|style\.css|(?:js|img)\/[\w.-]+)$/.test(pathname)) return response.writeHead(404).end();
		try {
			const body = await readFile(join(project, pathname));
			response.writeHead(200, { 'content-type': types[extname(pathname)] || 'text/plain' }).end(body);
		} catch {
			response.writeHead(404).end();
		}
	});
	let profile, child, exited, socket;

	// Safe at any stage of the launch, including before the browser exists.
	async function cleanUp() {
		socket?.close();
		if (child?.pid) {
			child.kill();
			await within(exited, 3000, 'still running').catch(() => child.kill('SIGKILL'));
			await within(exited, 3000, 'still running').catch(() => console.warn('The browser did not exit.'));
			child.stderr.destroy();
		}
		if (server.listening) {
			server.closeAllConnections();
			await new Promise(resolve => server.close(resolve));
		}
		if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
	}

	try {
		await within(new Promise((resolve, reject) => {
			server.once('error', reject);
			server.listen(port, '127.0.0.1', resolve);
		}), timeout, 'The test server did not start.');
		profile = await mkdtemp(join(tmpdir(), 'bookmark-pro-'));
		child = spawn(browser, [
			'--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run',
			'--no-default-browser-check', '--disable-background-networking',
			...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), 'about:blank'
		], { stdio: ['ignore', 'ignore', 'pipe'] });
		exited = new Promise(resolve => child.once('exit', resolve));
		let output = '';
		const endpoint = await within(new Promise((resolve, reject) => {
			child.stderr.on('data', chunk => {
				output += chunk;
				const match = output.match(/DevTools listening on (ws:\S+)/);
				if (match) resolve(match[1]);
			});
			child.once('error', reject);
			child.once('exit', () => reject(new Error('Browser exited.\n' + output)));
		}), timeout, () => 'Browser did not start.\n' + output);
		socket = new WebSocket(endpoint);
		await within(new Promise((resolve, reject) => {
			socket.onopen = resolve;
			socket.onerror = () => reject(new Error('Could not connect to the browser.'));
		}), timeout, 'Could not connect to the browser.');
		const waiting = new Map();
		let lastId = 0;
		socket.onmessage = event => {
			const { id, result, error } = JSON.parse(event.data);
			const request = waiting.get(id);
			if (!request) return;
			if (error) request.reject(new Error(error.message));
			else request.resolve(result);
		};
		socket.onclose = () => waiting.forEach(request => request.reject(new Error('The browser disconnected.')));
		async function send(method, params = {}, sessionId) {
			if (socket.readyState !== WebSocket.OPEN) throw new Error('The browser disconnected.');
			const id = ++lastId;
			try {
				return await within(new Promise((resolve, reject) => {
					waiting.set(id, { resolve, reject });
					socket.send(JSON.stringify({ id, method, params, sessionId }));
				}), timeout, method + ' did not finish.');
			} finally {
				waiting.delete(id);
			}
		}

		return {
			async open({ tree, tab, selection = { text: '', delay: 0 }, storage = {} }) {
				// A context per popup keeps localStorage separate between tests.
				const { browserContextId } = await send('Target.createBrowserContext');
				const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId, width: 432, height: 600 });
				const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
				const page = (method, params) => send(method, params, sessionId);

				async function evaluate(run, ...args) {
					const { result, exceptionDetails } = await page('Runtime.evaluate', {
						expression: `(${run})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true
					});
					if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
					return result.value;
				}
				async function until(run, ...args) {
					const deadline = Date.now() + 5000;
					while (!await evaluate(run, ...args)) {
						if (Date.now() > deadline) throw new Error('Timed out waiting for ' + run);
						await new Promise(resolve => setTimeout(resolve, 20));
					}
				}
				async function press(key, { alt, ctrl, shift } = {}) {
					const [windowsVirtualKeyCode, text] = keys[key];
					const params = {
						key, code: /\d/.test(key) ? 'Digit' + key : key, windowsVirtualKeyCode,
						modifiers: (alt ? 1 : 0) + (ctrl ? 2 : 0) + (shift ? 8 : 0)
					};
					await page('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...params, text });
					await page('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
				}
				async function click(selector) {
					const point = await evaluate(target => {
						const element = document.querySelector(target);
						element.scrollIntoView({ block: 'nearest' });
						const box = element.getBoundingClientRect();
						return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
					}, selector);
					for (const type of ['mousePressed', 'mouseReleased']) {
						await page('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
					}
				}

				await page('Page.enable');
				await page('Emulation.setFocusEmulationEnabled', { enabled: true });
				await page('Page.addScriptToEvaluateOnNewDocument', {
					source: `(${fakeChrome})(${JSON.stringify({ tree, tab, selection, storage })})`
				});
				await page('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/popup.html` });
				await until(() => location.pathname === '/popup.html' && document.readyState === 'complete');

				return {
					evaluate, until, press, click,
					type: text => page('Input.insertText', { text }),
					ready: () => until(() => !document.querySelector('fieldset').disabled),
					closed: () => until(() => window.closed_ > 0),
					value: selector => evaluate(target => document.querySelector(target).value, selector),
					text: selector => evaluate(target => document.querySelector(target).textContent, selector),
					focused: () => evaluate(() => document.activeElement.id ||
						document.activeElement.getAttribute('aria-label') || document.activeElement.tagName),
					outside: (...args) => evaluate((...values) => window.outside(...values), ...args),
					nodes: () => evaluate(() => window.savedNodes()),
					bookmarks: () => evaluate(() => window.savedBookmarks()),
					close: () => send('Target.disposeBrowserContext', { browserContextId })
				};
			},
			close: cleanUp
		};
	} catch (error) {
		await cleanUp();
		throw error;
	}
}
