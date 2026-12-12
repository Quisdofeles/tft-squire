# TFT Squire

A free, personal Teamfight Tactics companion app for Windows: a comp tier list, team builder and
comp overview, and a live tracker that reads the game window's pixels (see "Live capture"). No
Overwolf, no Riot API.

## Requirements

- Windows 10/11
- Node.js 22.22 or newer

## Develop

```
npm install
npm run dev
```

Every launch starts in user mode, where the meta data (meta comps, item / augment tiers, augment
categories, Best in slot, item champions) is read-only.

## Dev mode and publishing meta data

Press **Ctrl+Shift+D** anywhere in the app (installed or `npm run dev`) for the dev password
prompt. The first time on a PC it asks for a new password and a GitHub token that can push to
this repository: a fine-grained token, only for `tft-squire`, with **Contents: Read and write**.
Both are stored only on that PC, encrypted.

While unlocked, meta data edits go to a local draft that users never see. The **Dev mode** page in
the sidebar lists the changes; **Publish** sends them to every user (the `meta` branch, which
every copy of the app reads on launch), **Discard draft** throws them away, **Lock** ends dev mode
(so does closing the app). Pushing code to main never changes what users see.

## Live capture: how the game is read

Live capture is **off by default** (Settings > Live capture). When it's on and a TFT game window
is open, this is everything that happens to its picture.

### How frames are captured

1. **Which window.** Every 2 seconds the engine (`engine/`, a Python program the app starts)
   looks at Windows' process list and window list for `TFTClient-Win64-Shipping.exe`. It never
   opens the game's process, its memory or its files. It picks the newest TFT window.
2. **The API.** The app asks Electron for that one window as a capture source (looked up by its
   window handle) and hands it to a hidden, never-shown page through `getDisplayMedia`, which on
   Windows is **Windows Graphics Capture**, the same API OBS's window capture uses. Only ever that
   one window, never a screen or another window. The stream is limited to the capture rate
   (2 a second unless dev mode changes it).
3. **On the GPU.** Each kept frame arrives as a GPU texture (a WebCodecs `VideoFrame`). The page
   draws it **once** onto one GPU canvas, cut to the game's own area (a windowed game has a
   border) and, on a window taller than 1440 px, scaled down to 1440p in the same step.
4. **GPU to CPU: only the regions.** Only the rectangles the readers need are copied off the GPU
   (`getImageData` per region): gold, level, XP, health, round, the item bench, the board, the
   augment row and six small HUD spots. Together they are about 63% of the frame (the board
   alone is 58%: units and their items can be anywhere on it), about 9.3 MB a frame at 1440p.
   Measured on a 2560 x 1440 frame: about **9 ms**. Up to v0.1.12 every region went through its
   own canvas and pulled the whole frame off the GPU each time: about 120 ms.
5. **One frame at a time.** The regions go to the app's main process and from there to the
   engine through a pipe (its standard input). While the engine is still reading a frame, newer
   frames are skipped **before** anything is copied, and counted as dropped.
6. **Reading.** The engine compares the pixels with templates: the game's digits for gold,
   level, XP, health and round, the app's own item and augment icons, and six fixed parts of the
   match HUD. Its answer is a list of values with confidences, shown on the Live game page.

### Where frames live, and when they're discarded

- **In memory only.** A frame is a GPU texture in the hidden page; it's closed as soon as its
  regions are copied (or at once, when skipped). The page keeps **one** extra copy of the last
  frame it read, in memory, only for dev mode's "Save last frame"; the next read replaces it and
  it's dropped when capture stops.
- The copied regions exist in the hidden page, the main process and the engine only while that
  one frame is being read; then they're released. The engine also keeps the last pixels of each
  item bench slot and augment tile (small squares) to skip work when they haven't changed.
- What stays is only the **reads**: numbers, item and augment ids, confidences.
- **Nothing is written to disk** except when you click **Save last frame** (dev mode): two PNGs in
  `%APPDATA%\TFT Squire\live-frames\`, never deleted by the app. The only other files Live game
  writes are text: `settings.json` (capture on / off, the capture rate) and
  `logs\live-windows.log` (window names and sizes, no pixels).
- **Nothing is sent anywhere.** The hidden page's content policy blocks every outside
  connection, and neither it nor the engine has any network code. Frames go only page -> main
  process -> engine, all on this PC.

### What it costs

Measured on the owner's PC (28 logical cores) with the owner's 2560 x 1440 screenshots, in hidden
test windows (never a real capture). The real numbers on your PC, live: dev mode, Live game page,
**Capture** card (reads a second, read and copy times, frames dropped, and the CPU, GPU and memory
of each of TFT Squire's own processes).

| Step | Per frame | At 2 reads a second |
| --- | --- | --- |
| Copy the regions off the GPU (hidden page) | ~9 ms | ~2% of one core |
| Engine read (Python, one thread, below-normal priority) | ~120-170 ms of CPU (finding units on the board is ~70 ms of it) | ~25-35% of one core: about **1% of the whole CPU** |
| GPU | Windows copying the window into the stream, plus one draw of the frame | not measured with a real game yet: see the Capture card |
| Memory | | engine ~100 MB; the app ~700 MB in all (main process, page, GPU process); the hidden capture page is one more page |

The engine tops out at about 7 reads a second, so at 8, 12 or 24 the Capture card shows frames
dropped. Frames are skipped, never queued: the game is never waited on and nothing piles up.

## Build the installer

```
npm run package
```

The installer is written to `dist/tft-squire-setup-<version>.exe`. It bundles a fresh copy of
the published meta data, for a first launch without internet.

## Release an update

1. Bump `version` in `package.json` (it must be higher than the last release).
2. Commit and push.
3. Set a GitHub token (with access to this repo) in `GH_TOKEN` and run the release script.
   Never save the token in a file.

   ```
   $env:GH_TOKEN = "<your token>"
   npm run release
   ```

This builds the installer and publishes it as a GitHub Release. Installed copies then update
themselves: on their next launch they download the update in the background, show a small
"will install on restart" notice with a **Restart now** button, and install when the app closes.

See [CLAUDE.md](CLAUDE.md) for the project structure and rules, and
[docs/project-overview.md](docs/project-overview.md) for the plan.
