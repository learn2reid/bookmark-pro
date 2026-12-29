#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
node --input-type=module --check < js/popup.js
node --check js/bookmarks.mjs
node <<'NODE'
const assert = require('node:assert/strict');
const fs = require('node:fs');
const manifest = require('./manifest.json');
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.action.default_popup, 'popup.html');
assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'bookmarks', 'scripting']);
for (const key of ['host_permissions', 'optional_host_permissions', 'content_scripts']) {
    assert.equal(manifest[key], undefined, 'Unexpected persistent or optional site access: ' + key);
}
const html = fs.readFileSync('popup.html', 'utf8');
assert.doesNotMatch(html, /(?:src|href)=["'](?:https?:)?\/\//i);
for (const file of [...Object.values(manifest.icons), manifest.action.default_icon,
    ...Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g), match => match[1])]) {
    assert.ok(fs.statSync(file).isFile(), file);
}
NODE
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
zip -q "$tmp/bookmark-pro.zip" manifest.json popup.html style.css icon-{16,48,128}.png js/{bookmarks.mjs,popup.js} img/icon-{link,folder}-gray-25-25.png
unzip -t "$tmp/bookmark-pro.zip"
mv "$tmp/bookmark-pro.zip" bookmark-pro.zip
