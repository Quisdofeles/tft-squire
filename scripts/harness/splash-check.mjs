// Renders the champion background of every champion, with the real page on top (dev only).
//
//   npx electron-vite build
//   SQUIRE_HARNESS=scripts/harness/splash-check.mjs SQUIRE_USERDATA=<temp folder> npx electron .
//
// For each champion of the newest set it saves a one-unit test comp (that champion as the carry,
// first in Item priority) into the temporary user data folder, opens it in the Team builder (or
// the Comp overview) and takes a screenshot. Then it makes a contact sheet of all of them.
//
// Options (environment variables):
//   SQUIRE_OUT     output folder (default: docs/reference/redesign/splash-check)
//   SQUIRE_SIZE    window size (default: 1920x1080)
//   SQUIRE_ROUTE   builder | comp-overview (default: builder)
//   SQUIRE_CHAMPS  comma-separated champion ids (default: all)
//   SQUIRE_REVIEW  also write 3×3 review sheets (larger tiles) into this folder
//
// Screenshots are saved at half size as JPEG (<champion id>.jpg) to keep the folder small; the
// contact sheet is contact-sheet.jpg. Nothing touches the repo's data/.

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

export default async function run({ app, BrowserWindow, windowOptions, loadApp }) {
  const out = resolve(process.env.SQUIRE_OUT ?? 'docs/reference/redesign/splash-check')
  const [W, H] = (process.env.SQUIRE_SIZE ?? '1920x1080').split('x').map(Number)
  const route = process.env.SQUIRE_ROUTE ?? 'builder'
  const only = process.env.SQUIRE_CHAMPS?.split(',').filter(Boolean)
  const review = process.env.SQUIRE_REVIEW ? resolve(process.env.SQUIRE_REVIEW) : null
  mkdirSync(out, { recursive: true })
  if (review) mkdirSync(review, { recursive: true })

  // Newest harvested set.
  const setId = readdirSync(resolve('data/sets'))
    .filter((d) => /^set-\d+$/.test(d))
    .sort((a, b) => Number(b.slice(4)) - Number(a.slice(4)))[0]
  const champions = JSON.parse(readFileSync(resolve('data/sets', setId, 'champions.json'), 'utf-8')).filter((c) => !only || only.includes(c.id))

  // One test comp per champion.
  const comps = join(app.getPath('userData'), 'comps')
  rmSync(comps, { recursive: true, force: true })
  rmSync(join(app.getPath('userData'), 'drafts'), { recursive: true, force: true })
  mkdirSync(comps, { recursive: true })
  // No meta comps (an empty test copy of the meta data: no fetch, no leftover build bundle).
  const bundle = join(app.getPath('userData'), 'meta-bundle.json')
  writeFileSync(bundle, JSON.stringify({ metaFormat: 1, publishedAt: '2026-01-01T00:00:00.000Z', comps: [], sets: {} }))
  rmSync(join(app.getPath('userData'), 'meta'), { recursive: true, force: true })
  process.env.SQUIRE_META_BUNDLE = bundle
  delete process.env.SQUIRE_META_URL
  const compId = (c) => `splash-${c.id.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  for (const c of champions) {
    const comp = {
      format: 4,
      id: compId(c),
      name: `${c.name}`,
      setId,
      patch: null,
      tier: 'A',
      order: null,
      playstyle: { speed: null, difficulty: null },
      board: [{ championId: c.id, carry: true, star: 2, itemIds: [], slot: 0, hex: { row: 3, col: 3 } }],
      itemPriority: [{ championId: c.id, itemIds: [] }],
      augments: [],
      conditions: [],
      notes: '',
      notesEditedAt: null,
      stats: { avgPlace: null, top4: null, win: null, playRate: null },
      trend: null,
      level9: [],
      earlyUnits: [],
      flexUnits: [],
      altBuilds: [],
      augmentPath: [],
      stages: [],
      personalResults: [],
      updatedAt: null
    }
    writeFileSync(join(comps, `${comp.id}.json`), JSON.stringify(comp))
  }

  const win = new BrowserWindow(windowOptions({ width: W, height: H, minWidth: 0, minHeight: 0, useContentSize: true, webPreferences: { offscreen: true } }))
  win.webContents.setFrameRate(30)
  const js = (code) => win.webContents.executeJavaScript(code)
  const load = async (hash) => {
    try {
      await loadApp(win, hash)
    } catch {
      await loadApp(win, hash)
    }
  }
  await load('/tier-list')
  await js('document.fonts.ready')
  await wait(800)

  const shots = []
  /** Where each background image sat (px), to turn a face seen in a screenshot into a focus point. */
  const frames = {}
  for (const c of champions) {
    await load(route === 'builder' ? `/builder?comp=${compId(c)}` : `/comp-overview/${compId(c)}`)
    // Wait for this champion's background to be loaded and framed.
    const file = c.splashFullPath ?? c.splashPath ?? '§'
    const name = file.split('/').pop()
    let ok = false
    for (let i = 0; i < 60 && !ok; i++) {
      ok = await js(`(() => { const i = document.querySelector('.backdrop__img[data-framed]'); return !!i && i.complete && decodeURIComponent(i.src).endsWith(${JSON.stringify(name)}) })()`)
      if (!ok) await wait(100)
    }
    await wait(350) // fade-in
    const frame = await js(`(() => { const i = document.querySelector('.backdrop__img'); const r = i.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height, flip: i.hasAttribute('data-flip') } })()`)
    frames[c.id] = { ...frame, focus: c.splashFocus ?? null, full: !!c.splashFullPath }
    const img = await win.webContents.capturePage()
    const half = img.resize({ width: Math.round(W / 2), quality: 'best' })
    writeFileSync(join(out, `${c.id}.jpg`), half.toJPEG(82))
    shots.push({ id: c.id, name: c.name, ok, full: !!c.splashFullPath, flip: !!c.splashFlip })
    console.log(`${c.id}${ok ? '' : '  (background did not load)'}${c.splashFullPath ? '' : '  (no full splash: set art)'}${c.splashFlip ? '  (mirrored)' : ''}`)
  }

  // Contact sheet: every champion as a thumbnail, 10 per row.
  const sheet = async (list, cols, tileW, file, grid = false) => {
    const tileH = Math.round((tileW * H) / W)
    const rows = Math.ceil(list.length / cols)
    const html = `<!doctype html><meta charset="utf-8"><style>
      html,body{overflow:hidden}body{margin:0;background:#000;color:#ede4d6;font:600 ${Math.max(11, Math.min(18, tileW / 22))}px/1.3 system-ui}
      .g{display:grid;grid-template-columns:repeat(${cols},${tileW}px);gap:4px;padding:4px}
      figure{margin:0}img{display:block;width:${tileW}px;height:${tileH}px}
      figcaption{padding:2px 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      figure{position:relative}.grid figure::after{content:'';position:absolute;left:0;top:0;width:${tileW}px;height:${tileH}px;pointer-events:none;
        background-image:linear-gradient(90deg,rgba(255,255,0,.35) 1px,transparent 1px),linear-gradient(rgba(0,255,255,.3) 1px,transparent 1px);
        background-size:${tileW / 10}px ${tileH / 10}px}
      .warn{color:#e8a93a}</style><div class="g${grid ? ' grid' : ''}">${list
        .map(
          (s) =>
            `<figure><img src="${s.id}.jpg"><figcaption class="${s.full ? '' : 'warn'}">${s.name}${s.full ? '' : ' (set art)'}${s.flip ? ' · mirrored' : ''}</figcaption></figure>`
        )
        .join('')}</div>`
    const htmlFile = join(out, '_sheet.html')
    writeFileSync(htmlFile, html)
    const sw = cols * (tileW + 4) + 4
    const sheetWin = new BrowserWindow({ width: sw, height: rows * tileH, show: false, useContentSize: true, webPreferences: { offscreen: true } })
    await sheetWin.loadFile(htmlFile)
    await wait(400)
    // Fit the window to the grid's real height, then capture.
    const sh = await sheetWin.webContents.executeJavaScript('document.querySelector(".g").getBoundingClientRect().bottom + 4')
    sheetWin.setContentSize(sw, Math.ceil(sh))
    await wait(500)
    writeFileSync(file, (await sheetWin.webContents.capturePage()).toJPEG(85))
    sheetWin.destroy()
    rmSync(htmlFile)
  }
  await sheet(shots, 10, 188, join(out, 'contact-sheet.jpg'))
  if (review) {
    for (let i = 0; i * 9 < shots.length; i++) {
      // Review tiles reference the screenshots in `out`.
      await sheet(shots.slice(i * 9, i * 9 + 9), 3, 620, join(review, `review-${String(i + 1).padStart(2, '0')}.jpg`), true)
    }
  }
  if (review) writeFileSync(join(review, 'frames.json'), JSON.stringify({ W, H, frames }, null, 1))
  const failed = shots.filter((s) => !s.ok)
  console.log(`\n${shots.length} champions, ${failed.length} without a loaded background${failed.length ? ': ' + failed.map((s) => s.id).join(', ') : ''}`)
  win.destroy()
}
