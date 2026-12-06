# data/comps

**Pre-publish meta comps.** Meta comps are made in the app in dev mode (Ctrl+Shift+D) and published
from the Dev mode page to the repo's `meta` branch, which is the one source of truth for meta data
(see "Meta data and user data" in CLAUDE.md).

This folder (with `data/tier-lists/`, `best-in-slot.json` and `item-champions.json`) is only the
starting point from before the first publish: `npm run dev` and the installer build fall back to
it while nothing is published. After the first publish it's removed from main. Don't add comps
here: make them in the app.

Users' own comps never come here: they're user data, saved on their PC in
`%APPDATA%\TFT Squire\comps\`, and never used for training or comp suggestions.
