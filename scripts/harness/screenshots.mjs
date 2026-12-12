// Screenshots of every page at several window sizes, from the built app (dev only).
//
//   npx electron-vite build
//   SQUIRE_HARNESS=scripts/harness/screenshots.mjs SQUIRE_USERDATA=<temp folder> npx electron .
//
// Options (environment variables):
//   SQUIRE_OUT     output folder (default: screenshots/, gitignored)
//   SQUIRE_SIZES   e.g. "1280x720,1920x1080" (default: the five sizes in docs/redesign-plan.md)
//   SQUIRE_ROUTES  e.g. "builder,comp-overview-stress" (default: every shot in SHOTS)
//   SQUIRE_META_SETS  a meta.json file whose "sets" (tier lists, Best in slot...) the test copy
//                  uses (default: none, every tier empty), e.g. a downloaded published copy
//
// Uses an offscreen window, so sizes bigger than the screen work. Test comps from
// fixtures/comps/ are copied into the temporary user data folder (as the user's own comps); the
// meta data is a test copy holding only fixtures/meta/ (a meta comp with a filled Guide and
// Conditions). Shots marked dev run last, after dev mode is unlocked through the harness-only
// hook (the Team builder shows the Guide and Conditions cards only for a meta comp, in dev mode).
// Nothing touches the repo or anything published.
// The shots cover every page, every Team compositions tab and view, the dialogs, and the
// stress-test comp (fixtures/comps/stress-test.json: long names, unbroken text, every list
// full). Also prints the layout problems overflow.mjs can see (sideways scrolling, content wider
// than its card, text past an edge).

import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { OVERFLOW_JS } from './overflow.mjs'

const DEFAULT_SIZES = '1280x720,1600x900,1920x1080,2560x1440,3440x1440'

