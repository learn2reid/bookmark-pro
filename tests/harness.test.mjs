import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from './popup-harness.mjs';

const listen = port => new Promise((resolve, reject) => {
	const server = net.createServer().once('error', reject).listen(port, '127.0.0.1', () => resolve(server));
});
const stop = server => new Promise(resolve => server.close(resolve));

// These use stand-in browsers, so they run without Chrome.
describe('popup test harness', { skip: process.platform === 'win32' && 'Uses shell scripts' }, () => {
	let folder, profiles, tmp;
	before(async () => {
		folder = await mkdtemp(join(tmpdir(), 'harness-test-'));
		profiles = join(folder, 'profiles');
		await mkdir(profiles);
		tmp = process.env.TMPDIR;
		process.env.TMPDIR = profiles;
	});
	after(async () => {
		if (tmp === undefined) delete process.env.TMPDIR;
		else process.env.TMPDIR = tmp;
		await rm(folder, { recursive: true, force: true });
	});
	const script = async (name, body) => {
		const path = join(folder, name);
		await writeFile(path, '#!/bin/sh\n' + body, { mode: 0o755 });
		return path;
	};
	const running = pid => {
		try {
			return process.kill(pid, 0);
		} catch {
			return false;
		}
	};
	// Every failure must release the port and remove the profile.
	const fails = async (browser, message, options) => {
		const probe = await listen(0);
		const { port } = probe.address();
		await stop(probe);
		await assert.rejects(launch(browser, { port, ...options }), message);
		await stop(await listen(port));
		assert.deepEqual(await readdir(profiles), []);
	};

	test('a port that is already taken fails at once without starting a browser', { timeout: 10000 }, async () => {
		const taken = await listen(0);
		const marker = join(folder, 'started');
		try {
			await assert.rejects(launch(await script('marker', `touch '${marker}'\n`), { port: taken.address().port }), { code: 'EADDRINUSE' });
		} finally {
			await stop(taken);
		}
		await assert.rejects(readFile(marker), { code: 'ENOENT' });
		assert.deepEqual(await readdir(profiles), []);
	});

	test('a missing browser fails and cleans up', { timeout: 10000 }, () =>
		fails(join(folder, 'missing'), { code: 'ENOENT' }));

	test('a browser that exits reports its output', { timeout: 10000 }, async () =>
		fails(await script('exits', 'echo "no display" >&2\nexit 1\n'), /Browser exited\.\nno display/));

	test('a browser that hangs and ignores the stop signal is killed', { timeout: 20000 }, async () => {
		const file = join(folder, 'pid');
		await fails(await script('hangs', `trap '' TERM\necho $$ > '${file}'\nwhile :; do sleep 1; done\n`), /did not start/, { timeout: 1000 });
		assert.equal(running(Number(await readFile(file, 'utf8'))), false);
	});

	test('an unreachable browser connection fails and cleans up', { timeout: 10000 }, async () => {
		const closed = await listen(0);
		const { port } = closed.address();
		await stop(closed);
		await fails(await script('unreachable', `echo "DevTools listening on ws://127.0.0.1:${port}/" >&2\nexec sleep 30\n`), /Could not connect/);
	});
});
