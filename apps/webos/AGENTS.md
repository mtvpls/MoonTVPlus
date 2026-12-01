# MoonTVPlus webOS implementation notes

- Keep the selected visual target at `design/selected-home.png` and the design decisions at `design/DESIGN.md`.
- `design/` is local-only and excluded by the repository's `.git/info/exclude`; do not force-add it.
- Keep the app self-contained under `apps/webos/`. The client may call a user-configured MoonTVPlus server through `src/lib/api.js`.
- Keep webOS-specific behavior in `src/lib/platform.js`; do not scatter key codes through feature components.
- Use actual image assets for visible artwork. Do not replace them with CSS drawings or placeholder blocks.
