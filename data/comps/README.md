# data/comps

**Shipped comps**: one JSON file per team comp, bundled with each release. Each file matches the
`Comp` type in [src/renderer/src/types/comp.ts](../../src/renderer/src/types/comp.ts).

- Normally written by the Team Builder's **Save** while running `npm run dev`; commit them.
- File name = comp id, e.g. `example-comp.json` has `"id": "example-comp"`.
- `setId` points at a folder in `data/sets/`. Champion, item and augment ids must exist in
  that set's data; the Team Builder skips (and reports) ids that no longer exist.
- In the installed app these are read-only; comps saved there go to
  `%APPDATA%\TFT Squire\comps\` instead (see "Comps: where they're saved" in CLAUDE.md).

`example-comp.json` is a placeholder and can be deleted once real comps exist.
