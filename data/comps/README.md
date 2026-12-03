# data/comps

One JSON file per team comp. Each file must match the `Comp` type in
[src/renderer/src/types/comp.ts](../../src/renderer/src/types/comp.ts).

- File name = comp id, e.g. `example-comp.json` has `"id": "example-comp"`.
- `setId` points at a folder in `data/sets/`.
- Champion, item and augment ids must exist in that set's data.

The main process reads every `*.json` here at runtime (`comps:list` IPC call).
`example-comp.json` is a placeholder and can be deleted once real comps exist.
