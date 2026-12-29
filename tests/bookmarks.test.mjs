import test from 'node:test';
import assert from 'node:assert/strict';
import { indexTree, alternatives } from '../js/bookmarks.mjs';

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
