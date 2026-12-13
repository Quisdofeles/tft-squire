// Builds the Live game engine (engine/, Python) into engine/dist/squire-engine/ for the installer.
// Run by `npm run package` before electron-builder, which ships that folder as resources/engine
// (electron-builder.yml). The app starts resources/engine/squire-engine.exe (src/main/live/engine.ts).
//
//   node scripts/engine/build-engine.mjs
//
// Needs the engine's Python environment (engine/README.md: "Setup"). Steps: download the extra
// icons and the font from CommunityDragon if they aren't cached (engine/cache, never committed),
// run the engine's tests, then PyInstaller (a folder, not a single .exe: it starts much faster).
// Then a check that the result runs on a PC without Python (check-clean.mjs). Any failure stops
// the build with a non-zero exit.

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { checkClean } from './check-clean.mjs'

const engine = resolve('engine')
const python = join(engine, '.venv', 'Scripts', 'python.exe')

function run(args, what) {
  console.log(`engine: ${what}`)
  const r = spawnSync(python, args, { cwd: engine, stdio: 'inherit' })
  if (r.status !== 0) {
    console.error(`engine: ${what} failed (exit ${r.status ?? r.error?.message})`)
    process.exit(1)
  }
}

if (!existsSync(python)) {
  console.error('engine: engine/.venv is missing. Set it up first (engine/README.md, "Setup").')
  process.exit(1)
}

run(['scripts/fetch_assets.py'], 'fetching extra icons and the font (cached after the first time)')
run(['-m', 'pytest', '-q', 'tests'], 'running the engine tests')
rmSync(join(engine, 'dist'), { recursive: true, force: true })
rmSync(join(engine, 'build'), { recursive: true, force: true })
run(
  [
    '-m', 'PyInstaller', '--noconfirm', '--clean', '--log-level', 'WARN',
    '--name', 'squire-engine',
    '--onedir',
    '--add-data', `cache${process.platform === 'win32' ? ';' : ':'}cache`,
    '--add-data', `squire_engine/extra_items.json${process.platform === 'win32' ? ';' : ':'}squire_engine`,
    '--add-data', `squire_engine/hud${process.platform === 'win32' ? ';' : ':'}squire_engine/hud`,
    '--add-data', `squire_engine/stars${process.platform === 'win32' ? ';' : ':'}squire_engine/stars`,
    // The champion recognizer (engine/training): champions.onnx + champions.json per set.
    '--add-data', `squire_engine/models${process.platform === 'win32' ? ';' : ':'}squire_engine/models`,
    '--exclude-module', 'tkinter',
    '--exclude-module', 'pytest',
    'run_engine.py'
  ],
  'building squire-engine.exe (PyInstaller)'
)
const exe = join(engine, 'dist', 'squire-engine', 'squire-engine.exe')
if (!existsSync(exe)) {
  console.error('engine: PyInstaller finished but squire-engine.exe is missing')
  process.exit(1)
}
// OpenCV's video-file support (ffmpeg, ~40 MB) is never used: the engine only gets still crops.
const cv2Dir = join(engine, 'dist', 'squire-engine', '_internal', 'cv2')
for (const f of existsSync(cv2Dir) ? readdirSync(cv2Dir) : []) {
  if (/^opencv_videoio_ffmpeg.*\.dll$/i.test(f)) rmSync(join(cv2Dir, f))
}
// Smoke test, as on a PC without Python: a copy of the built folder, started with a clean
// environment, must answer on its bundled Python and load nothing from outside (check-clean.mjs).
try {
  const r = checkClean(join(engine, 'dist', 'squire-engine'))
  console.log(`engine: built ${exe} (${r.icons} item icons; bundled Python ${r.python}, runs without an installed Python)`)
} catch (e) {
  console.error(`engine: ${e.message}`)
  process.exit(1)
}
