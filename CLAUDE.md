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
| Fontsource fonts, lucide-react icons    | Archivo / Manrope / Geist Mono bundled locally (offline + CSP). Icons through `components/icons.tsx`.                                    |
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
  asset-protocol.ts         serves assets/ to the page as squire-asset:// URLs
  updater.ts                electron-updater setup
src/preload/index.ts        exposes window.squire (implements SquireApi)
src/renderer/index.html     page entry (has the Content-Security-Policy)
src/renderer/src/
  main.tsx, App.tsx         React entry + routes; App = background, top nav, page, toasts
  routes/<page>/            one folder per page (+ its own CSS): tier-list, builder,
                            comp-overview, live-game
    builder/planner/        Team builder pieces: state (doc + undo), comp (save format),
                            share (team codes), dnd (drag and drop), the cards (Pool,
                            TraitList, Board, DetailCards), Pickers, CompsDialog, tooltips
  components/               shared UI: TopNav, Background, Toast, Modal, Select, tooltip
                            (portal), tips (tooltip bodies), game (hexes, chips, tiles,
                            HexBoard), ConditionChip, icons (lucide wrappers)
  lib/                      helpers: assets (assetUrl), set-data (loaded set, shared),
                            comp-format (normalizeComp + labels), game/ (trait math, item
                            rules), use-comps, last-comp, time
  styles/tokens.css         ALL colors, type, spacing, radii, glass recipes, sizes
  styles/global.css         base, background sweep, app shell (imports the two below)
  styles/components.css     cards, buttons, chips, fields, modals, toasts, tooltips
  styles/game.css           hexes, trait badges/chips, augment tiles, hex board, tooltip bodies
  types/                    shared TS types: game.ts, comp.ts, api.ts (SquireApi + IPC channel names)
data/sets/<set-id>/         game data per TFT set (generated by the harvest + overrides.json)
data/comps/                 shipped comps, one JSON file per comp, matches the Comp type
docs/reference/redesign/    THE visual reference: style-sheet.png, team-builder.png, comp-overview.png
docs/reference/             older references (tft-team-planner-*.png: the in-game Team Planner)
docs/redesign-plan.md       the redesign plan, decisions and the Team builder feature checklist
scripts/harness/            dev-only test harness: screenshots.mjs, qa.mjs, fixtures/comps
assets/<set-id>/            harvested images per set
scripts/harvest/            dev-only harvest script (see "Harvest pipeline")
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
npm run harvest      download game data + images for the live set (see "Harvest pipeline")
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

## Harvest pipeline (game data + images)

`scripts/harvest/` downloads one TFT set's champions, traits, items, augments and images.
**Rerun it every patch and every new set**, then commit the results.

```
npm run harvest              # current live set
npm run harvest -- --set 17  # a specific set number (older sets come from CommunityDragon)
npm run harvest -- --pbe     # CommunityDragon's PBE data instead of live
npm run harvest -- --list    # show which sets each source has, then exit
npm run harvest -- --force   # re-download data files and images that already exist
```

