# data/sets

Game data, one folder per TFT set, e.g. `data/sets/set-XX/`.

Planned contents of each set folder (types in
[src/renderer/src/types/game.ts](../../src/renderer/src/types/game.ts)):

| File             | Type          |
| ---------------- | ------------- |
| `champions.json` | `Champion[]`  |
| `traits.json`    | `Trait[]`     |
| `items.json`     | `Item[]`      |
| `augments.json`  | `Augment[]`   |

Ids used here are the ids comps reference. Icon/splash paths are relative to `assets/`.
Data is filled in by hand or by scripts in `scripts/`; nothing is read from the game at runtime.
