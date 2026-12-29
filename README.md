[![Chrome Web Store workflow](https://github.com/learn2reid/bookmark-pro/actions/workflows/chrome-store.yml/badge.svg)](https://github.com/learn2reid/bookmark-pro/actions/workflows/chrome-store.yml)
[![View Bookmark Pro in the Chrome Web Store](https://img.shields.io/badge/Chrome_Web_Store-View_extension-1967D2?logo=chromewebstore&logoColor=white)](https://chromewebstore.google.com/detail/bookmark-pro/mnflenlaoedijiilhimgcgndofcaofkh)

# Bookmark Pro

Open the extension to add or edit a native Chrome bookmark. Type immediately to search folder names and paths. Use the arrow keys to highlight a result and Enter to select it. Tab selects it too and moves on. Highlighted page text is included in the suggested title for new bookmarks when available.

Editing the title or URL updates every bookmark saved with that exact URL, and the button changes to **Update all (N)**. A URL edit keeps each copy's own title unless you also edit the title. Changing the folder moves only the copy shown. Nothing changes if the new URL is already in one of the folders. If some copies fail to update, save again to finish them. A copy that changed elsewhere in the meantime is not overwritten. The popup names it so you can check before saving again.

To save copies, select a main folder, then click **+ Also save to** once. Search and press Enter or pick recent folders repeatedly. Choose **Done** to return to the main folder or save directly with ⌘ Return or Ctrl Enter. Expand the additional folder count to review selections and click × to cancel a pending copy. The recent folder preference only limits shortcuts. Add or Update saves all destinations. Existing copies in additional folders are skipped and keep their titles. When the same URL is saved more than once, expand **Saved in N folders** to see all saved paths. Choose **Remove** beside a path and confirm to delete just that copy immediately. Cancel leaves all copies intact. URLs with different fragments are treated as different bookmarks.

| Action | Mac | Other platforms |
| --- | --- | --- |
| Open popup, if assigned in Chrome | ⌘ D | Ctrl D |
| Add or update, including a folder you searched for or moved to | ⌘ Return | Ctrl Enter |
| Focus title, URL, or folder | ⌥ 1, 2, or 3 | Alt 1, 2, or 3 |
| Dismiss search, cancel new folder, or close | Esc | Esc |

Use the sliders button to choose System, Light, or Dark and show 0 to 20 recent folders. The default is eight alternatives, excluding the selected folder. Chrome folder modification times and local saves determine the order. Settings and recent folder usage stay in this browser profile.

## Changelog

### [v2.3.0](https://github.com/learn2reid/bookmark-pro/compare/v2.2.0...v2.3.0)

**Save one page to multiple folders.** Choose **+ Also save to** to add destinations. Open **Saved in N folders** to see every copy or remove one without affecting the rest.

* Edit a title or URL across copies with **Update all**. Changing only the URL preserves each copy’s title.
* Avoid duplicate bookmarks when editing URLs. Links with different fragments, such as `#overview` and `#pricing`, stay separate.
* Press Tab to select the highlighted folder and move to the next field.
* Retry a partially completed save without repeating successful changes or overwriting copies that changed elsewhere.
* Open the popup even when a page responds slowly. Bookmark Pro now checks for selected text only when adding a new bookmark, and only in the active page’s main frame.

### [v2.2.0](https://github.com/learn2reid/bookmark-pro/tree/v2.2.0)

* Choose Light, Dark or System to follow your device’s appearance.
* Show up to 20 recent folders, or set the count to zero to hide them.
* Use keyboard shortcuts to focus the title, URL or folder and save directly from search results.

## Permissions

Bookmark Pro uses `bookmarks` to manage your saved links and `activeTab` to read the current tab when you open the popup. For new bookmarks, `scripting` reads selected text once in the main frame. Selection inside embedded frames is excluded. When the page restricts access or responds too late, the usual page title remains available.

## Development

Load this directory unpacked from chrome://extensions in Developer mode. Check chrome://extensions/shortcuts if the opening shortcut is unassigned. Use a test profile for edits because the popup writes to Chrome bookmarks.

Run `node --test` and `bash package.sh` with Node 22 or newer and zip/unzip available. The popup tests drive an installed Chrome or Chromium headlessly with a stand-in for the Chrome APIs. They are skipped when no browser is found, except in CI, where they fail. Set `CHROME_PATH` to choose a browser. The GitHub workflow runs those checks on pull requests, pushes to main and dev, and manual runs. Extract bookmark-pro.zip from the workflow artifact for manual upload. No publishing credentials are needed.

Original extension design & development by Jeff Vlahos [jeffvlahos.com](mailto:jeffvlahos.com)

## Chrome Web Store releases

Publish a stable GitHub release with a tag matching the manifest version, such as
`v2.2.1` for `2.2.1`. Increase the version for each update. The workflow builds
the tagged commit, saves a downloadable ZIP in Actions, and submits it for
automatic publication after Google review. Drafts, prereleases and tag pushes
alone do not submit. Space releases out so the previous review finishes first.

Use **Actions → Chrome Web Store → Run workflow** for a package-only test.
On `main`, select **Verify Chrome Web Store access** to also check the listing
with a read-only token. Manual runs never submit an update.
Existing releases are unaffected. If configuration was missing, configure it
and rerun the failed release job. If an upload succeeded but submission failed,
check the store dashboard before retrying.

### One-time setup for maintainers

1. Enable the [Chrome Web Store API](https://console.cloud.google.com/apis/library/chromewebstore.googleapis.com)
   in a Google Cloud project. Create a dedicated [service account](https://console.cloud.google.com/iam-admin/serviceaccounts)
   without project roles. Grant its email access in the
   [Chrome Web Store dashboard](https://chrome.google.com/webstore/devconsole)
   under Account. See [Google's service account instructions](https://developer.chrome.com/docs/webstore/service-accounts).
2. Copy the publisher ID from Publisher → Settings to the repository Actions
   variable `CWS_PUBLISHER_ID`. The extension ID is fixed in `.github/publish.sh`.
3. Create a JSON key for that service account and store its complete contents in
   the repository Actions secret `CWS_SERVICE_ACCOUNT_JSON`. Keep it outside
   the checkout and never commit it. Treat it as publisher access. Restrict
   write access to trusted maintainers and rotate the key regularly.
