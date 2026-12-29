import { indexTree, alternatives, saveDestinations, removeSavedCopy } from './bookmarks.mjs';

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
let addingCopy = false;
let copies = new Map();
let matches = [];
let cursor = 0;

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
			copies.delete(item.id);
			renderCopies();
			renderRecent();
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
$('#url').oninput = () => { if (addingCopy) renderRecent(); };

function copyFilter() {
	const url = $('#url').value.trim();
	const occupied = new Set(saved.filter(entry => entry.url === url && entry.id !== bookmark?.id)
		.map(entry => entry.parentId));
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
		focusField([$('#title'), $('#url'), folder][Number(event.code.at(-1)) - 1]);
	} else if (key === 'Escape') {
		event.preventDefault();
		if (addingCopy) setCopyMode(false);
		else if (!results.hidden) choose(selected);
		else if (!nameField.hidden) $('#new').click();
		else window.close();
	} else if (event.target === folder && ['ArrowUp', 'ArrowDown'].includes(key)) {
		event.preventDefault();
		if (results.hidden) search();
		else if (matches.length) highlight((cursor + (key === 'ArrowUp' ? -1 : 1) + matches.length) % matches.length);
	} else if (event.target === folder && !results.hidden && key === 'Enter') {
		event.preventDefault();
		if (matches.length) choose(matches[cursor]);
	}
});

function showError(error) {
	$('#error').textContent = error.message;
}

async function perform(action) {
	if (fields.disabled) return;
	fields.disabled = true;
	$('#error').textContent = '';
	try {
		await action();
		window.close();
	} catch (error) {
		fields.disabled = false;
		showError(error);
	}
}

function renderLocations() {
	const multiple = saved.length > 1;
	$('#locations').hidden = !multiple;
	$('#remove').hidden = !bookmark || multiple;
	$('#save span').textContent = bookmark ? 'Update' : 'Add';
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

const dialog = $('dialog');
$('#cancel-remove').onclick = () => dialog.close();
$('#remove').onclick = () => confirmRemoval(bookmark);

function confirmRemoval(target) {
	const path = folders.find(item => item.id === target.parentId).path;
	$('#target-path').textContent = target.title + '\n' + path;
	$('#confirm-remove').onclick = async () => {
		dialog.close();
		fields.disabled = true;
		$('#error').textContent = '';
		try {
			await removeSavedCopy(chrome.bookmarks, target);
			saved = saved.filter(item => item.id !== target.id);
			if (!saved.length) return window.close();
			if (target.id === bookmark.id) {
				bookmark = saved[0];
				if ($('#title').value === target.title) $('#title').value = bookmark.title;
				selected = folders.find(item => item.id === bookmark.parentId);
			}
			renderLocations();
			fields.disabled = false;
			setCopyMode(false);
			renderRecent();
		} catch (error) {
			fields.disabled = false;
			showError(error);
		}
	};
	dialog.showModal();
}

form.onsubmit = event => {
	event.preventDefault();
	if (!results.hidden) {
		if (!matches.length) return;
		choose(matches[cursor]);
	}
	if (addingCopy) setCopyMode(false);
	const data = { title: $('#title').value, url: $('#url').value.trim() };
	perform(async () => {
		const api = chrome.bookmarks;
		if (!nameField.hidden) {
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
		const failed = await saveDestinations(api, data, selected, copies.values(), bookmark, item => {
			bookmark = item;
		});
		if (failed.length) {
			saved = (await api.search({ url: bookmark.url })).filter(item =>
				item.url === bookmark.url && folders.some(f => f.id === item.parentId));
			renderLocations();
			$('#pending').open = true;
			copies = new Map(failed.map(item => [item.id, item]));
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
	const selection = bookmark ? null : await chrome.tabs.sendMessage(tab.id, { method: 'getSelection' }).catch(() => null);
	$('#title').value = bookmark?.title ?? (selection?.data ? '"' + selection.data + '" - ' + tab.title : tab.title);
	$('#url').value = bookmark?.url ?? tab.url;
	renderLocations();
	$('kbd').textContent = mac ? '⌘ ↵' : 'Ctrl ↵';
	[$('#title'), $('#url'), folder].forEach((input, i) => {
		if (input !== folder) input.title = (mac ? '⌥ ' : 'Alt ') + (i + 1);
		input.setAttribute('aria-keyshortcuts', 'Alt+' + (i + 1));
	});
	fields.disabled = false;
	choose(selected);
}

init().catch(showError);
