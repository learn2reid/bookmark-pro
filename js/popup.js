import { indexTree, alternatives, sameCopies, checkConflicts, saveDestinations, removeSavedCopy } from './bookmarks.mjs';

const $ = selector => document.querySelector(selector);
const folder = $('#folder');
const results = $('#results');
const nameField = $('#name');
const form = $('form');
const fields = $('fieldset');
const theme = $('#theme');
const count = $('#count');
const mac = navigator.platform.startsWith('Mac');
let folders, recent, selected, bookmark, saved;
// The URL of the saved copies, and the field values that count as unedited.
let original, baseline;
let addingCopy = false;
let copies = new Map();
let matches = [];
let cursor = 0;
let navigated = false;

function preferences() {
	for (let i = 0; i <= 20; i++) count.add(new Option(i, i));
	count.value = localStorage.getItem('count') ?? '8';
	theme.value = localStorage.getItem('theme') || 'system';
	document.documentElement.dataset.theme = theme.value;
	theme.onchange = () => {
		document.documentElement.dataset.theme = theme.value;
		localStorage.setItem('theme', theme.value);
	};
	count.onchange = () => {
		localStorage.setItem('count', count.value);
		renderRecent();
	};
	$('#settings').onclick = () => {
		if (!results.hidden) dismiss();
		$('section').hidden = !$('section').hidden;
		$('#settings').setAttribute('aria-expanded', !$('section').hidden);
	};
}

function renderCopies() {
	$('#pending').hidden = !copies.size;
	if (!copies.size) $('#pending').open = false;
	$('#copy-count').textContent = copies.size === 1 ? '1 additional folder' : copies.size + ' additional folders';
	$('#copies').replaceChildren(...Array.from(copies.values(), item => {
		const button = document.createElement('button');
		button.type = 'button';
		button.textContent = item.path + '  ×';
		button.title = item.path;
		button.setAttribute('aria-label', 'Cancel copy to ' + item.path);
		button.onclick = () => {
			const index = Array.from(copies.keys()).indexOf(item.id);
			copies.delete(item.id);
			renderCopies();
			renderRecent();
			const buttons = $('#copies').children;
			(buttons[index] || buttons[index - 1] || folder).focus();
		};
		return button;
	}));
}

function setCopyMode(active) {
	addingCopy = active;
	$('#also').setAttribute('aria-pressed', active);
	$('#also').textContent = active ? 'Done' : '+ Also save to';
	$('label[for="folder"]').textContent = active ? 'Also save to' : 'Folder';
	$('#new').hidden = active;
	folder.placeholder = active ? 'Search more folders' : 'Search folders';
	dismiss();
	renderRecent();
	focusField(folder);
}

$('#also').onclick = () => setCopyMode(!addingCopy);
$('#title').oninput = $('#url').oninput = renderSave;

function values() {
	return { title: $('#title').value, url: $('#url').value.trim() };
}

function normalize(url) {
	return URL.canParse(url) ? new URL(url).href : url;
}

// Title and URL are shared by every copy. A missing baseline means an earlier save reached only some copies.
function changedFields() {
	if (!bookmark) return [];
	const { title, url } = values();
	const fields = [];
	if (title !== baseline.title) fields.push('title');
	if (baseline.url === undefined || (url !== baseline.url && normalize(url) !== original)) fields.push('url');
	return fields;
}

function renderSave() {
	const all = saved.length > 1 && changedFields().length;
	$('#save span').textContent = !bookmark ? 'Add' : all ? 'Update all (' + saved.length + ')' : 'Update';
}

function copyFilter() {
	const occupied = new Set(saved.filter(entry => entry.id !== bookmark?.id).map(entry => entry.parentId));
	return item => item.id !== selected.id && !copies.has(item.id) && !occupied.has(item.id);
}

function renderRecent() {
	const options = recent.filter(addingCopy ? copyFilter() : item => !copies.has(item.id));
	const buttons = alternatives(options, selected, Number(count.value)).map(item => {
		const button = document.createElement('button');
		button.type = 'button';
		button.title = item.path;
		button.textContent = item.title;
		button.onclick = () => choose(item);
		return button;
	});
	$('#recent').replaceChildren(...buttons);
}

function dismiss() {
	results.hidden = true;
	folder.setAttribute('aria-expanded', false);
	folder.removeAttribute('aria-activedescendant');
	folder.value = addingCopy ? '' : selected.title;
	folder.title = addingCopy ? 'Main folder: ' + selected.path : selected.path + (mac ? '  ⌥ 3' : '  Alt 3');
}

