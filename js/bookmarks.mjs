export function indexTree(root, url, usage = {}) {
	const folders = [];
	const candidates = [];
	const base = url.split('#')[0];

	function visit(node, parent) {
		if (node.unmodifiable) return;
		if (node.url) {
			if (node.url.split('#')[0] === base) candidates.push(node);
			return;
		}
		const title = node.title || 'Untitled folder';
		const path = parent ? parent + ' › ' + title : title;
		const modified = Math.max(node.dateGroupModified || 0, usage[node.id] || 0);
		folders.push({ id: node.id, title, path, modified });
		for (const child of node.children || []) visit(child, path);
	}
	for (const child of root.children) visit(child, '');
	// Keep fragment fallback for editing, but never group different anchors for removal.
	const bookmark = candidates.find(node => node.url === url) || candidates[0];
	const saved = candidates.filter(node => node.url === bookmark.url);
	const recent = folders.filter(f => f.modified).sort((a, b) => b.modified - a.modified);
	const selected = folders.find(f => f.id === bookmark?.parentId) || recent[0] || folders[0];
	return { folders, recent, bookmark, selected, saved };
}

export function alternatives(recent, selected, limit) {
	return recent.filter(folder => folder.id !== selected.id).slice(0, limit);
}

// Chrome stores a separate bookmark per folder. Never overwrite another copy.
export async function saveDestinations(api, data, primary, extras, bookmark, onPrimary) {
	const existing = await api.search({ url: data.url });
	const occupied = new Set(existing.filter(item => item.id !== bookmark?.id).map(item => item.parentId));
	if (occupied.has(primary.id) && primary.id !== bookmark?.parentId) {
		throw new Error('That URL is already in the main folder. Choose a different folder.');
	}
	const parentId = primary.id;
	if (bookmark) {
		await api.update(bookmark.id, data);
		if (parentId !== bookmark.parentId) await api.move(bookmark.id, { parentId });
		onPrimary({ ...bookmark, ...data, parentId });
	} else {
		onPrimary(await api.create({ ...data, parentId }));
	}
	occupied.add(parentId);
	const failed = [];
	for (const item of extras) {
		if (occupied.has(item.id)) continue;
		try {
			await api.create({ ...data, parentId: item.id });
			occupied.add(item.id);
		} catch {
			failed.push(item);
		}
	}
	return failed;
}

// Sync or another tab may have changed the copy since the popup opened.
export async function removeSavedCopy(api, target) {
	const [current] = await api.get(target.id);
	if (!current || current.parentId !== target.parentId || current.url !== target.url ||
		current.title !== target.title) {
		throw new Error('This bookmark changed. Reopen Bookmark Pro to check its location.');
	}
	await api.remove(target.id);
}