/** name, route, optional localStorage to set first, optional script to run after loading (opens a dialog...). */
const NEW_COMP = "document.querySelector('.board__new').click()"
// A synthetic pointerover reaches React's onPointerEnter (the board's hover-only stars).
const HOVER_UNIT = (n) => `setTimeout(() => document.querySelectorAll('.hex-unit .hex-cell__art')[${n}].dispatchEvent(new PointerEvent('pointerover', { bubbles: true })), 400)`
const HEX = "document.querySelectorAll('.board__foot .seg__opt')[1].click()"
const FLEX = "document.querySelectorAll('.board__foot .seg__opt')[2].click()"
const SHOTS = [
  { name: 'tier-list', route: '/tier-list', view: 'grid' },
  { name: 'tier-list-rows', route: '/tier-list', view: 'list' },
  { name: 'tier-list-items', route: '/tier-list?tab=items', view: 'grid' },
  { name: 'tier-list-items-rows', route: '/tier-list?tab=items', view: 'list' },
  { name: 'tier-list-augments', route: '/tier-list?tab=augments', view: 'grid' },
  { name: 'tier-list-bis', route: '/tier-list?tab=bis' },
  { name: 'tier-list-dropdown', route: '/tier-list', view: 'grid', run: "document.querySelector('.tl-toolbar__end .select__btn').click()" },
  { name: 'tier-list-bis-scrolled', route: '/tier-list?tab=bis', run: "document.querySelector('.tl-bis__scroll').scrollTop = 700" },
  { name: 'tier-list-bis-detail', route: '/tier-list?tab=bis', run: "document.querySelector('.tl-bis__tile').click()" },
  { name: 'builder-empty', route: '/builder?comp=jazz-zeri-test', run: NEW_COMP },
  { name: 'builder-empty-board', route: '/builder?comp=jazz-zeri-test', run: NEW_COMP + '; setTimeout(() => ' + 'document.querySelectorAll(".board__foot .seg__opt")[1].click()' + ', 600)' },
  { name: 'builder-half', route: '/builder?comp=half-board-test' },
  { name: 'builder-half-board', route: '/builder?comp=half-board-test', run: HEX },
  { name: 'builder-full', route: '/builder?comp=stress-test' },
  { name: 'builder-full-board', route: '/builder?comp=stress-test', run: HEX },
  { name: 'builder-half-board-hover', route: '/builder?comp=half-board-test', run: HEX + '; ' + HOVER_UNIT(0) },
  { name: 'builder-full-flex', route: '/builder?comp=stress-test', run: FLEX },
  { name: 'builder-user-full', route: '/builder?comp=user-full-test' },
  { name: 'builder-user-flex', route: '/builder?comp=user-full-test', run: FLEX },
  { name: 'builder-empty-flex', route: '/builder?comp=jazz-zeri-test', run: NEW_COMP + '; setTimeout(() => ' + 'document.querySelectorAll(".board__foot .seg__opt")[2].click()' + ', 600)' },
  { name: 'builder-prio-picker', route: '/builder?comp=user-full-test', run: "document.querySelector('.prio [aria-label=\"Add items to Item priority\"]').click()" },
  { name: 'builder-prio-hover', route: '/builder?comp=user-full-test', run: "document.querySelector('.prio .item-list .edit-chip__x').focus()" },
  { name: 'builder', route: '/builder?comp=jazz-zeri-test' },
  { name: 'builder-traits-panel', route: '/builder?comp=jazz-zeri-test', run: "document.querySelector('.pool__chips [aria-controls=\"pool-trait-filter\"]').click(); setTimeout(() => document.querySelectorAll('.trait-filter .trait-option')[7].click(), 200)" },
  // A synthetic mouseover reaches React's onMouseEnter (the trait row's board highlight).
  { name: 'builder-traits-scrolled', route: '/builder?comp=traits-16-test', run: "setTimeout(() => { document.querySelector('.traits__more')?.click(); document.querySelector('.traits__list').scrollTop = 130 }, 300)" },
  { name: 'builder-trait-hover', route: '/builder?comp=jazz-zeri-test', run: "setTimeout(() => document.querySelectorAll('.traits__list .trait-row')[3].dispatchEvent(new MouseEvent('mouseover', { bubbles: true })), 400)" },
  { name: 'builder-trait-hover-board', route: '/builder?comp=jazz-zeri-test', run: HEX + "; setTimeout(() => document.querySelectorAll('.traits__list .trait-row')[3].dispatchEvent(new MouseEvent('mouseover', { bubbles: true })), 400)" },
  { name: 'builder-items', route: '/builder?comp=jazz-zeri-test', run: "document.querySelectorAll('.pool .seg__opt')[1].click()" },
  { name: 'builder-my-comps', route: '/builder?comp=stress-test', run: "document.querySelector('.board__actions [aria-label=\"My comps\"]').click()" },
  { name: 'builder-meta', route: '/builder?comp=meta-guide-test', dev: true },
  { name: 'builder-meta-flex', route: '/builder?comp=meta-guide-test', dev: true, run: FLEX },
  { name: 'builder-meta-chip-hover', route: '/builder?comp=meta-guide-test', dev: true, run: "document.querySelector('.conds .edit-chip__x').focus()" },
  { name: 'builder-meta-item-picker', route: '/builder?comp=meta-guide-test', dev: true, run: "document.querySelector('.conds [aria-label=\"Add items\"]').click()" },
  { name: 'builder-meta-champion-picker', route: '/builder?comp=meta-guide-test', dev: true, run: "document.querySelector('.guide [aria-label=\"Add a champion to Phase 1\"]').click()" },
  { name: 'comp-overview-meta', route: '/comp-overview/meta-guide-test' },
  { name: 'comp-overview', route: '/comp-overview/jazz-zeri-test' },
  { name: 'comp-overview-user-full', route: '/comp-overview/user-full-test' },
  { name: 'comp-overview-stress', route: '/comp-overview/stress-test' },
  { name: 'comp-overview-traits-1', route: '/comp-overview/traits-1-test' },
  { name: 'comp-overview-traits-10', route: '/comp-overview/traits-10-test' },
  { name: 'comp-overview-traits-16', route: '/comp-overview/traits-16-test', run: "document.querySelector('.hero__more').click()" },
  { name: 'comp-overview-hover', route: '/comp-overview/half-board-test', run: "setTimeout(() => document.querySelectorAll('.hex-board--overview .hex-cell__art')[0].dispatchEvent(new PointerEvent('pointerover', { bubbles: true })), 400)" },
  // The Live game readout of the 1-5 fixture screenshot (SQUIRE_LIVE_FIXTURE: never a capture).
  { name: 'live-game', route: '/live-game', run: 'new Promise((r) => setTimeout(r, 1500))' },
  // Dev mode adds the window list (a fake one: fixtures/live-windows.json, SQUIRE_LIVE_WINDOWS).
  { name: 'live-game-dev', route: '/live-game', dev: true, run: 'new Promise((r) => setTimeout(r, 1500))' },
  { name: 'help', route: '/help' },
  { name: 'settings', route: '/settings' },
  { name: 'settings-live-on', route: '/settings', run: "document.querySelectorAll('[data-testid=live-capture-toggle] .seg__opt')[1].click()" }
]

const settle = `(async () => {
  await document.fonts.ready
  await new Promise((r) => setTimeout(r, 900))
  await Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r }))))
  await new Promise((r) => setTimeout(r, 400))
  const de = document.documentElement
  // Where the content ends: the page box, and the right edge of its furthest card / row.
  const page = document.querySelector('.app__page > .page')
  const pageRight = page ? page.getBoundingClientRect().right : null
  const boxes = page ? [...page.querySelectorAll('.card, .tl-row__items, .tl-crow, .tl-bis__grid, .page-head__row')] : []
  const contentRight = boxes.length ? Math.max(...boxes.map((b) => b.getBoundingClientRect().right)) : null
  return { w: innerWidth, h: innerHeight, scrollH: de.scrollHeight, scrollW: de.scrollWidth, rem: parseFloat(getComputedStyle(de).fontSize), pageRight, contentRight }
})()`

