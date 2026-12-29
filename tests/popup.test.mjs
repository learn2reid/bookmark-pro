import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { findBrowser, launch } from './popup-harness.mjs';

const url = 'https://example.com/app';
const browser = findBrowser();
const skip = !browser && !process.env.CI ? 'Chrome or Chromium not found' : false;

const link = (id, title, address = url) => ({ id, title, url: address });
const makeTree = (contents = {}) => [{
	id: '1', title: 'Bookmarks bar', children: ['Alpha', 'Beta', 'Gamma', 'Delta'].map((title, index) => ({
		id: String(index + 10), title, dateGroupModified: 100 - index, children: contents[title] || []
	}))
}];

describe('popup', { skip }, () => {
	let chrome;
	before(async () => {
		assert.ok(browser, 'The popup tests need Chrome or Chromium');
		chrome = await launch(browser);
	});
	after(() => chrome?.close());

	const popupTest = (name, { contents, address = url, wait = true, ...options }, run) => test(name, { timeout: 30000 }, async () => {
		const popup = await chrome.open({ tree: makeTree(contents), tab: { id: 1, title: 'Example', url: address }, ...options });
		try {
			if (wait) await popup.ready();
			await run(popup);
		} finally {
			await popup.close();
		}
	});
	const addCopies = async (popup, ...names) => {
		await popup.click('#also');
		for (const name of names) {
			await popup.type(name);
			await popup.press('Enter');
		}
	};

	popupTest('a different fragment is added without touching the saved page', {
		contents: { Beta: [link('b', 'Inbox', url + '#/inbox')] }, address: url + '#/settings'
	}, async popup => {
		assert.equal(await popup.text('#save span'), 'Add');
		assert.equal(await popup.value('#url'), url + '#/settings');
		assert.equal(await popup.evaluate(() => document.querySelector('#remove').hidden), true);
		await popup.press('Enter', { ctrl: true });
		await popup.closed();
		assert.deepEqual(await popup.bookmarks(), [
			`Alpha | Example | ${url}#/settings`, `Beta | Inbox | ${url}#/inbox`
		]);
	});

	popupTest('an exact match opens for editing', { contents: { Beta: [link('b', 'Mine')] } }, async popup => {
		assert.equal(await popup.text('#save span'), 'Update');
		assert.equal(await popup.value('#title'), 'Mine');
		assert.equal(await popup.value('#folder'), 'Beta');
		assert.deepEqual(await popup.evaluate(() => window.selectionRequests), []);
	});

	popupTest('a restricted URL skips page access', { address: 'chrome://settings/' }, async popup => {
		assert.deepEqual(await popup.evaluate(() => window.selectionRequests), []);
		assert.equal(await popup.value('#title'), 'Example');
	});

	popupTest('denied access to page text still permits saving', { selection: { blocked: true } }, async popup => {
		assert.deepEqual(await popup.evaluate(() => window.selectionRequests), [{ tabId: 1 }]);
		await popup.press('Enter', { ctrl: true });
		await popup.closed();
		assert.deepEqual(await popup.bookmarks(), [`Alpha | Example | ${url}`]);
	});

	popupTest('a page that never answers does not block saving', { selection: { delay: null } }, async popup => {
		assert.equal(await popup.value('#title'), 'Example');
		assert.equal(await popup.focused(), 'folder');
		await popup.press('Enter', { ctrl: true });
		await popup.closed();
		assert.deepEqual(await popup.bookmarks(), [`Alpha | Example | ${url}`]);
	});

	popupTest('selected text is added to an untouched title', { selection: { text: 'Quote', delay: 50 } }, async popup => {
		await popup.until(() => document.querySelector('#title').value === '"Quote" - Example');
		assert.equal(await popup.focused(), 'folder');
	});

	popupTest('selected text never replaces a typed title', { selection: { text: 'Quote', delay: 400 } }, async popup => {
		await popup.press('1', { alt: true });
		await popup.type('My title');
		await popup.evaluate(() => new Promise(resolve => setTimeout(resolve, 600)));
		assert.equal(await popup.value('#title'), 'My title');
	});

	popupTest('selected text that arrives late is ignored', { selection: { text: 'Quote', delay: 700 } }, async popup => {
		await popup.evaluate(() => new Promise(resolve => setTimeout(resolve, 900)));
		assert.equal(await popup.value('#title'), 'Example');
	});

	popupTest('Tab keeps the highlighted folder and moves on', {}, async popup => {
		await popup.type('gamma');
		await popup.press('Tab');
		assert.equal(await popup.value('#folder'), 'Gamma');
		assert.notEqual(await popup.focused(), 'folder');
		await popup.press('Enter', { ctrl: true });
		await popup.closed();
		assert.deepEqual(await popup.bookmarks(), [`Gamma | Example | ${url}`]);
	});

	popupTest('Shift+Tab and Alt+1 keep the highlighted folder too', {}, async popup => {
		await popup.type('gamma');
		await popup.press('Tab', { shift: true });
		assert.equal(await popup.value('#folder'), 'Gamma');
		await popup.press('3', { alt: true });
		await popup.type('beta');
		await popup.press('1', { alt: true });
		assert.equal(await popup.value('#folder'), 'Beta');
		assert.equal(await popup.focused(), 'title');
	});

	popupTest('Escape discards a search', {}, async popup => {
		await popup.type('gamma');
		await popup.press('Escape');
		assert.equal(await popup.value('#folder'), 'Alpha');
	});

	popupTest('Tab does not add a copy that was only listed', {}, async popup => {
		await popup.click('#also');
		await popup.press('ArrowDown');
		await popup.press('Tab');
		assert.equal(await popup.evaluate(() => document.querySelectorAll('#copies button').length), 0);
	});

	popupTest('save to several folders with the keyboard', {}, async popup => {
		await addCopies(popup, 'beta', 'gamma');
		assert.equal(await popup.text('#copy-count'), '2 additional folders');
		await popup.press('Enter', { ctrl: true });
		await popup.closed();
		assert.deepEqual(await popup.bookmarks(), ['Alpha', 'Beta', 'Gamma'].map(name => `${name} | Example | ${url}`));
	});

	popupTest('cancelling copies moves focus to the next copy, then the folder', {}, async popup => {
		await addCopies(popup, 'beta', 'gamma', 'delta');
		await popup.click('#pending summary');
		await popup.evaluate(() => document.querySelectorAll('#copies button')[1].focus());
		const steps = [];
		for (let i = 0; i < 3; i++) {
			await popup.press('Enter');
			steps.push(await popup.focused());
		}
		assert.deepEqual(steps, [
			'Cancel copy to Bookmarks bar › Delta', 'Cancel copy to Bookmarks bar › Beta', 'folder'
		]);
	});

	popupTest('a failed save keeps focus and can be retried', {}, async popup => {
		await popup.evaluate(() => { window.failNext.create = 1; });
		await popup.press('1', { alt: true });
		await popup.press('Enter');
		await popup.until(() => document.querySelector('#error').textContent === 'create failed');
		assert.equal(await popup.focused(), 'title');
		await popup.type('Retried');
		await popup.press('Enter');
		await popup.closed();
		assert.deepEqual(await popup.bookmarks(), [`Alpha | Retried | ${url}`]);
	});

	popupTest('changing the URL cannot duplicate a bookmark in its folder', {
		contents: { Alpha: [link('a', 'One'), link('b', 'Two', url + '2')] }
	}, async popup => {
		await popup.press('2', { alt: true });
		await popup.type(url + '2');
		await popup.press('Enter');
		await popup.until(() => /already in the main folder/.test(document.querySelector('#error').textContent));
		assert.equal(await popup.focused(), 'url');
		assert.deepEqual(await popup.bookmarks(), [`Alpha | One | ${url}`, `Alpha | Two | ${url}2`]);
	});

	popupTest('removing one copy leaves the others and returns to the folder', {
		contents: { Alpha: [link('a', 'A')], Beta: [link('b', 'B')], Gamma: [link('c', 'C')] }
	}, async popup => {
		await popup.click('#locations summary');
		await popup.click('#saved-list button');
		assert.equal(await popup.focused(), 'cancel-remove');
		await popup.press('Tab');
		await popup.press('Enter');
		await popup.until(() => document.querySelector('#saved-count').textContent === 'Saved in 2 folders');
		await popup.ready();
		assert.equal(await popup.focused(), 'folder');
		assert.equal(await popup.value('#folder'), 'Beta');
		assert.deepEqual(await popup.bookmarks(), [`Beta | B | ${url}`, `Gamma | C | ${url}`]);
	});

	popupTest('a failed removal returns focus to its button', {
		contents: { Alpha: [link('a', 'A')], Beta: [link('b', 'B')] }
	}, async popup => {
		await popup.click('#locations summary');
		await popup.evaluate(() => { window.failNext.remove = 1; });
		await popup.click('#saved-list button');
		await popup.click('#confirm-remove');
		await popup.until(() => document.querySelector('#error').textContent === 'remove failed');
		assert.equal(await popup.focused(), 'Remove A from Bookmarks bar › Alpha');
		assert.equal((await popup.bookmarks()).length, 2);
	});

	const copies = () => ({ Alpha: [link('a', 'Example')], Beta: [link('b', 'Example')], Gamma: [link('c', 'My own name')] });
	const button = popup => popup.text('#save span');
	const edit = async (popup, field, text) => {
		await popup.press(field === 'title' ? '1' : '2', { alt: true });
		await popup.type(text);
	};
	const save = async popup => {
		await popup.press('Enter', { ctrl: true });
		await popup.closed();
	};
	const failedSave = async (popup, message) => {
		await popup.press('Enter', { ctrl: true });
		await popup.until(text => document.querySelector('#error').textContent.includes(text) &&
			!document.querySelector('fieldset').disabled, message);
		assert.equal(await popup.evaluate(() => window.closed_), 0);
	};

	popupTest('the button names the number of copies only while a shared field differs', { contents: copies() }, async popup => {
		assert.equal(await button(popup), 'Update');
		await edit(popup, 'title', 'New');
		assert.equal(await button(popup), 'Update all (3)');
		await edit(popup, 'title', 'Example');
		assert.equal(await button(popup), 'Update');
		await edit(popup, 'url', url + '2');
		assert.equal(await button(popup), 'Update all (3)');
		await edit(popup, 'url', url);
		assert.equal(await button(popup), 'Update');
		await popup.press('3', { alt: true });
		await popup.type('delta');
		await popup.press('Enter');
		assert.equal(await button(popup), 'Update');
	});

	popupTest('a single copy keeps the Update button', { contents: { Alpha: [link('a', 'Example')] } }, async popup => {
		await edit(popup, 'title', 'New');
		assert.equal(await button(popup), 'Update');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [`Alpha | New | ${url}`]);
	});

	popupTest('a title edit updates every exact copy in place, including custom titles', {
		contents: {
			Alpha: [{ ...link('a', 'Example'), dateAdded: 1 }, { ...link('x', 'Section', url + '#part'), dateAdded: 2 }],
			Beta: [{ ...link('y', 'Before', url + '/other'), dateAdded: 3 }, { ...link('b', 'Custom'), dateAdded: 4, dateLastUsed: 5 }]
		}
	}, async popup => {
		const before = await popup.nodes();
		await edit(popup, 'title', 'New');
		await save(popup);
		assert.deepEqual(await popup.nodes(), before.map(node => 'ab'.includes(node.id) ? { ...node, title: 'New' } : node));
	});

	popupTest('a URL edit keeps individual titles, IDs, folders and other fragments', {
		contents: { ...copies(), Delta: [link('x', 'Section', url + '#part')] }
	}, async popup => {
		const before = await popup.nodes();
		await edit(popup, 'url', url + '2');
		await save(popup);
		assert.deepEqual(await popup.nodes(), before.map(node => node.id === 'x' ? node : { ...node, url: url + '2' }));
	});

	popupTest('editing both fields updates both everywhere', { contents: copies() }, async popup => {
		await edit(popup, 'title', 'New');
		await edit(popup, 'url', url + '#new');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), ['Alpha', 'Beta', 'Gamma'].map(name => `${name} | New | ${url}#new`));
	});

	popupTest('editing a fragment bookmark leaves the page without it alone', {
		contents: { Alpha: [link('a', 'Page')], Beta: [link('b', 'Section', url + '#part')], Gamma: [link('c', 'Section', url + '#part')] },
		address: url + '#part'
	}, async popup => {
		await edit(popup, 'title', 'New');
		assert.equal(await button(popup), 'Update all (2)');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [`Alpha | Page | ${url}`, `Beta | New | ${url}#part`, `Gamma | New | ${url}#part`]);
	});

	popupTest('a saved title with a line break does not count as edited', {
		contents: { Alpha: [link('a', 'Two\nlines')], Beta: [link('b', 'Custom')] }
	}, async popup => {
		assert.equal(await button(popup), 'Update');
		await save(popup);
		assert.deepEqual((await popup.nodes()).map(node => node.title), ['Two\nlines', 'Custom']);
	});

	popupTest('moving affects only the copy shown', { contents: copies() }, async popup => {
		await popup.type('delta');
		await popup.press('Enter');
		await save(popup);
		assert.deepEqual((await popup.nodes()).map(node => [node.id, node.parentId, node.title]),
			[['b', '11', 'Example'], ['c', '12', 'My own name'], ['a', '13', 'Example']]);
	});

	popupTest('a shared edit works together with a move and an added copy', {
		contents: { Alpha: [link('a', 'Example')], Beta: [link('b', 'Custom')] }
	}, async popup => {
		await popup.type('gamma');
		await popup.press('Enter');
		await addCopies(popup, 'delta');
		await edit(popup, 'url', url + '2');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [`Beta | Custom | ${url}2`, `Gamma | Example | ${url}2`, `Delta | Example | ${url}2`]);
		assert.equal((await popup.nodes()).find(node => node.parentId === '12').id, 'a');
	});

	popupTest('a URL already in any affected folder stops the edit before it starts', {
		contents: { ...copies(), Beta: [link('b', 'Example'), link('x', 'Taken', url + '2')] }
	}, async popup => {
		const before = await popup.nodes();
		await edit(popup, 'title', 'New');
		await edit(popup, 'url', url + '2');
		await failedSave(popup, 'already in Bookmarks bar › Beta. Nothing was changed.');
		assert.deepEqual(await popup.nodes(), before);
		assert.equal(await popup.value('#title'), 'New');
	});

	popupTest('a conflicting URL does not leave an empty new folder behind', {
		contents: { ...copies(), Beta: [link('b', 'Example'), link('x', 'Taken', url + '2')] }
	}, async popup => {
		await edit(popup, 'url', url + '2');
		await popup.click('#new');
		await popup.type('Fresh');
		await failedSave(popup, 'already in');
		const titles = await popup.evaluate(async () => (await chrome.bookmarks.getTree())[0].children[0].children.map(item => item.title));
		assert.deepEqual(titles, ['Alpha', 'Beta', 'Gamma', 'Delta']);
	});

	popupTest('a partial update keeps every bookmark and a retry finishes it', { contents: copies() }, async popup => {
		await popup.evaluate(() => { window.failIds.update = ['b']; });
		await popup.type('delta');
		await popup.press('Enter');
		await edit(popup, 'url', url + '2');
		await failedSave(popup, 'Updated 2 of 3. Save again to retry Bookmarks bar › Beta');
		assert.deepEqual(await popup.bookmarks(), [`Alpha | Example | ${url}2`, `Beta | Example | ${url}`, `Gamma | My own name | ${url}2`]);
		assert.equal(await button(popup), 'Update all (3)');
		assert.equal(await popup.value('#folder'), 'Delta');
		assert.equal(await popup.focused(), 'url');
		await popup.evaluate(() => { window.failIds = {}; });
		await save(popup);
		assert.deepEqual((await popup.nodes()).map(node => [node.id, node.title, node.url]), [
			['b', 'Example', url + '2'], ['c', 'My own name', url + '2'], ['a', 'Example', url + '2']
		]);
	});

	popupTest('undoing a partly saved title restores it everywhere', {
		contents: { Alpha: [link('a', 'Example')], Beta: [link('b', 'Example')] }
	}, async popup => {
		await popup.evaluate(() => { window.failIds.update = ['b']; });
		await edit(popup, 'title', 'New');
		await failedSave(popup, 'Updated 1 of 2');
		await popup.evaluate(() => { window.failIds = {}; });
		await edit(popup, 'title', 'Example');
		assert.equal(await button(popup), 'Update all (2)');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [`Alpha | Example | ${url}`, `Beta | Example | ${url}`]);
	});

	popupTest('a failed move or extra copy after a shared edit can be retried', {
		contents: { Alpha: [link('a', 'Example')], Beta: [link('b', 'Custom')] }
	}, async popup => {
		await popup.evaluate(() => { window.failNext = { move: 1, create: 1 }; });
		await popup.type('gamma');
		await popup.press('Enter');
		await addCopies(popup, 'delta');
		await edit(popup, 'url', url + '2');
		await failedSave(popup, 'move failed');
		assert.equal(await popup.value('#folder'), 'Gamma');
		assert.equal(await button(popup), 'Update');
		await failedSave(popup, 'Retry failed copies to Bookmarks bar › Delta');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [`Beta | Custom | ${url}2`, `Gamma | Example | ${url}2`, `Delta | Example | ${url}2`]);
	});

	popupTest('a bookmark added elsewhere with the same URL does not join the group', { contents: copies() }, async popup => {
		await edit(popup, 'title', 'New');
		await popup.outside('create', { parentId: '13', title: 'Synced', url });
		await save(popup);
		assert.deepEqual((await popup.nodes()).map(node => node.title), ['New', 'New', 'New', 'Synced']);
	});

	popupTest('copies removed or given another URL elsewhere are left alone', { contents: copies() }, async popup => {
		await edit(popup, 'url', url + '2');
		await popup.outside('remove', 'a');
		await popup.outside('update', 'b', { url: url + '/elsewhere' });
		await failedSave(popup, 'changed elsewhere');
		assert.equal(await button(popup), 'Update');
		assert.equal(await popup.value('#title'), 'My own name');
		assert.equal(await popup.value('#folder'), 'Gamma');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [`Beta | Example | ${url}/elsewhere`, `Gamma | My own name | ${url}2`]);
	});

	popupTest('a title changed elsewhere is shown instead of being overwritten', { contents: copies() }, async popup => {
		await edit(popup, 'url', url + '2');
		await popup.outside('update', 'a', { title: 'Synced' });
		await failedSave(popup, 'changed elsewhere');
		assert.equal(await popup.value('#title'), 'Synced');
		await save(popup);
		assert.deepEqual((await popup.nodes()).map(node => node.title), ['Synced', 'Example', 'My own name']);
	});

	popupTest('a bookmark deleted everywhere is only added back on a second save', {
		contents: { Alpha: [link('a', 'Example')] }
	}, async popup => {
		await edit(popup, 'title', 'New');
		await popup.outside('remove', 'a');
		await failedSave(popup, 'changed elsewhere');
		assert.deepEqual(await popup.bookmarks(), []);
		assert.equal(await button(popup), 'Add');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [`Alpha | New | ${url}`]);
	});

	popupTest('a chosen folder deleted elsewhere stops the save', { contents: { Alpha: [link('a', 'Example')] } }, async popup => {
		await popup.type('delta');
		await popup.press('Enter');
		await popup.outside('remove', '13');
		await failedSave(popup, 'changed elsewhere');
		assert.equal(await popup.value('#folder'), 'Alpha');
		assert.deepEqual(await popup.bookmarks(), [`Alpha | Example | ${url}`]);
	});

	popupTest('removing a copy keeps a typed edit and updates the count', { contents: copies() }, async popup => {
		await edit(popup, 'title', 'New');
		await popup.click('#locations summary');
		await popup.click('#saved-list button');
		await popup.click('#confirm-remove');
		await popup.until(() => document.querySelector('#save span').textContent === 'Update all (2)');
		await popup.ready();
		assert.equal(await popup.value('#title'), 'New');
		assert.deepEqual(await popup.bookmarks(), [`Beta | Example | ${url}`, `Gamma | My own name | ${url}`]);
	});

	const unrelated = `Delta | Unrelated | ${url}2`;

	popupTest('retrying a failed move never edits a bookmark that already had the new URL', {
		contents: { Alpha: [link('a', 'Example')], Beta: [link('b', 'Custom')], Delta: [link('x', 'Unrelated', url + '2')] }
	}, async popup => {
		await popup.evaluate(() => { window.failNext.move = 1; });
		await popup.type('gamma');
		await popup.press('Enter');
		await edit(popup, 'url', url + '2');
		await failedSave(popup, 'move failed');
		assert.equal(await popup.text('#saved-count'), 'Saved in 2 folders');
		await edit(popup, 'title', 'New');
		assert.equal(await button(popup), 'Update all (2)');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [`Beta | New | ${url}2`, `Gamma | New | ${url}2`, unrelated]);
	});

	popupTest('retrying a partial update never edits a bookmark that already had the new URL', {
		contents: { Alpha: [link('a', 'Example')], Beta: [link('b', 'Custom')], Delta: [link('x', 'Unrelated', url + '2')] }
	}, async popup => {
		await popup.evaluate(() => { window.failIds.update = ['b']; });
		await edit(popup, 'url', url + '2');
		await failedSave(popup, 'Updated 1 of 2');
		await popup.evaluate(() => { window.failIds = {}; });
		await edit(popup, 'title', 'New');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [`Alpha | New | ${url}2`, `Beta | New | ${url}2`, unrelated]);
	});

	popupTest('retrying failed copies edits only bookmarks this popup created', {
		contents: { Delta: [link('x', 'Unrelated', url + '2')] }
	}, async popup => {
		await addCopies(popup, 'beta', 'gamma');
		await popup.evaluate(() => {
			// The main bookmark and Beta succeed, then Gamma fails.
			const create = window.chrome.bookmarks.create;
			let calls = 0;
			window.chrome.bookmarks.create = async data => {
				if (++calls === 3) throw new Error('create failed');
				return create(data);
			};
		});
		await edit(popup, 'url', url + '2');
		await failedSave(popup, 'Retry failed copies to Bookmarks bar › Gamma');
		await edit(popup, 'title', 'New');
		assert.equal(await button(popup), 'Update all (2)');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [
			`Alpha | New | ${url}2`, `Beta | New | ${url}2`, `Gamma | New | ${url}2`, unrelated
		]);
	});

	popupTest('a copy given another URL during the save keeps its title and URL', { contents: copies() }, async popup => {
		await popup.evaluate(address => {
			window.runBefore.search = () => window.outside('update', 'b', { title: 'Theirs', url: address });
		}, url + '/elsewhere');
		await edit(popup, 'title', 'New');
		await failedSave(popup, 'Updated 2 of 3. Changed elsewhere: Bookmarks bar › Beta. Check, then save again.');
		await popup.press('Enter', { ctrl: true });
		await popup.closed();
		assert.deepEqual(await popup.bookmarks(), [`Alpha | New | ${url}`, `Beta | Theirs | ${url}/elsewhere`, `Gamma | New | ${url}`]);
	});

	popupTest('each copy is checked right before its own update', { contents: copies() }, async popup => {
		await popup.evaluate(() => {
			// Fires while the first copy is being written.
			window.runBefore.update = () => window.outside('update', 'c', { title: 'Theirs' });
		});
		await edit(popup, 'url', url + '2');
		await failedSave(popup, 'Changed elsewhere: Bookmarks bar › Gamma');
		assert.equal(await button(popup), 'Update all (3)');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [`Alpha | Example | ${url}2`, `Beta | Example | ${url}2`, `Gamma | Theirs | ${url}2`]);
	});

	popupTest('a copy deleted during the save is not recreated', { contents: copies() }, async popup => {
		await popup.evaluate(() => { window.runBefore.update = () => window.outside('remove', 'b'); });
		await edit(popup, 'title', 'New');
		await failedSave(popup, 'Changed elsewhere: Bookmarks bar › Beta');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [`Alpha | New | ${url}`, `Gamma | New | ${url}`]);
	});

	popupTest('a single bookmark changed during the save is not overwritten or moved', {
		contents: { Alpha: [link('a', 'Example')] }
	}, async popup => {
		await popup.evaluate(() => { window.runBefore.search = () => window.outside('update', 'a', { title: 'Theirs' }); });
		await popup.type('beta');
		await popup.press('Enter');
		await failedSave(popup, 'changed elsewhere');
		assert.deepEqual(await popup.bookmarks(), [`Alpha | Theirs | ${url}`]);
		assert.equal(await popup.value('#title'), 'Theirs');
		assert.equal(await popup.value('#folder'), 'Beta');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [`Beta | Theirs | ${url}`]);
	});

	for (const [name, open] of [
		['the arrow button', popup => popup.click('#browse')],
		['a click', popup => popup.click('#folder')],
		['an arrow key', popup => popup.press('ArrowDown')]
	]) {
		popupTest(`saving with the list only opened by ${name} adds no copy`, {}, async popup => {
			await popup.click('#also');
			await open(popup);
			assert.equal(await popup.evaluate(() => document.querySelector('#results').hidden), false);
			await save(popup);
			assert.deepEqual(await popup.bookmarks(), [`Alpha | Example | ${url}`]);
		});
	}

	popupTest('saving keeps a copy that was searched for or reached with the arrows', {}, async popup => {
		await popup.click('#also');
		await popup.press('ArrowDown');
		await popup.press('Enter');
		await popup.press('ArrowDown');
		await popup.press('ArrowDown');
		const highlighted = await popup.text('#results [aria-selected=true]');
		await save(popup);
		const saved = await popup.bookmarks();
		assert.equal(saved.length, 3);
		assert.ok(saved.some(item => item.startsWith(highlighted.split(' › ').at(-1) + ' |')));
	});

	popupTest('saving includes the highlighted search result', {}, async popup => {
		await popup.click('#also');
		await popup.type('gamma');
		await save(popup);
		assert.deepEqual(await popup.bookmarks(), [`Alpha | Example | ${url}`, `Gamma | Example | ${url}`]);
	});
});
