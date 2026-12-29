import test from 'node:test';
import assert from 'node:assert/strict';
import { indexTree, alternatives, saveDestinations, removeSavedCopy } from '../js/bookmarks.mjs';

const url = 'https://example.com/';
const root = { children: Array.from({length: 25}, (_, i) => ({
	id: String(i + 1), title: 'Folder ' + i, dateGroupModified: i + 1, children: []
})) };

test('default, maximum and disabled recent shortcuts exclude the current folder', () => {
	const { recent, selected } = indexTree(root, url);
	assert.equal(selected.id, '25');
	for (const count of [0, 8, 20]) {
		const items = alternatives(recent, selected, count);
		assert.equal(items.length, count);
		assert.ok(!items.includes(selected));
	}
});

test('one folder without a timestamp is still selectable', () => {
	const { recent, selected } = indexTree({ children: [{ id: 'bar', title: 'Bar' }] }, url);
	assert.equal(selected.id, 'bar');
	assert.deepEqual(alternatives(recent, selected, 8), []);
});

test('prefer exact URL, retain the most recent alternative, skip managed folders', () => {
	const tree = structuredClone(root);
	tree.children[0].children.push({ url: url + '#part', parentId: '1' });
	tree.children[1].children.push({ url, parentId: '2' });
	tree.children.at(-1).unmodifiable = 'managed';
	const { selected, recent } = indexTree(tree, url, { '4': 40, missing: 50 });
	assert.equal(selected.id, '2');
	assert.deepEqual(alternatives(recent, selected, 2).map(f => f.id), ['4', '24']);
});

test('paths distinguish nested folders and fragment matches retain saved URL', () => {
	const tree = { children: [{ id: 'a', title: 'Work', children: [
		{ id: 'b', title: 'Design', children: [{ url, parentId: 'b' }] }
	] }] };
	const { selected, bookmark } = indexTree(tree, url + '#other');
	assert.equal(selected.path, 'Work › Design');
	assert.equal(bookmark.url, url);
});

const data = { title: 'Example', url };
const primary = { id: 'a' };
const second = { id: 'b' };
const third = { id: 'c' };

test('save once per destination, leaving existing copies alone', async () => {
	const calls = [];
	const api = {
		search: async () => [{ id: 'old', parentId: 'c' }],
		create: async input => calls.push(input.parentId)
	};
	const failed = await saveDestinations(api, data, primary, [primary, second, second, third], null, () => {});
	assert.deepEqual(calls, ['a', 'b']);
	assert.deepEqual(failed, []);
});

test('move the original and add a copy without replacing another bookmark', async () => {
	const calls = [];
	const original = { id: 'original', parentId: 'd' };
	const api = {
		search: async () => [original, { id: 'unrelated', parentId: 'c' }],
		update: async id => calls.push(['update', id]),
		move: async (id, dest) => calls.push(['move', id, dest.parentId]),
		create: async dest => calls.push(['create', dest.parentId])
	};
	await saveDestinations(api, data, primary, [second, third], original, () => {});
	assert.deepEqual(calls, [['update', 'original'], ['move', 'original', 'a'], ['create', 'b']]);
});

test('an occupied move target is rejected before editing the original', async () => {
	const api = { search: async () => [{ id: 'other', parentId: 'a' }] };
	await assert.rejects(saveDestinations(api, data, primary, [], { id: 'old', parentId: 'd' }, () => {}), /already/);
});

test('retry a partial save without duplicating successful bookmarks', async () => {
	let current;
	const saved = [];
	let fail = true;
	const api = {
		search: async () => saved,
		update: async id => assert.equal(id, 'bookmark-a'),
		create: async input => {
			if (fail && input.parentId === 'b') throw new Error('Folder unavailable');
			const item = { ...input, id: 'bookmark-' + input.parentId };
			saved.push(item);
			return item;
		}
	};
	const run = targets => saveDestinations(api, data, primary, targets, current, item => { current = item; });
	const failed = await run([second, third]);
	assert.deepEqual(failed, [second]);
	fail = false;
	assert.deepEqual(await run(failed), []);
	assert.deepEqual(saved.map(item => item.parentId), ['a', 'c', 'b']);
});

test('saved locations match exact URLs across folders and exclude managed copies', () => {
	const tree = structuredClone(root);
	for (const [index, suffix] of ['', '', '#other', ''].entries()) {
		tree.children[index].children.push({ id: 'copy-' + index, parentId: String(index + 1), url: url + suffix });
	}
	tree.children[3].unmodifiable = 'managed';
	assert.deepEqual(indexTree(tree, url).saved.map(b => b.id), ['copy-0', 'copy-1']);
	assert.deepEqual(indexTree(tree, url + '#other').saved.map(b => b.id), ['copy-2']);
	assert.deepEqual(indexTree(tree, url + 'missing').saved, []);
});

test('remove only the selected bookmark ID, even with duplicates in one folder', async () => {
	const records = new Map(['A', 'B', 'B2'].map(id => [id, { id, parentId: id[0], url }]));
	const api = { get: async id => [records.get(id)], remove: async id => records.delete(id) };
	await removeSavedCopy(api, records.get('B'));
	assert.deepEqual([...records.keys()], ['A', 'B2']);
});

test('do not remove a bookmark changed since the popup opened', async () => {
	const original = { id: 'B', parentId: '2', title: 'Original', url };
	for (const changed of [undefined, { parentId: '3' }, { url: url + '#other' }, { title: 'Edited' }]) {
		const api = { get: async () => changed ? [{ ...original, ...changed }] : [], remove: assert.fail };
		await assert.rejects(removeSavedCopy(api, original), /changed/);
	}
});

test('the recent shortcut limit does not cap saving or listing destinations', async () => {
	const tree = structuredClone(root);
	const { folders, recent, selected } = indexTree(tree, url);
	assert.equal(alternatives(recent, selected, 2).length, 2);
	const api = {
		search: async () => [],
		create: async input => {
			const node = { ...input, id: 'bookmark-' + input.parentId };
			tree.children.find(item => item.id === input.parentId).children.push(node);
			return node;
		}
	};
	const extras = folders.filter(item => item.id !== selected.id);
	assert.deepEqual(await saveDestinations(api, data, selected, extras, null, () => {}), []);
	const { saved } = indexTree(tree, url);
	assert.equal(saved.length, 25);
	assert.equal(new Set(saved.map(item => item.parentId)).size, 25);
});
