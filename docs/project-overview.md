# TFT Squire — project overview

## Goal

A personal Teamfight Tactics companion for Windows, shared for free as an installer and updated
through GitHub Releases. Never sold. Never uses Overwolf or the Riot API.

## Sections

### Comps

- **Tier List**: team comps grouped by tier (S / A / B / C / X).
- **Team Builder**: put together a final board and save it as a comp.
- **Comp Overview**: one comp in detail: units (carries and core units), recommended augments,
  priority items per carry, conditions that make it a good pick (augment, opener, artifact,
  emblem), stats (play rate, average placement, top 4 rate, with source and date), personal
  results, notes.

### Live Feed (later)

A second-screen tracker that reads the game from screenshots and recommends comps.

- A Python engine (`engine/`) captures and reads the screen (board, shop, augments).
- It talks to the Electron app over a local connection; the main process forwards results to the UI.
- Screenshots only: no game memory, no game files, no Riot API, no Overwolf.

## Data

- Game data per set in `data/sets/<set-id>/` (champions, traits, items, augments).
- Comps as one JSON file each in `data/comps/`.
- Images per set in `assets/<set-id>/`.
- Harvesting scripts in `scripts/`, run by the developer, not by the app.
- Shapes are defined once in `src/renderer/src/types/` and shared by every part of the app.

## Distribution

- electron-builder makes a Windows NSIS installer with a desktop shortcut.
- electron-updater checks GitHub Releases (`Quisdofeles/tft-squire`) on launch and installs
  updates on quit.

## Status

- [x] Project setup: Electron + React + TS shell, sidebar, placeholder pages, data path, installer.
- [ ] Set data model filled for the current set
- [ ] Tier List
- [ ] Comp Overview
- [ ] Team Builder
- [ ] Live Feed + Python engine
