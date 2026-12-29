export function indexTree(root, url, usage = {}) {
	const folders = [];
	let bookmark;
	const base = url.split('#')[0];

	function visit(node, parent) {
		if (node.unmodifiable) return;
		if (node.url) {
			if (node.url === url || (!bookmark && node.url.split('#')[0] === base)) {
				bookmark = node;
			}
			return;
		}
		const title = node.title || 'Untitled folder';
		const path = parent ? parent + ' › ' + title : title;
		const modified = Math.max(node.dateGroupModified || 0, usage[node.id] || 0);
		folders.push({ id: node.id, title, path, modified });
		for (const child of node.children || []) visit(child, path);
	}
	for (const child of root.children) visit(child, '');
	const recent = folders.filter(f => f.modified).sort((a, b) => b.modified - a.modified);
	const selected = folders.find(f => f.id === bookmark?.parentId) || recent[0] || folders[0];
	return { folders, recent, bookmark, selected };
}

export function alternatives(recent, selected, limit) {
	return recent.filter(folder => folder.id !== selected.id).slice(0, limit);
}
