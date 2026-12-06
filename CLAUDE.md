# TFT Squire — read this first

## What it is

TFT Squire is a personal Teamfight Tactics companion app for Windows. It has two sections:

- **Comps**: Team compositions (a tier list of comps, items and augments, plus best in slot), a
  team builder, and a comp overview page (units, augments, items, conditions, stats, stages).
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
  window.ts                 frameless window: title bar controls, remembered size/position,
                            the close handshake with the page (unsaved Team builder work)
  paths.ts                  where data/ and assets/ are on disk (dev vs installed)
  log.ts                    file logger -> %APPDATA%\TFT Squire\logs\main.log
  ipc/                      IPC handlers, one file per area; ipc/index.ts registers them all
  asset-protocol.ts         serves assets/ to the page as squire-asset:// URLs
  updater.ts                electron-updater setup
src/preload/index.ts        exposes window.squire (implements SquireApi)
src/renderer/index.html     page entry (has the Content-Security-Policy)
src/renderer/src/
  main.tsx, App.tsx         React entry + routes; App = title bar, splash background, sidebar,
                            page, toasts, dialogs, draft restore on launch, close handling
  routes/<page>/            one folder per page (+ its own CSS): tier-list (shown as "Team
                            compositions"), builder, comp-overview, live-game, help, settings
                            (help is title-only; settings holds only the TEMPORARY Preview
                            options card: design versions the owner clicks through, empty board
                            hexes and the Live game icon, lib/preview-options.ts; remove it and
                            the unused versions once the owner picks)
    tier-list/              tabs: CompsTab (tiled + row views, comp drag and drop), RankedTab
                            (items + augments), BisTab (champion grid + detail); TierRows;
                            comp-moves (what a move changes)
    builder/planner/        Team builder pieces: state (doc + undo), comp (save format),
                            share (team codes), dnd (drag and drop), the cards (Pool,
                            TraitList, Board, DetailCards: Item priority + Comp stats),
                            CompsDialog, tooltips. OverviewDetails + Pickers are kept for a
                            coming editor but not shown anywhere right now
  components/               shared UI: Sidebar, PageHeader, TitleBar, Background (splash), Toast,
                            Modal, Dialog (branded confirm / alert / prompt / choose), Select,
                            Slider, ContextMenu, tooltip (portal), tips (tooltip bodies), game
                            (hexes, chips, tiles, status badges, HexBoard, board star rule), ConditionChip,
                            icons, SegPill (sliding pill of segmented controls), Floating
                            (anchored dropdowns / popovers on <body>)
  lib/                      helpers: assets (assetUrl), backgrounds (THEME_SPLASH + framing),
                            set-data (loaded set, shared), comp-format (normalizeComp, labels,
                            carryUnit, deriveItemPriority), game/ (trait math, item rules),
                            use-comps, last-comp, leave-guard, draft, time
  styles/tokens.css         ALL colors, type, spacing, radii, glass recipes, sizes
  styles/global.css         base, background sweep, app shell (imports the two below)
  styles/components.css     cards, buttons, chips, fields, modals, toasts, tooltips
  styles/game.css           hexes, trait badges/chips, augment tiles, hex board, tooltip bodies
  types/                    shared TS types: game.ts, comp.ts, tier-list.ts, api.ts (SquireApi +
                            IPC channel names)
src/renderer/public/        favicon.svg (the helmet)
data/sets/<set-id>/         game data per TFT set (generated by the harvest + overrides.json;
                            item-tags.json and best-in-slot.json are hand-maintained)
data/comps/                 shipped comps, one JSON file per comp, matches the Comp type
data/tier-lists/            shipped item / augment rankings, one <set-id>.json per set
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
scripts/harness/            dev-only test harness: screenshots.mjs, qa.mjs, splash-check.mjs,
                            overflow.mjs (finds text past its box), fixtures/comps (incl.
                            stress-test.json: long names, unbroken text, every list full)
assets/<set-id>/            harvested images per set; logo/ = the set's logo (hand-placed,
                            shown on Team compositions; sets.ts adds it as manifest.logoPath)
