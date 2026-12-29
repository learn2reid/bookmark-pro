# Bookmark Pro

Open the extension to add or edit a native Chrome bookmark. Type immediately to search folder names and paths. Use the arrow keys to highlight a result and Enter to select it. Highlighted page text is included in the suggested title for new bookmarks when available.

| Action | Mac | Other platforms |
| --- | --- | --- |
| Open popup, if assigned in Chrome | ⌘ D | Ctrl D |
| Add or update, including the highlighted folder | ⌘ Return | Ctrl Enter |
| Focus title, URL, or folder | ⌥ 1, 2, or 3 | Alt 1, 2, or 3 |
| Dismiss search, cancel new folder, or close | Esc | Esc |

Use the sliders button to choose System, Light, or Dark and show 0 to 20 recent folders. The default is eight alternatives, excluding the selected folder. Chrome folder modification times and local saves determine the order. Settings and recent folder usage stay in this browser profile.

## Development

Load this directory unpacked from chrome://extensions in Developer mode. Check chrome://extensions/shortcuts if the opening shortcut is unassigned. Use a test profile for edits because the popup writes to Chrome bookmarks.

Run `node --test` and `bash package.sh` with Node 22 or newer and zip/unzip available. The GitHub workflow runs those checks on pull requests, pushes to main and dev, and manual runs. Extract bookmark-pro.zip from the workflow artifact for manual upload. No publishing credentials are needed.

Original extension design & development by Jeff Vlahos [jeffvlahos.com](mailto:jeffvlahos.com)
