# engine: the Live game screen reader

A Python program the app runs in the background. It finds the TFT window (process list and window
info only) and reads gold, level, XP, health, round, timer, items, augments, units, the shop and
the player list (every player's name, in any language, health and level) from pictures of that
window, works out the game mode itself, and keeps a steady picture of the game: the phase, my
board and bench, and every player's name, health and level (tracker.py).

```
engine/
  squire_engine/
    layout.py        every screen region, as fractions of the window (measured at 16:9), and
                     where each mode puts it (MODES, PANEL_SHIFT; CAPTURE = what the app crops)
    frame.py         a captured frame: the capture areas, rescaled to the 1440p reference, and
                     each reader's region from the current mode's spot (use_mode)
    gold.py          gold: digit template matching (digits drawn from the game's own font)
    numbers.py       level ("Lvl." + the portrait badge, compared), XP, health, round: the same
                     method, Beaufort and Gill Sans (tests/test_numbers.py)
    hud.py           in a match or not: six fixed parts of the match HUD (hud/*.png)
    items.py         item bench (10 slots, far left) + item icons under units' health bars
    icons.py         icon templates and matching (the app's item icons, consumables included,
                     + extra_items.json); look-alike icons grouped (reported as "A or B")
    augments.py      the augment row above the sword standard (tests/test_augments.py)
    shop.py          the shop's 5 cards: art matched against the champions' Team Planner cards
    topbar.py        the round ("3-2") and the timer, found anywhere in the top bar
    players.py       the player list: names (ocr.py), health, level; Double Up's teams; the mode
    ocr.py           one line of text -> a string (PaddleOCR's recognition model, models/ocr,
                     Chinese + English; cached while the line doesn't change)
    choice.py        a "Choose One" overlay (augment choices) on screen
    champions.py     which champion a unit is (models/set-19: the trained model)
    tracker.py       the game so far: phase, players, my steady board and bench (tests/test_tracker.py)
    units.py         units' star level (the marker on their health bar) and where they stand
                     (bench square or board hex)
    stars/           the three star markers (1-3.png): crops of the owner's frames
    confidence.py    the 0-1 confidence every read carries; THRESHOLD = 0.7
    detect.py        is TFT running, every TFT / Riot / League window, which one to capture
                     (WindowPicker: the newest TFT window; tests/test_windows.py)
    reader.py        all readers together, one call per frame; calibrate() works out the mode
    __main__.py      the process the app talks to (stdin / stdout, see below)
    extra_items.json items the app's set data lacks (none now) + the fonts, from CommunityDragon
    hud/             the HUD anchors: crops of the stage 1-5 fixture (the owner's screenshot)
  scripts/fetch_assets.py   downloads extra_items.json's icons and the fonts into cache/
  tests/                    pytest: every reader against every fixture, at several resolutions
  tests/fixtures/           the owner's own screenshots + what must be read from each (.json)
  run_engine.py             entry point for the packaged build
  cache/                    downloaded Riot assets (gitignored, never committed)
  .venv/, build/, dist/     Python environment and PyInstaller output (gitignored)
```

## Setup (once per PC)

Python 3.13 (`winget install Python.Python.3.13 --scope user`), then from the repo root:

```
"%LOCALAPPDATA%\Programs\Python\Python313\python.exe" -m venv engine\.venv
engine\.venv\Scripts\python.exe -m pip install -r engine\requirements.txt
engine\.venv\Scripts\python.exe engine\scripts\fetch_assets.py
```

`npm run dev` then starts the engine from `engine/.venv` when the Live game page opens.

## Commands

```
engine\.venv\Scripts\python.exe -m pytest -q engine\tests      run the tests (a few seconds)
engine\.venv\Scripts\python.exe engine\scripts\fetch_assets.py  download extra icons + the font
node scripts\engine\build-engine.mjs                            build engine\dist\squire-engine\
                                                                (npm run package does this)
node scripts\engine\check-clean.mjs [folder]                    check a build runs without Python
engine\.venv\Scripts\python.exe engine\scripts\session.py <folder> [--frames <out>] [--at <s>]
                                                                replay a recorded match (dev mode's
                                                                Record matches): suspect moments + frames
```

## The installed app needs no Python

PyInstaller packs Python 3.13 itself (python313.dll, the standard library), numpy, OpenCV, Pillow
and Microsoft's C++ runtime DLLs into `squire-engine/`, which the installer ships as
`resources\engine\`. `scripts/engine/check-clean.mjs` (run by every build) proves it: it copies
the build to a fresh temp folder and starts it with a clean environment (PATH = only Windows' own
folders, no PYTHON* variables). The engine reports which Python it runs on and every DLL it
loaded. The check fails unless it's the bundled Python and nothing came from outside its folder
and Windows (the C++ runtime from System32 counts as outside: a fresh Windows doesn't have it).
Then it reads the stage 1-5 screenshot (`--selftest`) and checks the match, gold and bench reads.
Before all that, `scripts/pe_imports.py` reads the import table of every .exe / .dll / .pyd in
the build: each C++ runtime DLL any of them needs must be in the folder (today vcruntime140,
vcruntime140_1 and numpy's own msvcp140; OpenCV has its C++ runtime built in). The Universal C
Runtime (`api-ms-win-crt-*`) is part of Windows 10 and 11, which the app needs anyway.

## How the app uses it

`src/main/live/engine.ts` starts it (dev: `.venv\Scripts\python.exe -m squire_engine`; installed:
`resources\engine\squire-engine.exe`) with `--assets` and `--data` pointing at the app's folders.
It runs at below-normal priority on one thread, so it never competes with the game.

Protocol, one request at a time: the app writes a JSON line; for frames, the raw RGBA pixels of
each region follow it (their sizes in `"blobs"`). The engine answers with one JSON line on stdout
(logs go to stderr). Commands: `hello` (version, the capture areas to crop, the threshold), `detect`
(running, every watched window, the one to capture and why), `read` (mode, hud, gold, level, xp,
health, round, timer, players, choice, bench, units, augments, shop, and `game`: the tracker's
picture of the game), `reset` (forget the tracked game: the app sends it when a match starts
or ends), `quit`. Details at the top of `squire_engine/__main__.py`.

Capture is done by the app, not here: a hidden window streams the TFT window only (Windows
Graphics Capture), crops `layout.CAPTURE` about 2 times a second and sends just those crops.

Which window: a match opens a NEW window next to the lobby's, so the engine never locks onto
one. Each `detect` lists every top-level window of a TFT / Riot / League process (names only,
never pixels) and `WindowPicker` picks the newest visible TFT client window: a match window takes
over the moment it appears (its loading screen too) and the lobby's comes back when it closes.
This rule is provisional until a real match's `live-windows.log` shows what tells the match
window apart (process, title, class); `MATCH_HINTS` in detect.py is where that goes.

Real pixels: the engine is per-monitor DPI aware (`make_dpi_aware`, before any window call), so
window sizes are real pixels at any Windows display scaling, matching the frame bounds and the
captured video. `client_in_frame` gives the capture page the game's place in the captured image.
`tests/test_scaling.py` covers 100-175%. A frame whose crops are all black reports
`frame.black` and an unsure HUD.

## Adding a fixture

Put the screenshot in `tests/fixtures/<name>.png` and what must be read in `<name>.json` (same
shape as `stage-1-5-1440p.json`; keys left out, such as `units`, aren't checked). The tests pick it up and also try it at 720p, 1080p, 1440p and
4K. Only the owner's own screenshots; they are fine to commit.

## Methods, and why

- **Game mode and calibration** (`Reader.calibrate`, every frame): Ranked / Normal / Hyper Roll
  and Double Up share one HUD; Tocker's Trials moves the whole bottom panel (Lvl., XP, Buy XP,
  Reroll, gold, shop) 137 px left (1440p; measured on the owner's recordings and screenshots).
  The app crops those six small regions at both spots (`layout.CAPTURE`: `xp` and `xp@137`),
  the HUD anchors (Buy XP, the chevrons, Reroll, the coin) are scored at both, and the clear
  winner is the layout. Double Up is told from ranked by its player list: long coloured team
  brackets down the right edge (a run of 120+ px of one colour; ranked's portrait rings stay
  under 60). While the panel is hidden (carousel, an augment choice) the last mode stays. Every
  reader then gets its region from that mode's spot, so the readers themselves don't change.
  Window size and Windows display scaling are handled before this: every position is a
  fraction of the game's client area, which the engine finds in the captured image
  (`client_in_frame`, real pixels: `make_dpi_aware`).
- **Round and timer** (`topbar.py`): the top bar is centred and its width depends on how many
  round icons it has, so the whole bar is captured and cut into words of light text: the first
  word that reads "N-N" is the round, the last number is the timer (Beaufort digit templates;
  a word under 0.6 is an icon, not a number). Round correct on every frame tried (Game 3, the
  fixtures, 720p-4K).
- **Player list** (`players.py`): names are lines of white (or gold: me, in Double Up) text on
  dark pills ending at x ~2415; found by rows of letter pixels, read with the text model
  (`ocr.py`, any language; ~10 ms a line, cached while the line's pixels don't change). Health
  and level badges are digit templates at their spots (ranked: the box right of the name and the
  badge under the portrait; Double Up: the team's shared health between the pair, each badge
  above / below). Ranked draws the player whose board is on screen big, with no name: its
  health is read alone (`big`). Names misread a little ("l3gendary" / "13gendary", "Do NØt
  Touch" / "Do Not Touch") are one player in the tracker (likeness 0.75+).
- **Choice overlay** (`choice.py`): only while the bottom panel is hidden, the brightest wide line
  of text near the top middle is read; "Choose One" = an augment (or item) choice.
- **The game tracker** (`tracker.py`), fed every read (the app's `game`):
  - Phase: a new round number starts planning. The game's timer is never used (it speeds up,
    slows down and restarts): combat starts once the units show it two frames in a row (PvP:
    any enemy bar next to my units, which never happens in planning; PvE: a minion on my half,
    or two of my units off it, or my only one: a single unit off it while others stand on their
    hexes is one being dragged, and a false combat would freeze the board until the next round). Carousel rounds (1-1 and every x-4 from stage 2)
    are "carousel"; "Choose One" = "choice".
  - My board: only in planning, one slot per hex. My bench: in planning and combat. Combat
    hides the bench's health bars, so the reader then also reads each bench square with the
    champion model at its usual bar spot (`units.probe_bench`, `PROBE_BAR`): on the owner's
    frames empty squares read 0.07-0.11 and units 0.79+ (below 0.2 = empty, from the model's
    0.4 = sure, between = can't tell, the square keeps what it had). In planning, squares with a
    unit are read that way too when their bar is missing (it goes a moment before combat shows).
    The engine sets `Reader.bench_probe` from `Tracker.probe_slots()` before every read.
  - Units: a champion shows after 2 sure reads in a row (`CONFIRM`), is replaced the same way,
    and leaves after 3 frames in a row with its spot empty (`EXPIRE`). A shown unit the reads
    keep calling someone else for 8 frames (`DOUBT`), or a unit there but never read surely
    (`UNKNOWN_AFTER`), is shown as unknown rather than wrong. Items on a unit and augments update
    one by one: a sure read replaces, an unsure one keeps a sure value that was there, else it's
    kept as unverified (look-alikes with the reader's "A or B").
  - Players: every name, health and level from the list. Ranked never lists me while my board
    is on screen (I'm the big entry, no name): the one name only ever seen away from it
    (scouting) is mine. Double Up draws my name in gold. Other players' boards aren't tracked.
  - Minions: enemies in a PvE round (stage 1, every x-7, all of Tocker's Trials) are counted as
    minions, never given to a player (the app shows a minion token: CommunityDragon's TFT stage
    icon `large_galaxies_minions.png`, `assets/set-19/minion.png`).

- **Gold: digit template matching**, not OCR. The number is always the same font (Beaufort for
  LoL Bold, which the game ships; fetched from CommunityDragon) on the same plate, so each digit
  is cut out and compared with the 10 digits drawn from that font. A few milliseconds, no OCR
  dependency, and it can only answer with digits.
- **Level, XP, health, round** (`numbers.py`): the same method on their own plates. Beaufort for
  "Lvl. 5", the portrait badge, health and the round ("1-7", the dash found by its shape); XP
  ("4/20") is Gill Sans MT Pro Medium (`ui_shared/content/fonts/gillsans/font_spiegel/` on
  CommunityDragon, the closest of the game's fonts: 0.86-0.97). The level is read twice, bottom
  left and on my portrait's badge: same number = sure; different = uncertain, the "Lvl." one shown
  and both reads kept; only one = at most 0.75. Small windows: Gill Sans's "1" is a plain bar and
  its "/" a thin stroke, a pixel wide at 720p, so XP also looks at a fainter brightness for
  characters the normal cut lost, tells "1" from "/" by slant (a slash leans), and finds a slash
  too dim to see by the one gap with ink in it. Narrow glyphs are padded before matching (a bar
  stretched to the grid is a flat block). Health is read where Tocker's Trials puts it (the plate
  left of my portrait); a normal game's player list isn't measured yet. The badge touches the
  window's right edge: a 2-digit "10" may be cut off (not seen yet). Tests: the owner's frames
  (1-1, 1-7, 1-5) plus numbers drawn into the 1-7 frame in the game's fonts (health 3, 9, 47, 61,
  88, 100; XP 0/2, 1/2, 10/20, 12/36, 71/84; levels; a disagreeing badge; rounds), each at
  720p-4K and at 2560 x 1440's 125-175% sizes.
- **Items: colour template matching** against every item icon at a few sizes (the game draws some
  icons' art smaller in their frame), after a quick thumbnail pass narrows ~150 icons to 16. A
  slot that hasn't changed since the last frame keeps its result.
- **Units' items** are found from the health bars: a dark navy frame (always the same colour) with
  a green or red fill. Items sit at a fixed spot under the bar's right end.
- **In a match** (`hud`): the TFT client process is the same in the lobby and in a match, so only
  pixels tell. Six parts of the match HUD that never change are matched in a small window around
  their fixed spot: the coin left of the gold; "Buy XP", the XP chevrons and the Reroll arrows;
  the three menu buttons top right and the player list's two tabs. Two or more found = a match;
  none = no HUD (the other readers are then skipped); one = unsure. On the fixture: 0.96-1.0 at
  the spot. Non-HUD images (the app's splash art, a black frame, the fixture with all its HUD
  covered) score at most 0.52 (coin, threshold 0.9) and 0.59 (the others, threshold 0.75). Tests
  imitate level 10 (Buy XP blank: 4 found), under 4 gold (buttons greyed: all 6), the shop gone
  (3) and knocked out with the bottom HUD gone (menu + tabs: 2), each at 720p-4K. The app ends a match only after 30 s without the HUD (src/main/live/index.ts).
- **Health bars: green = your unit, red = an enemy's.** In Double Up my units' bars are my
  team's colour (yellow on the owner's screenshot; purple, cyan or pink for other teams:
  `items.TEAM_FILLS`). Which one is mine is told by my bench (`items.my_team`: every bar of a
  team colour is found, and the colour 2+ bench bars share is mine for the match); the player
  list's gold name only when the bench is empty. The "is there an item" check under a bar
  looks for the item frame's dark line on its left, right and bottom (a 35 px box at 1440p), so
  light-rimmed icons such as emblems still count after rescaling.
- **Confidence** = half "how good is the best match", half "how clearly does it beat the
  runner-up". Under 0.7 the app shows the read as uncertain.

- **Augments** (`augments.py`): in Tocker's Trials the chosen augments float in one row of small
  near-black tiles above the sword standard, left of the board, centred on x 680 (1440p): 0 at the
  start, up to 5, the row growing both ways. A tile is 50 px, 52 px apart; the icon is drawn about
  58 px big behind it and clipped, so the tile's inside is matched against every augment icon at
  56-60 px (thumbnails shortlist 8 of ~345 first). Layout: the most tiles whose every slot holds
  a dark tile with an augment in it. On the owner's frames: Deadlier Blades 0.94 (next 0.35).
  Many augments share one picture with their "+" version or their Circlet / Crown (46 groups):
  read as "A or B", uncertain (at most 0.6). An unchanged tile keeps its result (~0.1 ms). A
  normal game's arena isn't measured yet. Tests: the owner's frames (0, 1, 2 augments) plus rows
  of 0-5 drawn into a frame the way the game draws them, at 720p-4K and 125-175% scaling.
- **Shop** (`shop.py`): the 5 cards at the bottom, art 255 x 145 px (1440p), 269 px apart. The
  right 150 px of a card's art is the champion's Team Planner card (the app's
  `champions/planner-cards`) at 150 px, give or take ~10 px sideways, so that part is matched
  against all 94, in grey (unaffordable cards are drawn grey) at half scale: ~3 ms a card. On the
  owner's frames the right champion scores 0.71-0.93, the runner-up at most 0.65; no two
  champions' cards look alike (0.69 at most). Empty slots are flat (std ~6). An unchanged card
  keeps its result. Tests: 4 shops (one greyed, two slots bought) at 720p-4K.
- **Star level** (`units.py`): the marker at a health bar's left end: bronze chevron (1), silver
  diamond (2), gold double chevron (3). Matched by shape (brightness, so the floor's colour
  behind it doesn't matter) against one example of each (`stars/`, cut from the fixtures). All
  36 bars in the fixtures right at 720p-4K, the right shape 0.15+ ahead.
- **Where a unit stands** (`units.py`, `layout.BOARD_ROWS` / `UNIT_BENCH_*`): my half of the
  board is 4 rows of 7 hexes, each row with its own pitch (perspective), measured on the owner's
  screenshot with every hex outlined; the bench is 9 squares under it. A unit stands ~33 px left
  of its bar's right end and ~97 px below its top (taller champions have higher bars: Swain's and floating Malzahar's
  sit up to ~80 px higher). So the row is picked mostly by column fit (alternate rows are offset
  half a hex, so x tells a row's parity), plus a small cost for standing below a row and a
  bigger one for standing above it (`place`); bench vs board is clear. Red bars get a hex too: on a scouted board the
  owner's units are red and stand on the near half.
- **Speed**: a whole read is ~105-115 ms of CPU at 1440p on consecutive frames (Game 3): units
  ~60 ms (the bar finder ~30 ms on uint8 masks from OpenCV; the champion model and the unit item
  matching skip a unit whose crop hasn't changed since the last frame), the player list ~14 ms,
  the rest ~25 ms. So the engine tops out at ~8 reads a second; the app skips frames while it's
  busy. The capture pipeline and its costs: the main README, "Live capture".
- **Trait panel cross-check** (`traitpanel.py` reads the game's panel, `traitmath.py` counts
  ours): the panel's rows sit at fixed steps (71.2 px at 1440p) in the same spot in every mode.
  Text is found with a white top-hat (bright strokes on the pale or dark pill, whatever the
  arena behind), each row's name line read by the text model from its count box on: a leading
  number (or "I") is an active trait's count; inactive rows' "n / m" line is checked against
  the trait's first breakpoint (m), so a slash read as 1 or 7 is still understood. A row only
  counts as sure when its name matches a trait exactly (or n / m checks out). Uncached, a full
  panel is ~250 ms of the text model, so a frame reads at most 3 new rows (`MAX_NEW_LINES`),
  the rest from the cache. On the fixtures (4 x 4 sizes, 108 rows): no sure read wrong, 12 unsure
  (mostly 720p). The comparison (`TraitCheck`) only flags a difference after 4 planning frames
  in a row; it never edits the board. Lessons from the owner's first recorded game (2026-12-15):
  the "2+" box under the 9th row (hidden traits: the panel is incomplete), one-champion traits
  read "1 / 1", a box "1" the text mask keeps only the top of (narrow against the line's height),
  name and "n / m" lines joined by glow beside the pill (cut at the emptiest row), names with
  stray letters ("DiscoDo"), and Collab, given to different champions each match (skipped).
  `tests/fixtures/panels/` holds those panels.

## Training data (recorded games)

Recorded games live outside the repo in `C:\TFTSquireData` (its README.txt has the layout);
nothing from there goes in git. The training scripts are in `training/` and are never
packed into the app:

1. Frames: `ffmpeg -hwaccel cuda -i <video> -vf fps=1 -q:v 2 <work>\frames\f%05d.jpg`
   (`C:\TFTSquireData\work\<game>\`).
2. `python -m training.process_video <work> [--mode ranked|tockers]` (engine venv): every
   frame's shop, health bars, star levels and places; unit crops go to `crops\units\<game>\`,
   the reads to `<work>\reads.jsonl`. Ranked / Hyper Roll's bottom HUD sits 137 px (1440p)
   right of Tocker's Trials'.
3. `python -m training.purchases <work> [--mode ranked|tockers]` (engine venv; needs the
   video in `<work>`): every stretch of seconds where a shop card went flat-empty is cut again
   from the video at 15 fps and re-read. A buy (a card flat-empty for 3+ frames, shop open)
   is paired with a landing flash: a bought unit lands with a yellow-white glow at its feet
   for ~0.5 s (`glow` in process_video.py; idle units read 0-0.04, a landing 0.06+). Each
   flash goes to the most recent buy before it (real landings come 0-1 frames after; a buy
   that merges into a 2-star never lands, and pairing in order handed it the next buy's
   unit); flashes in the same frame go to buys in order, leftmost slot first; a flash two
   buys could own (2 frames apart or less) is dropped, not guessed.
   Bench slots aren't trusted (a hovered shop card's tooltip covers slots 3-7). The unit is
   then followed in its slot while it looks the same, through the window and on at 1 fps.
   Writes `<work>\labels.jsonl`, `buys.jsonl` and `buys_skipped.jsonl` (with reasons); the
   15 fps crops go to `crops\units\<game>_hf\`.
   **Check every game before training:** `python -m training.review_sheets <work>` draws
   each buy (grouped by champion) beside the champion's splash art in
   `reports\review\<game>\`; a row that doesn't match its splash is a wrong label.
4. `python -m training.label_purchases <work> [<work> ...]`: the per-champion report
   `reports\champions.md` / `.json` (in shop / bought / labelled, characters recognized and
   memorized = 30+ labels). Uses purchases.py's labels when `buys.jsonl` exists, else its own
   1 fps rule (one card gone + one new bench unit in the same second; misses most buys).
5. `python -m training.embed_crops <work>` (training venv, `C:\TFTSquireData\venv-train`:
   PyTorch + timm, GPU): DINOv2 features for every crop and label candidates spread from the
   purchase labels (`propagated.jsonl`), for review only: look-alike units still get mixed up.

Board units come later: first a champion model is trained on the bench labels, then it
suggests board units, checked on review sheets before they count. `training/board.py` is the
groundwork, not run in the pipeline yet: `still_frames` picks the buy phase with units
standing idle (no damaged bar = no fight, 6 s before a fight's first damage dropped; after
a fight nothing until the blank before units return to their spots; every unit on my half;
the unit being dragged left out), and it follows units spot to spot. Following moves alone
named no board unit in game 1 (several moves at once, bar heights shifting after fights).

### Champion model

The engine names each unit with a small image model (`squire_engine/champions.py`); these
three steps make it, from `engine/`:

1. `.venv\Scripts\python.exe -m training.dataset`: every checked label (purchases with
   `manual\relabel.jsonl` applied, plus `manual\labels.jsonl`) into
   `C:\TFTSquireData\train\manifest.json`, split by game: a champion seen in 2+ games has one
   whole game held out for testing; one seen in one game only has its latest batches (else the
   last 20% of its crops) held out.
2. `C:\TFTSquireData\venv-train\Scripts\python.exe -m training.train [--epochs 20] [--all]`
   (GPU): MobileNetV3 (ImageNet weights, timm) on the 200 x 200 crops at 160 px, ~2 min on the
   RTX 5070. Writes `train\run-<time>\` (model.pt, report.json: accuracy per champion on the held-
   out crops, mix-ups, every wrong crop). `--bgmix` (0.6 used): the share of crops whose
   surroundings are swapped for another crop's, keeping a soft ellipse around the unit. Without
   it the model learned arenas and bench spots (89% on held-out crops, 87% on unseen games: Karthus
   on Jhin's spot read Jhin); with it 99.2% (99.4% on unseen games). `--all` trains the
   shipped model on every crop (its report's accuracy then means nothing).
   `--items <share>`: that share of crops gets 1-3 real item icons pasted where the game draws a
   unit's items (`paste_items`): the crops are mostly early-game purchases with no items, so a
   unit carrying items read unsure or wrong (Illaoi 0.91 bare, 0.22 with two items; a 2-star
   Amumu with items as Kobuko). The report adds `valItems` (the held-out crops, each given
   items) and `live` (below). `--seed`: runs differ by 1-2% on held-out games, so compare a
   setting over a few seeds before trusting it.
   `--size <px>`: the model's input size (160; 200 = the crops' full resolution). `--balance`:
   rare champions are sampled more, weight 1 / count^balance (0.5; 1 = every champion equally).
   `--zoom <max>`: a third of the crops are zoomed in up to that much about the body (bigger 2- /
   3-star units). Over two seeds each (2026-12-16, 17,311 crops): size 200 held-out 95.6% vs
   94.9% at 160; balance 0.75 and zoom 1.3 no better (94.2%, 94.8%).
   **Labels from recorded matches** (dev mode's Record matches): `python -m training.replay_session
   <session> <out>` replays a match through the engine (planning frames, 1 a second, idle
   priority), then `python -m training.trait_labels <out>` names my board units with the game's
   trait panel as the referee: among each unit's top 8 guesses, the champions whose traits equal
   the panel's counts exactly (Collab skipped; with a "2+" box, the hidden traits' number), kept
   only when that answer is 20x likelier than any other consistent one for that unit. Corrections
   the model was 30%+ sure against are dropped. Check the per-champion sheets by eye, then add them
   to `manual\labels.jsonl` (source "trait-solver", folder `crops\units\live01` etc.). The
   owner's first recorded match (live01, ranked) gave 892 labels, 140 of them correcting the
   model (Shyvana -> Leona, Rell -> Zeri: Zeri's only earlier labels were one unit on one arena).
   Recordings are used for training only with the owner's say-so (given 2026-12-15 for these).
   The model shipped 2026-12-15 adds them (no item pasting): on the owner's second recorded match,
   never trained on (Double Up, 58 trait-checked units), 72% right vs the old model's 69%.
   The owner's third recorded match (live03, ranked) added 574 more (Leona -> Thresh, Renata ->
   Jhin, Vayne / Jax -> Katarina). The model shipped with it uses `--items 0.3`: on match 2, sure
   and right 60% vs 45%, one more sure-wrong read (4, the extra one at 0.4), and its board's
   traits closer to the game's panel (off by 8.1 vs 8.7 on average). Compare candidates on an
   unseen match by the units the app would name (sure and right, sure and WRONG), not only by
   "right": unsure reads show as "?" anyway.
   **Live test** (`C:\TFTSquireData\live-test\`, labels.json): my units cut from the owner's
   Save last frame PNGs and named by eye; every run is scored on them (right, sure and right,
   sure and WRONG, the true champion's confidence with and without items). A test set only:
   never trained on.
3. `venv-train\Scripts\python.exe -m training.export <run folder>`: float16 ONNX +
   `champions.json` (classes, input size, crop offset, `certainAt`) into
   `squire_engine/models/<set>/`, checked against PyTorch on the CPU. Commit both files.

**Whole-engine replays** (`training.replay_full`, `training.score_replay`): a recorded match run
through the reader AND the tracker exactly as the app runs them (2 reads a second, bench probes,
the trait panel, the roster and the panel's locks), then scored as the page would have shown it:
how often my board's traits equal the game's panel, and what was shown for every unit the
trait solver named (right / wrong / unknown). `--model <folder>` swaps the champion model (score
a match with one that never trained on it), `--start` / `--seconds` replay a stretch,
`--labels <folder>` saves the crops of locked units (named by the panel or by a buy, bench
included) as labels to check and add. The recorded video has a variable frame rate: always take a
frame's time from the video (`CAP_PROP_POS_MSEC`), never frame number / fps.

`tests/test_champions.py` checks the owner's Tocker's screenshot (units checked by eye against
the card art); `scripts/engine/check-clean.mjs` checks the packaged engine names a champion.
User data is never used: only the labelled recordings and public videos above.

## Screen shapes

Everything is measured on 16:9 and stored as fractions of the window, so any 16:9 size works
(tested 720p to 4K). Other shapes are flagged (`aspectSupported: false`) and every read is
capped below the threshold, so they show as uncertain instead of wrong:
- **Ultrawide (21:9, 32:9)**: the HUD (gold, item bench, traits) probably stays anchored to the
  edges or a centred 16:9 box while the board widens, so width fractions point at the wrong
  place. Needs an ultrawide screenshot to measure.
- **16:10**: the extra height probably goes above / below the board; height fractions shift
  slightly. Needs a 16:10 screenshot.