function focusField(input) {
	input.focus();
	input.select();
}

function choose(item) {
	if (addingCopy) {
		copies.set(item.id, item);
		dismiss();
	} else {
		selected = item;
		copies.delete(item.id);
		dismiss();
	}
	renderCopies();
	renderRecent();
	focusField(folder);
}

function highlight(index) {
	results.children[cursor]?.setAttribute('aria-selected', false);
	cursor = index;
	const row = results.children[cursor];
	if (!row) return;
	row.setAttribute('aria-selected', true);
	folder.setAttribute('aria-activedescendant', row.id);
	row.scrollIntoView({ block: 'nearest' });
}

function search(query = '') {
	const term = query.trim().toLowerCase();
	navigated = Boolean(term);
	const options = addingCopy ? folders.filter(copyFilter()) : folders;
	matches = options.filter(item => item.path.toLowerCase().includes(term));
	// Put folder name matches ahead of matches on a parent path.
	if (term) matches.sort((a, b) => Number(b.title.toLowerCase().includes(term)) -
		Number(a.title.toLowerCase().includes(term)));
	results.replaceChildren(...matches.map((item, index) => {
		const row = document.createElement('div');
		row.id = 'result-' + index;
		row.setAttribute('role', 'option');
		row.textContent = item.path;
		row.onmousedown = event => event.preventDefault();
		row.onclick = () => choose(item);
		return row;
	}));
	results.hidden = false;
	folder.setAttribute('aria-expanded', true);
	folder.removeAttribute('aria-activedescendant');
	if (!matches.length) results.textContent = 'No matching folders';
	else highlight(term || addingCopy ? 0 : matches.indexOf(selected));
}

// Leaving by keyboard keeps a folder the user searched for or moved to.
function acceptHighlighted() {
	if (!results.hidden && navigated && matches.length) choose(matches[cursor]);
}

folder.oninput = () => search(folder.value);
folder.onblur = () => {
	if (!results.hidden) dismiss();
};
folder.onclick = () => {
	if (results.hidden) {
		focusField(folder);
		search();
	}
};
$('#browse').onmousedown = event => event.preventDefault();
$('#browse').onclick = () => {
	focusField(folder);
	if (results.hidden) search();
	else dismiss();
};

$('#new').onclick = () => {
	if (!results.hidden) dismiss();
	nameField.disabled = nameField.hidden = !nameField.hidden;
	$('#also').hidden = !nameField.hidden;
	$('#new').textContent = nameField.hidden ? '+ New folder' : 'Cancel';
	$('#new').setAttribute('aria-expanded', !nameField.hidden);
	if (nameField.hidden) focusField(folder);
	else focusField(nameField);
};
nameField.oninput = () => nameField.setCustomValidity(nameField.value.trim() ? '' : 'Enter a folder name.');

// Keep the list in place until the footer button receives its click.
$('footer').onmousedown = event => {
	if (!results.hidden) event.preventDefault();
};
document.addEventListener('keydown', event => {
	if ($('dialog').open || event.isComposing || fields.disabled || event.defaultPrevented) return;
	const command = event.metaKey || event.ctrlKey;
	const key = event.key;
	if (command && key === 'Enter') {
		event.preventDefault();
		form.requestSubmit();
	} else if (event.altKey && !command && /^Digit[123]$/.test(event.code)) {
		event.preventDefault();
		if (event.target === folder) acceptHighlighted();
		focusField([$('#title'), $('#url'), folder][Number(event.code.at(-1)) - 1]);
	} else if (key === 'Escape') {
		event.preventDefault();
		if (addingCopy) setCopyMode(false);
		else if (!results.hidden) choose(selected);
		else if (!nameField.hidden) $('#new').click();
		else window.close();
	} else if (event.target === folder && key === 'Tab' && !command && !event.altKey) {
		acceptHighlighted();
	} else if (event.target === folder && ['ArrowUp', 'ArrowDown'].includes(key)) {
		event.preventDefault();
		if (results.hidden) search();
		else if (matches.length) {
			navigated = true;
			highlight((cursor + (key === 'ArrowUp' ? -1 : 1) + matches.length) % matches.length);
		}
	} else if (event.target === folder && !results.hidden && key === 'Enter') {
		event.preventDefault();
		if (matches.length) choose(matches[cursor]);
	}
});

function showError(error) {
	$('#error').textContent = error.message;
}

