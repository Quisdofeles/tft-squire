# data/sets

Game data, one folder per TFT set (`set-19/`, ...), written by the harvest script
(removed for now; see "Game data and images" in [CLAUDE.md](../../CLAUDE.md)). Types are in
[src/renderer/src/types/game.ts](../../src/renderer/src/types/game.ts).

| File             | Type            | Edit by hand? |
| ---------------- | --------------- | ------------- |
| `champions.json` | `Champion[]`    | no (generated) |
| `traits.json`    | `Trait[]`       | no (generated) |
| `items.json`     | `Item[]`        | no (generated) |
| `augments.json`  | `Augment[]`     | no (generated) |
| `manifest.json`  | `SetManifest`   | no (generated) |
| `overrides.json` | see `scripts/harvest/overrides.ts` | **yes**: corrections the harvest merges in last |

The set folder name (e.g. `set-19`) is the `setId` comps use. Ids inside are Riot's ids
(e.g. `DA_Leona19`). Image paths are relative to `assets/`.
