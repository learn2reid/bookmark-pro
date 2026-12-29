import { indexTree, alternatives } from './bookmarks.mjs';

const $ = selector => document.querySelector(selector);
const folder = $('#folder');
const results = $('#results');
const nameField = $('#name');
const form = $('form');
const fields = $('fieldset');
const theme = $('#theme');
const count = $('#count');
const mac = navigator.platform.startsWith('Mac');
let folders, recent, selected, bookmark;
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

function renderRecent() {
	const buttons = alternatives(recent, selected, Number(count.value)).map(item => {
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
	folder.value = selected.title;
	folder.title = selected.path + (mac ? '  ⌥ 3' : '  Alt 3');
}

function focusField(input) {
	input.focus();
	input.select();
}

function choose(item) {
	selected = item;
	dismiss();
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
	matches = folders.filter(item => item.path.toLowerCase().includes(term));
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
	else highlight(term ? 0 : matches.indexOf(selected));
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
	if (event.isComposing || fields.disabled || event.defaultPrevented) return;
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
		if (!results.hidden) choose(selected);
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

$('#remove').onclick = () => perform(() => chrome.bookmarks.remove(bookmark.id));
form.onsubmit = event => {
	event.preventDefault();
	if (!results.hidden) {
		if (!matches.length) return;
		choose(matches[cursor]);
	}
	const data = { title: $('#title').value, url: $('#url').value.trim() };
	perform(async () => {
		const api = chrome.bookmarks;
		if (!nameField.hidden) {
			const created = await api.create({ parentId: selected.id, title: nameField.value.trim() });
			const item = { id: created.id, title: created.title, path: selected.path + ' › ' + created.title };
			folders.push(item);
			nameField.disabled = nameField.hidden = true;
			$('#new').textContent = '+ New folder';
			$('#new').setAttribute('aria-expanded', false);
			selected = item;
			dismiss();
		}
		const parentId = selected.id;
		if (bookmark) {
			await api.update(bookmark.id, data);
			if (parentId !== bookmark.parentId) await api.move(bookmark.id, { parentId });
		} else {
			await api.create({ ...data, parentId });
		}
		// Remember title-only updates too. A storage failure must never cause a duplicate save.
		try {
			const usage = Object.fromEntries(recent.slice(0, 21).map(f => [f.id, f.modified]));
			usage[parentId] = Date.now();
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
	({ folders, recent, selected, bookmark } = indexTree(root, tab.url, JSON.parse(localStorage.getItem('usage') || '{}')));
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
	$('#remove').hidden = !bookmark;
	$('#save span').textContent = bookmark ? 'Update' : 'Add';
	$('kbd').textContent = mac ? '⌘ ↵' : 'Ctrl ↵';
	[$('#title'), $('#url'), folder].forEach((input, i) => {
		if (input !== folder) input.title = (mac ? '⌥ ' : 'Alt ') + (i + 1);
		input.setAttribute('aria-keyshortcuts', 'Alt+' + (i + 1));
	});
	fields.disabled = false;
	choose(selected);
}

init().catch(showError);
