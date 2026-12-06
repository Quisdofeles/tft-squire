# data/comps

**Meta comps**: the dev's comps, one JSON file per comp. Every user sees them (read-only). Each
file matches the `Comp` type in [src/renderer/src/types/comp.ts](../../src/renderer/src/types/comp.ts).

- Made and edited in the Team builder in **dev mode** (`npm run dev`, "+ New comp" > Meta comp);
  commit them.
- Users get them only through `npm run publish-meta` (and in the meta data bundled with each
  installer). Pushing to main changes nothing for users. See "Meta data and user data" in
  CLAUDE.md.
- Only real meta comps belong here: publish-meta refuses test or scratch comps (test ids, default
  or "(copy)" names, empty boards) and the installer build leaves them out. Delete experiments
  before committing.
- File name = comp id, e.g. `my-comp.json` has `"id": "my-comp"`.
- `setId` points at a folder in `data/sets/`. Champion, item and augment ids must exist in
  that set's data.
- Users' own comps never come here: they're user data, saved on their PC in
  `%APPDATA%\TFT Squire\comps\`, and never used for training or comp suggestions.
