# Pmvhaven Toolkit

[![CI](https://github.com/broxmox69/pmvhaven-toolkit/actions/workflows/ci.yml/badge.svg)](https://github.com/broxmox69/pmvhaven-toolkit/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/broxmox69/pmvhaven-toolkit)](https://github.com/broxmox69/pmvhaven-toolkit/releases/latest)

Pmvhaven Toolkit is a userscript that adds/modifies QoL features to Pmvhaven.com.

This is a vibe-coded project using Claude. (I don't know a lick of JS).

## Features
- **Watch Later button**: Replaces the favourite button on thumbnails with a Watch Later toggle.
- **Quick song blacklist**: Adds a 3-dot button to thumbnails to blacklist the video's song.
- **Collapsible sidebar**: Adds a button that shrinks the left menu to icons (wide windows only).
- **Timestamp click tweaks**: Clicking a comment timestamp no longer scrolls the page up while the sticky player is on.
- **Sticky player shortcut**: Press `i` on a video page to toggle the sticky player. ⚠️ **Known bug, feature incomplete:** with sticky mode already on and the page scrolled down, pressing `i` again hides the small sticky player but the original player at the top of the page also disappears. Under investigation.
- **Keyboard shortcuts popup**: Press `h` to show PMVHaven's keyboard shortcuts.
- **Thumbnail keyboard navigation**: Hover and navigate between thumbnails using the arrow keys.

Every feature can be toggled in the settings panel (gear button, bottom right), without reloading the page.

## Installation

1. Install a userscript extension. Two popular ones on Firefox are [Tampermonkey](https://www.tampermonkey.net/) and [Violentmonkey](https://violentmonkey.github.io/).
2. Open the [latest release script](https://github.com/broxmox69/pmvhaven-toolkit/releases/latest/download/pmvhaven-toolkit.user.js) and confirm the install in your userscript extension.
3. Open a new pmvhaven tab, ;)

Updates are tag-based: your userscript extension checks the latest GitHub Release, so only tagged releases are offered as updates. Merging to `main` does not ship anything by itself.

## Development

- `pmvhaven-toolkit.user.js` is the whole product: plain JavaScript, no dependencies, no build step. See `AGENTS.md` for the architecture and rules, and `reference/pmvhaven-thumbnail-cards.md` for the site's card HTML, selectors and API endpoints.
- Backlog: `pmvhaven-toolkit-todo.md`.
- CI runs on every push and pull request: `node --check` plus `scripts/validate-metadata.mjs`, which verifies the userscript metadata block, that `@version` matches the in-code `VERSION`, and that no placeholders remain.
- To release: bump `@version` and `VERSION` together in a PR, merge, then tag `vX.Y.Z`. The release workflow validates the tag matches the script version and publishes a GitHub Release with the `.user.js` attached.
- There are no automated tests yet; changes are tested manually in Firefox + Violentmonkey against the live site. Disable the legacy scripts in `reference/legacy/` when testing, or features will be duplicated.

## Contributing
Pull requests welcome, but submit an issue first.
For bug reports, feature requests (you want me to implement), and any other questions - submit an issue.

## Errata
Not affiliated with the developer of PMVHaven, just a personal project I wanted to share.

## License
[MIT](LICENSE)
