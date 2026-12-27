# PMVHaven Toolkit: agent handoff

Handoff written 27 December 2026.

## Project
A single userscript for pmvhaven.com that bundles several quality-of-life features, with an in-page settings panel. I plan to share it with other users through GitHub or Greasy Fork.

- Current file: `pmvhaven-toolkit.user.js` (v1.6.0, about 1,660 lines, plain JavaScript, no dependencies or build step)
- My environment: Firefox desktop, ViolentMonkey, Debian
- Target site: a Vue/Nuxt single-page app

## Files

| File | Purpose | Need |
|---|---|---|
| `pmvhaven-toolkit.user.js` | The whole product; the source of truth | Required |
| `pmvhaven-toolkit-todo.md` | Feature backlog | Required |
| `reference/pmvhaven-thumbnail-cards.md` | Trimmed card HTML for each page type, selectors, known API endpoints (captured Oct 2026) | Required for any DOM work |
| `reference/legacy/*.user.js` | The four standalone scripts the toolkit was merged from | History only. Do not edit or copy behaviour back without checking the toolkit |

Disable the legacy scripts in ViolentMonkey when testing, or features will be duplicated.

## Architecture
The toolkit file has four parts: Core, Modules, Settings UI, Boot.

- `SCHEMA` is the single source of truth for defaults and the settings panel. `type: 'key'` entries are key-capture options.
- `Settings` stores JSON in localStorage under `pmvhaven-toolkit-settings`, and syncs across tabs.
- `Mod(key, {dom, css, listen, scan, start, stop, update})` gives every module the same enable/disable lifecycle.
- `Thumbs` is one throttled MutationObserver shared by the thumbnail features. The sidebar has its own observer.
- Helpers: `h()` (DOM builder), `bind()`, `Toast`, `isTyping()`, `isolateKeys()`.

| Module | What it does | Default |
|---|---|---|
| `Timestamps` | Comment timestamp clicks don't scroll the page in sticky mode; optionally stay paused | On |
| `StickyToggle` | `I` toggles the sticky player | On |
| `WatchLater` | Replaces the thumbnail favourite button with a watch-later toggle | On |
| `Blacklist` | 3-dot button to blacklist a video's song, with confirmation and undo | On |
| `Sidebar` | Collapses the left nav to icons on wide windows | On |
| `Shortcuts` | `H` shows the site's keyboard shortcuts (hard-coded copy) | On |
| `ThumbNav` | Arrow-key navigation between thumbnails with previews | Off |

## Rules to keep
- Header: `@grant none`, `@run-at document-start`, match both `pmvhaven.com` and `www.pmvhaven.com`.
- Every module must be repeatable: `disable()` removes everything `enable()` added, so settings apply without a reload. The one exception is the scroll-method wrappers in `Timestamps`, installed once and inert while disabled.
- New features get a `SCHEMA` entry and are added to `MODULES`.
- `scan()` must be idempotent. Vue reuses card elements, so don't cache per-video state on them without checking the video id.
- **The content-filters PUT replaces the whole preferences object.** Keep the fail-safe: GET first, check the shape, send all `PREF_KEYS`, and abort on anything unexpected. A mistake here can wipe a user's filters. Entries are case-sensitive and per account.
- Watch Later must never add to or remove from favourites.
- Simulated hover (including Vimium hints) doesn't trigger CSS `:hover`; the site and the scripts rely on mouse events.

## Site constraints
- Prefer `data-video-id` over the id in the href: on search cards they differ.
- Video-page cards (Recommended, More from creator) have no `data-video-id` and no song data.
- Song data is read from the chip's `title` (`Search for: Artist - Song, ...`). The blacklist supports up to two songs; more shows a greyed-out button.
- The blacklist works only on cards with `from=` home, user-profile, trending, popular or discover.
- `ThumbNav` works on any non-video page that has cards with `data-video-id`.

## Status
- v1.5.2 (the refactor) was tested by me and everything worked.
- The sticky player shortcut was added after that. v1.6.0 has a known bug in it: with sticky mode already on and the page scrolled down, pressing `I` again hides the small sticky player but the original player at the top of the page also disappears. I want to investigate more before fixing it; the feature ships flagged as incomplete, not finished.
- Done: shortcuts popup, thumbnail arrow-key navigation.
- There are no automated tests. `node --check pmvhaven-toolkit.user.js` passes (syntax only).

## Open TODOs
1. **Play all thumbnail previews** on search and profile pages, with a toggle.
2. **Song blacklist on video-page cards.** These lack song data and `data-video-id`, and the current code depends on both. A way to fetch a video's song needs to be found first; a lazy fetch is acceptable.
3. **Blacklist creator, model and tags from the 3-dot menu.** `PREF_KEYS` includes `blacklistedUploaders`, `blacklistedStars` and `blacklistedTags`, but their entry formats aren't documented. Ask me for a sample GET response (or a PUT body from the settings page) before writing to them.

## Release chores
- Done 27 Dec 2026: header placeholders replaced with `broxmox69`; releases are tag-based (`@updateURL`/`@downloadURL` point at `releases/latest/download/...`, published by `.github/workflows/release.yml` on a `v*` tag). CI (`.github/workflows/ci.yml`) runs `node --check` and `scripts/validate-metadata.mjs` on pushes and PRs.
- The GitHub repo already has an MIT LICENSE and README; the handoff zip did not include them.
- I am making GIFs of each feature for the GitHub README.

## Working with me
- Ask for real OuterHTML or network captures instead of guessing at selectors or API shapes.
- TODO list: I specify edits to it. Otherwise, only tick an item after completing it.
- You can't see the live site unless I give you captures, so say what I should test after each change.
- Suggested habit: bump `@version` and `VERSION` together on each release.

## Suggested first task
Read the toolkit file and the card reference, then summarise the architecture back and flag anything where the code and this document disagree. Don't change code yet.
