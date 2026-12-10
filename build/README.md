# build

Resources electron-builder uses when packaging (not compiled code; that goes to `out/`).

- `icon.ico`: the app icon (installer, desktop and Start menu shortcuts, taskbar, File Explorer),
  every size Windows asks for (16, 20, 24, 32, 40, 48, 64, 96, 128, 256 px). `icon.png`: the
  same at 1024 px. Both are made by `node scripts/icon/build-icon.mjs --write` from
  `assets/brand/Icon.svg` (helmet, ring and blossoms) on a dark glass tile; it also writes
  `assets/brand/app-icon.ico` (the window icon) and `assets/brand/App_Icon.svg`. Preview first
  with `--preview <folder>`.
