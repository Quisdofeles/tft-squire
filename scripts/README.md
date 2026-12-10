# scripts

Developer scripts. They run on the developer's machine, never inside the app.

- `harness/`: dev-only test harness (screenshots, QA, layout and splash checks).
- `icon/`: builds the app icon (`build/icon.ico` and friends) from the brand vectors.
- `meta/`: the clean-data step of `npm run package` (bundles the published meta data).
- `harvest/` (removed for now): downloaded TFT game data and images into `data/sets/` and
  `assets/`. See "Game data and images" in [CLAUDE.md](../CLAUDE.md) to bring it back.

Scripts are plain JavaScript modules (`.mjs`) run directly by Node.
`scripts/package.json` marks the folder as ES modules.
