// Once a popup has its group, pass it as known. Membership then follows IDs, so a bookmark that
// only shares the URL never joins, and a copy that now points elsewhere leaves.
export function indexTree(root, url, usage = {}, known = null) {
	const folders = [];
	const saved = [];
	const knownUrls = known && new Map(known.map(item => [item.id, item.url]));

	function visit(node, parent) {
		if (node.unmodifiable) return;
		if (node.url) {
			if (knownUrls ? knownUrls.get(node.id) === node.url : node.url === url) saved.push(node);
			return;
		}
		const title = node.title || 'Untitled folder';
		const path = parent ? parent + ' › ' + title : title;
		const modified = Math.max(node.dateGroupModified || 0, usage[node.id] || 0);
		folders.push({ id: node.id, title, path, modified });
		for (const child of node.children || []) visit(child, path);
	}
	for (const child of root.children) visit(child, '');
	// A different fragment can be a different page, so only an exact URL is an existing bookmark.
	const bookmark = saved[0];
	const recent = folders.filter(f => f.modified).sort((a, b) => b.modified - a.modified);
	const selected = folders.find(f => f.id === bookmark?.parentId) || recent[0] || folders[0];
	return { folders, recent, bookmark, selected, saved };
}

export function alternatives(recent, selected, limit) {
	return recent.filter(folder => folder.id !== selected.id).slice(0, limit);
}

export function sameCopies(before, after) {
	return before.length === after.length && before.every(copy => after.some(item =>
		['id', 'parentId', 'title', 'url'].every(key => copy[key] === item[key])));
}

// Chrome cannot lock a bookmark, so read it again right before each write.
async function isCurrent(api, item) {
	const found = await api.get(item.id).catch(() => []);
	return sameCopies([item], found.filter(Boolean));
}

// Returns the folders that hold the URL outside this group. Runs before any write.
export async function checkConflicts(api, data, primary, bookmark, copies, path = id => id) {
	const existing = await api.search({ url: data.url });
	const group = new Set(copies.map(item => item.id));
	const occupied = new Set(existing.filter(item => !group.has(item.id)).map(item => item.parentId));
	const siblings = copies.filter(item => item.id !== bookmark?.id);
	const moving = primary.id !== bookmark?.parentId;
	// Existing duplicates stay editable, but a new URL or folder must not create another one.
	// Chrome normalizes the search URL, so finding a copy itself means its URL is unchanged.
	const unchanged = item => existing.some(found => found.id === item.id);
	if (moving ? occupied.has(primary.id) || siblings.some(item => item.parentId === primary.id)
		: occupied.has(primary.id) && !unchanged(bookmark)) {
		throw new Error('That URL is already in the main folder. Choose a different folder.');
	}
	const taken = siblings.filter(item => occupied.has(item.parentId) && !unchanged(item));
	if (taken.length) {
		const names = Array.from(new Set(taken.map(item => path(item.parentId))));
		throw new Error('That URL is already in ' + names.join(', ') + '. Nothing was changed.');
	}
	return occupied;
}

// Chrome stores a separate bookmark per folder. Edit each copy in place and never overwrite another bookmark.
// Fields are the shared edits. Folder changes apply only to the main bookmark. onUpdate and onCreate
// report each write, so the caller knows the exact state of its group after a partial failure.
export async function saveDestinations(api, data, primary, extras, bookmark, onPrimary, {
	copies = bookmark ? [bookmark] : [], fields = ['title', 'url'], onUpdate = () => {}, onCreate = () => {}, path = id => id
} = {}) {
	const occupied = await checkConflicts(api, data, primary, bookmark, copies, path);
	const changedElsewhere = 'This bookmark changed elsewhere. Check it, then save again.';
	const conflicts = [];
	const missed = [];
	let main = bookmark;
	for (const item of copies) {
		const changes = Object.fromEntries(fields.filter(key => item[key] !== data[key]).map(key => [key, data[key]]));
		if (!Object.keys(changes).length) continue;
		if (!await isCurrent(api, item)) {
			conflicts.push(item);
			continue;
		}
		try {
			// Keep what Chrome stored, since it can normalize the URL.
			const stored = { ...item, ...changes, ...await api.update(item.id, changes) };
			if (item.id === bookmark?.id) main = stored;
			onUpdate(stored);
		} catch (error) {
			if (copies.length === 1) throw error;
			missed.push(item);
		}
	}
	// Finish the shared edit before moving or adding anything, so a retry only repeats what is missing.
	if (conflicts.length && copies.length === 1) throw new Error(changedElsewhere);
	if (conflicts.length || missed.length) {
		const names = items => items.map(item => path(item.parentId)).join(', ');
		throw new Error('Updated ' + (copies.length - conflicts.length - missed.length) + ' of ' + copies.length + '.' +
			(conflicts.length ? ' Changed elsewhere: ' + names(conflicts) + '. Check, then save again.' : '') +
			(missed.length ? ' Save again to retry ' + names(missed) : ''));
	}
	const parentId = primary.id;
	if (bookmark) {
		if (parentId !== bookmark.parentId) {
			if (!await isCurrent(api, main)) throw new Error(changedElsewhere);
			await api.move(bookmark.id, { parentId });
		}
		onPrimary({ ...main, parentId });
	} else {
		onPrimary(await api.create({ ...data, parentId }));
	}
	for (const item of copies) if (item.id !== bookmark?.id) occupied.add(item.parentId);
	occupied.add(parentId);
	const failed = [];
	for (const item of extras) {
		if (occupied.has(item.id)) continue;
		try {
			onCreate(await api.create({ ...data, parentId: item.id }));
			occupied.add(item.id);
		} catch {
			failed.push(item);
		}
	}
	return failed;
}

// Sync or another tab may have changed the copy since the popup opened.
export async function removeSavedCopy(api, target) {
	if (!await isCurrent(api, target)) {
		throw new Error('This bookmark changed. Reopen Bookmark Pro to check its location.');
	}
	await api.remove(target.id);
}
