# TFT Squire — read this first

## What it is

TFT Squire is a personal Teamfight Tactics companion app for Windows. It has two sections:

- **Comps**: a tier list of team comps, a team builder, and a comp overview page (units, augments,
  items, conditions, stats).
- **Live Feed** (later): a second-screen tracker that reads the game through screenshots and
  recommends comps. A Python engine (`engine/`) will talk to the Electron app over a local connection.

It ships free as a Windows installer (.exe), updated through GitHub Releases. It is never sold.

## Stack and why

| Piece                                   | Why                                                                                                                                    |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Electron + React + TypeScript           | Desktop app with a web UI; TS gives one shared data model across processes.                                                             |
| electron-vite                           | Builds the three Electron bundles (main, preload, renderer) with Vite, with hot reload in dev. Config: `electron.vite.config.ts`.       |
| electron-builder                        | Packages a Windows NSIS installer with desktop shortcut. Config: `electron-builder.yml`.                                                |
| electron-updater                        | Auto-updates from GitHub Releases (`publish` in `electron-builder.yml`, code in `src/main/updater.ts`). Only runs in the installed app. See "Releases and auto-updates". |
| Plain CSS + CSS variables               | No Tailwind / UI library. All design tokens in `src/renderer/src/styles/tokens.css`.                                                    |
| React Router (`HashRouter`)             | Hash URLs (`#/comps`) work when the page is loaded from a local file. In v7+ everything is in the `react-router` package.               |
| Local JSON in `data/`                   | Game data and comps are files in the repo, read by the main process.                                                                    |

### Electron in one paragraph

Electron runs two kinds of processes. The **main process** (`src/main/`) is Node.js: it opens
windows and can touch the file system. Each window runs a **renderer** (`src/renderer/`), which is
just a web page (our React app) and is locked down: no Node, no file access. The **preload script**
(`src/preload/`) runs just before the page loads and uses `contextBridge` to hand the page a small,
explicit API (`window.squire`). Calls go renderer → preload → **IPC** (inter-process messages) →
a handler in `src/main/ipc/` → back. That is the only way the UI gets data.

## Folder structure

```
CLAUDE.md, README.md
electron.vite.config.ts     build config for main / preload / renderer
electron-builder.yml        installer + GitHub Releases publish config
tsconfig.node.json          types for main + preload (Node side)
tsconfig.web.json           types for renderer (browser side)
docs/                       project-overview.md (the plan)
src/main/                   Electron main process
  index.ts                  creates the window, registers IPC, starts updater
  paths.ts                  where data/ and assets/ are on disk (dev vs installed)
  log.ts                    file logger -> %APPDATA%\TFT Squire\logs\main.log
  ipc/                      IPC handlers, one file per area; ipc/index.ts registers them all
  updater.ts                electron-updater setup
src/preload/index.ts        exposes window.squire (implements SquireApi)
src/renderer/index.html     page entry (has the Content-Security-Policy)
src/renderer/src/
  main.tsx, App.tsx         React entry + routes
  routes/<page>/            one folder per page: comps, builder, comp-overview, live-feed
  components/               shared UI pieces
  styles/tokens.css         ALL colors, type, spacing, radius
  styles/global.css         base styles + shell layout (uses tokens only)
  types/                    shared TS types: game.ts, comp.ts, api.ts (SquireApi + IPC channel names)
data/sets/<set-id>/         game data per TFT set (champions, traits, items, augments JSON)
data/comps/                 one JSON file per comp, matches the Comp type
assets/<set-id>/            harvested images per set
scripts/                    dev-only data/asset harvesting scripts
engine/                     future Python screen-reading engine
build/                      electron-builder resources (icon.png)
out/                        (generated) compiled app, gitignored
dist/                       (generated) installer output, gitignored
```

Types live in `src/renderer/src/types/` but main and preload import them too (type-only, plus the
`IpcChannels` constant), so all three processes share one data model.

## Commands

```
npm install          install dependencies (Electron's binary downloads on first run)
npm run dev          run the app with hot reload
npm run typecheck    type-check node + web sides
npm run build        typecheck + compile to out/
npm run package      build + make the installer -> dist/tft-squire-setup-<version>.exe
npm run release      build + publish installer to GitHub Releases (needs GH_TOKEN env var)
```

## Releases and auto-updates

Releases go to GitHub Releases on the public repo `Quisdofeles/tft-squire`
(`publish` in `electron-builder.yml`, `releaseType: release` so they go live immediately, not as drafts).

To ship a release (the owner does this, see Workflow):

1. Bump `version` in `package.json` (e.g. `0.1.0` -> `0.1.1`). The version must be higher than the
   last release or installed copies won't see it.
2. Commit (and push).
3. With a GitHub token in the `GH_TOKEN` environment variable, run `npm run release`. It builds the
   installer and uploads `tft-squire-setup-<version>.exe`, its `.blockmap` and `latest.yml` to a
   new release tagged `v<version>`. The token is never written to any file.

After that, installed copies update themselves: on startup the app reads `latest.yml` from the
latest release, downloads the new installer in the background, and shows a small notice in the
sidebar ("Update vX will install on restart" + "Restart now"). The update installs silently when
the app closes, or immediately on "Restart now". No checks in dev. Errors (offline, no releases)
are only logged to `%APPDATA%\TFT Squire\logs\main.log`, never shown as popups.

## Adding a new window.squire capability

1. Add the method to `SquireApi` and a channel name to `IpcChannels` in `src/renderer/src/types/api.ts`.
2. Add an `ipcMain.handle` in a file under `src/main/ipc/` and register it in `src/main/ipc/index.ts`.
3. Wire it in `src/preload/index.ts` with `ipcRenderer.invoke`.

## Rules

- **No Overwolf, no Riot API, no reading or touching game memory or game files at runtime.** The
  Live Feed only ever uses screenshots.
- **The renderer never uses Node directly.** Everything goes through `window.squire` (preload).
  Keep `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- **All colors, spacing and type come from `tokens.css`.** No hard-coded colors or sizes in
  components or other CSS; add a token instead.
- **Game data lives in `data/`, assets in `assets/`, both organized by set.**
- **Keep changes scoped to what the prompt asks.** Ask before adding new dependencies.
- **After each task, explain what changed in plain language.** The owner knows front-end well but
  is new to Electron internals and to Python/ML, so explain those parts clearly.

## Workflow

Prompts are planned in a separate chat and brought here. Each prompt is one focused task.

- When a task works, commit with a clear message.
- **Before every push, ask the owner first** with a simple yes / no / other question (e.g.
  "Push commit `abc123` 'Message' to origin/main?"). Only push on a yes, every time; an earlier
  yes does not cover later pushes.
- **Never run `npm run release` unless the owner asks for a release in the prompt.**
