# Changelog

All notable changes to PMVHaven Toolkit. Releases are tag-based: only a
`vX.Y.Z` tag publishes a GitHub Release that userscript managers offer as an
update.

## Unreleased

### Known issues
- **Sticky player shortcut (`I`) is incomplete and has a bug.** With sticky
  mode already on and the page scrolled down, pressing `I` again hides the
  small sticky player as expected, but the original player at the top of the
  page also disappears. Investigation is planned before a fix; the feature is
  included but should not be treated as finished.

## 1.6.0 — pending first tag

Imported from local development (previously only v1.0.0 was on GitHub).
v1.5.2 was tested working on the live site; the sticky player shortcut added
since then carries the known bug above.

- Watch Later button, quick song blacklist, collapsible sidebar, timestamp
  click tweaks, sticky player shortcut, keyboard shortcuts popup and keyboard
  thumbnail navigation, with an in-page settings panel.
- Header placeholders replaced with `broxmox69`; update/download URLs point at
  the latest GitHub Release.
- CI added: syntax check plus userscript metadata validation on pushes and
  pull requests. Tag-triggered release workflow added.