export default async function run({ app, BrowserWindow, windowOptions, loadApp, harnessUnlock }) {
  const out = resolve(process.env.SQUIRE_OUT ?? 'screenshots')
  mkdirSync(out, { recursive: true })
  const comps = join(app.getPath('userData'), 'comps')
  rmSync(comps, { recursive: true, force: true })
  cpSync(resolve('scripts/harness/fixtures/comps'), comps, { recursive: true })
  // Meta data: an empty test copy (no fetch, no leftover build bundle), so the screenshots show
  // only the test comps and never depend on what's published.
  const bundle = join(app.getPath('userData'), 'meta-bundle.json')
  const metaDir = resolve('scripts/harness/fixtures/meta')
  const metaComps = readdirSync(metaDir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(metaDir, f), 'utf-8')))
  // SQUIRE_META_SETS: take the sets part (tier lists, Best in slot, ...) from that meta.json copy.
  const sets = process.env.SQUIRE_META_SETS ? JSON.parse(readFileSync(process.env.SQUIRE_META_SETS, 'utf-8')).sets : {}
  writeFileSync(bundle, JSON.stringify({ metaFormat: 1, publishedAt: '2026-01-01T00:00:00.000Z', comps: metaComps, sets }))
  rmSync(join(app.getPath('userData'), 'dev'), { recursive: true, force: true })
  rmSync(join(app.getPath('userData'), 'meta'), { recursive: true, force: true })
  process.env.SQUIRE_META_BUNDLE = bundle
  delete process.env.SQUIRE_META_URL
  // The Live game page reads this screenshot instead of the game (the harness never captures).
  // (Default: the 1-5 fixture; set SQUIRE_LIVE_FIXTURE to show another.)
  process.env.SQUIRE_LIVE_FIXTURE ??= resolve('engine/tests/fixtures/stage-1-5-1440p.png')
  process.env.SQUIRE_LIVE_WINDOWS = resolve('scripts/harness/fixtures/live-windows.json')

  const sizes = (process.env.SQUIRE_SIZES ?? DEFAULT_SIZES).split(',').map((s) => s.split('x').map(Number))
  const only = process.env.SQUIRE_ROUTES?.split(',')
  const picked = only ? SHOTS.filter((s) => only.includes(s.name)) : SHOTS
  let problemCount = 0

  /** Loads a page; a navigation that only changes the hash can report a spurious abort, so retry once. */
  const load = async (target, hash) => {
    try {
      await loadApp(target, hash)
    } catch {
      await loadApp(target, hash)
    }
  }

  // One offscreen window, resized for each size.
  const win = new BrowserWindow(
    windowOptions({ width: 1600, height: 900, minWidth: 0, minHeight: 0, useContentSize: true, webPreferences: { offscreen: true } })
  )
  win.webContents.setFrameRate(30)
  await load(win, '/live-game')
  await win.webContents.executeJavaScript("localStorage.setItem('squire.lastCompId', 'jazz-zeri-test')")

  // User-mode shots first, then dev mode (unlocking can't be undone in the harness).
  for (const dev of [false, true]) {
  const shots = picked.filter((s) => !!s.dev === dev)
  if (!shots.length) continue
  if (dev) await harnessUnlock()
  for (const [w, h] of sizes) {
    for (const shot of shots) {
      win.setContentSize(w, h)
      if (shot.view) await win.webContents.executeJavaScript(`localStorage.setItem('squire.tierListView', '${shot.view}')`)
      await load(win, '/live-game') // leave the page first, so the same route reloads fresh
      await load(win, shot.route)
      if (shot.run) {
        await new Promise((r) => setTimeout(r, 700))
        await win.webContents.executeJavaScript(shot.run)
        await new Promise((r) => setTimeout(r, 500))
      }
      const info = await win.webContents.executeJavaScript(settle)
      info.overflowing = await win.webContents.executeJavaScript(OVERFLOW_JS)
      const name = `${shot.name}-${w}x${h}`
      writeFileSync(join(out, `${name}.png`), (await win.webContents.capturePage()).toPNG())
      const notes = []
      if (info.scrollW > info.w) notes.push(`HORIZONTAL OVERFLOW ${info.scrollW} > ${info.w}`)
      if (info.overflowing.length) notes.push(`overflow: ${info.overflowing.join('; ')}`)
      problemCount += info.overflowing.length
      console.log(`${name}: rem ${info.rem.toFixed(1)}px, page ends x ${info.pageRight}, content ends x ${info.contentRight}, page ${info.scrollH}px tall${notes.length ? ' | ' + notes.join(' | ') : ''}`)
      // Pages taller than the window also get a full-length shot. The root font size follows
      // the window height, so pin it first or the taller window would scale everything up.
      if (info.scrollH > h + 2) {
        await win.webContents.executeJavaScript(`document.documentElement.style.fontSize = '${info.rem}px'`)
        win.setContentSize(w, info.scrollH)
        await win.webContents.executeJavaScript(settle)
        writeFileSync(join(out, `${name}-full.png`), (await win.webContents.capturePage()).toPNG())
        await win.webContents.executeJavaScript(`document.documentElement.style.fontSize = ''`)
      }
    }
  }
  }
  win.destroy()
  console.log(`
${problemCount} overflow problem(s)`)
}
