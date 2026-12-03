# scripts

Developer scripts. They run on the developer's machine, never inside the app.

- `harvest/`: downloads TFT game data and images into `data/sets/` and `assets/`.
  Run with `npm run harvest`. See "Harvest pipeline" in [CLAUDE.md](../CLAUDE.md).

Scripts are TypeScript run directly by Node (24+ strips the types itself; no build step).
`scripts/package.json` marks the folder as ES modules; `tsconfig.scripts.json` type-checks it
as part of `npm run typecheck`.