// Disabling the form drops focus, so put it back when the user needs to retry.
function enableFields(focused) {
	fields.disabled = false;
	focused.focus();
	if (document.activeElement !== focused) folder.focus();
}

async function perform(action) {
	if (fields.disabled) return;
	const focused = document.activeElement;
	fields.disabled = true;
	$('#error').textContent = '';
	try {
		await action();
		window.close();
	} catch (error) {
		enableFields(focused);
		showError(error);
	}
}

function renderLocations() {
	const multiple = saved.length > 1;
	$('#locations').hidden = !multiple;
	$('#remove').hidden = !bookmark || multiple;
	renderSave();
	if (!multiple) {
		$('#locations').open = false;
		$('#saved-list').replaceChildren();
		return;
	}
	const paths = new Map(folders.map(item => [item.id, item.path]));
	const total = new Set(saved.map(item => item.parentId)).size;
	$('#saved-count').textContent = total === saved.length
		? 'Saved in ' + total + ' folders'
		: saved.length + ' copies in ' + total + (total === 1 ? ' folder' : ' folders');
	$('#saved-list').replaceChildren(...saved.map(item => {
		const row = document.createElement('div');
		const label = document.createElement('span');
		const path = paths.get(item.parentId);
		label.textContent = path;
		label.title = path + ' · ' + item.title;
		const button = document.createElement('button');
		button.type = 'button';
		button.textContent = 'Remove';
		button.setAttribute('aria-label', 'Remove ' + item.title + ' from ' + path);
		button.onclick = () => confirmRemoval(item);
		row.append(label, button);
		return row;
	}));
}

// Point the form at a copy. Untouched fields follow it and typed edits stay.
function adopt(next) {
	const typed = values();
	const follow = next?.id !== bookmark?.id || selected.id === bookmark?.parentId;
	bookmark = next;
	if (!next) return;
	for (const key of ['title', 'url']) {
		if (baseline[key] === undefined) continue;
		const edited = typed[key] !== baseline[key];
		$('#' + key).value = next[key];
		baseline[key] = values()[key];
		if (edited) $('#' + key).value = typed[key];
	}
	if (follow) selected = folders.find(item => item.id === next.parentId);
}

// Read the copies again. Returns whether sync or another tab changed them or removed the chosen folder.
async function refresh() {
	const [root] = await chrome.bookmarks.getTree();
	const fresh = indexTree(root, original, {}, saved);
	const target = selected.id;
	const changed = !sameCopies(saved, fresh.saved) || !fresh.folders.some(item => item.id === target);
	folders = fresh.folders;
	saved = fresh.saved;
	adopt(saved.find(item => item.id === bookmark.id) || saved[0]);
	selected = folders.find(item => item.id === selected.id) || fresh.selected;
	for (const item of saved) if (item.id !== bookmark.id) copies.delete(item.parentId);
	renderLocations();
	renderCopies();
	renderRecent();
	dismiss();
	return changed;
}

// After an incomplete save, keep what is left to do so that saving again finishes it.
async function settle(data, fields, updated) {
	if (!bookmark) return;
	if (!saved.some(item => fields.some(key => item[key] !== data[key]))) {
		original = bookmark.url;
		baseline = values();
	} else if (updated) {
		for (const key of fields) baseline[key] = undefined;
	}
	await refresh().catch(console.warn);
}

const dialog = $('dialog');
$('#cancel-remove').onclick = () => dialog.close();
$('#remove').onclick = () => confirmRemoval(bookmark);

function confirmRemoval(target) {
	const path = folders.find(item => item.id === target.parentId).path;
	$('#target-path').textContent = target.title + '\n' + path;
	$('#confirm-remove').onclick = async () => {
		dialog.close();
		const focused = document.activeElement;
		fields.disabled = true;
		$('#error').textContent = '';
		try {
			await removeSavedCopy(chrome.bookmarks, target);
			saved = saved.filter(item => item.id !== target.id);
			if (!saved.length) return window.close();
			if (target.id === bookmark.id) {
				adopt(saved[0]);
			}
			renderLocations();
			fields.disabled = false;
			setCopyMode(false);
			renderRecent();
		} catch (error) {
			enableFields(focused);
			showError(error);
		}
	};
	dialog.showModal();
}