- Output: `data/sets/set-XX/` (`champions.json`, `traits.json`, `items.json`, `augments.json`,
  `manifest.json`) and `assets/set-XX/` (`champions/icons` PNG, `champions/tiles` +
  `champions/splash` WebP, `champions/planner-portraits` + `champions/planner-cards` WebP (the
  in-game Team Planner's own art), `traits`, `items`, `augments` PNG). Files are named by id.
  Image paths in the JSON are relative to `assets/`. Never edit the generated JSON by hand.
- Downloads are cached in `.cache/harvest/` (gitignored). The run ends with a report of counts,
  gaps, failures and asset size (stop and check before committing if a set goes over ~150 MB).
- Sources, in order. Later sources only fill gaps, except overrides, which always win:
  1. **Riot Data Dragon** (ddragon.leagueoflegends.com, static files only, no API key) for the
     current live set: names, costs, icons, tile art, item/augment lists. Allowed; the Riot
     *API* is still not.
  2. **CommunityDragon `en_us.json`**: fills traits, breakpoints, stats and tiers for the same set
     once it has it, and item recipes by name from its newest set. Sole source for older sets.
  3. **CommunityDragon's Unreal Engine export** (explore.communitydragon.org/tft/): champion
     splash art and the in-game Team Planner's portraits and card art. TFT moved to Unreal, so new
     sets appear here before (or instead of) `en_us.json`, and its `latest` alias can lag the
     live game.
  4. **CommunityDragon client data** (`tftchampions-teamplanner.json`): each champion's number in
     the in-game Team Planner code (`teamPlannerCode`). New sets can be missing (Set 19 is).
  5. **`data/sets/set-XX/overrides.json`**: hand-maintained fixes and gap-fills (champion traits,
     roles, Team Planner codes, trait breakpoints + effect text + origin/class type, augment tiers,
     item kinds/recipes/rules). Documented at the top of `scripts/harvest/overrides.ts`; `_sources`
     and `_flags` inside it list where the research came from and what's uncertain. Not shipped in
     the installer.
- The app reads sets via `window.squire.sets` and shows images through the `squire-asset://`
  scheme (`src/main/asset-protocol.ts`, `assetUrl()` in `src/renderer/src/lib/assets.ts`).

## Comps: where they're saved

- **Shipped comps** live in `data/comps/` and ship with each release. In dev (`npm run dev`) the
  Team Builder's Save writes here, so the owner's comps get committed.
- **User comps**: in the installed app, Save writes to `%APPDATA%\TFT Squire\comps\`
  (`app.getPath('userData')`), never the install folder (updates replace it). Shipped comps are
  read-only there ("Save copy" makes a user copy). Uninstalling keeps user comps.
- Code: `src/main/ipc/comps.ts`. Never show file paths in the UI.
- **Format:** `Comp` in `types/comp.ts` (format 2). `normalizeComp()` in `lib/comp-format.ts`
  upgrades older files on read (main process), so pages only see current-format comps.
- **The Team builder is the comp's edit mode.** Everything the Comp overview and Tier list show
  is edited there; don't add overview-only fields without a way to edit them in the builder.
  The first Item priority row's champion is the comp's icon.
- **Team codes** (`src/renderer/src/routes/builder/planner/share.ts`): Copy puts the in-game
  Team Planner code on the clipboard (`02` + ten 3-hex-digit champion codes, `000` = empty, +
  the set suffix such as `TFTSet19`; champions only). Right-click Copy (or its small arrow) for
  the TFT Squire code (`TSQ1.…`, champion/item ids plus the set id), which keeps stars, items
  and positions. Paste reads the clipboard and accepts both; anything else flashes red.

## Design system

**Match `docs/reference/redesign/`** (style sheet, Team builder, Comp overview mockups).

- **Look:** dark glassmorphism over a slow animated "anodized" color sweep. Every section is a
  frosted glass card. White carries the UI (selected states and the main button are solid white
  with dark text). Color only comes from champion art and game meaning: unit cost, trait level,
  tier, and the gold carry highlight. No blocky/brutalist shapes, cut corners or dithering.
- **Tokens:** everything lives in `styles/tokens.css`: colors (`--c-*`), cost (`--cost-*`, or
  set `data-cost` and use `var(--cost)` / `var(--cost-fill)`), trait level fills (`data-level`
  -> `--level-fill`), tiers (`data-tier-letter` -> `--tier`), glass recipes (`--glass-*` cards,
  `--tip-*` tooltips/modals, `--chip-*`, `--field-*`, `--hex-*`), radii, spacing, sizes, motion.
- **Fonts (three roles):** Archivo at 125% width, weight 800 (`--font-display`): page titles,
  nav wordmark, card titles, comp name, tier letters. Manrope (`--font-body`): everything you
  read. Geist Mono (`--font-mono`, class `.mono`): every number. Sentence case, no all-caps.
- **Trait icons** are white; on a colored fill invert them (`filter: invert(1)`).
- **Background:** `components/Background.tsx` + `.sweep` in global.css. Only transforms animate;
  paused while the window is hidden, off under prefers-reduced-motion.
- **Layers:** tooltips, modals, toasts and the drag ghost render in portals on `<body>` (a
  `backdrop-filter` card would otherwise trap fixed-position children).
- **Responsive:** the root font size scales with the window (`html` in tokens.css: the smaller
  of width/88 and height/54) and every size is in rem, so the UI is the same layout at any size
  from 1280×720 to 4K, just bigger; content sits in a centered `--container` (86rem). Pages
  scroll vertically; inner lists scroll inside their cards. Never a horizontal scrollbar; long
  names truncate with an ellipsis and show in full in a tooltip.
- **Check it:** `scripts/harness/screenshots.mjs` screenshots every page at 1280×720,
  1600×900, 1920×1080, 2560×1440 and 3440×1440 and flags horizontal overflow;
  `scripts/harness/qa.mjs` runs the Team builder checklist with real mouse/keyboard input.
  See the comments at the top of each for how to run them.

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
