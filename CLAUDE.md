# TFT Squire — read this first

## What it is

TFT Squire is a personal Teamfight Tactics companion app for Windows. It has two sections:

- **Comps**: Team compositions (a tier list of comps, items and augments, plus best in slot), a
  team builder, and a comp overview page (units, augments, items, conditions, stats, stages).
- **Live Feed**: a second-screen tracker that reads the game through screenshots of its window
  and (later) recommends comps. The Python engine (`engine/`) runs as a child process of the
  app; built so far: in-game detection, the game mode (ranked / Double Up / Tocker's), gold, level,
  XP, health, round, timer and phase, items, augments, units and the shop, every player's name,
  health and level, my steady board and bench, and the champions each opponent fought me with
  (from the game's combat recap; see "Live game").

It ships free as a Windows installer (.exe), updated through GitHub Releases. It is never sold.

The app has two modes (user mode for everyone, always at launch; dev mode, unlocked with the
owner's password via Ctrl+Shift+D, for editing and publishing meta data) and two kinds of data
(meta data made by the dev, user data made by each user).
Read "Dev mode and user mode" and "Meta data and user data" before touching comps, tier lists,
Best in slot or anything saved.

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
| Python engine (`engine/`)               | Live game screen reading: numpy + OpenCV template matching, Pillow (gold digits from the game font), onnxruntime (the champion model and the text model for names), pytest; PyInstaller packs it into the installer. See "Live game" and engine/README.md. |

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
  index.ts                  creates the window, registers IPC, starts updater and the meta fetch
  dev-access.ts             dev mode unlock: setup (verified GitHub token), password, Lock,
                            encrypted setup file (see "Dev mode and user mode")
  github.ts                 GitHub API calls: verify the token, publish to the meta branch
  meta.ts                   meta data: the published copy (fetched / cached / bundled), the
                            dev's draft, Publish / Discard
  meta-check.ts             meta folder reader, publish checks, the plain-words change list
                            (shared with scripts/meta/build-meta.mjs)
  window.ts                 frameless window: title bar controls, remembered size/position,
                            the close handshake with the page (unsaved Team builder work)
  paths.ts                  where data/ and assets/ are on disk (dev vs installed)
  log.ts                    file logger -> %APPDATA%\TFT Squire\logs\main.log
  ipc/                      IPC handlers, one file per area; ipc/index.ts registers them all
                            (comps, ordering = the user's own order in tiers, sets, tier-lists,
                            dev = unlock + draft edits + publish, app, updates)
  asset-protocol.ts         serves assets/ to the page as squire-asset:// URLs
  updater.ts                electron-updater setup
src/preload/index.ts        exposes window.squire (implements SquireApi)
src/renderer/index.html     page entry (has the Content-Security-Policy)
src/renderer/src/
  main.tsx, App.tsx         React entry + routes; App = title bar, splash background, sidebar,
                            page, toasts, dialogs, draft restore on launch, close handling
  routes/<page>/            one folder per page (+ its own CSS): tier-list (shown as "Team
                            compositions"), builder, comp-overview, live-game, help, settings,
                            dev (Dev mode page: the draft's changes, Publish, Discard, Lock;
                            only while unlocked); help is title-only for now; settings has
                            Live capture; live-game: the match view (GameView.tsx: boards,
                            numbers, augments, items, traits, shop, players), dev mode adds
                            the raw reads
    capture/                the hidden Live game capture window's page (capture.html)
    tier-list/              tabs: CompsTab (tiled + row views, comp drag and drop), RankedTab
                            (items + augments), BisTab (champion grid + detail + dev build
                            editor), ItemChampionsModal (item popup); TierRows; comp-moves
                            (what a move changes, who may move what)
    builder/planner/        Team builder pieces: state (doc + undo), comp (save format),
                            share (team codes), dnd (drag and drop), the cards (Pool,
                            TraitList, Board, DetailCards: Item priority, Exodia, Comp stats,
                            MetaCards: Guide + Conditions, Pickers: their champion / item /
                            augment pickers), CompsDialog, tooltips
  components/               shared UI: Sidebar, PageHeader, TitleBar, Background (splash), Toast,
                            Modal, Dialog (branded confirm / alert / prompt / choose), Select,
                            Slider, ContextMenu, tooltip (portal), tips (tooltip bodies), game
                            (hexes, chips, tiles, status badges, HexBoard, board star rule), CompGuide
                            (a meta comp's Guide + Conditions, builder and overview), edit-chips (editable chip lists: click / × removes, drag reorders), icons, SegPill (sliding pill of segmented controls), Floating
                            (anchored dropdowns / popovers on <body>)
  lib/                      helpers: assets (assetUrl), backgrounds (THEME_SPLASH + framing),
                            set-data (loaded set, shared), comp-format (normalizeComp, labels,
                            carryUnit, MAX_FLEX / MAX_ITEM_PRIORITY / MAX_EXODIA), game/ (trait math, item rules),
                            use-comps, last-comp, leave-guard, draft, time, mode (isDev),
                            ordering (merging the user's order with the meta order)
  styles/tokens.css         ALL colors, type, spacing, radii, glass recipes, sizes
  styles/global.css         base, background sweep, app shell (imports the two below)
  styles/components.css     cards, buttons, chips, fields, modals, toasts, tooltips
  styles/game.css           hexes, trait badges/chips, augment tiles, hex board, tooltip bodies
  types/                    shared TS types: game.ts, comp.ts, tier-list.ts (+ UserOrdering),
                            meta.ts (MetaBundle, META_FORMAT), api.ts (SquireApi + IPC channel
                            names), build-flags.d.ts (__SQUIRE_DEV__: test harness hooks only)
src/renderer/public/        favicon.svg (the helmet)
data/sets/<set-id>/         game data per TFT set (generated by the harvest + overrides.json;
                            item-tags.json is hand-maintained; best-in-slot.json and
                            item-champions.json: pre-publish meta data, see below)
data/comps/                 pre-publish META comps (the starting point until the first publish;
data/tier-lists/            removed from main after it: the meta branch is the source of truth)
scripts/meta/               build-meta (clean-data step of package: bundles the published copy)
scripts/icon/               build-icon (the app icon: --preview <folder>, then --write)
scripts/release/            release.mjs (npm run release: build, draft Release, upload, verify, publish)
docs/reference/round-4/     Round 4 screenshots (1-2 builder, 3 dropdown shading bug, 4 Best in
                            slot scrolling, 5 Comp overview)
docs/reference/round-2/     Layout round 2 notes: screenshots of the app before it (1-5) and the
                            TFT Academy references (6 row view, 8 item priority)
docs/reference/redesign/    THE visual reference (medieval redesign): 1-tier-list.png,
                            2-team-builder.png, 3-comp-overview.png, 4-style-sheet.png (1920×1080),
                            mockups/ (their HTML source, read for exact sizes), tokens.css;
                            previous/ = the earlier glass design; issues/ = screenshots of
                            reported problems; splash-check/ = every champion's background
docs/reference/             older references (tft-team-planner-*.png: the in-game Team Planner)
docs/redesign-plan.md       the redesign plan, decisions and the Team builder feature checklist
scripts/harness/            dev-only test harness (hidden windows only): screenshots.mjs, qa.mjs
                            (dev mode), qa-user.mjs (user mode), qa-dev-access.mjs (unlock +
                            publish against a fake GitHub), splash-check.mjs,
                            overflow.mjs (finds text past its box), fixtures/comps (incl.
                            stress-test.json: long names, unbroken text, every list full;
                            user-full-test.json: a user comp with flex units, Item
                            priority and Exodia),
                            fixtures/meta (a meta comp with a filled Guide + Conditions)
assets/<set-id>/            harvested images per set; logo/ = the set's logo (hand-placed,
                            shown on Team compositions; sets.ts adds it as manifest.logoPath)
assets/brand/               logo files: Sidebar_Lockup.svg (sidebar), Icon.svg (the full mark: helmet,
                            brush ring, blossoms; also the collapsed sidebar), App_Icon.svg
                            + app-icon.ico (the app icon on its card tile; window icon), helmets
assets/backgrounds/         the set-wide splash (concert-stage.jpg, stored mirrored: Tier list / Live game /
                            Help / Settings)
engine/                     the Live game screen reader (Python; its own README.md): readers,
                            tests + fixtures (the owner's own screenshots), cache/ (downloaded
                            Riot assets, gitignored), .venv / build / dist (gitignored)
src/main/live/              Live game in the main process: index.ts (detection loop, capture
                            decisions, state), engine.ts (the engine child process), capture.ts
                            (the hidden capture window), recording.ts (dev mode's Record matches)
scripts/engine/             build-engine.mjs (npm run package: fetch assets, engine tests, PyInstaller,
                            check-clean.mjs: runs without Python)
scripts/data/               emblems.mjs (every trait's emblem vs the game files), consumables.mjs
                            (every consumable vs Data Dragon + CommunityDragon); run both after a harvest
build/                      electron-builder resources (icon.ico + icon.png: the app icon, made by
                            scripts/icon/build-icon.mjs: the full Icon.svg mark on an opaque tile
                            that looks like a card (--app-icon-fill, a solid --app-icon-border edge,
                            --r-card corners; tokens.css), each size rendered on its own so the
                            border stays 1px; .ico sizes 16-256: PNG at 256, 32-bit bitmaps below, which is
                            what Windows' taskbar handles best)
out/                        (generated) compiled app, gitignored
dist/                       (generated) installer output, gitignored
```

Types live in `src/renderer/src/types/` but main and preload import them too (type-only, plus the
`IpcChannels` constant), so all three processes share one data model.

## Commands

```
npm install          install dependencies (Electron's binary downloads on first run)
npm run dev          run the app with hot reload
npm run typecheck    type-check node + web sides (always a full check: an incremental cache
                     once hid real errors, so the script turns it off)
npm run build        typecheck + compile to out/
npm run package      release build + a fresh copy of the published meta data + the engine
                     (PyInstaller) + installer -> dist/tft-squire-setup-<version>.exe
engine.venvScriptspython.exe -m pytest -q engine	ests
                     the engine's tests (setup: engine/README.md)
npm run release      build + publish installer to GitHub Releases (needs GH_TOKEN env var;
                     scripts/release/release.mjs)
(meta data is published from the app: Ctrl+Shift+D, Dev mode page > Publish)
```

## Releases and auto-updates

Releases go to GitHub Releases on the public repo `Quisdofeles/tft-squire`
(`publish` in `electron-builder.yml` names the repo; the uploading is done by
`scripts/release/release.mjs`, not electron-builder: its parallel uploads raced on v0.1.1 and
latest.yml never arrived).

To ship a release (the owner does this, see Workflow):

1. Bump `version` in `package.json` (e.g. `0.1.0` -> `0.1.1`). The version must be higher than the
   last release or installed copies won't see it.
2. Commit (and push).
3. With a GitHub token in the `GH_TOKEN` environment variable, run `npm run release`. It checks
   (no uncommitted changes, HEAD pushed, token can push, no Release for this version yet), builds
   the installer (`--publish never`), creates the Release as a **draft** (invisible to installed
   apps), uploads `tft-squire-setup-<version>.exe`, its `.blockmap` and `latest.yml` one at a
   time, checks all three are on it complete, then publishes it as the latest Release tagged
   `v<version>` and downloads latest.yml back to compare. Any failure stops loudly with a non-zero
   exit (before publishing it leaves only a draft: delete it on GitHub and rerun). The token is
   only sent to GitHub's API, never printed or written to any file.

After that, installed copies update themselves: on startup the app reads `latest.yml` from the
latest release, downloads the new installer in the background, and shows a small notice in the
sidebar ("Update vX will install on restart" + "Restart now"). The update installs silently when
the app closes, or immediately on "Restart now". No checks in dev. Errors (offline, no releases)
are only logged to `%APPDATA%\TFT Squire\logs\main.log`, never shown as popups.

## Game data and images (harvest removed for now)

`data/sets/set-XX/` (champions, traits, items, augments, manifest) and `assets/set-XX/` (champion
icons, Team Planner portraits + cards, full background splashes, trait / item / augment icons)
were generated by a harvest script (`npm run harvest`), removed until the next set. **Never edit
the generated JSON by hand.** `overrides.json` (hand-made fixes the harvest merged in last; not
shipped) stays for when it's back. Set 19's full splashes (`champions/splash-full/`) are
hand-enhanced 2× art (~2012 wide), not the harvest's: a re-harvest with `--force` would replace
them. Their face positions (`splashFocus`, the middle of the face in % of the image) were set by
hand for all 94 (2026-12-06), in both `champions.json` and `overrides.json` (so a re-harvest
keeps them); Jhin and Katarina corrected 2026-12-10 (their face points were off).
The patch shown everywhere is `manifest.json`'s `patch` (19.1c, set by hand 2026-12-10; a
re-harvest would reset it). Sona's (`DA_Sona19`, 2026-12-09) is cropped to 1480 wide (the right side of the
art trimmed) so her face, at x 84%, can reach the open space; her icon, Team Planner portrait and
card are crops of the same Set 19 art. Backgrounds put the face in the middle of the open space at `--splash-face-y` (39%)
down; faces near the top of their art land a little higher (the image can't move further down
without zooming in).

**To bring the harvest back** (next set): `git checkout 390c586 -- scripts/harvest tsconfig.scripts.json`,
then in `package.json` re-add `"harvest": "node scripts/harvest/index.ts"` and
` && tsc -p tsconfig.scripts.json` at the end of `typecheck`. Its full documentation (commands,
sources, overrides format) is the "Harvest pipeline" section of CLAUDE.md in that commit.

**Emblems: run `node scripts/data/emblems.mjs` after every harvest** (`--write` adds what's
missing). The harvest's item list comes from Data Dragon, which can leave emblems out: Set 19 has
no Hyperpop Emblem there (and Prodigy's only as the placeholder id `TFT_Emblem_CHANGEME`, kept:
the app and meta data use it). The script compares every trait with the emblem icons in the game
files (CommunityDragon's Unreal export, `set_<n>/content/traits/_traiticons/iconitem/`) and adds
any emblem item that's missing (item entry + icon, `DA_<Name>19_Emblem`, e.g.
`DA_Hyperpop19_Emblem`, added 2026-12-12). Set 19's traits with no emblem in the game: Collab,
EDM, Encore, Gu Feng, R&B, Trickshot (plus unique traits and Seraphine's forms).

**Consumables: run `node scripts/data/consumables.mjs` after every harvest** (`--write` adds
what's missing; exit 1 when something is missing or a texture is unaccounted for). The harvest
skipped consumables (kind `consumable` in items.json since 2026-12-12: never equipped, so never in
the Team builder's item lists, the Best in slot editor or the item popup; the Items tab has a
Consumables category). Ids and in-game names come from Data Dragon's tft-item.json (the version in
manifest.json), icons from CommunityDragon's Unreal export where it has them (`ICONS` in the
script), else Data Dragon; never from a local TFT install. CommunityDragon's Set 19 string file
has the names too, but nothing links a string to an item. Set 19: 20 from Data Dragon (Champion,
Lesser and Tiny Champion Duplicator, Item Remover, Golden Item Remover, Reforger, Salvager, Lucky
Item Chest, Radiant Lucky Item Chest, Masterwork Upgrade, Ionic Spark's five charms and four Large
snacks, and Bard's Horn of the Traveler: his passive's item, `DA_Bard19_UniqueItem`, filed as a
consumable since only Bard holds it, so it stays out of the item pickers) + 3 only CommunityDragon has (`EXTRAS`: Lesser Encore, Greater Encore, Sona Consumable,
names from the file names, `"unconfirmed": true`). Look-alikes: each small charm has its large
snack's picture, and Fearless Charm's is Lucky Charm's (byte-identical in Data Dragon): the live
reader reports those as "A or B", uncertain. There is no Gwen's Scissors in Set 19 (Salvager has
the scissors icon).

The app reads sets via `window.squire.sets` and shows images through the `squire-asset://`
scheme (`src/main/asset-protocol.ts`, `assetUrl()` in `src/renderer/src/lib/assets.ts`).

## Dev mode and user mode

- **User mode** is the default, always: every launch (the installed app and `npm run dev` alike)
  starts in it. It's the only mode users ever get, and the mode the owner uses day to day, so
  meta data can't be changed by accident.
- **Dev mode** is in every build, hidden and locked. **Ctrl+Shift+D** anywhere opens a small
  password prompt (`components/DevAccess.tsx`); there's no button or menu item for it. It stays
  unlocked until **Lock** (Dev mode page) or the app closes (the flag lives only in memory in the
  main process, `src/main/dev-access.ts`). Unlocking or locking remounts the page (App keys the
  page by the mode, `lib/mode.ts`: `isDev()` / `useMode()`), and the set data reloads.
- **Dev setup** (first time on a PC, and "Forgot password?"): pick a password (8+ characters) and
  paste a GitHub token. The main process checks the token can push to `Quisdofeles/tft-squire`
  (reads the repo, then creates one loose git blob nothing points to: `src/main/github.ts`
  `verifyToken`); otherwise setup fails and dev mode stays unavailable. That's what stops a user
  who finds the shortcut. The password (salted scrypt hash) and the token are stored together in
  `%APPDATA%\TFT Squire\dev\setup.bin`, encrypted with Electron's `safeStorage` (Windows DPAPI:
  only this Windows user can read it). **The token and password are never in the repo, the
  build, the logs or any message**; the page sends them to the main process and never gets them
  back. 5 wrong passwords in a row make the next tries wait (30 s, 60 s, …). "Replace token" on
  the Dev mode page swaps the token (checked the same way).
- **The main process is the gatekeeper:** every meta write (`ipc/comps.ts`, `ipc/dev.ts`) is
  refused unless dev mode is unlocked, whatever the page asks. `window.squire.dev` exists in
  every build; locked, it refuses.
- `__SQUIRE_DEV__` (false in the release build) now only gates the **test harness** hooks
  (`SQUIRE_HARNESS`, `SQUIRE_USERDATA`, `SQUIRE_META_URL`, `SQUIRE_META_BUNDLE`,
  `SQUIRE_GITHUB_API`, the harness unlock), so the installed app has none of them.
- **What users can do:** Team builder: the champion / item menu, the board (Slots, Board and
  Flex views), Traits, Item priority, Exodia, as normal, on their own comps only (My comps lists only those;
  meta comps can't be opened there; no Comp stats, Guide or Conditions card, nor any later
  comp-info card). Comp overview: meta comps show every card (Guide and Conditions read only)
  plus "Copy to my comps" (an editable user copy without the Guide or Conditions; the meta
  comp never changes; the copy keeps flex units, Item priority and Exodia); user comps show the
  hero card, Characters, Flex units, Item priority, Exodia and Positioning (Flex units, Item
  priority and Exodia show even when empty; Positioning takes the full width; every comp-info card is meta-only). Team compositions: meta comps open the overview and reorder
  only inside their tier; the user's own comps join with "Show on tier list" in My comps, carry
  a person badge (paper hex, top-right; "Your comp" in the legend) and move to any tier. Items /
  Augments: the dev's tiers, reorder inside a tier only, no Edit tiers; clicking an item opens
  its popup (champions it's good on, view only); augments have no popup. Augments has a search
  box (by name) and two filters, Rarity (Show All / Silver / Gold / Prismatic, from the game data; augments with no
  rarity show only under Show All) and Category (Show All / Combat / Econ / Item, meta data); they
  combine (with the search too), and an augment in several categories shows under each. All Set 19
  augments have a rarity (the last 7 set by hand 2026-12-12, in augments.json and overrides.json). Best in slot: view only.
  "Reset to default order" (Comps, Items, Augments) drops their own order. Live game, Help and
  Settings: the same in both modes.
- **What dev mode adds:** the Dev mode page (sidebar link above Help, only while unlocked; the
  route goes to Team compositions otherwise) and editing all meta data, saved to the dev's
  **draft** (see below): meta comps in the Team builder (create, edit, delete, Comp stats, Guide, Conditions);
  moving meta comps between tiers; Edit tiers on Items / Augments; augment categories (click an
  augment: Combat / Econ / Item toggles, `AugmentCategoriesModal.tsx`); Best in slot builds (add,
  edit, reorder, remove; 3 items each, at most 8 per champion); the item popup's champion list.
  + New comp and pasting a code ask "Meta comp or personal comp?": personal comps go to user
  data, like a user's. In dev mode the tier list shows meta comps first in each tier, then the
  dev's own; there is no "own order" in dev mode (reordering edits the meta order).

## Meta data and user data

- **Meta data** = made by the dev, the same for every user, read-only for them: meta comps (with
  their tier, order and stats), item / augment tiers (format 2: an ordered id list per tier),
  augment categories, Best in slot and item champions. **The published copy is the one source of
  truth:** `meta.json` (`MetaBundle` in `types/meta.ts`) on the repo's `meta` branch (an orphan
  branch: no shared history with main). Pushing code to main never changes what users see; only a
  publish does. The repo's `data/comps/`, `data/tier-lists/`, `best-in-slot.json` and
  `item-champions.json` are only the starting point from before the first publish (`npm run dev`
  and the build fall back to them while nothing is published); they're removed from main after it.
- **User data** = made by a user, saved only on their PC in `app.getPath('userData')`
  (`%APPDATA%\TFT Squire\`), never in the repo: their own comps (`comps\`, `origin: "user"`),
  their order inside tiers (`ordering.json`), the Team builder draft (`drafts\`) and the meta
  cache (`meta\meta.json`). The dev's personal comps go there too (both modes).
  **User data must never be used for training or for comp suggestions** (the Live Feed included):
  only meta data may feed those.
- **Which is which:** `Comp.origin` (`types/comp.ts`, format 8) is set from where a comp is read
  from, never from the file, so a user file can't pose as meta. A user comp with a meta comp's id
  is ignored. The main process refuses every meta write unless dev mode is unlocked.
- **How every copy gets meta data** (`src/main/meta.ts`), installed or `npm run dev`: on launch it
  fetches `https://raw.githubusercontent.com/Quisdofeles/tft-squire/meta/meta.json` (waits up to
  3.5 s; a slower answer is cached for the next launch) and caches it. It uses the **newest**
  (`publishedAt`) of the fetched copy, the cache and the copy bundled with the build
  (`resources/meta/meta.json`), so a stale answer from GitHub's cache right after a publish never
  wins over the newer cached copy. Offline or failing: the cache, else the bundle. Errors are only
  logged, never shown.
- **Meta format version:** `META_FORMAT` in `types/meta.ts` (the build script reads it from
  there). The app only accepts meta.json with exactly its own format; anything else is ignored
  quietly and the cache / bundle stays in use. Bump it when the layout changes in a way older
  apps can't read.
- **The dev's draft:** while dev mode is unlocked, meta data is read from and saved to
  `%APPDATA%\TFT Squire\dev\draft\` (the repo's layout: `comps/`, `tier-lists/<set>.json`,
  `sets/<set>/{best-in-slot,item-champions,augment-categories}.json`), started as a copy of the
  published meta data (`dev\draft-base.json` keeps that copy). Users never see it; locked, even
  the dev's app shows the published copy. It survives Lock and restarts until published or
  discarded. A draft with no changes restarts from a newer published copy by itself.
- **Publishing** (Dev mode page): lists the draft's changes in plain words ("Moved comp Ahri AP
  from A to S", "Added 2 BIS builds to Jinx", `describeChanges` in `src/main/meta-check.ts`; comps
  are compared after `normalizeComp`, so a format upgrade alone isn't an edit) and what blocks a
  publish ("Fix before publishing"). **Publish** checks the draft (`checkBundle`: meta format,
  schema, unknown ids, and no test or scratch comps: test ids, default or "(copy)" names, empty
  boards, `origin` other than meta), then commits `meta.json` + a README to the `meta` branch
  through GitHub's API (`src/main/github.ts`: blobs, tree, commit, move the branch; no git needed
  on the PC). It refuses to overwrite a publish the draft didn't start from (published from
  another PC meanwhile: Discard and redo). A failed publish (offline, expired token, …) keeps the
  draft and says what went wrong in plain words. **Discard draft** goes back to the published
  copy. A realistic-looking experiment passes the junk check: read the change list. The page
  also notes (never blocks) every augment, and every Craftable / Radiant / Artifact / Emblem /
  Consumable,
  that's on no tier: users only see ranked entries, so an unranked one is invisible to them.
- **Clean data in the build:** `npm run package` / `release` run `scripts/meta/build-meta.mjs`
  after the release build: it downloads the published meta.json, checks it with the same rules
  (`meta-check.ts`, which Node runs directly, so that file stays plain: only `node:` and type
  imports) and writes `out/meta/meta.json`, which electron-builder ships as
  `resources/meta/meta.json`. Problems or no connection stop the build. Before the first publish
  only, it bundles the repo's data/ meta files instead (test / scratch comps left out). The
  installer never contains the repo's meta files themselves (`electron-builder.yml`).
- **The user's order inside tiers** (`src/main/ipc/ordering.ts`, `lib/ordering.ts`): per set and
  per list (comps, items, augments), tier -> ids. Shown order = the saved order for ids still in
  that tier, with every other id at its default spot (`mergeOrder`); a comp that moved tier in a
  meta refresh shows in its new tier at its default spot; removed ids are ignored. The file keeps
  the app version it was saved with: a new app version (a new release) clears it. "Reset to
  default order" clears one list.

## Comps: where they're saved

- **Meta comps** live in the published meta data; dev mode reads and writes them in the draft.
  The test harnesses give the app their own test copies (`SQUIRE_META_BUNDLE`, a temporary user
  data folder) and never touch the repo or anything published.
- **User comps** (both modes): `%APPDATA%\TFT Squire\comps\`, never the install folder (updates
  replace it). Uninstalling keeps them.
- Code: `src/main/ipc/comps.ts`. Never show file paths in the UI.
- **Saving in the Team builder:** everything autosaves ~1 s after the last change; there is no
  Save button. A new comp gets its file as soon as it has one unit (an empty one isn't saved).
  Leaving (sidebar, another comp, New comp, paste, closing the app) saves first and never asks;
  only an unsaveable change (invalid stat field) asks "Leave without saving?". Comps are deleted
  in My comps (trash) or with the board's Delete comp button (the open comp; off until it has a
  file), both after a branded confirm; deleting the open comp clears the board. The board's
  button row: New comp, My comps, Copy team code, Paste team code (clipboard icon), Delete comp,
  each with a hover tooltip. In dev mode,
  meta experiments land in the draft: delete them (or Discard draft) before publishing (Publish
  refuses test-looking comps, but a realistic-looking experiment would pass: check the change
  list). While anything is unsaved, a draft sits in
  `%APPDATA%\TFT Squire\drafts\builder.json`; the next launch offers to restore it.
  Closing the window: `src/main/window.ts` holds the close and asks the page
  (`lib/leave-guard.ts`).
- **Tier list moves** (`routes/tier-list/comp-moves.ts`): drag a comp (Alt+arrows on the
  keyboard); Ctrl+Z / the toast's Undo undo it. Dev mode: tier + `order` are written into the comp
  files in the draft (`window.squire.comps.setTiers`). User mode: meta comps only reorder inside their tier
  (saved as the user's order); the user's own comps can go to any tier (tier saved in their comp
  file, place in the user's order).
- **Format:** `Comp` in `types/comp.ts` (format 10 adds `flexUnits`, `exodia` and a hand-made
  `itemPriority`: older files get all three empty (the old derived item priority is cleared), and
  drops the unused extras `augments`, `augmentPath`, `level9`, `earlyUnits`, `altBuilds`,
  `personalResults` and `playstyle.difficulty` (deleted on read, the owner's call); format 9 replaces the old conditions list, notes and
  stage notes with `guide` and `conditions`, see "Guide and Conditions"; older files get them
  empty; format 8 adds `origin` (meta / user, from the folder)
  and `onTierList` (user comps on their own tier list; older files: true); format 3 added trend, level 9 adds, early /
  flex units, alt builds, augment path, stage notes; format 4 adds `order`; format 5 has one
  carry and the derived item priority (older files: the champion heading the old item priority
  rows becomes the carry); format 6 drops the X tier "hits at" (`hitTier`); format 7 drops `core` (only the carry is
  marked) and uses TFT Academy's six playstyles: 1-Cost Reroll, 2-Cost Reroll, 3-Cost Reroll,
  4-Cost Fast 8, Fast 9, Lose Streak (`reroll1/2/3`, `fast8`, `fast9`, `loseStreak`; old
  "standard" becomes not set)). `normalizeComp()` in `lib/comp-format.ts`
  upgrades older files on read (main process), so pages only see current-format comps.
- **The Team builder is the comp's edit mode.** Everything the Comp overview and Tier list show
  is edited there; don't add overview-only fields without a way to edit them in the builder.
  Comp-info cards (Comp stats, Guide, Conditions and any later one) are meta-only: shown in the
  builder only for a meta comp (so only in dev mode), never for user comps.
  Flex units, Item priority and Exodia are comp data, not comp-info: users have them too.
  Comp stats has tier, playstyle (the
  Team compositions filter), trend, the stats (typed by hand) and play rate; Playstyle (two rows
  of three, one control), Trend and Play rate are segmented controls with a sliding pill
  (`components/SegPill.tsx`); clicking the active option clears it. The Comp overview's Stats
  card shows the same fields, one line each (label left, value right), spread evenly with
  hairlines between them.
- **Editing chip lists** (`components/edit-chips.tsx`: `useReorder`, `EditChip`): Item
  priority, Exodia, the Guide's champions and every Conditions row work the same way: the + (in
  the heading, hidden when the list is full) opens the picker; click a chip or its hover × to
  remove it; drag it to reorder (Alt+Left / Alt+Right on the keyboard, Enter / Space removes).
  Lists with a cap show "n / max" in the heading. Board and Flex cards follow the board's own
  rules (click removes, drag moves or swaps).
- **Guide and Conditions** (format 9; meta comps only: `normalizeComp` empties both on user
  comps, so a user comp never has them). Builder: row 2 under Item priority + Exodia (Guide) and under
  Traits (Conditions), the same height as Comp stats, bottoms in one line (`'stats guide conds'`
  in builder.css); only for a meta comp, so only in dev mode, saved to the draft. Comp overview:
  read only, for everyone, hidden while empty: Conditions right of Positioning (row 3, as
  tall), the Guide full width under them (row 4). Both are drawn by `components/CompGuide.tsx`.
  - **Guide** (`guide`): four sections side by side, `whenToPlay`, `phase1`, `phase2`, `phase3`
    ("When to play", "Phase 1-3"), each `{ text, championIds }` (no star levels, at most 10
    champions, `MAX_GUIDE_UNITS`; older files keep their first 10. Builder: two rows of
    `--guide-row-units` (6); "n / 10" and the + in the section heading, the + hidden when full;
    edited like every chip list, see "Editing chip lists"). All four sections are exactly as wide. On the Comp overview the
    champions sit on one row across the section (`--guide-row-units-overview`, shrinking a
    little in a narrow section) at the bottom of the card, level across the sections, and the text
    scrolls inside its section; title and champions stay put. **Display only: never read by comp suggestions.**
  - **Conditions** (`conditions`): `{ itemIds, units: [{ championId, star: 1 | 2 | 3 }],
    augmentIds }`, three stacked rows (Items, Units, Augments), each with a + picker in its heading;
    chips are edited like every chip list ("Editing chip lists"), a unit's stars set its level.
    On the Comp overview the card's spare height is shared equally by the rows. Items can be any kind (the
    picker lists components, completed items and artifacts first). This is the structured data a
    future comp suggestion algorithm will read; guide champions and condition units are separate
    fields on purpose. No algorithm exists yet.
  - Typed guide text lives outside the builder's undo history (like the stat fields); guide
    champions and conditions are undoable. Publish checks them (`checkBundle`: known ids, star
    1-3) and lists them in plain words ("Added 2-star Ziggs to Zeri Fast 9 conditions", "Wrote
    When to play in Zeri Fast 9 guide", "Added Bard to Zeri Fast 9 guide (Phase 1)").
- **Carry:** one per comp, the crown on a board card (always shown, dimmed until chosen). It's
  `carry: true` on that unit in the file. The first unit placed on an empty comp gets it
  automatically; once the comp has units, nothing changes it but the user. It picks the comp's icon (Team compositions), the
  splash on the builder and overview. No crown: the first unit with
  items, then the first unit (`carryUnit()` in `lib/comp-format.ts`).
- **Flex units** (`flexUnits`, champion ids, at most `MAX_FLEX` = 4: a row of 5 would be no
  bigger than the Slots cards): the board's third view, "Flex" (Slots / Board / Flex), one row
  of four larger cards filled from the champions menu (click or drag), no items or stars.
  Click a card to remove it; drag to swap or replace; a champion appears once. Clear in the Flex
  view clears only the flex units. Comp overview: the Flex units card, right of Characters.
- **Item priority and Exodia** (`itemPriority`, at most `MAX_ITEM_PRIORITY` = 10; `exodia`,
  items that are extremely strong in the comp, at most `MAX_EXODIA` = 6, what fits one row):
  made by hand, never from the board (board items don't touch them). Builder: one row under the
  board (`.builder__items`, Item priority 2fr | Exodia 1fr, `--tb-prio-h`), each a card with
  title, "n / max" and a + (hidden when full) that opens the item picker (every kind: components,
  completed items and artifacts first). Drag to reorder (Alt+Left / Alt+Right on the keyboard);
  click an item or its hover × to remove (`ItemListCard` in DetailCards.tsx; see "Editing chip
  lists"). Item priority shows arrows between items. The Comp overview shows both in exactly that
  order (row 2), and "No items yet." while empty (the cards are always there).
  `data/sets/<set-id>/item-tags.json` (tank / damage / utility) is still loaded into `item.tag`
  by `src/main/ipc/sets.ts`, but no UI reads it now.
- **Item / augment tier lists** (Team compositions > Items / Augments) are meta data, ranked in
  dev mode with "Edit tiers" (move between tiers; Alt+Left / Alt+Right or drag to reorder inside
  a tier), saved to the draft's `tier-lists/<set-id>.json` (`window.squire.dev.saveTierLists`). Format 2:
  `items` / `augments` = `{ "S": [ids, best first], "A": […], "B": […], "C": […] }` (format 1
  maps are upgraded on read). Each tab has its own last-edited time (`itemsUpdatedAt` /
  `augmentsUpdatedAt`, the "Updated" chip; "Not ranked yet" before the first edit).
- **Augment categories** (the Augments tab's Category filter): meta data,
  `sets/<set-id>/augment-categories.json` in the meta data, `{ "augments": { "<augmentId>": {
  "name": "…", "categories": ["combat" | "econ" | "item", …] } } }` (any combination, always in
  that order), loaded into `set.augmentCategories` (`AUGMENT_CATEGORIES` in `types/game.ts`). Dev
  mode: click an augment to toggle them. Rarity is the augment's own `tier` from the game data.
- **Item champions** (the item popup on the Items tab): meta data,
  `sets/<set-id>/item-champions.json` in the meta data, `{ "items": { "<itemId>": { "name": "…", "champions":
  [champion ids, best first] } } }`, loaded into `set.itemChampions`. Separate from Best in slot
  and from item-tags.json: editing one never changes the others. Dev mode adds / removes
  champions in the popup.
- **Best in slot** is meta data, per set, `sets/<set-id>/best-in-slot.json` in the meta data (loaded into
  `set.bestInSlot` by `src/main/ipc/sets.ts`): `{ "champions": { "<championId>": { "name": "…",
  "builds": [[3 item ids], …] } } }`, builds best first, at most 8; the grid shows the first
  build. `name` is only for reading the file; unknown ids are skipped; a champion with no builds
  shows "No builds yet". Dev mode edits builds in the champion's detail (add, edit, move,
  remove). Only the grid scrolls (no visible scrollbar; wheel, keyboard and drag), ending the
  page margin above the window's bottom (`page--fill`). **Items and Augments scroll the same
  way** (only the tier rows; `.tl-scroll`, `routes/tier-list/drag-scroll.ts`); there, drag-to-
  scroll starts only on empty space, since pressing a tile drags it to reorder. The Comps tab
  still scrolls the whole page.
- **Team codes** (`src/renderer/src/routes/builder/planner/share.ts`): Copy puts the in-game
  Team Planner code on the clipboard (`02` + ten 3-hex-digit champion codes, `000` = empty, +
  the set suffix such as `TFTSet19`; champions only). Right-click Copy (or its small arrow) for
  the TFT Squire code (`TSQ2.…`, champion/item ids plus the set id), which keeps stars, items,
  positions, flex units, Item priority and Exodia (`TSQ1.` codes still paste). Paste reads the clipboard and accepts both; anything else flashes a paper outline.

## Design system

**Match `docs/reference/redesign/`** (the four 1920×1080 screenshots; the HTML in `mockups/` has
the exact sizes and markup, but isn't runnable and isn't copied into the app).

- **Look:** medieval. Black base (`#000000`), paper accent (`#E8DCC8`) with tan (`#C8A58D`) as
  secondary. Plain glass panels (black at 50%, 12px blur, faint paper border, 14px radius). A
  full-window splash image sits behind everything with a black fade from the left. Selected
  states and primary buttons are paper with ink text. Other color only comes from game
  meaning: unit cost, trait level, tier, status badges. 7-cost units are prismatic: their rings,
  borders, dots and cost bars use `--cost-7-fill` (= `--prismatic-gradient`), so draw cost edges
  as a background (`var(--cost-fill)`), not a border color. **Red only means "falling"**, plus the live tracker's glowing "live" dot (`LiveDot`, dim
  grey when not live) and the title bar's close button on hover (`--c-close-hover`). Errors, invalid fields
  and the bad-paste flash use paper (`--c-alert`, `--alert-*`). Tiers are the loudest thing.
- **Window:** frameless with our own title bar (`components/TitleBar.tsx`): a transparent drag
  strip with minimize / maximize / close top-right, a glass-border outline when not maximized,
  native resize, Aero Snap and double-click to maximize; size and position are remembered.
  The window buttons sit on a small glass pill so they read on light splash art.
  Launch screen: black with the lockup (`index.html` #boot) until the set data loads.
- **One gap, one margin** (2026-12-11, the owner's call): `--panel-gap` (1rem) is the space
  between the sidebar and the content, between cards, between tier rows and Best in slot tiles,
  and under the page header; the sidebar sits that far from the window edges too (`--edge`).
  Pages leave the same margin under their content as above it (`--page-pad-bottom` =
  `--page-pad-top`). The pages that fill the window (Team builder, Comp overview, and the Items,
  Augments and Best in slot tabs: `page--fill`) end that margin above the window's bottom, so not level with the sidebar's.
- **Shell:** collapsible glass sidebar (232px, 16px from the window edges; collapsed = icon rail
  topped by the full mark, `--sidebar-mark`,
  remembered in localStorage): Team compositions, Team builder, Live game; Help and Settings at
  the bottom. The Comp overview has no link (it opens from a comp; its back button returns). Page header = small glass chips (patch, updated) over the
  uppercase title `FIRST ▸ SECOND` (second half in tan), `components/PageHeader.tsx`. The chip
  row is always reserved (Help and Settings have no chips), so every title sits at the same
  height. Team compositions' title follows the tab: TEAMS ▸ TIER LIST, ITEMS ▸ TIER LIST,
  AUGMENTS ▸ TIER LIST, and BEST IN SLOT (one color, no arrow). Live game: Patch + "Live for
  00:00" (counts from when the TFT client was detected).
- **Open space on the right:** the sidebar + page content take `--content-share` (85%, the owner's call,
  2026-12-10; was 80%, briefly 90%) of the window width on every page (one value in tokens.css; `.page` in
  global.css). At 1920 wide every page ends at x 1632; ultrawide windows keep 16:9 proportions
  and get more splash.
- **Comp overview grid:** one grid, three columns (`--ov-side-w` | `--ov-mid-w`, fits 10
  units | the rest) on shared rows (`placeRows` in CompOverviewPage.tsx), so card edges meet.
  Row 1: hero | Characters | Flex units. Row 2: the hero continues | Item priority | Exodia.
  Row 3: Stats | Positioning | Conditions. Row 4: the Guide, full width. A missing card's
  neighbour takes its column. Flex units, Item priority and Exodia are always shown ("No flex
  units yet." / "No items yet."); Guide and Conditions only when they have something. Every card
  has the same padding (`--ov-card-pad`) and title gap. User comps (no Stats, Conditions, Guide):
  the hero runs down beside rows 1-3, ending level with Positioning, which keeps its meta
  height and only widens into the Conditions spot; nothing below (the owner's call,
  2026-12-11). **The page never scrolls** (`page--fill`): every row takes its content's height
  and the Guide's row the rest; the Guide's text scrolls inside it only when it's very long.
- **Fixed card sizes:** cards get their size from the layout, never from their content (Team
  builder: `--tb-*` tokens, the builder fills the page (`page--fill`); pool and traits fixed, the
  board column takes the rest). Content
  adapts: board cards and hexes scale with the board card (container query units), Item
  priority icons shrink to fit 9 on one row, lists scroll inside their card.
- **Champions menu filters** (Team builder): search, cost, trait and Unlockables all remove the
  champions that don't match (nothing is dimmed) and combine; empty cost groups hide with their
  header. Traits opens an inline panel between the chips and the grid (never over it).
- **Trait hover** (Traits card): units outside the trait go grey and dark (`--dim-filter`, the
  whole card or hex, cost ring included); no glow on any unit.
- **No glows over information:** the carry is marked by a crisp paper outline (`--carry-ring` on
  cards, `--carry-rim` on hexes), never a blurred glow. Inner scroll areas fade at an edge only
  while there's more content past it (a mask on `.scroll-area`, scroll-driven), and scrollbars
  have no arrow buttons (never set `scrollbar-width` / `scrollbar-color`: Chromium then ignores
  the styled scrollbar).
- **Board view:** stars sit on a small dark pill over each hex's top point: always for a 3-star
  unit, for 1- and 2-star units only while the unit (or its pill) is hovered (`useHoverStars` in
  `components/game.tsx`, a short grace period so moving onto the pill never flickers; the Comp
  overview's Positioning uses the same rule). Items sit inside the hex's bottom point; both in an
  overlay layer above every hex (`HexBoard`'s `overlay`). A hex only takes clicks inside its
  visible shape. Rows interlock almost like the in-game board (`--hex-row-extra-share`). Empty
  hexes: a thin paper hairline around a nearly clear hex (`EmptyHexMarks`, an SVG stroke), lit
  up with a soft glow on hover / as a drop target; the same in the Comp overview.
- **Backgrounds** (`lib/backgrounds.ts`, `components/Background.tsx`): the image always covers
  the window (never an uncovered strip) and is placed by a focus point, not translated. Tier
  list / Live game / Help / Settings: the set-wide splash (fixed: Concert stage (`backgrounds/concert-stage.jpg`, 3439×1439, stored mirrored so the stage
  is on the right), zoom 130%, focus 0/50 so the stage lands in the open space; `THEME_SPLASH`). Team builder / Comp overview: the carry's full splash
  (`champions/splash-full/`), its face (`splashFocus`) placed in the middle of the open space,
  39% down (`--splash-face-y`), enlarging past cover only as needed, at most 1.2×
  (`--splash-max-zoom`; kept low so the art never looks blurry: a face that would need more
  stops a little left, overlapping the cards slightly, e.g. Mel), but never so far right that
  the window edge cuts the face (`--splash-face-half`: a face is about 7% of the art's width
  either side of its middle); if it's missing or fails, the set-wide splash. Splash dim 20% (champion) / 0% (set) under a black fade: strength 80%, reach
  90%, angle 90°, full strength for the first half of the reach. Glass 50% / 12px. These are
  fixed theme values (Settings > Appearance was removed in Layout round 2; an old saved
  `squire.appearance` is cleared on launch).
- **Branded UI only:** no native dialogs (`useDialogs()`: confirm / alert / prompt / choose, glass
  modal, focus trapped, Escape and the backdrop cancel), no native `title=""` tooltips (use
  `useTextTip`), no `<select>` (`components/Select.tsx`), text fields get a branded right-click
  menu (`ContextMenu.tsx`), sliders are `components/Slider.tsx`.
- **Tokens:** everything lives in `styles/tokens.css` (from `docs/reference/redesign/tokens.css`):
  colors (`--c-*`), cost (`data-cost` -> `var(--cost)`), trait levels (`data-level` ->
  `--level-fill`), tiers (`data-tier-letter` -> `--tier`, `--tier-ink`, `--tier-ring`),
  status badges (`data-trend`), glass (`--glass-*`, `--tip-*`, `--chip-*`, `--field-*`,
  `--hex-*`), radii, spacing, sizes, motion. `.glass` and `.hex` are the shared recipes.
- **Fonts (three roles):** Archivo weight 800 (`--font-display`, at its normal width: the
  approved screenshots render it that way, not the 125% the spec named): page titles (uppercase),
  card titles, comp name, tier letters (900). Manrope (`--font-body`): everything you read.
  Geist Mono (`--font-mono`, class `.mono`): numbers only.
- **Tooltips:** only traits, augments and icon-button labels. Champions and items have no hover
  tooltips (they keep aria-labels for screen readers). One look: glass, paper text, 8px radius,
  a small arrow at the anchor, a short hover delay; any click, scroll or drag closes them.
- **Trait icons** are white; on a colored fill invert them (`filter: invert(1)`).
- **Layers:** tooltips, modals, toasts and the drag ghost render in portals on `<body>` (a
  `backdrop-filter` card would otherwise trap fixed-position children). Dropdowns, menus and
  small popovers use `components/Floating.tsx` (anchored, on `<body>`). Floating layers have a
  solid dark fill (`--float-bg`) and no backdrop blur: a blurred menu over glass cards got partly
  redrawn by the GPU on hover and showed a shaded box (round 4).
- **Responsive:** the root font size scales with the window (`html` in tokens.css: 1rem = the
  smaller of width/120 and height/67.5, so 16px at 1920×1080) and every size is in rem (mockup
  px / 16). The layout keeps its proportions at any size from 1280×720 to 4K; wider windows get
  more open splash on the right. Pages scroll vertically; inner lists scroll inside their cards.
  Never a horizontal scrollbar; long names truncate with an ellipsis; long unbroken text wraps
  (`overflow-wrap: anywhere` on body).
- **Check it:** `scripts/harness/screenshots.mjs` screenshots every page, tab, view and dialog
  (empty / half / full boards, the stress-test comp; a meta comp's Guide + Conditions and their
  pickers in dev mode, unlocked through the harness hook after the user-mode shots) at 1280×720, 1600×900, 1920×1080,
  2560×1440 and 3440×1440 and prints where each page's content ends and any overflow;
  `scripts/harness/qa.mjs` runs the Team builder checklist, the Guide + Conditions cards (row
  heights, pickers, remove, stars, saved to the draft, overview, change list), carry crown, Item priority and Exodia
  (picker, caps, remove, drag, keyboard, saved), the Flex view (add, duplicates, swap, remove,
  undo, TSQ2), card sizes with 0-12 items, every star and item on a full board,
  autosave / draft restore / delete, Team compositions (both views, drag and drop), Best in
  slot (hand-set file, fixed header, scroll area edge), the segmented controls, + New comp,
  hover-only board stars, the overview's two-row traits (1 / 10 / 16 traits) and grid (left
  card edges = right card edges), equal title
  heights on every page, the comp migration, Help / Settings / fixed theme, the layout check (`overflow.mjs`
  LAYOUT_JS: nothing outside its card, nothing taller than its box, no overlapping clickables)
  on every page at five sizes, and the branded-UI checks, with real mouse/keyboard input (about
  20 minutes; dev mode, unlocked through a harness-only hook, editing a draft seeded from test
  comps; plus the Dev mode page, the BIS editor, the item popup, meta / personal comps and Copy
  to my comps). `scripts/harness/qa-user.mjs` runs user mode (locked): no dev mode, Ctrl+Shift+D
  shows setup without unlocking, refused meta writes, fetch / cache / bundle / meta format, the
  user's order (kept on refresh, cleared on a new version, reset), read-only item popup and Best
  in slot, the Augments filters, the builder and overview restrictions, user comps on the tier
  list. `scripts/harness/qa-dev-access.mjs` runs the unlock and publishing flow against a local
  fake of GitHub's API (`SQUIRE_GITHUB_API`): setup (bad / read-only token refused), encrypted
  storage, secrets never in the log, the change list, augment categories, Publish, failed and
  conflicting publishes, test comps blocked, Discard, Lock, wrong passwords, Forgot password,
  Replace token.
  Look at the screenshots yourself too; `scripts/harness/splash-check.mjs` renders every champion's background (with the real
  page on top) and a contact sheet. See the comments at the top of each for how to run them.

## Live game

The Live Feed so far: is a TFT game running, which mode, and the game as it's seen: my numbers,
board, bench, items, augments, traits and shop, and every other player (name, health, level).
Other players' boards (the owner's call, 2026-12-14: my board first) come from the combat recap
only: the champions each opponent fought me with, per round (the owner hardly ever scouts: 6
scouting frames in 4 recorded matches).

- **The page** (`routes/live-game/`): outside a match, where the player is (closed / TFT open /
  lobby) and what's needed (Live capture). In a match: `GameView.tsx`, cards like the other
  pages: one card with my board (the Comp overview's hex board, items on each unit), and under
  it two rows of tokens: the bench (9) and the shop (5, cost in the corner); a PvE round shows a
  minion token with the count. Beside it my numbers (gold, level, XP, health, round; the game's
  timer only as a cue), augments, item bench, traits (computed from the board with the app's
  trait maths); under it a card per player (name, level, health; Double Up: team colour,
  `--team-*` tokens; under the line, the champions of their last combat recap with me and its
  round, "+" when the list was cut short). A unit the model can't name shows as "?"; an unsure item or
  augment is dimmed ("Unverified"). The header's chips add "Ranked · 3-2 · Planning". Dev mode
  adds the status card, the raw reads of the last frame (every read with its confidence), the
  Capture card and the Windows card.

- **Engine** (`engine/`, Python, README there): a child process of the main process
  (`src/main/live/engine.ts`), JSON lines over stdin / stdout with raw pixels after frame
  requests. Dev runs it from `engine/.venv`; the installer ships `resources/engine/squire-engine.exe`
  (PyInstaller, `scripts/engine/build-engine.mjs`, run by `npm run package` and the release
  script). Below-normal priority, one thread. Started when the Live game page opens (or at launch
  when Live capture is on), then kept running.
- **Detection** (every 2 s): the engine looks at the Windows process list (a snapshot of names and
  ids; no handle to the game is ever opened) and the window list for `TFTClient-Win64-Shipping.exe`
  (TFT on Unreal; `TFTClient.exe` is its launcher). The sidebar dot only listens; it never
  starts the engine.
- **Which window is captured** (`engine/squire_engine/detect.py`, `WindowPicker`): a match opens a
  NEW window next to the lobby's (found in live testing, v0.1.8), so capture never locks onto one.
  Every detect lists all top-level windows of TFT / Riot / League processes (our own app
  excluded); the newest visible TFT client window (`tftclient*` process, 200 px+) is captured,
  so a match window takes over at once, loading screen included, and the lobby's comes back when
  it closes (a match whose window closed ends at the next no-HUD read, not after 30 s). Minimised
  windows stay picked (capture pauses). **Provisional** until the owner's match log shows the
  match window's process / title / class (`MATCH_HINTS`). Tests: `engine/tests/test_windows.py`
  (fake window lists). Every change to the list is written to
  `%APPDATA%\TFT Squire\logs\live-windows.log` (`src/main/live/window-log.ts`; over 5 MB it
  becomes live-windows.old.log); dev mode shows it on the Live game page (Windows card, with
  which window is captured). The harness shows a fake list (`fixtures/live-windows.json`).
- **Display scaling: real pixels only.** The engine makes itself per-monitor DPI aware
  (`make_dpi_aware` in detect.py, first thing in `__main__`). Without it Windows scales window
  sizes down for it (2560 x 1440 at 125% reads as 2048 x 1152) while the frame bounds and the
  captured video stay real: v0.1.8-0.1.10 cropped the top-left 80% of every frame and never
  found the HUD (the owner's live test, 125%). The engine also works out where the game sits in
  the captured image (`client_in_frame`, sent as the window's `crop`). Tests:
  `engine/tests/test_scaling.py` (100-175%, fullscreen and windowed, the old bug, DPI awareness).
  The windows table shows each window's scale.
- **Black frames:** when every crop is nearly black (`reads.frame.black`, e.g. a game Windows
  can't capture), the HUD read is unsure rather than "not on screen", so a match never ends on
  it; the page says the picture is black.
- **Save last frame** (dev mode, Windows card): only on the button's click, the capture page turns
  the last frame it sent for reading into two PNGs, as captured and with the game's area and
  every crop region drawn, in `%APPDATA%\TFT Squire\live-frames\` (`frame-<time>.png`,
  `-regions.png`; never deleted automatically); the page lists both paths and has Show in folder.
  The clean one can become a test fixture.
- **Lobby or match** (`game.phase`: closed / open / lobby / match, `src/main/live/index.ts`): the
  lobby and a match run in the same client process, so only pixels tell. Every read says whether
  the match HUD is on screen (`engine/squire_engine/hud.py`: six fixed HUD parts in three places, so
  level 10, low gold or a hidden shop never hide it; 2+ found = match, none = no HUD, and then gold / items aren't read). HUD seen: a match at once; no HUD:
  the lobby, but a match only ends after 30 s without it (carousel, stray frames). **Live capture
  off = no pixels:** the phase is "open" ("TFT open", the page says to turn on capture to tell);
  capture on but paused (minimised): the last phase stays. "Live for" and the sidebar dot follow
  the match only. Not yet checked against a real lobby screenshot.
- **Capture** (only with **Settings > Live capture** on; off by default, saved in
  `%APPDATA%TFT Squiresettings.json`): `src/main/live/capture.ts` opens a hidden window
  (own session) whose page (`src/renderer/src/capture/`) gets exactly the TFT window through
  getDisplayMedia (Windows Graphics Capture; never a screen), keeps `rate` frames a second (2;
  dev mode: 1 / 2 / 4 / 8 / 12 / 24, saved in settings.json `live.rate`), draws each ONCE onto one
  GPU canvas (scaled to 1440p-equivalent on 4K there) and reads back only the engine's regions
  (~9 ms at 1440p; a canvas per region was ~120 ms). One frame at a time: while the engine reads
  one, newer frames are skipped before any copying and counted as dropped (the main process
  sends `readDone`). Stops when the window closes or is minimised. The test harness never
  captures. The whole pipeline, where frames live and what it costs: README.md "Live capture".
- **Last sure value** (`src/main/live/memory.ts`): gold, level, XP, health, round, each item
  bench slot and each augment slot remember their last sure read; while a read is unsure
  (covered by a tooltip, an item dragged over it...) the page shows that value tagged
  "Unverified · seen 12 s ago". A sure empty bench slot forgets its item. Units' items aren't
  held (units move). Cleared when a match starts or ends.
- **Dev stats** (dev mode, Live game page, Capture card; `src/main/live/stats.ts`): the rate,
  real reads a second, engine and copy times, frames dropped, and CPU / GPU / memory of TFT
  Squire's own processes only (app.getAppMetrics; the engine reports its own CPU time and memory
  with every answer; GPU from Windows' per-process GPU counters through typeperf, asked only for
  our own pids). Sampled only while the card is on screen. The engine tops out at ~7 reads a
  second (finding units on the board is ~70 ms of a ~100-140 ms read).
- **Record matches** (Settings, every user, off by default; needs Live capture; settings.json
  `live.record`; `src/main/live/recording.ts`): every match, from its start to its end,
  is saved to `%APPDATA%\TFT Squire\sessions\<time>\`: the TFT window's video (the same
  capture, a copy of the stream recorded by Chromium's MediaRecorder, H.264 MP4, 10 frames a
  second, ~6 Mbit/s, ~2.7 GB an hour at 1440p; `video-<n>.mp4`, a new part each time capture
  restarts), `reads.jsonl.gz` (every read with the time its frame arrived, so each read lines up
  with its video frame) and `session.json`. Nothing is deleted automatically (Show
  recordings folder; the card shows the size on disk). Recordings are for finding bugs and
  testing; a user's are their user data (never used for training), the owner's only when the
  owner says so. `engine/scripts/session.py <folder> [--frames out]`
  replays one: a summary plus every suspect moment (trait check mismatch, unknown / unverified
  units, flicker) with its video frame.
- **Modes and calibration** (`Reader.calibrate`, every frame): Ranked / Normal / Hyper Roll and
  Double Up share one HUD; Tocker's Trials moves the bottom panel (Lvl., XP, Buy XP, Reroll,
  gold, shop) 137 px left (1440p). The capture page crops those regions at both spots
  (`layout.CAPTURE`, `xp` + `xp@137`; the engine's `hello` sends the list), the HUD anchors are
  scored at both, and the winner is the mode; Double Up is told by its team brackets in the
  player list. Every reader then gets its region from that mode's spot. Window size and display
  scaling were already handled (fractions of the client area, real pixels).
- **Round, timer, players** (`topbar.py`, `players.py`, `ocr.py`): the round and timer are found
  anywhere in the top bar (it changes width). The player list's names are read with a text
  model (PaddleOCR PP-OCRv3 recognition, `models/ocr/rec.onnx`, 10.7 MB, Apache 2.0, Chinese +
  English, onnxruntime, ~10 ms a line, cached while a line doesn't change); health and levels
  with the game font's digits. Ranked draws the player whose board is on screen big, with no
  name. Double Up: shared team health, my name in gold, team bracket colours, and my units'
  health bars in my team's colour. Which colour is mine comes from my bench (every unit there is
  mine: 2+ bench bars of one team colour settle it for the match, `items.my_team`); the player
  list's gold name is only a fallback (it was found on 2-3 entries in the owner's recorded Double
  Up game, which took another team's yellow for mine and left my board empty all game). One
  bench unit is enough early on when its colour is one of the gold-name teams. The colour and the
  mode are kept for the whole match (`Reader.reset_match` on the app's `reset`): a match seen as
  Double Up (5+ frames, 3x more than ranked ones) stays Double Up when the team brackets are
  hidden, and a frame misread as ranked no longer wipes my team colour (it did: my units then
  read as nobody's for minutes).
- **Game tracker** (`engine/squire_engine/tracker.py`, in every `read` answer as `game`; the
  app sends `reset` when a match starts or ends). **The game's timer is never used for anything**
  (it speeds up, slows down and restarts; the owner's call, 2026-12-14): it's only shown. Phase:
  planning from a new round number; combat once the units show it 2 frames in a row (PvP: any
  enemy bar next to my units; PvE: a minion on my half, or two of my units off it, or my only unit: one unit off it while
  others stand on their hexes is being dragged, and must not freeze the board); carousel
  at 1-1 and every x-4 from stage 2; "choice" while a "Choose One" overlay is up (`choice.py`).
  My board changes only in planning; **my bench in planning and combat**: combat hides the
  bench's health bars, so the engine then reads each bench square with the champion model at
  its usual bar spot (`units.probe_bench`: empty squares read ~0.1, units ~0.8; also for squares
  with a unit in planning, whose bar goes a moment before combat shows; in planning a square read
  that way for more than 6 frames is empty, whatever the model says: on one arena an empty
  square read as Katarina 0.45 and kept a locked Garen there). A champion shows after
  2 sure reads in a row, is replaced the same way, leaves after 3 frames with its spot empty; a
  shown unit the reads keep calling someone else for 8 frames, or a unit never read surely,
  shows as unknown ("?") rather than wrong; one the model names the same way 6 frames in a row
  (never surely, 0.15+) shows as that champion, dimmed with a "?" (unverified; counted in traits).
  **What I own weighs my units' reads** (the roster, `tracker.py` -> `champions.prior`):
  champions I bought (a shop card goes empty, the others stay, my gold drops by exactly its
  cost) or that the model alone named surely 3 times (carousel, orbs) weigh 1, ones only seen in
  my shop 0.3, any other 0.1; never enemies' units; the model's own answer stays in the read
  (`model`). **A buy names the unit** that turns up on my bench within 3 frames of it (locked, as
  a panel name). **Names follow moved units** (`_moves`): a surely named champion gone from my
  board and bench (no copy left: else a star-up, a sell or a copy the model names itself) is
  unclaimed for 25 frames (~10 s); a spot newly named by the model (or unknown) in that time
  takes it when its read gives the name 2%+, its own answer is under 80% and at most 20x likelier
  (never back to the spot it left; bench squares read without bars never take one). A carried
  name is only overruled by an 80%+ read, and isn't moved on again (the owner's 0.1.22 match: Sona,
  bought and named on the bench, swapped onto Zeri's corner hex, read as Ziggs for 10 minutes).
  **The mouse and E move names exactly** (`engine/squire_engine/inputs.py`): the engine polls the
  left mouse button and the E / D / F / W keys 100 times a second (GetAsyncKeyState, no hook),
  only while the captured TFT window is in front, and never any other key (no typed text). Each
  read carries the clicks since the last one (`reads.input`, fractions of the client area). A
  press on a unit (its spot, the bar sits above it) and a release on another spot moves or swaps
  the tracker's slots, names and locks included (board moves in planning only; the bench in
  combat too); a release on the shop or E over a unit sells it. A unit moved this way keeps its
  name against any read under 80%.
  **Gold tells sells** (`_match_sells`): a gold rise within a round (not in its first frames: the
  income) equal to a gone unit's sell value (1-star its cost; 2- / 3-star 3x / 9x, one less from
  2-cost up) within 6 frames was a sell, so its name isn't unclaimed (~25 a match in the owner's
  0.1.22 games). A buy with two 1-star copies already mine makes a 2-star and lands nowhere: it
  names no bench arrival.
  **Star-ups name the merged unit**: two named copies of one star level gone at once with none
  left, and a unit the model couldn't name (or only unverified) read surely a star higher within
  ~10 s: the three merged, it takes their name.
  `training/replay_reads.py` replays a recording's reads through today's tracker in seconds (no
  video, no models; recordings from 0.1.22 on). Items on units and augments update one by one (sure
  reads replace, unsure ones are kept as unverified). Ranked never lists my name while my board
  is on screen: a name only ever listed while I scout in planning is mine (stray text like "50 0% 0%" is never
  a name); until then "You".
  PvE enemies are "minions" (`assets/set-19/minion.png`, CommunityDragon's TFT stage icon).
  Reads are ~110 ms at 1440p (the bar finder ~30 ms; the champion model and item matching skip
  units unchanged since the last frame), so ~7-8 a second at most. The fixture harness reads
  its still picture 8 times so the board confirms.
- **Readers**: regions are window fractions measured at 16:9 (`engine/squire_engine/layout.py`);
  other shapes are flagged and shown as uncertain. Gold = digit template matching against the
  game's Beaufort font; level, XP, health and round the same way (`numbers.py`; XP in Gill Sans):
  the level is read twice ("Lvl." bottom left and the portrait badge), sure only when both agree,
  else uncertain with both reads shown (ranked and Double Up have no portrait badge: one read,
  at most 0.75); health: Tocker's Trials' plate, else my entry in the player list; items = colour template matching against the app's
  `assets/set-19/items` icons, consumables included (items.json; `extra_items.json` is for
  items the app lacks, empty now); look-alike icons are read as "A or B", uncertain. Units are found by their health bars
  (green bar = your unit, or your team's colour in Double Up; red = an enemy's; a bar merged with
  a glow in its colours, such as a cyan hex edge under a cyan Double Up team's bar, is cut back
  to its navy frame: `items._reanchor`), with their items under the bar, their star level
  from the bar's left marker (bronze chevron 1, silver diamond 2, gold double chevron 3;
  `units.py`, `stars/*.png`) and where they stand: my bench (9 squares) or my half of the board
  (4 x 7 hexes, measured in `layout.py`; the row is picked by how well the unit lines up with
  a row's columns, since alternate rows are offset half a hex, with a small cost for standing
  below a row and more for above it: tall or floating champions' bars sit up to ~80 px higher,
  e.g. Swain, Malzahar; my own units count on my far row up to 1.6 row gaps above it, since
  nothing of mine stands past it: Kayle-sized bars ride that high); the page lists your board, your bench and enemy units. Which champion a unit is:
  a trained model (`champions.py`, `models/set-19/champions.onnx` + `.json`, 8.7 MB, onnxruntime
  on the CPU, one thread, ~3 ms a unit) looks at the 200 x 200 crop under the bar (the same cut
  as the training crops); sure from 40% (`certainAt`, picked on games it never trained on:
  every wrong answer there was 25% or less). Trained in `engine/training` (dataset, train,
  export; engine/README.md "Champion model"); a new set needs its own model. Shop (`shop.py`): each of the 5 cards' name
  (printed under the art) read with the text model and matched to the set's names, and its art
  matched against the champions' Team Planner cards (the right part of the card art is that
  picture), in grey so unaffordable cards read too; empty slots are flat. Name and art agreeing =
  sure; a clear name wins over the art (a tooltip or the cursor over it); no legible name and art
  under 0.8 = unread (the carousel and choice screens over the shop scored up to 0.76 and were read
  as champions before); the page then keeps the last sure card.
  Augments (`augments.py`): the row of tiles above the sword standard left of the board
  (0-5, centred; the same spot in ranked), each matched against the app's augment icons; augments that
  share one picture (Gold Destiny / Gold Destiny+, every trait's Circlet / Crown: 46 groups) are
  read as "A or B", uncertain, unless only one of them was offered on a choice screen this match
  (`choice.py` reads the three cards' names with the text model, a numbered family's tier from
  the other cards' rarity since the numeral is often dropped: "Verticality II" beside two gold
  augments; `tracker.offered`). Every read has a
  confidence; under 0.7 it shows as uncertain.
  **Trait panel cross-check** (`traitpanel.py`, `traitmath.py`): in planning the engine also
  reads the game's own trait panel on the left (names with the text model, the active count in
  its box, "n / m" under inactive ones; at most 8 new text-model runs a frame, cached; a panel
  the game has dimmed is brightened first, else its grey rows were taken for the panel's end and
  a cut-short panel was read as complete; a "row" with no name line at its top is the end; the
  text model's slips are matched: "Ja77" Jazz, "lbeats" Illbeats, "KIDA" K/DA, "R&BW" R&B; rows
  still unread this frame come from the last complete read while my units stand where they did
  then, `_panel_memory`) and
  compares it with the traits our board makes (the app's trait maths: one per champion,
  emblems, K/DA by stars). 4 planning frames in a row that disagree = "mismatch" (`game.traitCheck`):
  a sign a unit was named wrong or missed (e.g. Amumu read as another champion: the panel shows
  Collab). One trait, and only it, one higher on the panel than a settled board (every unit named
  surely and seen) makes, for 12 frames over 2+ rounds (`BONUS_FRAMES`, `BONUS_ROUNDS`: a
  unit's bar unseen for a while looks the same within a round), is a bonus from outside the board (an
  augment, an emblem or consumable we don't read: Ionic Spark +1 from 5-5 in the owner's fourth
  match) and is counted for the rest of the match (`traitCheck.bonus`: the Traits card and the
  check; never the panel solver, which a wrong bonus would make rename right units). The same evidence the other way (one less) takes it back off. Dev mode shows it on the Traits card ("Matches game" / "Differs from game", the
  differences in its tooltip). **The panel also names my units**: when it's read completely and
  surely and every unit of my board is seen, the names that make exactly its traits are worked out
  from each unit's top 8 guesses (`traitmath.solve`; at most 0.5 s a board, `SOLVE_BUDGET`,
  fallback included: a board that fits nothing took up to 33 s before; past it nobody is named
  that frame); a name that wins by 20x over every other
  fitting one, 2 frames in a row, is shown sure and **locked** (the model's reads no longer move
  it, unless it reads someone else at 50%+ while giving the locked one under 5%, 2 frames in a
  row: units swapped). A unit the panel leaves between names that win by only 4x
  (an extra copy of a champion on my board fits as a copy of anyone there) shows its favourite,
  unverified, rather than "?". Two locked units that swapped hexes swap names when each reads as the
  other, or when the swapped names are 20x likelier by all of both units' guesses, 2 frames in a
  row (the panel counts champions, not places, so it can't tell); a locked name surely read on
  another hex of my board (a bench copy doesn't count) while this one's read gives it under 5%, 2 frames in a row, is released (unknown,
  for the panel to name again). The panel
  shows at most 9 rows, then a "2+" box of hidden traits (read: the panel is then incomplete, so
  a trait of ours missing from it isn't a difference); Collab is skipped (each match gives it to
  a different set of champions, `traitmath.per_game`).
  When the panel can't be made with the locked names (one is stale: Kennen swapped for a bought
  Dr. Mundo the model reads at 0.4 kept Kennen 26 s while Dr. Mundo's own trait showed), it's
  solved again with locked units free, each keeping its name at full weight.
  **A champion's own trait names its unit** (`_unique_names`): one sure panel row of a trait only
  one champion has (Dr. Mundo's, Nunu's...) means that champion is on my board; not shown there
  and exactly one unit read as it (the model's top answer), that unit is it (locked, 2 frames),
  even with the rest of the panel unread. Read as nobody: the unlocked unit whose read gives it
  2%+ and 20x more than any other's (`UNIQUE_P`, `UNIQUE_MARGIN`; Twisted Fate's Tango in the
  owner's first match), or the one unknown unit when every other is locked.
  **The combat recap names my board too** (`recap.py`): after a fight the game shows "<my name> /
  Damage Dealt" over the player list, one row per unit of mine that fought: its champion's
  portrait (matched against the app's champion icons; every champion right in 40 recaps of the
  owner's 5 matches, ranked and Double Up), sorted by damage. A gold scrollbar means the lowest
  rows are hidden (incomplete); a summon's mask reads as no champion. Recap champions are owned
  (roster) and join every unit's guesses in the panel solver; in the planning after a complete
  recap, while my units stand on the hexes they stood on when it began and there is one per
  champion, the likeliest assignment of the recap's champions to my units (`recap.assign`, exact)
  names each unit whose champion beats every other it could be by 20x (locked, 2 frames).
  **The opponent's column** (left of mine, shown while the owner leaves it open: the arrow beside
  it; capture region `recap_opp`): their name (text model) and the champions that fought me. Kept
  per player (`Player.seen`: round, champions, complete; matched to the player list's names)
  until their next one; "Opponent" (a PvE round) is nobody. Fixtures: `tests/fixtures/recap/`
  (only my own column kept).
- **Fixtures**: `engine/tests/fixtures/` (the owner's own screenshots, fine to commit, with a
  .json of what must be read): Tocker's Trials (tockers-*), ranked (ranked-1-4, ranked-3-2:
  frames of the owner's Game 3 recording; ranked-3-2b: a saved live frame with Swain and
  Malzahar, a 3-letter name and a gold-ringed level badge) and Double Up (doubleup-1-3; the names in them are the
  owner's test accounts, no blurring needed). The engine tests run every reader on each at
  720p-4K; `tests/test_tracker.py` checks the phases and the steady boards.
  `SQUIRE_LIVE_FIXTURE` (harness only) makes the Live game page show a fixture's reads.
- **No Python needed on the user's PC:** the PyInstaller folder carries Python, numpy, OpenCV,
  Pillow and the C++ runtime. `scripts/engine/check-clean.mjs` (run by every build; also
  `node scripts/engine/check-clean.mjs dist/win-unpacked/resources/engine`) starts a copy with
  a clean environment and fails if anything loads from outside its folder and Windows, or if
  any binary imports a C++ runtime DLL that isn't in the folder (`engine/scripts/pe_imports.py`).

### What the Live game viewer must track (the owner's list, 2026-12-12)

The goal: for me and for every opponent, name, health, level, gold, board (with positions),
bench, traits, items and augments, so later algorithms can work out the shop pool (how many
copies of each unit are left, roll-down odds, who is going for a 3-star). Only meta data and
these live reads feed those algorithms (never user data). Modes: Ranked / Normal and Hyper Roll
share one layout; Double Up (2v2) and Tocker's Trials each have their own. The engine must tell
the mode from pixels and use that mode's zones (done: "Modes and calibration" above). Built so
far: 1 (round, phase; the round icons' types come from the round number), 2 (my item bench;
a scouted player's item bench; traits computed from the board, not read from the panel), 3
(names, health, level, with memory), 5 (level, XP, gold, the shop; not yet streak or odds), 6
and 7 (my board in planning, my bench in planning and combat; other players: the champions
they fought me with, from the combat recap, no positions), 8 (my augments, look-alikes told apart by the
choice screen's names; not yet the opponent's right-hand row), 10 (green / red, Double Up's
team colours). Not yet: 4 (champion overview), 9 (opponent gold), other players' positions.

1. **Round and phase** (top bar): the stage-round ("3-2") and the row of round icons: card =
   augment round, crossed swords = combat, round gear / star = carousel, creature face (usually
   last) = PvE. An arrow marks the current one. Track the round, every round's type and where we are.
2. **Left side: item bench and traits.** Items not on any unit, and the traits my units make,
   with counts and benchmarks ("3 Prodigy"; traits below their first benchmark are greyed, "1/2").
   Emblems on units add +1 to their trait. When scouting, the same panel shows THAT opponent's
   item bench and traits: record them under that opponent.
3. **Right side: the player list.** Every player (8 in Ranked; 4 teams of 2 in Double Up): their
   in-game name, health and level. A champion overview often covers it: keep the last values
   until it's visible again (memory, "Unverified"). The scouted player's portrait is drawn larger
   than the rest: that's how a scouted board is matched to its owner.
4. **Champion overview** (opens on click / hold, over the player list): the unit's name, cost,
   traits, items and star level. Record it, and use it as a free label for the unit it describes.
   Its other stats (AD, AP, armour...) aren't needed.
5. **Bottom: the shop panel.** My level, XP ("4/20"; at level 10 show "Max", except with Gu
   Feng's Scroll of The Beast on the board: max level 11), gold, win / loss streak, shop odds per
   cost at my level, and the 5 shop cards.
6. **The bench** (9 squares under the board): which unit is in each square (units face the
   camera, idle). Mine always; an opponent's when scouting, matched to the scouted player.
7. **The board** (my half: 4 rows of 7 hexes): units and positions during planning (idle, facing
   the camera). A scouted board shows the opponent's units on a mirrored 4 x 7 grid. In combat
   units move: don't update opponents' boards or positions from combat frames.
8. **Augments**: mine are icons above the floating sword on the left; when scouting or in combat,
   the opponent's are above a similar sword on the right. Track both. Look-alikes (an augment and
   its "+" version share a picture) are told apart by the round they were offered (e.g. Pandora's
   2-1, Pandora's+ 3-2) and by the names on the augment choice screen.
9. **Opponent gold** (when scouting): up to 5 objects behind their augments on the right, each =
   10 gold (3 objects = 30-39; 5 = 50+). The objects depend on the opponent's board skin.
10. **Health bar colours**: Ranked / Hyper Roll / Tocker's: green = mine, red = everyone else's.
   Double Up: team colours assigned per match: mine from my bench units, my teammate's from
   their board, the rest are opponents.

Training data for all of this: the owner's recorded games (all modes, constant scouting, varied
arenas) in `C:\TFTSquireData` (outside the repo; see engine/README.md), plus public videos.
Per-champion counts of how often each champion was seen and recognized go to
`C:\TFTSquireData\reports\`, so the owner knows which champions and comps to play next.

## Adding a new window.squire capability

1. Add the method to `SquireApi` and a channel name to `IpcChannels` in `src/renderer/src/types/api.ts`.
2. Add an `ipcMain.handle` in a file under `src/main/ipc/` and register it in `src/main/ipc/index.ts`.
3. Wire it in `src/preload/index.ts` with `ipcRenderer.invoke`.

## Rules

- **Never capture the owner's real screen during development.** Build and test against screenshot
  fixtures (`engine/tests/fixtures/`); live capture runs only when the owner turns it on and tests
  it themselves. Capture only ever the TFT window, never a whole screen.
- **Riot assets downloaded for the engine stay out of git** (`engine/cache/`). The owner's own
  screenshots may be committed as fixtures.
- **The renderer never uses Node directly.** Everything goes through `window.squire` (preload).
  Keep `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- **All colors, spacing and type come from `tokens.css`.** No hard-coded colors or sizes in
  components or other CSS; add a token instead.
- **Game data lives in `data/`, assets in `assets/`, both organized by set.**
- **Meta data vs user data** (see "Meta data and user data"): users can never change meta data;
  user data never goes in the repo, never into meta.json, and is **never used for training or
  comp suggestions**. Test data never ships as meta data.
- **Every launch starts in user mode; dev mode only through the password** (see "Dev mode and
  user mode"). The main process refuses every meta write while locked: never add a meta write
  that skips `isUnlocked()`, and never add a visible way into dev mode.
- **Never put the GitHub token or the dev password anywhere in the repo, the build, the logs or
  an error message.** They live only in the encrypted setup file on the owner's PC.
- **Never open visible test windows or capture the real screen.** QA and screenshots run hidden
  (offscreen windows, `show: false`, `capturePage` of our own window only). If a bug truly needs a
  visible window, ask the owner first.
- **Keep changes scoped to what the prompt asks.** Ask before adding new dependencies.
- **After each task, explain what changed in plain language.** The owner knows front-end well but
  is new to Electron internals and to Python/ML, so explain those parts clearly.

## Workflow

Prompts are planned in a separate chat and brought here. Each prompt is one focused task.

- When a task works, commit with a clear message.
- **Commit and push on your own** when a task works (the owner's call, 2026-12-12): no need to
  ask before a push. Say what was pushed (commit and message) in the reply.
- **Always ask the owner before a QA run** (`scripts/harness/qa.mjs`, `qa-user.mjs`,
  `qa-dev-access.mjs`; about 25 minutes together), every time, even when the prompt says to run
  QA. Typecheck, build and hidden renders (`screenshots.mjs`) need no asking. When a change
  breaks a QA check, still update the check so the next run passes.
- **Never run `npm run release` unless the owner asks for a release in the prompt.** Releases still
  ask first: when one seems needed, ask with a yes / no question.