form.onsubmit = event => {
	event.preventDefault();
	if (!results.hidden) {
		// An opened list highlights a row by itself. Only a search or arrow key makes it a choice.
		if (navigated && !matches.length) return;
		if (navigated) choose(matches[cursor]);
		else dismiss();
	}
	if (addingCopy) setCopyMode(false);
	perform(async () => {
		const api = chrome.bookmarks;
		if (bookmark && await refresh()) {
			throw new Error('This bookmark changed elsewhere. Check it, then save again.');
		}
		const fields = changedFields();
		const typed = values();
		const data = { title: typed.title, url: bookmark && !fields.includes('url') ? bookmark.url : normalize(typed.url) };
		const path = id => folders.find(item => item.id === id).path;
		if (!nameField.hidden) {
			// Refuse a conflicting URL before creating the folder.
			await checkConflicts(api, data, {}, bookmark, saved, path);
			const created = await api.create({ parentId: selected.id, title: nameField.value.trim() });
			const item = { id: created.id, title: created.title, path: selected.path + ' › ' + created.title };
			folders.push(item);
			nameField.disabled = nameField.hidden = true;
			$('#also').hidden = false;
			$('#new').textContent = '+ New folder';
			$('#new').setAttribute('aria-expanded', false);
			selected = item;
			dismiss();
		}
		let failed;
		let updated = false;
		const replace = item => { saved = saved.map(copy => copy.id === item.id ? item : copy); };
		try {
			failed = await saveDestinations(api, data, selected, copies.values(), bookmark, item => {
				if (bookmark) replace(item);
				else saved = [item];
				bookmark = item;
			}, { copies: saved, fields, path, onCreate: item => { saved = [...saved, item]; }, onUpdate: item => {
				updated = true;
				replace(item);
				if (item.id === bookmark.id) bookmark = item;
			} });
		} catch (error) {
			await settle(data, fields, updated);
			throw error;
		}
		if (failed.length) {
			await settle(data, fields, updated);
			copies = new Map(failed.map(item => [item.id, item]));
			$('#pending').open = true;
			renderCopies();
			renderRecent();
			throw new Error('Main bookmark saved. Retry failed copies to ' + failed.map(f => f.path).join(', '));
		}
		// Remember title-only updates too. A storage failure must never cause a duplicate save.
		try {
			const usage = Object.fromEntries(recent.slice(0, 21).map(f => [f.id, f.modified]));
			const now = Date.now();
			for (const id of copies.keys()) usage[id] = now;
			usage[selected.id] = now + 1;
			localStorage.setItem('usage', JSON.stringify(usage));
		} catch (error) { console.warn(error); }
	});
};

async function init() {
	preferences();
	const [[tab], [root]] = await Promise.all([
		chrome.tabs.query({ active: true, currentWindow: true }), chrome.bookmarks.getTree()
	]);
	if (!tab?.url) throw new Error('This tab has no URL to bookmark.');
	({ folders, recent, selected, bookmark, saved } = indexTree(root, tab.url, JSON.parse(localStorage.getItem('usage') || '{}')));
	if (!selected) throw new Error('No editable bookmark folders found.');
	const favicon = $('#favicon');
	if (tab.favIconUrl && /^(https?:|data:image\/)/i.test(tab.favIconUrl)) {
		favicon.onload = () => {
			favicon.hidden = false;
			$('.title-icon').hidden = true;
		};
		favicon.src = tab.favIconUrl;
	}
	$('#title').value = bookmark?.title ?? tab.title;
	$('#url').value = bookmark?.url ?? tab.url;
	original = tab.url;
	// Read the fields back, because inputs drop line breaks that a saved title can hold.
	baseline = values();
	renderLocations();
	$('kbd').textContent = mac ? '⌘ ↵' : 'Ctrl ↵';
	[$('#title'), $('#url'), folder].forEach((input, i) => {
		if (input !== folder) input.title = (mac ? '⌥ ' : 'Alt ') + (i + 1);
		input.setAttribute('aria-keyshortcuts', 'Alt+' + (i + 1));
	});
	fields.disabled = false;
	choose(selected);
	if (!bookmark) suggestSelection(tab);
}

// A busy page may answer late or never. Suggest its selection only while the title is untouched.
async function suggestSelection(tab) {
	const title = $('#title');
	const initial = title.value;
	if (!/^https?:|^file:/i.test(tab.url)) return;
	const results = await Promise.race([
		chrome.scripting.executeScript({
			target: { tabId: tab.id },
			func: () => window.getSelection()?.toString()
		}).catch(() => null),
		new Promise(resolve => setTimeout(resolve, 500))
	]);
	const text = results?.[0]?.result;
	if (!text || title.value !== initial || fields.disabled) return;
	title.value = '"' + text + '" - ' + tab.title;
	if (document.activeElement === title) title.select();
}

init().catch(showError);