assets/brand/               logo files: Sidebar_Lockup.svg (sidebar), Icon.svg (app icon), helmets
assets/backgrounds/         set-wide splash images (Tier list / Live game backgrounds)
scripts/harvest/            dev-only harvest script (see "Harvest pipeline")
engine/                     future Python screen-reading engine
build/                      electron-builder resources (icon.png, rendered from assets/brand/Icon.svg)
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
  `champions/splash` WebP (the set's own art, 512px crops), `champions/splash-full` WebP (full
  backgrounds: the set's own art, ~1006×596), `champions/planner-portraits` + `champions/planner-cards` WebP (the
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
  3b. **League of Legends Wiki** (wiki.leagueoflegends.com, `scripts/harvest/tft-wiki-splash.ts`):
     the set's own champion art, uncropped and wide (~1006×596), from "Category:TFT champion
     skins" (read-only API + image files, honest User-Agent). The harvest finds each champion's
     file by comparing thumbnails with the set's 512 art (file names don't say the set) and
     computes the face position (`splashFocus`) from where the crop sits. Low-confidence matches
     are listed in the report: check them with `scripts/harness/splash-check.mjs`.
     Fallback if that download fails: **League of Legends splash art** (`lol-splash.ts`,
     CommunityDragon CDN / Data Dragon, 1215×717, League art, not the set's).
  4. **CommunityDragon client data** (`tftchampions-teamplanner.json`): each champion's number in
     the in-game Team Planner code (`teamPlannerCode`). New sets can be missing (Set 19 is).
  5. **`data/sets/set-XX/overrides.json`**: hand-maintained fixes and gap-fills (champion traits,
     roles, Team Planner codes, trait breakpoints + effect text + origin/class type, augment tiers,
     item kinds/recipes/rules, and each champion's background framing: `splashFocus` = correct
     the face position the harvest computed (check with `scripts/harness/splash-check.mjs`),
     `splashWiki` = force a wiki file, `splashFlip` = mirror it, `splashSkin` = fallback skin). Documented at the top of `scripts/harvest/overrides.ts`; `_sources`
     and `_flags` inside it list where the research came from and what's uncertain. Not shipped in
     the installer.
- The app reads sets via `window.squire.sets` and shows images through the `squire-asset://`
  scheme (`src/main/asset-protocol.ts`, `assetUrl()` in `src/renderer/src/lib/assets.ts`).

## Comps: where they're saved

- **Shipped comps** live in `data/comps/` and ship with each release. In dev (`npm run dev`) the
  Team Builder's autosave (and Tier list moves) write here, so the owner's comps get
  committed. The test harnesses point the main process at a temporary copy
  (`SQUIRE_SHIPPED_COMPS`, dev only) and never touch it.
- **User comps**: in the installed app, autosave writes to `%APPDATA%\TFT Squire\comps\`
  (`app.getPath('userData')`), never the install folder (updates replace it). Shipped comps are
  read-only there (the first change saves a user copy). Uninstalling keeps user comps.
- Code: `src/main/ipc/comps.ts`. Never show file paths in the UI.
- **Saving in the Team builder:** everything autosaves ~1 s after the last change; there is no
  Save button. A new comp gets its file as soon as it has one unit (an empty one isn't saved).
  Leaving (sidebar, another comp, New comp, paste, closing the app) saves first and never asks;
  only an unsaveable change (invalid stat field) asks "Leave without saving?". Comps are deleted
  in My comps (trash + branded confirm; deleting the open comp clears the board). In dev this
  means experiments land in `data/comps/`: delete them there before committing. While anything
  is unsaved, a draft sits in `%APPDATA%\TFT Squire\drafts\builder.json`; the next launch offers
  to restore it.
  Closing the window: `src/main/window.ts` holds the close and asks the page
  (`lib/leave-guard.ts`).
- **Tier list moves:** drag a comp to another tier or place (Alt+arrows on the keyboard), saved
  right away through `window.squire.comps.setTiers` (the same `tier` the builder's Comp stats
  edit, plus `order` inside the tier). Ctrl+Z / the toast's Undo undo it. Installed app: moving a shipped comp saves a copy with
  the same id on this PC, which then wins over the shipped one.
- **Format:** `Comp` in `types/comp.ts` (format 7: format 3 added trend, level 9 adds, early /
  flex units, alt builds, augment path, stage notes; format 4 adds `order`; format 5 has one
  carry and the derived item priority (older files: the champion heading the old item priority
  rows becomes the carry); format 6 drops the X tier "hits at" (`hitTier`); format 7 drops `core` (only the carry is
  marked) and uses TFT Academy's six playstyles: 1-Cost Reroll, 2-Cost Reroll, 3-Cost Reroll,
  4-Cost Fast 8, Fast 9, Lose Streak (`reroll1/2/3`, `fast8`, `fast9`, `loseStreak`; old
  "standard" becomes not set)). `normalizeComp()` in `lib/comp-format.ts`
  upgrades older files on read (main process), so pages only see current-format comps.
- **The Team builder is the comp's edit mode.** Everything the Comp overview and Tier list show
  is edited there; don't add overview-only fields without a way to edit them in the builder.
  Exception for now (Layout round 2, the owner's call): Strong augments, How to play (conditions
  + notes) and the Overview details extras (difficulty, augment path, level 9 add, early / flex
  units, alt builds, stages) aren't editable in the builder until a new editor is added; their
  data stays in the files and shows on the Comp overview. Comp stats has tier, playstyle (the
  Team compositions filter), trend, the stats (typed by hand) and play rate; Playstyle (two rows
  of three, one control), Trend and Play rate are segmented controls with a sliding pill
  (`components/SegPill.tsx`); clicking the active option clears it. The Comp overview's Stats
  card shows the same fields.
- **Carry:** one per comp, the crown on a board card (always shown, dimmed until chosen). It's
  `carry: true` on that unit in the file. It picks the comp's icon (Team compositions), the
  splash on the builder and overview, and leads Item priority. No crown: the first unit with
  items, then the first unit (`carryUnit()` in `lib/comp-format.ts`).
- **Item priority** isn't edited: it's the items equipped on the board, the carry's first (in
  equipped order), then the other units' in slot order, each once (`deriveItemPriority()`).
  Saved as `itemPriority: string[]` so the file reads on its own. The builder card shows at
  most 9 on one row (`pickItemPriority()`: carry first, then at least 3 tank and 3 damage
  items when the comp has them, then board order) and "+N" opens the full list. Tank / damage /
  utility come from `data/sets/<set-id>/item-tags.json` (hand-maintained, `_unsure` lists the
  judgment calls; loaded into `item.tag` by `src/main/ipc/sets.ts`).
- **Item / augment tier lists** (Team compositions > Items / Augments) are ranked by hand with
  "Edit tiers": dev saves to `data/tier-lists/<set-id>.json`, the installed app to
  `%APPDATA%\TFT Squire\tier-lists\` (wins over the shipped file). Code: `src/main/ipc/tier-lists.ts`.
  Each tab has its own last-edited time (`itemsUpdatedAt` / `augmentsUpdatedAt`, the "Updated"
  chip; "Not ranked yet" before the first edit).
- **Best in slot** is set by hand, per set, in `data/sets/<set-id>/best-in-slot.json` (the app
  only reads it; the main process loads it into `set.bestInSlot`, `src/main/ipc/sets.ts`):
  `{ "champions": { "<championId>": { "name": "…", "top": [3 item ids], "builds": [[3 item ids], …],
  "items": [item ids] } } }`: `top` = the three items the grid shows (in order), `builds` = full
  3-item builds best first, `items` = single items best first. `name` is only for reading the
  file; unknown ids are skipped; a champion with empty lists shows "No builds yet". Only the grid
  scrolls (no visible scrollbar; wheel, keyboard and drag), ending level with the sidebar's bottom.
- **Team codes** (`src/renderer/src/routes/builder/planner/share.ts`): Copy puts the in-game
  Team Planner code on the clipboard (`02` + ten 3-hex-digit champion codes, `000` = empty, +
  the set suffix such as `TFTSet19`; champions only). Right-click Copy (or its small arrow) for
  the TFT Squire code (`TSQ1.…`, champion/item ids plus the set id), which keeps stars, items
  and positions. Paste reads the clipboard and accepts both; anything else flashes a paper outline.

## Design system

**Match `docs/reference/redesign/`** (the four 1920×1080 screenshots; the HTML in `mockups/` has
the exact sizes and markup, but isn't runnable and isn't copied into the app).

- **Look:** medieval. Black base (`#000000`), paper accent (`#E8DCC8`) with tan (`#C8A58D`) as
  secondary. Plain glass panels (black at 50%, 12px blur, faint paper border, 14px radius). A
  full-window splash image sits behind everything with a black fade from the left. Selected
  states and primary buttons are paper with ink text. Other color only comes from game
  meaning: unit cost, trait level, tier, status badges. 7-cost units are prismatic: their rings,
  borders, dots and cost bars use `--cost-7-fill` (= `--prismatic-gradient`), so draw cost edges
  as a background (`var(--cost-fill)`), not a border color. **Red only means "falling"** (the only
  other red is the title bar's close button on hover, `--c-close-hover`). Errors, invalid fields
  and the bad-paste flash use paper (`--c-alert`, `--alert-*`). Tiers are the loudest thing.
- **Window:** frameless with our own title bar (`components/TitleBar.tsx`): a transparent drag
  strip with minimize / maximize / close top-right, a glass-border outline when not maximized,
  native resize, Aero Snap and double-click to maximize; size and position are remembered.
  The window buttons sit on a small glass pill so they read on light splash art.
  Launch screen: black with the lockup (`index.html` #boot) until the set data loads.
- **Shell:** collapsible glass sidebar (232px, 16px from the window edges; collapsed = icon rail,
  remembered in localStorage): Team compositions, Team builder, Live game; Help and Settings at
  the bottom. The Comp overview has no link (it opens from a comp; its back button returns). Page header = small glass chips (patch, updated) over the
  uppercase title `FIRST ▸ SECOND` (second half in tan), `components/PageHeader.tsx`. The chip
  row is always reserved (Help and Settings have no chips), so every title sits at the same
  height. Team compositions' title follows the tab: TEAMS ▸ TIER LIST, ITEMS ▸ TIER LIST,
  AUGMENTS ▸ TIER LIST, and BEST IN SLOT (one color, no arrow). Live game: Patch + "Live for
  00:00" (placeholder).
- **Open space on the right:** the sidebar + page content take `--content-share` (80%) of the
  window width on every page (one value in tokens.css; `.page` in global.css). At 1920 wide
  every page ends at x 1536; ultrawide windows keep 16:9 proportions and get more splash.
- **Fixed card sizes:** cards get their size from the layout, never from their content (Team
  builder: `--tb-*` tokens; pool and traits fixed, the board column takes the rest). Content
  adapts: board cards and hexes scale with the board card (container query units), Item
  priority icons shrink to fit 9 on one row, lists scroll inside their card.
- **Board view:** stars sit on a small dark pill over each hex's top point: always for a 3-star
  unit, for 1- and 2-star units only while the unit (or its pill) is hovered (`useHoverStars` in
  `components/game.tsx`, a short grace period so moving onto the pill never flickers; the Comp
  overview's Positioning uses the same rule). Items sit inside the hex's bottom point; both in an
  overlay layer above every hex (`HexBoard`'s `overlay`). A hex only takes clicks inside its
  visible shape. Rows interlock almost like the in-game board (`--hex-row-extra-share`). Empty
  hexes: faint black glass, a paper hairline edge and paper corner ticks (`EmptyHexMarks`),
  lit up on hover / as a drop target; the same in the Comp overview.
- **Backgrounds** (`lib/backgrounds.ts`, `components/Background.tsx`): the image always covers
  the window (never an uncovered strip) and is placed by a focus point, not translated. Tier
  list / Live game / Help / Settings: the set-wide splash (fixed: Sky arena, zoom 110%, focus
  50/50; `THEME_SPLASH`). Team builder / Comp overview: the carry's full splash
  (`champions/splash-full/`), its face (`splashFocus`) placed in the middle of the open space,
  enlarging past cover only as needed (max `--splash-max-zoom`); then the 512 set art; then the
  set-wide splash. Splash dim 20% (champion) / 0% (set) under a black fade: strength 80%, reach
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
  (empty / half / full boards, the stress-test comp) at 1280×720, 1600×900, 1920×1080,
  2560×1440 and 3440×1440 and prints where each page's content ends and any overflow;
  `scripts/harness/qa.mjs` runs the Team builder checklist, carry crown, Item priority (9 cap,
  +N, tank / damage), card sizes with 0-12 items, every star and item on a full board,
  autosave / draft restore / delete, Team compositions (both views, drag and drop), Best in
  slot (hand-set file, fixed header, scroll area edge), the segmented controls, + New comp,
  hover-only board stars, the overview's three-row traits (1 / 10 / 16 traits), equal title
  heights on every page, the comp migration, Help / Settings / fixed theme, the layout check (`overflow.mjs`
  LAYOUT_JS: nothing outside its card, nothing taller than its box, no overlapping clickables)
  on every page at five sizes, and the branded-UI checks, with real mouse/keyboard input (about
  20 minutes). Look at the screenshots yourself too; `scripts/harness/splash-check.mjs` renders every champion's background (with the real
  page on top) and a contact sheet. See the comments at the top of each for how to run them.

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
