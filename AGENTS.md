# Bookmark Pro

This directory is a Manifest V3 Chrome extension. Work in popup.html, style.css and js/popup.js. Keep bookmark indexing and ranking in js/bookmarks.mjs. The popup uses native controls and local assets. No dependency install is needed.

* Keep bookmark IDs as strings. Render user content as text. Preserve the existing bookmark ID on updates and wait for Chrome writes before closing.
* Keep the popup usable with the keyboard. Test folder search, nested folders, existing URLs, empty recent history, and long names in both themes. Use a disposable Chrome profile.
* Avoid unnecessary secondary labels and descriptions. Let the layout do the explaining.
* Never invent testimonials, logos, user counts or stats.
* Run node --test and bash package.sh. Update the package allowlist when adding runtime files. Verify the ZIP contains manifest.json at the root.
* Review permission and storage changes against privacy-policy.md. Keep publishing separate from packaging.
