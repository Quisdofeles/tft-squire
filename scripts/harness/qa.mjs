// Scripted UI checks of the built app with real mouse and keyboard events (dev only).
//
//   npx electron-vite build
//   SQUIRE_HARNESS=scripts/harness/qa.mjs SQUIRE_USERDATA=<temp folder> npx electron .
//
// Walks through the Team builder feature list in docs/redesign-plan.md plus the new cards and
// pages, and prints PASS / FAIL per check: board, codes, autosave, the "Save this comp?" dialog
// from every way of leaving, draft restore, the carry crown and Item priority, 7-cost styling,
// Team compositions (tiled + row views, drag and drop in both, per-tab "Updated" chips, set logo),
// Best in slot, the comp file migration, Help / Settings and the fixed theme, overflow on every
// page with stress data (overflow.mjs) and the branded UI (title bar, tooltips, dialogs, menus).
// Runs in DEV mode: the published meta data is a test copy (SQUIRE_META_BUNDLE, in the temp user
// data folder) holding the test comps in fixtures/comps/, and dev mode is unlocked through the
// harness-only hook (no password, no GitHub). Dev edits land in the temp folder's draft
// (dev/draft/), so nothing here ever changes the repo or anything published.
// qa-user.mjs checks user mode; qa-dev-access.mjs checks unlocking and publishing.

import { clipboard } from 'electron'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { LAYOUT_JS, OVERFLOW_JS } from './overflow.mjs'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

export default async function run({ app, BrowserWindow, windowOptions, loadApp, harnessUnlock }) {
  const comps = join(app.getPath('userData'), 'comps')
  rmSync(comps, { recursive: true, force: true })
  rmSync(join(app.getPath('userData'), 'ordering.json'), { force: true })
  rmSync(join(app.getPath('userData'), 'drafts'), { recursive: true, force: true })
  rmSync(join(app.getPath('userData'), 'window-state.json'), { force: true })
  // The "published" meta data: the test comps, nothing ranked, no Best in slot builds or item
  // champions yet. Dev mode starts its draft as a copy of it.
  const ud = app.getPath('userData')
  rmSync(join(ud, 'meta'), { recursive: true, force: true })
  rmSync(join(ud, 'dev'), { recursive: true, force: true })
  const fixtureDir = resolve('scripts/harness/fixtures/comps')
  const seed = {
    metaFormat: 1,
    publishedAt: '2026-01-01T00:00:00.000Z',
    comps: readdirSync(fixtureDir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(fixtureDir, f), 'utf-8'))),
    sets: {
      'set-19': {
        tierLists: { format: 2, setId: 'set-19', items: { S: [], A: [], B: [], C: [] }, augments: { S: [], A: [], B: [], C: [] }, updatedAt: null, itemsUpdatedAt: null, augmentsUpdatedAt: null },
        bestInSlot: { champions: {} },
        itemChampions: { items: {} },
        augmentCategories: null
      }
    }
  }
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'meta-bundle.json'), JSON.stringify(seed))
  process.env.SQUIRE_META_BUNDLE = join(ud, 'meta-bundle.json')
  delete process.env.SQUIRE_META_URL
  await harnessUnlock()
  // Dev edits go to the draft, which has the repo's layout.
  const draft = join(ud, 'dev', 'draft')
  const shipped = join(draft, 'comps')
  const shippedBefore = new Set(readdirSync(shipped))
  const tierListFile = join(draft, 'tier-lists', 'set-19.json')
  const icPath = join(draft, 'sets', 'set-19', 'item-champions.json')
  const bisPath = join(draft, 'sets', 'set-19', 'best-in-slot.json')
  const bisBefore = readFileSync(bisPath, 'utf-8')


  const win = new BrowserWindow(
    windowOptions({ width: 1600, height: 1000, minWidth: 0, minHeight: 0, useContentSize: true, webPreferences: { offscreen: true } })
  )
  win.webContents.setFrameRate(60)
  const wc = win.webContents
  const js = (code) => wc.executeJavaScript(code)
  const results = []
  const check = (name, ok, detail = '') => {
    results.push({ name, ok })
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  }

  // ---- input helpers ----
  const center = (sel, i = 0) =>
    js(`(() => { const e = document.querySelectorAll(${JSON.stringify(sel)})[${i}]; if (!e) return null;
      e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`)
  const must = async (sel, i = 0) => {
    const p = await center(sel, i)
    if (!p) throw new Error(`Element not found: ${sel} [${i}]`)
    return p
  }
  const mouse = (type, { x, y }, button = 'left') => wc.sendInputEvent({ type, x, y, button, clickCount: 1 })
  const clickAt = async (p, button = 'left') => {
    mouse('mouseMove', p)
    await wait(30)
    mouse('mouseDown', p, button)
    await wait(30)
    mouse('mouseUp', p, button)
    await wait(180)
  }
  const click = async (sel, i = 0, button = 'left') => clickAt(await must(sel, i), button)
  const dragTo = async (from, to) => {
    mouse('mouseMove', from)
    await wait(30)
    mouse('mouseDown', from)
    for (let s = 1; s <= 8; s++) {
      mouse('mouseMove', { x: Math.round(from.x + ((to.x - from.x) * s) / 8), y: Math.round(from.y + ((to.y - from.y) * s) / 8) })
      await wait(25)
    }
    await wait(60)
    mouse('mouseUp', to)
    await wait(220)
  }
  const drag = async (fromSel, fi, toSel, ti) => dragTo(await must(fromSel, fi), await must(toSel, ti))
  /** Chip lists reorder once the pointer crosses a chip's middle (edit-chips.tsx): drop a few px
   *  past the target's middle (to its right), so the result never hangs on pixel rounding. */
  const dragPast = async (fromSel, fi, toSel, ti) => {
    const to = await must(toSel, ti)
    await dragTo(await must(fromSel, fi), { x: to.x + 6, y: to.y })
  }
  const key = async (keyCode, modifiers = []) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
    await wait(150)
  }
  const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`)
  const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`)
  const attr = (sel, a, i = 0) => js(`document.querySelectorAll(${JSON.stringify(sel)})[${i}]?.getAttribute(${JSON.stringify(a)}) ?? null`)
  /** Toasts sit above dialogs in the bottom-right; wait for them before clicking there. */
  const toastsGone = async () => {
    for (let i = 0; i < 40 && (await count('.toast')); i++) await wait(100)
  }
  /** Dev mode asks whether a new / pasted comp is a meta comp or a personal one: answer Meta. */
  const pickMeta = async () => {
    for (let i = 0; i < 10 && !(await count('.dialog [data-value="meta"]')); i++) await wait(50)
    if (await count('.dialog [data-value="meta"]')) {
      await click('.dialog [data-value="meta"]')
      await wait(300)
    }
  }
  const toastText = () => js(`[...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')`)
  const readJson = (path) => JSON.parse(readFileSync(path, 'utf-8'))
  // Going to another page may ask "Save this comp?" (an unsaved new comp in the Team builder),
  // and a real reload (the app starting again) may offer to restore one. Unless asked to keep
  // them, both are answered "Don't save" / "Discard".
  const answerDiscard = async () => {
    if ((await count('.dialog [data-value="discard"]')) === 1) {
      await click('.dialog [data-value="discard"]')
      await wait(300)
    }
  }
  const go = async (hash, { keepDialogs = false } = {}) => {
    try {
      await loadApp(win, hash)
    } catch {
      await loadApp(win, hash)
    }
    await js('document.fonts.ready')
    await wait(700)
    if (!keepDialogs) {
      await answerDiscard()
      await answerDiscard()
    }
  }
  /** A real page reload: the renderer starts from scratch, like a new launch. */
  const relaunch = async () => {
    await new Promise((r) => {
      wc.once('did-finish-load', r)
      wc.reload()
    })
    await js('document.fonts.ready')
    await wait(900)
  }
  /** The splash image covers the whole window (no uncovered edge). */
  const covers = () =>
    js(`(() => { const r = document.querySelector('.backdrop__img[data-framed]')?.getBoundingClientRect(); return !!r && r.left <= 0.5 && r.top <= 0.5 && r.right >= innerWidth - 0.5 && r.bottom >= innerHeight - 0.5 })()`)

  const UNIT = '.slots .unit-card:not(.unit-card--empty)'
  const MY_COMPS = '.board__actions [aria-label="My comps"]'
  const NEW_BTN = '.board__actions .board__new'
  const slotUnit = (slot) => `.slot[data-slot="${slot}"] .unit-card:not(.unit-card--empty)`

  try {
    await go('/live-game')
    await js("localStorage.setItem('squire.lastCompId', 'jazz-zeri-test')")

    // ---------------- Team builder: board ----------------
    await go('/builder')
    check('Builder reopens the last comp', (await count(UNIT)) === 9 && (await text('.board__name')) === 'Jazz Zeri high cap')
    check('Traits list: unique traits first', (await attr('.traits__list .trait-row', 'data-level', 0)) === 'unique')
    check('Inactive traits hidden behind the N+ button', (await count('.traits__more')) === 1)
    check('Jazz bonus shown while Jazz is active', /Jazz bonus/.test(await text('.board__foot')))

    await click('.pool-tile__art', 0) // Elise into slot 9
    check('Click a pool champion adds it', (await count(UNIT)) === 10)
    await click('.pool-tile__art', 1)
    check('Board stays at 10 units', (await count(UNIT)) === 10 && /holds 10/.test(await toastText()))

    await click(slotUnit(9), 0, 'right')
    check('Right-click cycles stars', (await attr(slotUnit(9) + ' .stars', 'data-star')) === '2')
    await click(slotUnit(9) + ' .stars__btn', 2)
    check('Click a star sets the level', (await attr(slotUnit(9) + ' .stars', 'data-star')) === '3')

    await click(slotUnit(9))
    check('Left-click removes a unit', (await count(UNIT)) === 9)
    await key('Z', ['control'])
    check('Ctrl+Z undoes the removal', (await count(UNIT)) === 10)
    await click('.board__foot .icon-btn') // Undo button
    await click('.board__foot .icon-btn')
    await click('.board__foot .icon-btn')
    check('Undo button steps back through edits', (await count(UNIT)) === 9)

    await drag('.pool-tile__art', 2, '.slot[data-slot="9"]', 0)
    check('Drag a pool champion onto an empty slot', (await count(slotUnit(9))) === 1)
    const name0 = await text(slotUnit(0) + ' .unit-card__name')
    const name9 = await text(slotUnit(9) + ' .unit-card__name')
    await drag(slotUnit(0), 0, '.slot[data-slot="9"]', 0)
    check('Drag a unit onto another swaps them', (await text(slotUnit(9) + ' .unit-card__name')) === name0 && (await text(slotUnit(0) + ' .unit-card__name')) === name9)
    await dragTo(await must(slotUnit(9)), { x: 40, y: 950 })
    check('Drag a unit off the board removes it', (await count(UNIT)) === 9)

    // Core is gone (round 4): only the carry crown on unit cards.
    mouse('mouseMove', await must(slotUnit(1)))
    await wait(150)
    check('No core button on unit cards, only the crown', (await count('.unit-flags__flag[data-flag="core"]')) === 0 && (await count(slotUnit(1) + ' .unit-flags__flag')) === 1)

    // Trait hover + click
    mouse('mouseMove', await must('.traits__list .trait-row', 4))
    await wait(250)
    check('Trait hover dims units without it', (await count('.unit-card[data-dim]')) > 0 && (await count('.tip')) === 1)
    check('…by greying them out (no see-through, no glow on the others)', /grayscale/.test(await js(`getComputedStyle(document.querySelector('.unit-card[data-dim]')).filter`)) && (await js(`getComputedStyle(document.querySelector('.unit-card[data-dim]')).opacity`)) === '1' && (await count('[data-glow]')) === 0)
    check('Carry card: a crisp outline, no glow under it', (await js(`getComputedStyle(document.querySelector('.unit-card[data-carry]')).boxShadow.split('rgba').length`)) === 2)
    const fadeTop = (sel) => js(`getComputedStyle(document.querySelector('${sel}')).getPropertyValue('--scroll-fade-top').trim()`)
    check('Scroll lists: no top fade at rest', (await fadeTop('.pool__scroll')) === '0px')
    await js(`document.querySelector('.pool__scroll').scrollTop = 200`)
    await wait(150)
    check('…a top fade once scrolled (a mask, nothing drawn over the rows)', parseFloat(await fadeTop('.pool__scroll')) > 10 && (await js(`getComputedStyle(document.querySelector('.pool__scroll')).scrollbarWidth`)) === 'auto', await fadeTop('.pool__scroll'))
    await js(`document.querySelector('.pool__scroll').scrollTop = 0`)
    const allTiles = await count('.pool-tile')
    await click('.traits__list .trait-row', 4)
    const traitHas = () => js(`(() => { const sel = [...document.querySelectorAll('.pool__active .chip--selected')].length; return sel })()`)
    check('Trait click adds a pool filter chip and removes the other champions (no dimming)', (await traitHas()) === 1 && (await count('.pool-tile')) < allTiles && (await count('.pool-tile')) > 0 && (await count('.pool-tile[data-dim]')) === 0)
    check('…empty cost groups hide with their header', (await count('.pool__group')) === (await js(`[...document.querySelectorAll('.pool__group')].filter((g) => g.querySelector('.pool-tile')).length`)))
    const traitOnly = await count('.pool-tile')
    await click('.pool__chips .chip[data-cost="1"]')
    check('Cost and trait filters combine', (await count('.pool-tile')) <= traitOnly && (await count('.pool__group')) <= 1)
    await click('.pool__active .text-btn')
    check('Clear all removes filters', (await count('.pool__active')) === 0 && (await count('.pool-tile')) === allTiles)
    // The Traits chip opens an inline panel above the grid (never over it).
    await click('.pool__chips .chip[aria-controls="pool-trait-filter"]')
    const panelBox = () => js(`(() => { const p = document.querySelector('.trait-filter').getBoundingClientRect(); const g = document.querySelector('.pool__scroll').getBoundingClientRect(); const b = document.querySelector('.pool__chips .chip[aria-controls]').getBoundingClientRect(); return p.bottom <= g.top + 0.5 && p.top >= b.bottom - 0.5 })()`)
    check('Traits panel sits between the chips and the grid, covering neither', (await count('.trait-filter')) === 1 && (await panelBox()))
    await click('.trait-filter .trait-option', 0)
    check('Picking a trait in the panel keeps it open and filters the grid', (await count('.trait-filter')) === 1 && (await count('.pool-tile')) < allTiles)
    await click('.pool-tile__art', 0)
    check('The grid stays usable while the panel is open', (await count('.trait-filter')) === 1)
    await key('Z', ['control'])
    await key('Escape')
    check('Escape closes the panel', (await count('.trait-filter')) === 0)
    await click('.pool__active .text-btn')

    // Cost + unlockables filters
    await click('.pool__chips .chip', 5) // 5-cost
    const fives = await count('.pool-tile')
    await click('.pool__unlock')
    const unlockFives = await count('.pool-tile')
    check('Cost chip narrows the pool', fives > 0 && fives < 30 && (await count('.pool__divider')) === 1)
    check('Unlockables shows only unlockables', unlockFives < fives && (await count('.pool-tile')) === (await count('.pool-tile__lock')))
    await click('.pool__unlock')
    await click('.pool__chips .chip', 0)

    // Search
    await click('.pool__search input')
    wc.insertText('jazz')
    await wait(200)
    const jazzCount = await count('.pool-tile')
    check('Search matches trait names', jazzCount > 1 && jazzCount < 15)
    await click('.pool__search input')
    await key('A', ['control'])
    await key('Backspace')

    // Items: drag onto a unit, rules
    await click('.pool .seg__opt', 1)
    const bardSlot = 1 // Bard (has Zeke's Herald)
    const itemsBefore = await count(slotUnit(bardSlot) + ' .unit-items__item')
    await drag('.item-grid .item-tile', 0, slotUnit(bardSlot), 0)
    check('Drag an item onto a unit', (await count(slotUnit(bardSlot) + ' .unit-items__item')) === itemsBefore + 1)
    await click('.pool__chips .chip', 3) // Emblem
    const jazzEmblem = await js(`[...document.querySelectorAll('.item-grid .item-tile')].findIndex((e) => e.getAttribute('aria-label') === 'Jazz Emblem')`)
    await drag('.item-grid .item-tile', jazzEmblem, slotUnit(bardSlot), 0)
    check('Emblem for a trait the unit has is refused', (await count('.unit-reject')) === 1)
    await click(slotUnit(bardSlot) + ' .unit-items__item', 0)
    check('Click an item on a unit removes it', (await count(slotUnit(bardSlot) + ' .unit-items__item')) === itemsBefore)
    // Click an empty slot, then click an item
    mouse('mouseMove', await must(slotUnit(4)))
    await wait(120)
    await click(slotUnit(4) + ' .unit-items__slot')
    check('Empty item slot selects the unit', (await attr('.pool__hint', 'data-armed')) !== null)
    await click('.pool__chips .chip', 0)
    await click('.item-grid .item-tile', 0)
    check('Click an item gives it to the selected unit', (await count(slotUnit(4) + ' .unit-items__item')) === 1)
    await key('Escape')

    // ---------------- Board (hex) view ----------------
    await click('.board__foot .seg__opt', 1)
    check('Board view shows the 4×7 glass hexes', (await count('.hex-board--builder .hex-cell')) === 28 && (await count('.hex-unit')) === 9)
    const emptyHex = await js(`[...document.querySelectorAll('.hex-board--builder .hex-cell')].findIndex((c) => !c.querySelector('.hex-unit'))`)
    await drag('.hex-unit .hex-cell__art', 0, '.hex-board--builder .hex-cell', emptyHex)
    check('Drag a unit to an empty hex', (await js(`!!document.querySelectorAll('.hex-board--builder .hex-cell')[${emptyHex}].querySelector('.hex-unit')`)) === true)
    await click('.board__foot .seg__opt', 0)

    // ---------------- Team codes ----------------
    await click('.copy-btn .icon-btn')
    const gameCode = (await clipboard.readText())
    check('Copy puts an in-game code on the clipboard', /^02[0-9a-f]{30}TFTSet19$/.test(gameCode), gameCode)
    clipboard.writeText('not a code')
    await click('.paste-btn .icon-btn')
    const flashBorder = await js(`getComputedStyle(document.querySelector('.paste-btn .icon-btn')).borderColor`)
    check('Bad paste flashes a paper outline with a message', (await count('.paste-btn .icon-btn[data-flash]')) === 1 && flashBorder === 'rgb(232, 220, 200)' && /No team code/.test((await text('.flash-tip')) ?? ''), flashBorder)
    await wait(2400)
    check('The paste message goes away by itself (it used to stay over the board)', (await count('.flash-tip')) === 0)
    clipboard.writeText('')
    await click('.paste-btn .icon-btn')
    check('Empty clipboard flashes too', (await count('.paste-btn .icon-btn[data-flash]')) === 1)
    await wait(2400)
    clipboard.writeText(gameCode)
    await click('.paste-btn .icon-btn')
    await wait(300)
    check('Dev mode: pasting asks Meta comp or Personal comp', (await count('.dialog [data-value="meta"]')) === 1 && (await count('.dialog [data-value="user"]')) === 1)
    await pickMeta()
    check('Pasting a game code imports it (the saved comp autosaves, no other prompt)', (await count(UNIT)) === 9 && (await count('.dialog')) === 0 && (await text('.board__name')) === 'Imported team')
    await click('.copy-btn .icon-btn')
    check('Game code round-trips', (await clipboard.readText()) === gameCode)
    // TFT Squire code via the menu
    await click(slotUnit(0), 0, 'right')
    await click('.copy-btn', 0, 'right')
    check('Right-click on Copy opens the code menu (a layer on <body>)', (await count('body > .floating.menu[role="menu"]')) === 1)
    await click('.floating.menu .menu__item', 1)
    const squire = (await clipboard.readText())
    check('TFT Squire code copied', squire.startsWith('TSQ2.'))
    await click('.board__foot .btn--ghost') // Clear
    check('Clear empties the board', (await count(UNIT)) === 0)
    clipboard.writeText(squire)
    await click('.paste-btn .icon-btn')
    await wait(200)
    await pickMeta()
    check('TFT Squire code keeps stars', (await count(UNIT)) === 9 && (await attr(slotUnit(0) + ' .stars', 'data-star')) === '2')

    // ---------------- Carry crown + Item priority (Layout round 2) ----------------
    await go('/builder?comp=jazz-zeri-test')
    check('?comp= opens that comp', (await text('.board__name')) === 'Jazz Zeri high cap')
    check('Strong augments and How to play are gone from the builder', (await count('.augs')) === 0 && (await count('.howto')) === 0 && (await count('.howto__extras')) === 0)
    const crowns = () => count(UNIT + ' .unit-flags__flag[data-flag="carry"]')
    const crowned = () => js(`[...document.querySelectorAll('${UNIT}')].filter((u) => u.querySelector('.unit-flags__flag[data-flag="carry"][data-on]')).map((u) => u.querySelector('.unit-card__name').textContent)`)
    const crownOpacity = () => js(`getComputedStyle(document.querySelector('${UNIT} .unit-flags__flag[data-flag="carry"]:not([data-on])')).opacity`)
    check('Every unit shows a crown, dimmed unless it is the carry', (await crowns()) === (await count(UNIT)) && Number(await crownOpacity()) < 1 && Number(await crownOpacity()) > 0)
    check('Exactly one carry, shown with a gold crown', JSON.stringify(await crowned()) === '["Zeri"]')
    // Item priority is picked by hand (format 10): equipping items never changes it. Jazz Zeri is an
    // old file (format 3): its worked-out list was dropped, so its Item priority starts empty.
    const prioItems = () => js(`[...document.querySelectorAll('.prio .item-list .item-icon')].map((i) => i.alt)`)
    const zeriSlot = await js(`[...document.querySelectorAll('${UNIT}')].find((u) => u.querySelector('.unit-card__name').textContent === 'Zeri').closest('.slot').dataset.slot`)
    check('Item priority starts empty for an old comp (its worked-out list is dropped)', (await prioItems()).length === 0 && (await count('.prio .item-list-card__empty')) === 1 && (await count('.exodia .item-list-card__empty')) === 1)
    // Equipping and removing an item on the board leaves Item priority alone.
    await click('.pool .seg__opt', 1)
    const emptyUnit = await js(`[...document.querySelectorAll('${UNIT}')].findIndex((u) => !u.querySelector('.unit-items__item'))`)
    const equippedBefore = await count(UNIT + ' .unit-items__item')
    await drag('.item-grid .item-tile', 0, UNIT, emptyUnit)
    await wait(300)
    const equippedAfter = await count(UNIT + ' .unit-items__item')
    check('Equipping an item on the board does not add it to Item priority', (await prioItems()).length === 0 && equippedAfter === equippedBefore + 1, JSON.stringify({ emptyUnit, equippedBefore, equippedAfter, prio: await prioItems() }))
    // Remove the item just equipped (the first item inside that unit).
    await click(UNIT + ' .unit-items__item', await js(`[...document.querySelectorAll('${UNIT} .unit-items__item')].indexOf(document.querySelectorAll('${UNIT}')[${emptyUnit}].querySelector('.unit-items__item'))`))
    check('…nor does removing it', (await prioItems()).length === 0)
    // Crown another unit: one carry, its items lead, the background follows.
    const leonaSlot = await js(`[...document.querySelectorAll('${UNIT}')].find((u) => u.querySelector('.unit-card__name').textContent === 'Leona').closest('.slot').dataset.slot`)
    const unitsBefore = await count(UNIT)
    mouse('mouseMove', await must(slotUnit(leonaSlot)))
    await wait(120)
    await click(slotUnit(leonaSlot) + ' .unit-flags__flag[data-flag="carry"]')
    await wait(300)
    check('Crowning a unit moves the carry (only one)', JSON.stringify(await crowned()) === '["Leona"]' && (await count(UNIT)) === unitsBefore)

    check("The background is the new carry's splash", /Leona19/.test(await js(`document.querySelector('.backdrop__img').src`)))
    await click(slotUnit(leonaSlot) + ' .stars__btn', 2)
    check('Star clicks still work on the carry', (await attr(slotUnit(leonaSlot) + ' .stars', 'data-star')) === '3' && JSON.stringify(await crowned()) === '["Leona"]')
    await click(slotUnit(leonaSlot), 0, 'right')
    check('Right-click still cycles stars on the carry', (await attr(slotUnit(leonaSlot) + ' .stars', 'data-star')) === '1')
    await click(slotUnit(leonaSlot) + ' .unit-flags__flag[data-flag="carry"]')
    check('Clicking the crown again unmarks it', (await crowned()).length === 0)
    await key('Z', ['control'])
    check('Undo restores the carry', JSON.stringify(await crowned()) === '["Leona"]')
    // Remove the carry: cleared; falls back to the first unit with items.
    await click(slotUnit(leonaSlot))
    await wait(300)
    const bg = await js(`document.querySelector('.backdrop__img').src`)
    check('Removing the carry clears it; the background falls back to another unit', (await crowned()).length === 0 && /splash-full/.test(bg) && !/Leona19/.test(bg), bg.split('/').pop())
    await key('Z', ['control'])
    await key('Z', ['control'])
    await key('Z', ['control'])
    check('Undo brings everything back', JSON.stringify(await crowned()) === '["Leona"]' && (await count(UNIT)) === unitsBefore)
    mouse('mouseMove', await must(slotUnit(zeriSlot)))
    await wait(120)
    await click(slotUnit(zeriSlot) + ' .unit-flags__flag[data-flag="carry"]')
    check('Crown back on Zeri', JSON.stringify(await crowned()) === '["Zeri"]')

    // Hex view shows the crown too.
    await click('.board__foot .seg__opt', 1)
    check('Board view shows the carry crown', (await count('.hex-unit__controls .unit-flags__flag[data-flag="carry"][data-on]')) === 1)
    await click('.board__foot .seg__opt', 0)

    // ---------------- Segmented controls in Comp stats (round 4) ----------------
    const PS = '.stats [aria-label="Playstyle"]'
    const segOpts = (sel) => js(`[...document.querySelectorAll('${sel} .seg__opt')].map((o) => o.textContent.trim())`)
    const checked = (sel) => js(`[...document.querySelectorAll('${sel} .seg__opt')].findIndex((o) => o.getAttribute('aria-checked') === 'true')`)
    const rowsOf = (sel) => js(`new Set([...document.querySelectorAll('${sel} .seg__opt')].map((o) => Math.round(o.getBoundingClientRect().top))).size`)
    /** The sliding pill sits exactly on the checked option (after its slide). */
    const pillOn = async (sel) => {
      await wait(450)
      return js(`(() => { const p = document.querySelector('${sel} .seg__pill'); const o = document.querySelector('${sel} .seg__opt[aria-checked="true"], ${sel} .seg__opt[aria-selected="true"]'); if (!p || !o) return false; const a = p.getBoundingClientRect(), b = o.getBoundingClientRect(); return p.dataset.on === 'true' && Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1 })()`)
    }
    check('Playstyle: the six TFT Academy options in order, two rows of three, one control', JSON.stringify(await segOpts(PS)) === JSON.stringify(['1-Cost Reroll', '2-Cost Reroll', '3-Cost Reroll', '4-Cost Fast 8', 'Fast 9', 'Lose Streak']) && (await rowsOf(PS)) === 2 && (await count(PS + '.seg')) === 1, (await segOpts(PS)).join(', '))
    await click(PS + ' .seg__opt', 1)
    check('Playstyle: clicking an option selects it, the pill slides there', (await checked(PS)) === 1 && (await pillOn(PS)))
    await click(PS + ' .seg__opt', 4)
    check('Playstyle: one option across both rows (row 2 replaces row 1)', (await checked(PS)) === 4 && (await count(PS + ' .seg__opt[aria-checked="true"]')) === 1 && (await pillOn(PS)))
    await click(PS + ' .seg__opt', 4)
    await wait(450)
    check('Playstyle: clicking the active option clears it (not set), the pill fades out', (await checked(PS)) === -1 && (await attr(PS + ' .seg__pill', 'data-on')) === 'false')
    await click(PS + ' .seg__opt', 3) // 4-Cost Fast 8 (saved as fast8 below)
    const TR = '.stats [aria-label="Trend"]'
    check('Trend: Rising, Falling, New as a segmented control', JSON.stringify(await segOpts(TR)) === '["Rising","Falling","New"]' && (await count(TR + ' .seg__pill')) === 1)
    const trendWas = await checked(TR)
    await click(TR + ' .seg__opt', 1)
    check('Trend: the pill slides to the chosen option', (await checked(TR)) === 1 && (await pillOn(TR)))
    await click(TR + ' .seg__opt', 1)
    check('Trend: clicking the active option clears it', (await checked(TR)) === -1)
    if (trendWas >= 0) await click(TR + ' .seg__opt', trendWas)
    check('Play rate, Champions / Items and Slots / Board use the same sliding pill', (await count('.stats [aria-label="Play rate"] .seg__pill')) === 1 && (await count('.pool .seg .seg__pill')) === 1 && (await count('.board__foot .seg .seg__pill')) === 1 && (await pillOn('.pool .seg')))
    const sameLook = await js(`(() => { const s = ['.stats [aria-label="Playstyle"]', '.stats [aria-label="Trend"]', '.stats [aria-label="Play rate"]'].map((q) => { const e = document.querySelector(q); const c = getComputedStyle(e); return [c.backgroundColor, c.borderTopColor, getComputedStyle(e.querySelector('.seg__pill')).backgroundColor].join() }); return s.every((x) => x === s[0]) })()`)
    check('Playstyle, Trend and Play rate look the same', sameLook)
    check('Comp stats: every control fits inside the card padding', await js(`(() => { const c = document.querySelector('.stats'); const r = c.getBoundingClientRect(); const cs = getComputedStyle(c); const l = r.left + parseFloat(cs.paddingLeft) - 0.5, rr = r.right - parseFloat(cs.paddingRight) + 0.5, b = r.bottom - parseFloat(cs.paddingBottom) + 0.5; return [...c.querySelectorAll('.seg, .seg__opt, .field, .tier-pick')].every((e) => { const x = e.getBoundingClientRect(); return x.left >= l && x.right <= rr && x.bottom <= b }) })()`))
    check('Playstyle labels are not cut off', await js(`[...document.querySelectorAll('${PS} .seg__opt .truncate')].every((t) => t.scrollWidth <= t.clientWidth + 1)`))

    // Items menu: no Components (round 4); every other category stays.
    await click('.pool .seg__opt', 1)
    const cats = await js(`[...document.querySelectorAll('.pool__chips .chip')].map((c) => c.textContent)`)
    check('Items menu: no Components filter, the other categories stay', JSON.stringify(cats) === '["Craftable","Radiant","Artifact","Emblem","Support"]', cats.join(', '))
    await click('.pool__search input')
    wc.insertText('sword')
    await wait(200)
    check('Item search never lists components (B.F. Sword)', !(await js(`[...document.querySelectorAll('.item-grid .item-tile')].some((t) => t.getAttribute('aria-label') === 'B.F. Sword')`)))
    await click('.pool__search input')
    await key('A', ['control'])
    await key('Backspace')
    await click('.pool .seg__opt', 0)

    // 7-cost prismatic styling.
    const grad = (sel, pseudo = null) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e ? getComputedStyle(e, ${JSON.stringify(pseudo)}).backgroundImage : '' })()`)
    check('7-cost dot in the cost filter is the prismatic gradient', /linear-gradient/.test(await grad('.pool__chips .chip[data-cost="7"] .cost-dot')))
    check('Cost dots in the filter chips are larger', (await js(`document.querySelector('.pool__chips .cost-dot').getBoundingClientRect().width`)) > (await js(`parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.4`)))
    check('7-cost pool portraits have the prismatic border', /linear-gradient/.test(await grad('.pool-tile[data-cost="7"] .pool-tile__art')) && !/linear-gradient/.test(await grad('.pool-tile[data-cost="5"] .pool-tile__art')))
    const smeechSlot = await js(`[...document.querySelectorAll('${UNIT}')].find((u) => u.dataset.cost === '7')?.closest('.slot').dataset.slot ?? null`)
    check('7-cost board card divider is the prismatic gradient', smeechSlot !== null && /linear-gradient/.test(await grad(slotUnit(smeechSlot) + ' .unit-card__name', '::before')))
    await wait(1600) // autosave the edits above

    // ---------------- Item priority + Exodia: hand-picked lists (comp format 10) ----------------
    // user-full-test: 7 Item priority items, 3 Exodia items, 3 flex units.
    await go('/builder?comp=user-full-test')
    const listNames = (card) => js(`[...document.querySelectorAll('${card} .item-list .item-icon')].map((i) => i.alt)`)
    const listIds = (card) => js(`[...document.querySelectorAll('${card} .item-list [data-reorder-id]')].map((s) => s.dataset.reorderId)`)
    const prioStart = await listNames('.prio')
    check('Item priority shows the saved list in order, with arrows; Exodia its own, no arrows', prioStart.length === 7 && (await count('.prio .item-path__arrow')) === 6 && (await listNames('.exodia')).length === 3 && (await count('.exodia .item-path__arrow')) === 0, prioStart.join(', '))
    check('Counts: 7 / 10 and 3 / 6', (await text('.prio .item-list-card__count')) === '7 / 10' && (await text('.exodia .item-list-card__count')) === '3 / 6')
    const cardBox = (s) => js(`(() => { const r = document.querySelector('${s}').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] })()`)
    const [pb, eb, bb, trb] = [await cardBox('.builder .prio'), await cardBox('.builder .exodia'), await cardBox('.builder .board'), await cardBox('.builder .traits')]
    check('Layout: Item priority and Exodia side by side under the board, one height, Exodia left of Traits', pb[1] === eb[1] && pb[3] === eb[3] && pb[0] === bb[0] && eb[2] === bb[2] && pb[1] > bb[3] && pb[2] < eb[0] && eb[2] < trb[0] && Math.abs(pb[3] - trb[3]) <= 1 && pb[2] - pb[0] > eb[2] - eb[0], JSON.stringify({ pb, eb, bb, trb }))
    const oneRowIn = (s) => js(`(() => { const c = document.querySelector('${s}'); const r = c.getBoundingClientRect(); const pr = parseFloat(getComputedStyle(c).paddingRight); const t = c.querySelector('.card__title').getBoundingClientRect(); const items = [...c.querySelectorAll('.item-list .edit-chip__body')]; return items.length > 0 && new Set(items.map((i) => Math.round(i.getBoundingClientRect().top))).size === 1 && items.every((i) => { const b = i.getBoundingClientRect(); return b.top >= t.bottom && b.left >= r.left && b.right <= r.right - pr + 0.5 && b.bottom <= r.bottom }) })()`)
    check('Each card: the title on top, the items in one row below it, inside the card', (await oneRowIn('.prio')) && (await oneRowIn('.exodia')))
    // Picker: every kind of item, components / completed items / artifacts first; picks join the end.
    await click('.prio [aria-label="Add items to Item priority"]')
    const headings = await js(`[...document.querySelectorAll('.modal .picker__heading')].map((e) => e.textContent)`)
    check('+ opens the item picker: components, completed items, artifacts first, every kind', headings.slice(0, 3).join() === 'Components,Completed items,Artifacts' && headings.includes('Radiants') && headings.includes('Emblems') && /7 \/ 10 chosen/.test((await text('.modal .picker__count')) ?? ''), headings.join(', '))
    const freePicks = () => js(`[...document.querySelectorAll('.modal .picker__pick')].map((b, i) => [i, b.getAttribute('aria-pressed')]).filter(([, p]) => p === 'false').map(([i]) => i)`)
    for (const i of (await freePicks()).slice(0, 3)) await click('.modal .picker__pick', i)
    check('Picking up to 10: the rest are disabled', /10 \/ 10 chosen/.test((await text('.modal .picker__count')) ?? '') && (await count('.modal .picker__pick:disabled')) > 0 && (await count('.modal .picker__pick[aria-pressed="false"]:not(:disabled)')) === 0)
    await click('.modal .modal__footer .btn--primary')
    const prio10 = await listNames('.prio')
    check('Picks join the end, in order; a full list hides the +', prio10.length === 10 && JSON.stringify(prio10.slice(0, 7)) === JSON.stringify(prioStart) && (await count('.prio .meta-add')) === 0)
    check('10 items: one row, inside the card', await oneRowIn('.prio'))
    // Remove: click an item, or its × (shown on hover); Ctrl+Z undoes.
    await click('.prio .item-list .edit-chip__body', 9)
    check('Clicking an item removes it (the + comes back)', (await listNames('.prio')).length === 9 && (await count('.prio .meta-add')) === 1)
    await key('Z', ['control'])
    check('Ctrl+Z puts it back', (await listNames('.prio')).length === 10)
    const prioX = () => js(`getComputedStyle(document.querySelectorAll('.prio .item-list .edit-chip__x')[1]).opacity`)
    const xWas = await prioX()
    mouse('mouseMove', await must('.prio .item-list .edit-chip__body', 1))
    await wait(300)
    check('The remove × shows only on hover', xWas === '0' && (await prioX()) === '1')
    await click('.prio .item-list .edit-chip__x', 1)
    const afterX = await listNames('.prio')
    check('Clicking the × removes that item', afterX.length === 9 && !afterX.includes(prio10[1]), afterX.join(', '))
    // Reorder: drag, and Alt+arrows.
    const beforeDrag = await listNames('.prio')
    await dragPast('.prio .item-list .edit-chip__body', 0, '.prio .item-list .edit-chip__body', 2)
    const afterDrag = await listNames('.prio')
    check('Dragging an item moves it (the others make room), and does not remove it', afterDrag.length === 9 && afterDrag[2] === beforeDrag[0] && afterDrag[0] === beforeDrag[1], `before: ${beforeDrag.join(', ')} | after: ${afterDrag.join(', ')}`)
    await js(`document.querySelectorAll('.prio .item-list .edit-chip__body')[0].focus()`)
    await key('Right', ['alt'])
    const afterKey = await listNames('.prio')
    check('Alt+Right moves the focused item one place', afterKey[1] === afterDrag[0] && afterKey[0] === afterDrag[1], afterKey.join(', '))
    // Exodia: the same picker, 6 at most.
    await click('.exodia [aria-label="Add items to Exodia"]')
    for (const i of (await freePicks()).slice(0, 4)) await click('.modal .picker__pick', i)
    check('Exodia picker stops at 6', /6 \/ 6 chosen/.test((await text('.modal .picker__count')) ?? '') && (await count('.modal .picker__pick[aria-pressed="false"]:not(:disabled)')) === 0)
    await click('.modal .modal__footer .btn--primary')
    check('6 Exodia items: one row, inside the card', (await listNames('.exodia')).length === 6 && (await oneRowIn('.exodia')))
    // Items equipped on the board have nothing to do with either list.
    const prioNow = await listIds('.prio')
    await click('.pool .seg__opt', 1)
    const roomy = await js(`[...document.querySelectorAll('${UNIT}')].findIndex((u) => u.querySelectorAll('.unit-items__item').length === 0)`)
    await drag('.item-grid .item-tile', 0, UNIT, roomy)
    check('Equipping an item leaves Item priority as it was', JSON.stringify(await listIds('.prio')) === JSON.stringify(prioNow) && (await count(UNIT + ' .unit-items__item')) > 0)
    await key('Z', ['control'])
    await click('.pool .seg__opt', 0)
    await wait(1700)
    const ufFile = join(shipped, 'user-full-test.json')
    const uf = readJson(ufFile)
    check('Saved (format 10): itemPriority and exodia, in the order shown', uf.format === 10 && JSON.stringify(uf.itemPriority) === JSON.stringify(prioNow) && JSON.stringify(uf.exodia) === JSON.stringify(await listIds('.exodia')), JSON.stringify({ p: uf.itemPriority, x: uf.exodia }))

    // ---------------- Flex view (comp format 10) ----------------
    const FLEX_CARD = '.slots--flex .unit-card--flex'
    const flexNames = () => js(`[...document.querySelectorAll('${FLEX_CARD} .unit-card__name')].map((n) => n.textContent)`)
    const slotCardW = await js(`document.querySelector('${UNIT}').getBoundingClientRect().width`)
    const traitsText = await js(`document.querySelector('.traits__list').textContent`)
    const boardUnits = await count(UNIT)
    check('Board views: Slots, Board, Flex', JSON.stringify(await js(`[...document.querySelectorAll('.board__foot .seg__opt')].map((o) => o.textContent)`)) === '["Slots","Board","Flex"]')
    await click('.board__foot .seg__opt', 2)
    await wait(300)
    const flexW = await js(`document.querySelector('${FLEX_CARD}')?.getBoundingClientRect().width ?? 0`)
    check('Flex: one row of 4 slots holding the saved flex units', (await count('.slots--flex .slot')) === 4 && (await js(`new Set([...document.querySelectorAll('.slots--flex .slot')].map((s) => Math.round(s.getBoundingClientRect().top))).size`)) === 1 && (await count(FLEX_CARD)) === 3)
    check('…bigger than the slot cards, with no stars, items or crown', flexW > slotCardW * 1.15 && (await count(`${FLEX_CARD} .stars, ${FLEX_CARD} .unit-items, ${FLEX_CARD} .unit-flags`)) === 0, `${Math.round(flexW)} vs ${Math.round(slotCardW)}`)
    check('Footer counts flex units', /3 \/ 4 flex units/.test((await text('.board__foot')) ?? ''))
    const flex0 = await flexNames()
    const poolNames = await js(`[...document.querySelectorAll('.pool-tile__art')].map((b) => b.getAttribute('aria-label').replace(/^Add /, ''))`)
    const freshIdx = poolNames.findIndex((n) => !flex0.includes(n))
    await click('.pool-tile__art', freshIdx)
    check('Clicking a champion in the menu fills the free flex slot', JSON.stringify(await flexNames()) === JSON.stringify([...flex0, poolNames[freshIdx]]) && /4 \/ 4 flex units/.test((await text('.board__foot')) ?? ''))
    check('Flex units never count for traits or the board', (await js(`document.querySelector('.traits__list').textContent`)) === traitsText)
    await toastsGone()
    await click('.pool-tile__art', poolNames.indexOf(flex0[0]))
    check('The same champion twice is refused (with a message)', (await count(FLEX_CARD)) === 4 && /already a flex unit/.test(await toastText()))
    await toastsGone()
    const other = poolNames.findIndex((n) => ![...flex0, poolNames[freshIdx]].includes(n))
    await drag('.pool-tile__art', other, '.slots--flex .slot', 1)
    const afterDrop = await flexNames()
    check('Dropping a champion on a filled slot replaces it', afterDrop[1] === poolNames[other] && afterDrop.length === 4 && !afterDrop.includes(flex0[1]), afterDrop.join(', '))
    await drag(FLEX_CARD, 0, '.slots--flex .slot', 3)
    const afterSwap = await flexNames()
    check('Dragging a flex unit onto another swaps them', afterSwap[3] === afterDrop[0] && afterSwap[0] === afterDrop[3], afterSwap.join(', '))
    await click(FLEX_CARD, 2)
    check('Clicking a flex unit removes it', (await count(FLEX_CARD)) === 3 && !(await flexNames()).includes(afterSwap[2]))
    await key('Z', ['control'])
    check('Ctrl+Z puts it back', JSON.stringify(await flexNames()) === JSON.stringify(afterSwap))
    await wait(1700)
    check('Saved: flexUnits in slot order', readJson(ufFile).flexUnits.length === 4)
    // TFT Squire code keeps Flex units, Item priority and Exodia.
    await click('.copy-btn', 0, 'right')
    await click('.floating.menu .menu__item', 1)
    const tsq2 = await clipboard.readText()
    await click('.board__foot .btn--ghost') // Clear (in the Flex view: the flex units only)
    check('Clear in the Flex view empties the flex units, not the board', (await count(FLEX_CARD)) === 0 && boardUnits > 0)
    await click('.board__foot .seg__opt', 0)
    check('…the board still has its units', (await count(UNIT)) === boardUnits)
    await key('Z', ['control']) // the flex units back: the overview checks below need them
    await wait(1700)
    check('Ctrl+Z after Clear brings the flex units back (saved)', readJson(ufFile).flexUnits.length === 4)
    clipboard.writeText(tsq2)
    await click('.paste-btn .icon-btn')
    await wait(200)
    await pickMeta()
    await wait(300)
    check('A pasted TFT Squire code brings Flex units, Item priority and Exodia', tsq2.startsWith('TSQ2.') && (await listNames('.prio')).length === 9 && (await listNames('.exodia')).length === 6 && (await count(UNIT)) === boardUnits)
    await click('.board__foot .seg__opt', 2)
    check('…and the flex units', (await count(FLEX_CARD)) === 4)
    await click('.board__foot .seg__opt', 0)
    // The import is a new comp: delete it so the rest of the run sees the same comps.
    await wait(1500)
    if (await count('.board__actions [aria-label="Delete comp"]:not([aria-disabled])')) {
      await click('.board__actions [aria-label="Delete comp"]')
      await wait(200)
      await click('.dialog [data-value="ok"]')
      await wait(300)
    }

    // ---------------- Card sizes never change with content (round 3) ----------------
    const cardSizes = () =>
      js(`JSON.stringify(['.pool', '.board', '.prio', '.exodia', '.traits', '.stats'].map((s) => { const r = document.querySelector('.builder ' + s).getBoundingClientRect(); return [s, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] }))`)
    await toastsGone()
    await click(NEW_BTN) // the + button
    await wait(200)
    await pickMeta()
    await wait(400)
    const emptySizes = await cardSizes()
    await click('.pool .seg__opt', 0)
    for (let i = 0; i < 4; i++) await click('.pool-tile__art', i)
    check('Card sizes: same with 4 units as with none', (await cardSizes()) === emptySizes)
    await click('.pool .seg__opt', 1)
    let given = 0
    const giveTo = async (u, n) => {
      mouse('mouseMove', await must(UNIT, u))
      await wait(100)
      await click(UNIT + ' .unit-items__slot', await js(`[...document.querySelectorAll('${UNIT} .unit-items__slot')].findIndex((s) => s.closest('.unit-card') === document.querySelectorAll('${UNIT}')[${u}])`))
      for (let k = 0; k < n; k++) await click('.item-grid .item-tile', given++)
      await key('Escape')
    }
    await giveTo(0, 1)
    check('Card sizes: same after 1 item (Item priority stays empty: it is picked by hand)', (await cardSizes()) === emptySizes && (await count('.prio .item-list .edit-chip__body')) === 0)
    await giveTo(0, 2)
    check('Card sizes: same after 3 items', (await cardSizes()) === emptySizes)
    await giveTo(1, 3)
    await giveTo(2, 3)
    check('Card sizes: same after 9 items', (await cardSizes()) === emptySizes)
    await giveTo(3, 3)
    check('Card sizes: same after 12 items', (await cardSizes()) === emptySizes, await cardSizes())
    check('Slot cards: all 3 items and the stars fit inside every card', await js(`[...document.querySelectorAll('${UNIT}')].every((c) => { const r = c.getBoundingClientRect(); return [...c.querySelectorAll('.unit-items__item, .stars__btn, .unit-flags__flag, .unit-card__trait')].every((e) => { const b = e.getBoundingClientRect(); return b.left >= r.left - 0.5 && b.right <= r.right + 0.5 && b.top >= r.top - 0.5 && b.bottom <= r.bottom + 0.5 }) })`))
    await click('.pool .seg__opt', 0)

    // ---------------- Board view: every star and item clickable on a full board (round 3) ----------------
    await go('/builder?comp=stress-test')
    await click('.board__foot .seg__opt', 1)
    await wait(300)
    check('No "Front" / "Back" labels', (await count('.board__hex-label')) === 0 && !/\b(Front|Back)\b/.test((await text('.board__hex')) ?? ''))
    const ctrlCount = await count('.hex-unit__controls')
    check('Full board: 10 units with star pills', ctrlCount === 10 && (await count('.hex-unit__stars .stars__btn')) === 30)
    const pointOf = (sel, i) => js(`(() => { const e = document.querySelectorAll(${JSON.stringify(sel)})[${i}]; const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } })()`)
    const hitIs = (sel, i, q) => js(`document.elementFromPoint(${q.x}, ${q.y})?.closest('button') === document.querySelectorAll(${JSON.stringify(sel)})[${i}]`)
    // Tighter rows (round 4): row-to-row step under one hex height (it was 1.13 hex heights).
    const rowStep = await js(`(() => { const c = [...document.querySelectorAll('.hex-board--builder .hex-cell')]; const h = c[0].getBoundingClientRect().height; return (c[7].getBoundingClientRect().top - c[0].getBoundingClientRect().top) / h })()`)
    check('Board rows interlock more tightly (row step < 1 hex height)', rowStep < 1 && rowStep > 0.9, rowStep.toFixed(3))
    // Hover-only stars (round 4): 3-stars always, 1- and 2-stars only while hovered.
    const shownStars = () => js(`[...document.querySelectorAll('.hex-unit__controls')].map((c) => c.querySelector('.hex-unit__stars').hasAttribute('data-shown') && getComputedStyle(c.querySelector('.hex-unit__stars')).visibility === 'visible')`)
    const starLevels = () => js(`[...document.querySelectorAll('.hex-unit__controls .stars')].map((s) => s.dataset.star)`)
    mouse('mouseMove', { x: 5, y: 5 })
    await wait(500)
    const lv0 = await starLevels()
    const sh0 = await shownStars()
    check('Board: 3-star units always show their stars, 1- and 2-stars do not', sh0.every((v, i) => v === (lv0[i] === '3')) && lv0.includes('3') && lv0.some((l) => l !== '3'), lv0.join(''))
    const low = lv0.findIndex((l) => l !== '3')
    const art = (u) => pointOf('.hex-unit .hex-cell__art', u)
    mouse('mouseMove', await art(low))
    await wait(120)
    check('Hovering a 1- or 2-star unit shows its star level', (await shownStars())[low] === true)
    // Glide from the portrait to its pill in small steps: the pill must stay up the whole way.
    const glideFrom = await art(low)
    const to = await pointOf('.hex-unit__controls .stars__btn', low * 3 + 2)
    let steady = true
    for (let k = 1; k <= 12; k++) {
      mouse("mouseMove", { x: Math.round(glideFrom.x + ((to.x - glideFrom.x) * k) / 12), y: Math.round(glideFrom.y + ((to.y - glideFrom.y) * k) / 12) })
      await wait(25)
      if (!(await shownStars())[low]) steady = false
    }
    check('Moving from the hex onto its star pill never hides it (no flicker)', steady)
    check('…and the hovered pill is clickable', await hitIs('.hex-unit__controls .stars__btn', low * 3 + 2, to))
    mouse('mouseMove', { x: 5, y: 5 })
    await wait(500)
    check('Leaving the unit hides its stars again', (await shownStars())[low] === false)
    check('A hidden star pill takes no clicks (the hex under it does)', await js(`(() => { const b = document.querySelectorAll('.hex-unit__controls .stars__btn')[${low * 3 + 1}]; const r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.hex-unit__stars') === null })()`))
    let undoSteps = 0
    let starsOk = true
    const starFails = []
    for (let u = 0; u < ctrlCount; u++) {
      for (const n of [1, 3, 2]) {
        const sel = '.hex-unit__controls .stars__btn'
        const idx = u * 3 + (n - 1)
        // Hover the unit first (a 1- or 2-star unit's pill only shows then), then go to the star.
        mouse('mouseMove', await art(u))
        await wait(80)
        const q = await pointOf(sel, idx)
        const before = await attr('.hex-unit__controls .stars', 'data-star', u)
        const topHit = await hitIs(sel, idx, q)
        await clickAt(q)
        const after = await attr('.hex-unit__controls .stars', 'data-star', u)
        if (before !== after) undoSteps++
        if (!topHit || after !== String(n)) {
          starsOk = false
          starFails.push(`unit ${u} star ${n}`)
        }
      }
    }
    check('Every star on a full board is on top and sets that level (hovering the unit first)', starsOk, starFails.join(', '))
    mouse('mouseMove', { x: 5, y: 5 })
    await wait(400)
    let itemsOk = true
    let removed = 0
    const itemFails = []
    for (let u = 0; u < ctrlCount; u++) {
      const itemSel = `.hex-overlay:nth-of-type(n) .unit-items__item`
      for (;;) {
        const left = await js(`document.querySelectorAll('.hex-unit__controls')[${u}].querySelectorAll('.unit-items__item').length`)
        if (!left) break
        const q = await js(`(() => { const e = document.querySelectorAll('.hex-unit__controls')[${u}].querySelector('.unit-items__item'); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), top: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === e } })()`)
        await clickAt(q)
        const now = await js(`document.querySelectorAll('.hex-unit__controls')[${u}].querySelectorAll('.unit-items__item').length`)
        if (!q.top || now !== left - 1) {
          itemsOk = false
          itemFails.push(`unit ${u}`)
          break
        }
        removed++
        undoSteps++
      }
      void itemSel
    }
    check('Every item on a full board is on top and clickable (30 items)', itemsOk && removed === 30, `${removed} removed; ${itemFails.join(', ')}`)
    for (let k = 0; k < undoSteps; k++) await key('Z', ['control'])
    await wait(1700)
    check('Undo puts the full board back', (await count('.hex-unit__controls .unit-items__item')) === 30)
    await click('.board__foot .seg__opt', 0)

    await go('/builder?comp=jazz-zeri-test')
    await wait(300)

    // ---------------- Autosave (no Save button, round 3) ----------------
    const jazzFile = join(shipped, 'jazz-zeri-test.json')
    await wait(1600) // let the edits above autosave
    check('No Save button and no "Saved" status', (await count('.board__head .btn--primary')) === 0 && (await count('.save-status')) === 0)
    await click('.stats__tiers .tier-pick', 1)
    check('Tier selector updates the board header tile', (await text('.board__head .tier-tile')) === 'A')
    await wait(1700)
    check('About a second later it autosaves: the file on disk changed', readJson(jazzFile).tier === 'A')
    await key('Z', ['control'])
    await wait(1700)
    check('Undo still works after an autosave (and that autosaves too)', (await text('.board__head .tier-tile')) === 'S' && readJson(jazzFile).tier === 'S')

    await click('.stats__field input', 0)
    await key('A', ['control'])
    wc.insertText('3.9')
    await key('Z', ['control'])
    check('Ctrl+Z in a text field undoes typing, not the board', (await text('.board__head .tier-tile')) === 'S')
    await key('A', ['control'])
    wc.insertText('9')
    await wait(1700)
    check('An invalid field stops autosave (and is marked)', readJson(jazzFile).stats.avgPlace !== 9 && (await attr('.stats__field input', 'aria-invalid', 0)) === 'true')

    // ---------------- Draft restore after a crash ----------------
    // The invalid field keeps the change unsaved, so the draft stays on disk.
    await wait(300)
    check('Unsaved work keeps a draft in app data', existsSync(join(app.getPath('userData'), 'drafts', 'builder.json')))
    await relaunch() // = the app starting again after a crash
    check('Next launch offers to restore it', (await count('.dialog')) === 1 && /Restore unsaved comp/.test((await text('.dialog .modal__title')) ?? ''))
    await click('.dialog [data-value="restore"]')
    await wait(700)
    check('Restore reopens it in the Team builder', /#\/builder/.test(wc.getURL()) && (await text('.board__name')) === 'Jazz Zeri high cap' && (await js(`document.querySelector('.stats__field input').value`)) === '9')
    await toastsGone()
    await click('.stats__field input', 0)
    await key('A', ['control'])
    wc.insertText('3.9')
    await wait(1700)
    check('Fixing the field autosaves it', readJson(jazzFile).stats.avgPlace === 3.9)
    await wait(400)
    check('…and the draft is cleared', !existsSync(join(app.getPath('userData'), 'drafts', 'builder.json')))
    const saved = readJson(jazzFile)
    check('Saved file: format 10 (meta comp), one carry, no core, no hitTier; Item priority empty (an old file: picked by hand now)', saved.format === 10 && saved.origin === 'meta' && saved.onTierList === true && saved.board.every((u) => !('core' in u)) && !('hitTier' in saved) && saved.board.filter((u) => u.carry).length === 1 && saved.board.find((u) => u.carry).championId === 'DA_Zeri19' && Array.isArray(saved.itemPriority) && saved.itemPriority.length === 0 && Array.isArray(saved.exodia) && saved.flexUnits.length === 3)
    check('Saved file: playstyle from Comp stats', saved.playstyle.speed === 'fast8')
    check('Saved file, format 10: no augments, level 9, early units, alt builds, augment path, personal results or difficulty; no notes or stages; an empty Guide and Conditions', ['augments', 'level9', 'earlyUnits', 'altBuilds', 'augmentPath', 'personalResults', 'notes', 'stages'].every((k) => !(k in saved)) && !('difficulty' in saved.playstyle) && Object.keys(saved.guide).join() === 'whenToPlay,phase1,phase2,phase3' && Array.isArray(saved.conditions.units))

    // ---------------- Guide + Conditions (meta comps) ----------------
    const box = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? [Math.round(r.top), Math.round(r.bottom)] : null })()`)
    const rowTwo = [await box('.builder > .stats'), await box('.builder > .guide-card'), await box('.builder > .conds-card')]
    check('Guide and Conditions: same height as Comp stats, bottoms in one line', rowTwo.every((r) => r && Math.abs(r[0] - rowTwo[0][0]) <= 1 && Math.abs(r[1] - rowTwo[0][1]) <= 1), JSON.stringify(rowTwo))
    check('Guide: 4 sections (When to play, Phase 1-3); Conditions: Items, Units, Augments', (await js(`[...document.querySelectorAll('.guide-card .guide__title')].map((e) => e.textContent).join()`)) === 'When to play,Phase 1,Phase 2,Phase 3' && (await js(`[...document.querySelectorAll('.conds-card .conds__label')].map((e) => e.textContent).join()`)) === 'Items,Units,Augments')
    await click('.guide-card textarea', 0)
    wc.insertText('Open strong with Jazz.')
    await click('.guide-card [aria-label="Add a champion to Phase 1"]')
    check('Guide +: the champion picker (every champion)', (await count('.modal .picker__champion')) > 50)
    await click('.modal .picker__champion', 0)
    await click('.modal .picker__champion', 1)
    check('…picked champions are marked, the count shows', (await count('.modal .picker__champion[aria-pressed="true"]')) === 2 && /2 \/ 10 chosen/.test((await text('.modal .picker__count')) ?? ''))
    await click('.modal .modal__footer .btn--primary')
    const phase1 = '.guide-card .guide__section:nth-child(2) .meta-unit--guide'
    check('Phase 1 shows them, no star levels', (await count(phase1)) === 2 && (await count('.guide-card .meta-unit__stars')) === 0)
    await click(phase1, 0)
    check('Clicking a guide champion removes it', (await count(phase1)) === 1)
    await click('.conds-card [aria-label="Add items"]')
    check('Conditions items picker: components, completed items, artifacts first', (await js(`[...document.querySelectorAll('.modal .picker__heading')].slice(0, 3).map((e) => e.textContent).join()`)) === 'Components,Completed items,Artifacts')
    await click('.modal .picker__pick', 0)
    await click('.modal .modal__footer .btn--primary')
    await click('.conds-card [aria-label="Add units"]')
    const unitName = ((await attr('.modal .picker__champion', 'aria-label', 0)) ?? '').replace(/^Add /, '')
    await click('.modal .picker__champion', 0)
    await click('.modal .modal__footer .btn--primary')
    check('A new condition unit starts at 1 star', (await count('.conds-card .meta-unit__star[data-filled]')) === 1)
    await click('.conds-card .meta-unit__star', 1)
    check('…its stars change it to 2-star', (await count('.conds-card .meta-unit__star[data-filled]')) === 2)
    await click('.conds-card [aria-label="Add augments"]')
    await click('.modal button.augment-tile', 0)
    await click('.modal .modal__footer .btn--primary')
    check('Conditions: an item, a unit and an augment', (await count('.conds-card .meta-chip--item')) === 1 && (await count('.conds-card .meta-chip.meta-unit')) === 1 && (await count('.conds-card .meta-chip--augment')) === 1)
    const xOpacity = () => js(`getComputedStyle(document.querySelector('.conds-card .meta-chip--item .meta-chip__x')).opacity`)
    const xBefore = await xOpacity()
    mouse('mouseMove', await must('.conds-card .meta-chip--item'))
    await wait(300)
    check('The remove × shows only on hover', xBefore === '0' && (await xOpacity()) === '1')
    await wait(1700)
    const g = readJson(jazzFile)
    check('Saved to the draft: guide text + champions, conditions with the star level', g.guide.whenToPlay.text === 'Open strong with Jazz.' && g.guide.phase1.championIds.length === 1 && g.conditions.itemIds.length === 1 && g.conditions.units.length === 1 && g.conditions.units[0].star === 2 && g.conditions.augmentIds.length === 1, JSON.stringify({ guide: g.guide, conditions: g.conditions }))
    await click('.conds-card .meta-chip--item .meta-chip__x')
    await wait(1700)
    check('Clicking the × removes the chip (saved)', (await count('.conds-card .meta-chip--item')) === 0 && readJson(jazzFile).conditions.itemIds.length === 0)
    // One way to edit every chip list (components/edit-chips.tsx), the same as Item priority:
    // click (or the hover ×) removes, drag reorders, the + sits in the heading.
    await click('.conds-card [aria-label="Add items"]')
    for (const i of [0, 1, 2]) await click('.modal .picker__pick', i)
    await click('.modal .modal__footer .btn--primary')
    const condItems = () => js(`[...document.querySelectorAll('.conds-card .meta-chip--item')].map((c) => c.dataset.reorderId)`)
    const ci0 = await condItems()
    await dragPast('.conds-card .meta-chip--item .edit-chip__body', 0, '.conds-card .meta-chip--item .edit-chip__body', 2)
    const ci1 = await condItems()
    check('Conditions chips: dragging one reorders it (like Item priority)', ci0.length === 3 && ci1.length === 3 && ci1[2] === ci0[0], ci1.join())
    await click('.conds-card .meta-chip--item .edit-chip__body', 0)
    check('…clicking a chip removes it (like Item priority and the Guide)', (await condItems()).length === 2)
    while (await count('.conds-card .meta-chip--item')) await click('.conds-card .meta-chip--item .edit-chip__body', 0)
    const gx = () => js(`getComputedStyle(document.querySelector('${phase1} .edit-chip__x')).opacity`)
    const gxBefore = await gx()
    mouse('mouseMove', await must(phase1))
    await wait(300)
    check('Guide champions: the same hover ×; the section heading shows "1 / 10" and the + (like Item priority)', gxBefore === '0' && (await gx()) === '1' && (await text('.guide-card .guide__section:nth-child(2) .guide__count')) === '1 / 10' && (await count('.guide-card .guide__section:nth-child(2) .guide__head [aria-label="Add a champion to Phase 1"]')) === 1)
    await wait(1700)
    await go('/comp-overview/jazz-zeri-test')
    check('Comp overview: Guide and Conditions shown, read only, no Strong augments, Early units or Alt builds', (await count('.ov-guide')) === 1 && (await count('.ov-conds')) === 1 && (await count('.ov-guide textarea, .ov-conds button')) === 0 && (await count('.ov-augs, .ov-trio, .ov-alts, .ov-strip__nine')) === 0)
    const ovBox = () => js(`(() => { const e = (s) => { const b = document.querySelector(s)?.getBoundingClientRect(); return b ? [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)] : null }; return { hero: e('.hero'), strip: e('.ov-strip:not(.ov-flex)'), flex: e('.ov-flex'), prio: e('.ov-prio'), exodia: e('.ov-exodia'), stats: e('.ov-stats'), pos: e('.ov-pos'), conds: e('.ov-conds'), guide: e('.ov-guide') } })()`)
    const same = (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1
    // Jazz Zeri: flex units, an empty Item priority and Exodia (an old file), Conditions + Guide.
    const ej = await ovBox()
    check('Comp overview: Item priority and Exodia show even when empty ("No items yet.")', !!ej.prio && !!ej.exodia && /No items yet/.test((await text('.ov-prio')) ?? '') && /No items yet/.test((await text('.ov-exodia')) ?? ''))
    check('Comp overview grid: hero = Characters + Item priority rows; Stats, Positioning, Conditions one row; the Guide the full width', same(ej.hero[1], ej.strip[1]) && same(ej.hero[3], ej.prio[3]) && same(ej.flex[1], ej.strip[1]) && same(ej.stats[1], ej.pos[1]) && same(ej.stats[3], ej.pos[3]) && same(ej.conds[1], ej.pos[1]) && same(ej.conds[3], ej.pos[3]) && same(ej.guide[0], ej.hero[0]) && same(ej.guide[2], ej.conds[2]) && same(ej.strip[2], ej.pos[2]) && same(ej.flex[0], ej.conds[0]), JSON.stringify(ej))
    const fit = await js(`({ doc: document.documentElement.scrollHeight, win: innerHeight, guide: Math.round(document.querySelector('.ov-guide').getBoundingClientRect().bottom) })`)
    check('Comp overview: the page never scrolls; the Guide ends inside the window', fit.doc <= fit.win + 1 && fit.guide <= fit.win, JSON.stringify(fit))
    // The same margin under the content as above it, and one gap everywhere (sidebar to content = card to card).
    const marg = await js(`(() => { const top = document.querySelector('.page-head').getBoundingClientRect().top, bottom = innerHeight - document.querySelector('.ov-guide').getBoundingClientRect().bottom, side = document.querySelector('.sidebar').getBoundingClientRect().right, page = document.querySelector('.page').getBoundingClientRect().left, gap = parseFloat(getComputedStyle(document.querySelector('.overview')).rowGap); return { top, bottom, sideGap: page - side, gap } })()`)
    check('Margins: the Guide ends as far above the window bottom as the page starts below its top; sidebar-to-content gap = card gap', Math.abs(marg.top - marg.bottom) <= 1 && Math.abs(marg.sideGap - marg.gap) <= 1, JSON.stringify(marg))
    const guideBottoms = await js(`[...document.querySelectorAll('.ov-guide .guide__units')].map((u) => Math.round(u.getBoundingClientRect().bottom))`)
    check('Guide: every section\'s champions sit at the bottom of the card, level', guideBottoms.length > 0 && new Set(guideBottoms).size === 1 && Math.abs(guideBottoms[0] - (await js(`document.querySelector('.ov-guide').getBoundingClientRect().bottom - parseFloat(getComputedStyle(document.querySelector('.ov-guide')).paddingBottom)`))) <= 2, guideBottoms.join())
    // The spare height under each row's chips is the same (no big gap left under Augments). Measured
    // inside each row's padding (the last row has none at the bottom). The Items row was emptied
    // above, and empty rows are hidden on the overview, so two rows are left.
    const condRows = await js(`[...document.querySelectorAll('.ov-conds .conds__row')].map((r) => { const last = [...r.querySelectorAll('.meta-chip')].pop(); return Math.round(r.getBoundingClientRect().bottom - parseFloat(getComputedStyle(r).paddingBottom) - last.getBoundingClientRect().bottom) })`)
    check('Conditions: the space under each row is the same (spread evenly)', condRows.length === 2 && Math.max(...condRows) - Math.min(...condRows) <= 3, condRows.join())
    const statLeft = await js(`(() => { const c = document.querySelector('.ov-stats'), pl = c.getBoundingClientRect().left + parseFloat(getComputedStyle(c).paddingLeft); return [...c.querySelectorAll('.card__title, .ov-line > span:first-child')].map((e) => Math.round(e.getBoundingClientRect().left - pl)) })()`)
    check('Stats: the title and every label (Avg place, Top 4, Win too) start at the same left edge', statLeft.length === 8 && statLeft.every((x) => Math.abs(x) <= 1), statLeft.join())
    // user-full-test (a meta comp here): every card but the Guide and Conditions.
    await go('/comp-overview/user-full-test')
    const eu = await ovBox()
    check('Comp overview grid: row 1 hero | Characters | Flex units; row 2 Item priority | Exodia; row 3 Stats | Positioning (Positioning takes the empty Conditions spot)', same(eu.hero[1], eu.strip[1]) && same(eu.hero[3], eu.prio[3]) && same(eu.flex[1], eu.strip[1]) && same(eu.flex[3], eu.strip[3]) && same(eu.prio[1], eu.exodia[1]) && same(eu.prio[3], eu.exodia[3]) && same(eu.strip[2], eu.prio[2]) && same(eu.flex[0], eu.exodia[0]) && same(eu.flex[2], eu.exodia[2]) && same(eu.stats[1], eu.pos[1]) && same(eu.pos[2], eu.flex[2]) && !eu.conds && !eu.guide, JSON.stringify(eu))
    check('Characters fits 10 units on one row', (await js(`(() => { const r = document.querySelector('.ov-strip:not(.ov-flex) .ov-strip__row'); return r.clientWidth >= 10 * document.querySelector('.ov-strip .unit-hex').getBoundingClientRect().width + 9 * parseFloat(getComputedStyle(r).columnGap) })()`)) === true)
    check('Item priority and Exodia: in the saved order, arrows only in Item priority', (await count('.ov-prio .item-path__item')) === 9 && (await count('.ov-prio .item-path__arrow')) === 8 && (await count('.ov-exodia .item-path__item')) === 6 && (await count('.ov-exodia .item-path__arrow')) === 0 && (await js(`new Set([...document.querySelectorAll('.ov-exodia .item-path__item')].map((i) => Math.round(i.getBoundingClientRect().top))).size`)) === 1)
    check('Flex units: 4, in one row', (await count('.ov-flex .unit-hex')) === 4 && (await js(`new Set([...document.querySelectorAll('.ov-flex .unit-hex')].map((i) => Math.round(i.getBoundingClientRect().top))).size`)) === 1)
    await go('/dev')
    const devChanges = await js(`[...document.querySelectorAll('.dev-list--changes li')].map((l) => l.textContent)`)
    check('Dev mode page: the change list in plain words', devChanges.includes(`Added 2-star ${unitName} to Jazz Zeri high cap conditions`) && devChanges.includes('Wrote When to play in Jazz Zeri high cap guide'), devChanges.join(' | '))
    const listLines = devChanges.filter((l) => / Zeri Fast 9 \(mine\) (item priority|Exodia items|flex units)$/.test(l))
    check('…Item priority, Exodia and Flex unit edits too ("Added … to … item priority", "Reordered …")', listLines.some((l) => /^Added .+ to Zeri Fast 9 \(mine\) item priority$/.test(l)) && listLines.some((l) => /^Removed .+ from Zeri Fast 9 \(mine\) item priority$/.test(l)) && listLines.some((l) => /^Added .+ to Zeri Fast 9 \(mine\) Exodia items$/.test(l)) && listLines.some((l) => /flex units$/.test(l)) && !devChanges.includes('Edited comp Zeri Fast 9 (mine)'), listLines.join(' | '))
    // Back to an empty Guide and Conditions, so the rest of the run sees the comp as before.
    await go('/builder?comp=jazz-zeri-test')
    await js(`document.querySelector('.guide-card textarea').select()`)
    await click('.guide-card textarea', 0)
    await key('A', ['control'])
    await key('Delete')
    for (const sel of ['.guide-card .meta-unit--guide', '.conds-card .meta-chip--augment .meta-chip__x', '.conds-card .meta-unit .meta-chip__x']) {
      while (await count(sel)) {
        const p = await must(sel.replace(/ \.meta-chip__x$/, ''))
        mouse('mouseMove', p)
        await wait(200)
        await click(sel)
      }
    }
    await wait(1700)
    const cleared = readJson(jazzFile)
    check('…and emptied again', cleared.guide.whenToPlay.text === '' && cleared.guide.phase1.championIds.length === 0 && cleared.conditions.units.length === 0 && cleared.conditions.augmentIds.length === 0)

    // My comps
    await click(MY_COMPS)
    check('My comps lists comps', (await count('.comp-list__row')) >= 4)
    await click('.comp-list__actions .icon-btn', 1) // duplicate first
    await wait(300)
    check('Duplicate adds a comp', /Duplicated/.test(await toastText()))
    await click('.comp-list__actions .btn--danger', 0)
    await wait(200)
    check('Delete asks in a branded dialog', (await count('.dialog')) === 1 && /Delete comp/.test((await text('.dialog .modal__title')) ?? ''))
    await click('.dialog [data-value="cancel"]')
    check('Cancel keeps the comp', (await count('.dialog')) === 0 && (await count('.comp-list__row')) >= 4)
    await key('Escape')

    // ---------------- New comps autosave; leaving never asks ----------------
    const newFiles = () => readdirSync(shipped).filter((f) => !shippedBefore.has(f))
    await toastsGone()
    await click(MY_COMPS)
    await click('.modal .modal__footer .btn--primary') // New comp, from the folder menu
    await wait(400)
    check('Dev mode: New comp asks Meta comp or Personal comp', (await count('.dialog [data-value="meta"]')) === 1)
    await pickMeta()
    check('New comp opens (no other question)', (await count('.dialog')) === 0 && (await count(UNIT)) === 0 && (await text('.board__name')) === 'New comp')
    const filesBefore = newFiles().length
    // Earlier checks also made "New comp" files (random names): only the file this step creates counts.
    const namesBefore = new Set(newFiles())
    await wait(1500)
    check('An empty new comp is not saved', newFiles().length === filesBefore)
    await click('.pool .seg__opt', 0)
    await click('.pool-tile__art', 0)
    await wait(1700)
    const created = newFiles().filter((f) => !namesBefore.has(f) && readJson(join(shipped, f)).name === 'New comp')
    check('A new comp autosaves as soon as it has a unit', newFiles().length === filesBefore + 1 && created.length === 1 && readJson(join(shipped, created.at(-1))).board.length === 1)
    check('The first unit on an empty comp gets the carry crown', readJson(join(shipped, created.at(-1))).board[0].carry === true && (await count(UNIT + ' .unit-flags__flag[data-flag="carry"][data-on]')) === 1)
    const newId = created.at(-1).replace(/\.json$/, '')
    await click('.pool-tile__art', 1)
    await click('.sidebar__link', 0)
    await wait(600)
    check('Leaving by the sidebar never asks, and saves the pending change first', (await count('.dialog')) === 0 && /#\/tier-list/.test(wc.getURL()) && readJson(join(shipped, `${newId}.json`)).board.length === 2)
    await click('.sidebar__link', 1)
    await wait(600)
    check('The builder reopens it', (await count(UNIT)) === 2 && (await text('.board__name')) === 'New comp')
    let closeCalls = 0
    win.on('close', (e) => {
      e.preventDefault()
      closeCalls++
    })
    await click('.pool-tile__art', 2)
    wc.send('window:close-requested')
    await wait(700)
    check('Closing the window never asks, and saves first', (await count('.dialog')) === 0 && closeCalls > 0 && readJson(join(shipped, `${newId}.json`)).board.length === 3)
    win.removeAllListeners('close')
    // Delete the open comp from My comps: branded confirm, the board clears, it isn't re-saved.
    await toastsGone()
    await click(MY_COMPS)
    const currentRow = await js(`[...document.querySelectorAll('.comp-list__row')].findIndex((r) => r.hasAttribute('data-current'))`)
    await click('.comp-list__row .btn--danger', currentRow)
    await wait(200)
    await click('.dialog [data-value="ok"]')
    await wait(500)
    check('Deleting the open comp removes its file and clears the board', !existsSync(join(shipped, `${newId}.json`)) && (await count(UNIT)) === 0 && /Deleted/.test(await toastText()))
    await key('Escape')
    await wait(1600)
    check('…and it is not saved again', !existsSync(join(shipped, `${newId}.json`)))
    // The board's own Delete comp button (round 5): off until the comp has a file, then confirm.
    const DEL_BTN = '.board__actions [aria-label="Delete comp"]'
    check('Delete comp button: in the board row, off for an unsaved comp', (await count(DEL_BTN)) === 1 && (await attr(DEL_BTN, 'aria-disabled')) === 'true')
    // The comp after a delete is a personal one: its file goes to the user comps folder.
    const userCompFiles = () => (existsSync(comps) ? readdirSync(comps) : [])
    const namesBefore2 = new Set(userCompFiles())
    await click('.pool-tile__art', 3)
    await click('.pool-tile__art', 4)
    await wait(1700)
    check('…a second unit keeps the first carry', (await count(UNIT + ' .unit-flags__flag[data-flag="carry"][data-on]')) === 1 && /carry/.test((await attr(UNIT, 'aria-label', 0)) ?? ''))
    const delId = userCompFiles().find((f) => !namesBefore2.has(f))?.replace(/\.json$/, '')
    await click(DEL_BTN)
    await wait(200)
    check('Delete comp asks first', (await count('.dialog')) === 1 && /Delete comp/.test((await text('.dialog .modal__title')) ?? ''))
    await click('.dialog [data-value="cancel"]')
    check('…cancel keeps it', !!delId && existsSync(join(comps, `${delId}.json`)) && (await count(UNIT)) === 2, delId)
    await click(DEL_BTN)
    await wait(200)
    await click('.dialog [data-value="ok"]')
    await wait(500)
    check('Delete comp (board button) removes the open comp and clears the board', !!delId && !existsSync(join(comps, `${delId}.json`)) && (await count(UNIT)) === 0)
    for (const [label, tip] of [['New comp', 'New comp'], ['My comps', 'My comps'], ['Copy team code', 'Copy team code'], ['Paste team code', 'Paste team code'], ['Delete comp', 'Delete comp']]) {
      const sel = `.board__actions [aria-label="${label}"]`
      mouse('mouseMove', await must(sel))
      await wait(700)
      check(`Board row: "${label}" shows the tooltip "${tip}" on hover (even when off)`, ((await text('.tip')) ?? '').startsWith(tip), await text('.tip'))
      mouse('mouseMove', { x: 5, y: 700 })
      await wait(250)
    }

    // ---------------- Overview + tier list ----------------
    await js("localStorage.removeItem('squire.tierListView')")
    await go('/tier-list')
    check('Team compositions: sidebar label "Team compositions", Comps title "TEAMS ▸ TIER LIST"', /Team compositions/.test((await text('.sidebar__link.active')) ?? '') && (await text('.page-title')) === 'TeamsTier list' && (await count('.page-title__arrow')) === 1)
    check('Comp overview is not in the sidebar', (await count('.sidebar__link[href*="comp-overview"]')) === 0)
    check('Tiled view is the default, and its button is on the left', (await attr('.tl-view__btn', 'aria-label', 0)) === 'Tiled view' && (await attr('.tl-view__btn', 'aria-pressed', 0)) === 'true' && (await count('.tl-row .tl-carry')) >= 4)
    check('The set logo sits between the Set dropdown and the search, as tall as the toolbar', await js(`(() => {
      const logo = document.querySelector('.tl-logo'), set = document.querySelector('.tl-toolbar .select'), search = document.querySelector('.tl-search')
      if (!logo || !set || !search) return false
      const l = logo.getBoundingClientRect(), s = set.getBoundingClientRect(), q = search.getBoundingClientRect()
      return l.left >= s.right && l.right <= q.left && Math.abs(l.height - s.height) < 2 && /logo/.test(logo.src)
    })()`))
    check('Tier list shows comps by tier', (await count('.tl-carry')) >= 4)
    check('Tier list carries have no hover tooltip', (await js(`document.querySelector('.tl-carry').hasAttribute('data-tip-key')`)) === false)
    await click('.tl-row[data-tier-letter="S"] .tl-carry[aria-label^="Open Jazz Zeri"]', 0)
    await wait(400)
    check('Click a comp opens the overview', /comp-overview/.test(wc.getURL()) && (await count('.hero')) === 1)
    check('Overview: Flex units shown; an old comp still shows Item priority and Exodia, empty', (await count('.ov-flex .unit-hex')) === 3 && (await count('.ov-prio, .ov-exodia')) === 2 && /No items yet/.test((await text('.ov-prio')) ?? '') && /No items yet/.test((await text('.ov-exodia')) ?? ''))
    await click('.ov-head__back')
    await wait(400)
    check('Back returns to Team compositions', /#\/tier-list/.test(wc.getURL()) && (await count('.tl-carry')) >= 4)
    await click('.tl-row[data-tier-letter="S"] .tl-carry[aria-label^="Open Jazz Zeri"]', 0)
    await wait(400)
    check('Overview positioning shows saved hexes', (await count('.hex-board--overview .hex-cell[data-edge="unit"]')) === 9)
    // ---- Comp overview, round 4 ----
    check('Overview: the units card is titled "Characters" like the other cards', (await text('.ov-strip > .card__title')) === 'Characters' && (await js(`getComputedStyle(document.querySelector('.ov-strip > .card__title')).fontFamily === getComputedStyle(document.querySelector('.ov-pos .card__title')).fontFamily`)))
    check('Overview: no positioning caption', (await count('.ov-caption')) === 0 && !/Front row at the top/.test((await text('.ov-pos')) ?? ''))
    check('Overview: unique traits show too (Jazz Zeri has one)', (await count('.hero__chips .trait-chip[data-level="unique"]')) >= 1)
    check('Overview: empty hexes use the hairline style, same as the builder', (await count('.hex-board--overview .hex-cell[data-edge="empty"] .hex-cell__marks')) === 19)
    const ovStats = await js(`[...document.querySelectorAll('.ov-stats .ov-line > span:first-child, .ov-stats .ov-stat__label')].map((e) => e.textContent)`)
    check('Overview Stats match the builder: tier, playstyle, trend, avg place, top 4, win, play rate', JSON.stringify(ovStats) === JSON.stringify(['Tier', 'Playstyle', 'Trend', 'Avg place', 'Top 4', 'Win', 'Play rate']), ovStats.join(', '))
    check("Overview Stats show the builder's values (4-Cost Fast 8)", /4-Cost Fast 8/.test((await text('.ov-stats')) ?? '') && (await count('.ov-stats .tier-tile')) === 1)
    // Star rule on Positioning: 3-stars always, others on hover.
    const ovShown = () => js(`[...document.querySelectorAll('.hex-board--overview .star-pill')].map((p) => p.hasAttribute('data-shown') && getComputedStyle(p).opacity !== '0')`)
    const ovLevels = await js(`[...document.querySelectorAll('.hex-board--overview .star-pill')].map((p) => p.getAttribute('aria-label'))`)
    mouse('mouseMove', { x: 5, y: 5 })
    await wait(400)
    const ovS0 = await ovShown()
    check('Positioning: only 3-star units show their stars', ovS0.length === 9 && ovS0.every((v, i) => v === (ovLevels[i] === '3-star')), ovLevels.join(' '))
    const ovLow = ovLevels.findIndex((l) => l !== '3-star')
    mouse('mouseMove', await must('.hex-board--overview .hex-cell__art', ovLow))
    await wait(300)
    check('Positioning: hovering a unit shows its star level', (await ovShown())[ovLow] === true)
    mouse('mouseMove', { x: 5, y: 5 })
    await wait(400)
    check('…and leaving hides it again', (await ovShown())[ovLow] === false)
    await click('.ov-pos__names')
    check('Show names', (await count('.hex-cell__name')) === 9)
    check('Overview background is the carry\'s full-size splash', /splash-full.DA_Zeri19/.test((await js(`document.querySelector('.backdrop__img').src`)) ?? ''))
    check('Overview background covers the whole window', await covers())
    await click('.ov-head__edit:not(.ov-head__mine)')
    await wait(500)
    check('Edit in team builder opens the builder with the comp', /builder/.test(wc.getURL()) && (await text('.board__name')) === 'Jazz Zeri high cap')
    check('Builder background is the carry\'s full-size splash', /splash-full.DA_Zeri19/.test((await js(`document.querySelector('.backdrop__img').src`)) ?? ''))
    check('Builder background covers the whole window, dimmed 20% (fixed theme value)', (await covers()) && (await js(`getComputedStyle(document.querySelector('.backdrop__dim')).opacity`)) === '0.2')
    check('Pool champions have no hover tooltip', (await count('.pool-tile [data-tip-key]')) === 0 && (await count('.unit-card[data-tip-key]')) === 0)

    // My comps dialog: focus stays inside it.
    await click(MY_COMPS)
    await key('Tab')
    await key('Tab')
    check('Focus stays inside an open dialog', await js(`!!document.activeElement.closest('.modal__panel')`))
    await key('Escape')

    // Tier list tabs
    await go('/tier-list')
    check('Tier list has the four tabs', (await count('.tl-tabs__tab')) === 4)
    const chip = () => js(`[...document.querySelectorAll('.page-chip')].map((c) => c.textContent).find((t) => /Updated|Not ranked/.test(t)) ?? null`)
    check('Comps tab shows its "Updated" chip', /^Updated /.test((await chip()) ?? ''))
    await click('.tl-view__btn', 1)
    const rowsShown = await count('.tl-crow')
    check('Row view: one full-width row per comp', rowsShown >= 20 && (await count('.tl-carry')) === 0 && (await js(`(() => { const r = document.querySelector('.tl-crow').getBoundingClientRect(), p = document.querySelector('.tl-crows').getBoundingClientRect(); return Math.abs(r.width - p.width) < 2 })()`)))
    const jazzRow = '.tl-crow[aria-label^="Open Jazz Zeri"]'
    check('Row: tier badge, carry hex, name, trait chips, every unit with items', (await count(jazzRow + ' .tl-crow__tier')) === 1 && (await count(jazzRow + ' .tl-crow__carry .unit-hex')) === 1 && /Jazz Zeri/.test((await text(jazzRow + ' .tl-crow__name')) ?? '') && (await count(jazzRow + ' .trait-chip')) >= 3 && (await count(jazzRow + ' .tl-crow__unit:not(.tl-crow__unit--nine) .unit-hex')) === 9 && (await count(jazzRow + ' .unit-hex__item')) >= 4)
    check('Row border is the tier color', (await js(`getComputedStyle(document.querySelector('${jazzRow}')).borderTopColor`)) === (await js(`getComputedStyle(document.querySelector('${jazzRow} .tl-crow__tier')).backgroundColor`)))
    check('Rows: no level 9 adds (removed in comp format 10)', (await count('.tl-crow__plus')) === 0 && (await count('.tl-crow__unit--nine')) === 0)
    check('Rows grouped by tier, in tier order', JSON.stringify(await js(`[...document.querySelectorAll('.tl-group')].map((g) => g.dataset.tierLetter)`)) === '["S","A","B","C","X"]')
    check('Rows: 7-cost units have the prismatic ring', /linear-gradient/.test(await js(`getComputedStyle(document.querySelector('.tl-crow .unit-hex[data-cost="7"] .unit-hex__ring')).backgroundImage`)))
    await click(jazzRow)
    await wait(400)
    check('Click a row opens the overview', /comp-overview\/jazz-zeri-test/.test(wc.getURL()))
    await click('.ov-head__back')
    await wait(400)
    check('Back returns to the row view', (await count('.tl-crow')) === rowsShown)
    // Drag and drop in row view: filter to Bard (C), pick it up (empty tiers open as drop zones),
    // drop it on A.
    await click('.tl-search input')
    wc.insertText('Bard test')
    await wait(300)
    const bardRow = '[data-comp-id="tl-da-bard19-test"]'
    const from = await must(bardRow)
    mouse('mouseMove', from)
    await wait(30)
    mouse('mouseDown', from)
    for (let i = 1; i <= 4; i++) {
      mouse('mouseMove', { x: from.x, y: from.y - i * 6 })
      await wait(40)
    }
    await wait(150)
    const zoneA = await must('.tl-group[data-tier-letter="A"]')
    check('Row view: while dragging, empty tiers open as drop zones', (await count('.tl-group__empty')) === 4 && (await count('.tl-ghost')) === 1)
    for (let i = 1; i <= 6; i++) {
      mouse('mouseMove', { x: zoneA.x, y: Math.round(from.y - 24 + ((zoneA.y - from.y + 24) * i) / 6) })
      await wait(40)
    }
    await wait(150)
    mouse('mouseUp', zoneA)
    await wait(600)
    const bardFile = () => readJson(join(shipped, 'tl-da-bard19-test.json'))
    check('Row view: drag a comp to another tier', bardFile().tier === 'A' && (await count('.tl-group[data-tier-letter="A"] ' + bardRow)) === 1)
    await js('document.activeElement?.blur()')
    await key('Z', ['control'])
    await wait(500)
    check('Row view: Ctrl+Z undoes it', bardFile().tier === 'C')
    await click('.tl-search input')
    await key('A', ['control'])
    await key('Backspace')
    await wait(200)
    await click('.tl-view__btn', 0)
    // Playstyle filter (round 4): Show All, then the six playstyles in the builder's order.
    await click('.tl-toolbar .select__btn', 1)
    const filterOpts = await js(`[...document.querySelectorAll('.menu--select [role="option"]')].map((o) => o.textContent)`)
    check('Playstyle filter: "Show All" then the six playstyles; no Standard, no Not set', JSON.stringify(filterOpts) === JSON.stringify(['Show All', '1-Cost Reroll', '2-Cost Reroll', '3-Cost Reroll', '4-Cost Fast 8', 'Fast 9', 'Lose Streak']), filterOpts.join(', '))
    check('The dropdown is a layer on <body>, lined up with the button\'s right edge, inside the window', await js(`(() => { const m = document.querySelector('body > .floating.menu--select'); const b = document.querySelectorAll('.tl-toolbar .select__btn')[1].getBoundingClientRect(); if (!m) return false; const r = m.getBoundingClientRect(); return Math.abs(r.right - b.right) < 1 && r.top >= b.bottom && r.right <= innerWidth })()`))
    // The shading bug (round 4): the menu was a blurred layer inside the toolbar, over glass rows;
    // hovering the search or the button left a shaded box behind it. Floating layers are now solid
    // (no backdrop-filter) and live on <body>.
    const noBlur = await js(`['.floating.menu--select'].concat([...document.querySelectorAll('.tip, .popover, .menu')].map(() => null)).filter(Boolean).every((q) => getComputedStyle(document.querySelector(q)).backdropFilter === 'none')`)
    mouse('mouseMove', await must('.tl-toolbar .tl-search'))
    await wait(250)
    const hoverSearch = await js(`!!document.querySelector('.floating.menu--select')`)
    mouse('mouseMove', await must('.tl-toolbar .select__btn', 1))
    await wait(250)
    check('Dropdown: no backdrop blur, and hovering the search / button keeps it open and unchanged', noBlur && hoverSearch && (await count('.floating.menu--select')) === 1)
    await click('.menu--select [role="option"]', 4) // 4-Cost Fast 8 (Jazz Zeri was set to it above)
    await wait(200)
    check('Playstyle filter uses the builder\'s playstyle', (await count('.tl-carry[aria-label^="Open Jazz Zeri"]')) === 1 && (await count('.tl-carry[aria-label^="Open Smeech"]')) === 0)
    await click('.tl-toolbar .select__btn', 1)
    await click('.menu--select [role="option"]', 0)
    await wait(200)
    check('"Show All" clears the filter', (await count('.tl-carry')) >= 20 && (await text('.tl-toolbar__end .select__btn')) === 'Show All')
    await go('/tier-list')
    await click('.tl-tabs__tab', 1)
    await wait(300)
    check('Items tab: sub-tabs (Craftables, Radiants, Artifacts, Emblems, Consumables) + tier rows', (await count('.tl-subtabs .chip')) === 5 && (await count('.tl-row')) === 4)
    check('Items tab title: "ITEMS ▸ TIER LIST"', (await text('.page-title')) === 'ItemsTier list')
    check('Items tab has its own chip ("Not ranked yet" until edited)', (await chip()) === 'Not ranked yet', await chip())
    await click('.tl-edit')
    check('Edit tiers shows the Unranked row', (await count('.tl-row[data-muted] .tl-entry')) > 5)
    await click('.tl-row[data-muted] .tl-entry', 0)
    await click('.tl-row[data-tier-letter="S"] .tl-row__items')
    await wait(400)
    check('Click an item then a tier ranks it', (await count('.tl-row[data-tier-letter="S"] .tl-entry')) === 1)
    check('…and the Items chip now says "Updated"', /^Updated /.test((await chip()) ?? ''))
    await click('.tl-tabs__tab', 2)
    await wait(200)
    check('Augments tab: Rarity and Category filters (Show All), no rarity tabs', (await count('.tl-subtabs .chip')) === 0 && (await count('.tl-toolbar .select__btn')) === 3 && (await js(`[...document.querySelectorAll('.tl-toolbar .select__btn')].slice(1).every((b) => /Show All/.test(b.textContent))`)))
    check('Augments tab title: "AUGMENTS ▸ TIER LIST"', (await text('.page-title')) === 'AugmentsTier list')
    check('Augments tab keeps its own chip', (await chip()) === 'Not ranked yet', await chip())
    await click('.tl-tabs__tab', 3)
    await wait(300)
    // ---- Best in slot (round 4: set by hand in data/sets/set-19/best-in-slot.json) ----
    check('Best in slot title: "BEST IN SLOT", one color, no arrow', (await text('.page-title')) === 'Best in slot' && (await count('.page-title__arrow, .page-title__second')) === 0)
    const champCount = await js("window.squire.sets.get('set-19').then((s) => s.champions.length)")
    check('Best in slot: a grid of every champion', (await count('.tl-bis__tile')) === champCount, String(champCount))
    check('Best in slot: no "Updated" chip, no tier rows, no note under the search, nothing to edit', (await chip()) === null && (await count('.tl-row')) === 0 && (await count('.tl-view')) === 0 && (await count('.tl-bis__note')) === 0 && (await count('.page--tier-list .tl-edit')) === 0)
    const bisFile = JSON.parse(readFileSync(bisPath, 'utf-8'))
    check('best-in-slot.json holds builds only (3 items each, at most 8)', Object.values(bisFile.champions ?? {}).every((c) => Array.isArray(c.builds) && !('top' in c) && !('items' in c) && c.builds.length <= 8 && c.builds.every((b) => b.length === 3)))
    check('Champions without data: "No builds yet", portraits at full color (no dimming)', (await count('.tl-bis__tile[data-empty] .tl-bis__none')) > 0 && (await js(`[...document.querySelectorAll('.tl-bis__tile[data-empty]')].every((t) => { for (let e = t.querySelector('.unit-hex'); e && e !== document.body; e = e.parentElement) { const c = getComputedStyle(e); if (parseFloat(c.opacity) < 1 || c.filter !== 'none') return false } return true })`)))
    // Fixed header, scrolling grid, ending as far above the window bottom as the page starts below its top.
    const bisGeom = () => js(`(() => { const s = document.querySelector('.tl-bis__scroll'), r = s.getBoundingClientRect(), side = document.querySelector('.sidebar').getBoundingClientRect(); return { bottom: r.bottom, side: side.bottom, pad: parseFloat(getComputedStyle(document.querySelector('.app__page')).paddingTop), top: document.querySelector('.page-title').getBoundingClientRect().top, chips: document.querySelector('.tl-bis .tl-subtabs').getBoundingClientRect().top, search: document.querySelector('.tl-search').getBoundingClientRect().top, st: s.scrollTop, sh: s.scrollHeight, ch: s.clientHeight, page: document.documentElement.scrollHeight, win: innerHeight, bar: s.offsetWidth - s.clientWidth, sbw: getComputedStyle(s).scrollbarWidth } })()`)
    const g0 = await bisGeom()
    check('Best in slot: the grid scroll area ends the page margin above the window bottom (like the Team builder and Comp overview)', Math.abs(g0.win - g0.bottom - g0.pad) < 1, `${g0.win - g0.bottom} vs ${g0.pad}`)
    check('Best in slot: the page itself doesn\'t scroll, only the grid does', g0.page <= g0.win + 1 && g0.sh > g0.ch, JSON.stringify(g0))
    check('Best in slot: no visible scrollbar', g0.bar === 0 && g0.sbw === 'none')
    check('Best in slot: the grid fades out at its bottom edge', /linear-gradient/.test(await js(`getComputedStyle(document.querySelector('.tl-bis__scroll')).maskImage`)))
    mouse('mouseMove', await must('.tl-bis__tile', 4))
    wc.sendInputEvent({ type: 'mouseWheel', x: (await must('.tl-bis__tile', 4)).x, y: (await must('.tl-bis__tile', 4)).y, deltaX: 0, deltaY: -400 })
    await wait(500)
    const g1 = await bisGeom()
    check('Mouse wheel scrolls the grid; title, chips, tabs and search stay put', g1.st > 0 && g1.top === g0.top && g1.chips === g0.chips && g1.search === g0.search && g1.page <= g1.win + 1, `scrollTop ${g1.st}`)
    await js("document.querySelector('.tl-bis__scroll').focus()")
    await key('End')
    await wait(400)
    const g2 = await bisGeom()
    check('Keyboard (End) scrolls the grid to the bottom', g2.st >= g2.sh - g2.ch - 2, `${g2.st} / ${g2.sh - g2.ch}`)
    await key('Home')
    await wait(400)
    const dragFrom = await must('.tl-bis__tile', 12)
    await dragTo(dragFrom, { x: dragFrom.x, y: dragFrom.y - 300 })
    await wait(200)
    const g3 = await bisGeom()
    check('Dragging scrolls the grid, and the drag does not open a champion', g3.st > 200 && (await count('.bis-detail')) === 0, `scrollTop ${g3.st}`)
    // Hand-set data: a temporary entry for Zeri (the file is put back afterwards).
    const IE = 'DA_InfinityEdge', LW = 'DA_LastWhisper', GS = 'DA_GiantSlayer', GR = 'DA_GuinsoosRageblade'
    writeFileSync(bisPath, JSON.stringify({ ...bisFile, champions: { ...bisFile.champions, DA_Zeri19: { name: 'Zeri', builds: [[IE, LW, GS], [GR, IE, LW]] } } }, null, 2))
    // A real reload (like a new launch): changing routes only changes the hash, and the set data
    // is loaded once per launch.
    await go('/tier-list?tab=bis')
    await relaunch()
    await answerDiscard()
    const zeriTile = '.tl-bis__tile[aria-label^="Zeri:"]'
    const zeriBis = await js(`[...document.querySelectorAll('${zeriTile} .item-icon')].map((i) => i.alt)`)
    check('Zeri shows the first build from best-in-slot.json, in order', JSON.stringify(zeriBis) === JSON.stringify(['Infinity Edge', 'Last Whisper', 'Giant Slayer']), zeriBis.join(', '))
    await click('.tl-bis .chip[data-cost="5"]')
    check('Cost filter', (await count('.tl-bis__tile')) > 0 && (await count('.tl-bis__group')) === 1)
    await click('.tl-bis .chip', 0)
    await click('.tl-search input')
    wc.insertText('zeri')
    await wait(200)
    check('Search', (await count('.tl-bis__tile')) === 1)
    await click(zeriTile)
    await wait(300)
    check('Detail: the ranked builds from the file, no single items', (await count('.bis-detail__build')) === 2 && (await count('.bis-detail__build .bis-detail__item')) === 6 && (await count('.bis-detail__single')) === 0)
    // Dev mode: the build editor.
    check('Dev mode: each build has move / edit / remove buttons, plus "Add build"', (await count('.bis-detail__actions')) === 2 && (await count('.bis-detail__add')) === 1)
    await click('.bis-detail__add')
    await wait(200)
    check('Add build: an editor with 3 empty slots; cannot save until all 3 are filled', (await count('.bis-editor__slot')) === 3 && (await js(`document.querySelector('.bis-editor .btn--primary').disabled`)) === true)
    for (const i of [0, 1, 2]) await click('.bis-editor__option', i)
    await click('.bis-editor .btn--primary')
    await wait(500)
    const zeriFile = () => readJson(bisPath).champions.DA_Zeri19?.builds ?? []
    check('Dev mode: the new build is saved into best-in-slot.json and shown', zeriFile().length === 3 && zeriFile()[2].length === 3 && (await count('.bis-detail__build')) === 3, JSON.stringify(zeriFile()))
    await click('.bis-detail__actions [aria-label="Move down"]', 0)
    await wait(400)
    check('Dev mode: Move down reorders the builds (saved)', JSON.stringify(zeriFile()[1]) === JSON.stringify([IE, LW, GS]) && JSON.stringify(zeriFile()[0]) === JSON.stringify([GR, IE, LW]))
    await click('.bis-detail__actions [aria-label="Edit build"]', 0)
    await wait(200)
    await click('.bis-editor__slot', 0)
    await click('.bis-editor__option', 5)
    await click('.bis-editor .btn--primary')
    await wait(400)
    check('Dev mode: editing a build replaces it', zeriFile()[0][0] !== GR && zeriFile().length === 3, JSON.stringify(zeriFile()[0]))
    await click('.bis-detail__actions .btn--danger', 2)
    await wait(400)
    check('Dev mode: remove deletes a build', zeriFile().length === 2 && (await count('.bis-detail__build')) === 2)
    await key('Escape')
    // At most 8 builds.
    writeFileSync(bisPath, JSON.stringify({ ...bisFile, champions: { ...bisFile.champions, DA_Zeri19: { name: 'Zeri', builds: Array.from({ length: 8 }, () => [IE, LW, GS]) } } }, null, 2))
    await relaunch()
    await answerDiscard()
    await click(zeriTile)
    await wait(300)
    check('Dev mode: a champion with 8 builds cannot get another', (await count('.bis-detail__build')) === 8 && (await js(`document.querySelector('.bis-detail__add').disabled`)) === true)
    const refused = await js(`window.squire.dev.saveBestInSlot('set-19', 'DA_Zeri19', Array.from({ length: 9 }, () => ['DA_InfinityEdge', 'DA_LastWhisper', 'DA_GiantSlayer'])).then(() => 'saved', () => 'refused')`)
    check('…and the main process refuses a 9th (and builds that are not 3 items)', refused === 'refused' && (await js(`window.squire.dev.saveBestInSlot('set-19', 'DA_Zeri19', [['DA_InfinityEdge']]).then(() => 'saved', () => 'refused')`)) === 'refused')
    await key('Escape')
    writeFileSync(bisPath, bisBefore)
    await relaunch()
    await answerDiscard()
    await click('.tl-bis__tile[data-empty]', 0)
    await wait(300)
    check('Detail for a champion with no data: an empty state, no items', (await count('.bis-detail__empty')) === 1 && (await count('.bis-detail__build .bis-detail__item')) === 0)
    await key('Escape')

    // ---- Migration: the stress comp (format 4, old item priority row headed by Sona) ----
    await go('/builder?comp=stress-test')
    check('Stress comp: Sona is the carry', JSON.stringify(await crowned()) === '["Sona"]')
    check('Stress comp: Item priority and Exodia full, each on one row', (await count('.prio .item-list .edit-chip__body')) === 10 && (await count('.exodia .item-list .edit-chip__body')) === 6 && (await oneRowIn('.prio')) && (await oneRowIn('.exodia')))
    await go('/builder?comp=old-format-test')
    check('Migration: format 1 carry kept, Item priority empty', JSON.stringify(await crowned()) === '["Kobuko"]' && (await count('.prio .item-list .edit-chip__body')) === 0)
    // Format 7 (round 4): "core" dropped, "standard" playstyle becomes not set, the others keep their ids.
    const migrated = await js(`window.squire.comps.list().then((l) => JSON.stringify(Object.fromEntries(l.entries.filter((e) => ['migrate-7-test', 'half-board-test', 'jazz-zeri-test'].includes(e.comp.id)).map((e) => [e.comp.id, { format: e.comp.format, speed: e.comp.playstyle.speed, core: e.comp.board.some((u) => 'core' in u), carry: e.comp.board.filter((u) => u.carry).map((u) => u.championId) }]))))`)
    const mg = JSON.parse(migrated)
    check('Migration (format 7): "core" removed from every unit, the carry kept', mg['migrate-7-test'].format === 10 && !mg['migrate-7-test'].core && !mg['half-board-test'].core && JSON.stringify(mg['migrate-7-test'].carry) === '["DA_Zeri19"]', migrated)
    check('Migration (format 7): Standard becomes not set; Fast 9 keeps its id', mg['migrate-7-test'].speed === null && mg['half-board-test'].speed === 'fast9', migrated)
    await go('/builder?comp=migrate-7-test')
    check('Migration: the builder shows no playstyle for an old Standard comp', (await count('.stats [aria-label="Playstyle"] .seg__opt[aria-checked="true"]')) === 0)

    // ---------------- Tier list drag and drop ----------------
    await go('/tier-list')
    const row = (t) => `.tl-row[data-tier-letter="${t}"]`
    const inRow = (t) => js(`[...document.querySelectorAll('${row(t)} [data-comp-id]')].map((e) => e.dataset.compId)`)
    const rowEnd = (t) =>
      js(`(() => { const r = document.querySelector('${row(t)} .tl-row__items').getBoundingClientRect(); return { x: Math.round(r.right - 30), y: Math.round(r.top + r.height / 2) } })()`)
    const compAt = (id) => must(`[data-comp-id="${id}"]`)
    // The test comps are all meta comps, in the draft folder.
    const fileOf = (id) => readJson(join(shipped, `${id}.json`))
    // A drag that stays down so the in-between state can be checked, then finishes.
    const dragHold = async (from, to) => {
      mouse('mouseMove', from)
      await wait(30)
      mouse('mouseDown', from)
      for (let s = 1; s <= 8; s++) {
        mouse('mouseMove', { x: Math.round(from.x + ((to.x - from.x) * s) / 8), y: Math.round(from.y + ((to.y - from.y) * s) / 8) })
        await wait(25)
      }
      await wait(120)
    }

    const bard = 'tl-da-bard19-test'
    await dragHold(await compAt(bard), await rowEnd('A'))
    check('While dragging: a ghost of the hex, the target row lit, a gap where it lands', (await count('.tl-ghost .unit-hex')) === 1 && (await count(`${row('A')}[data-drop-target]`)) === 1 && (await count(`${row('A')} .tl-gap`)) === 1)
    mouse('mouseUp', await rowEnd('A'))
    await wait(500)
    check('Drag a comp to another tier', (await inRow('A')).at(-1) === bard && !(await inRow('C')).includes(bard))
    check('The comp file on disk has the new tier', fileOf(bard).tier === 'A' && Number.isInteger(fileOf(bard).order))
    check('A "Moved to A · Undo" toast shows', /Moved to A/.test(await toastText()) && (await count('.toast__action')) >= 1)
    await key('Z', ['control'])
    await wait(500)
    check('Ctrl+Z undoes the move (on disk too)', (await inRow('C')).includes(bard) && fileOf(bard).tier === 'C')

    await dragTo(await compAt(bard), await rowEnd('A'))
    await wait(400)
    await click('.toast__action')
    await wait(500)
    check('The toast\'s Undo undoes it too', (await inRow('C')).includes(bard) && fileOf(bard).tier === 'C')

    const firstA = (await inRow('A'))[0]
    const lastA = (await inRow('A')).at(-1)
    const firstPos = await compAt(firstA)
    await dragTo(await compAt(lastA), { x: firstPos.x - 20, y: firstPos.y })
    await wait(500)
    check('Drag inside a row reorders it, and the order is saved', (await inRow('A'))[0] === lastA && fileOf(lastA).order === 0 && fileOf(firstA).order === 1)

    const ahri = 'tl-da-19-ahri-test'
    await dragTo(await compAt(ahri), await rowEnd('X'))
    await wait(500)
    check('Dropping into X: no "hits at" badge, nothing extra saved', (await inRow('X')).includes(ahri) && fileOf(ahri).tier === 'X' && !('hitTier' in fileOf(ahri)) && (await count(`[data-comp-id="${ahri}"] .tl-carry__badge[data-tier-letter]`)) === 0)
    check('X comps never show a tier letter badge', (await count('.tl-row[data-tier-letter="X"] .tl-carry__badge[data-tier-letter]')) === 0)
    await dragTo(await compAt(ahri), await rowEnd('B'))
    await wait(500)
    check('Dragging out of X works', fileOf(ahri).tier === 'B')

    const vi = 'tl-da-vi19-test'
    const beforeEsc = JSON.stringify(fileOf(vi))
    await dragHold(await compAt(vi), await rowEnd('S'))
    await key('Escape')
    mouse('mouseUp', await rowEnd('S'))
    await wait(400)
    check('Escape cancels a drag', (await count('.tl-ghost')) === 0 && (await inRow('C')).includes(vi) && JSON.stringify(fileOf(vi)) === beforeEsc && !/#\/comp-overview/.test(wc.getURL()))

    await click('.tl-search input')
    wc.insertText('Lucian')
    await wait(200)
    const lucian = 'tl-da-lucian19-test'
    check('Search leaves other tiers empty', (await count('.tl-row__empty')) === 4)
    await dragTo(await compAt(lucian), await rowEnd('S'))
    await wait(500)
    check('Empty tiers accept drops', fileOf(lucian).tier === 'S')
    await click('.tl-search input')
    await key('A', ['control'])
    await key('Backspace')
    await wait(200)

    // Keyboard alternative
    const draven = 'tl-da-draven19-test'
    await js(`document.querySelector('[data-comp-id="${draven}"]').focus()`)
    await key('Up', ['alt'])
    await wait(500)
    check('Alt+Up moves the focused comp a tier up', fileOf(draven).tier === 'A' && (await js(`document.activeElement.dataset.compId`)) === draven)
    const aBefore = await inRow('A')
    const at = aBefore.indexOf(draven)
    await key(at > 0 ? 'Left' : 'Right', ['alt'])
    await wait(500)
    const aAfter = await inRow('A')
    check('Alt+Left / Alt+Right reorder it', aAfter.indexOf(draven) === (at > 0 ? at - 1 : at + 1))
    await key('Down', ['alt'])
    await wait(500)
    check('Alt+Down moves it back down', fileOf(draven).tier === 'B')
    await click(`[data-comp-id="${firstA}"]`)
    await wait(400)
    check('A plain click on a comp still opens it', wc.getURL().includes(`comp-overview/${firstA}`))

    // ---------------- Branded UI ----------------
    await go('/tier-list')
    check('Launch screen is gone once loaded', (await count('#boot')) === 0)
    check('Own title bar: minimize, maximize, close', (await count('.titlebar__btn')) === 3 && (await count('.titlebar')) === 1)
    for (const page of ['/tier-list', '/tier-list?tab=bis', '/builder', '/comp-overview', '/help', '/settings']) {
      await go(page)
      check(`No native title tooltips on ${page}`, (await count('[title]')) === 0)
    }
    await go('/tier-list')
    mouse('mouseMove', { x: 800, y: 500 })
    await wait(100)
    const collapseBtn = await must('.sidebar__collapse')
    mouse('mouseMove', { x: collapseBtn.x - 3, y: collapseBtn.y })
    await wait(30)
    mouse('mouseMove', collapseBtn)
    await wait(500)
    const tipStyle = await js(`(() => { const t = document.querySelector('.tip'); if (!t) return null; const c = getComputedStyle(t); return { r: c.borderTopLeftRadius, rem8: Math.abs(parseFloat(c.borderTopLeftRadius) - parseFloat(getComputedStyle(document.documentElement).fontSize) / 2) < 0.1, color: c.color } })()`)
    check('Button tooltips are the branded tip (arrow, 8px radius at 1080p, paper text)', (await count('.tip .tip__arrow')) === 1 && tipStyle?.rem8 && tipStyle?.color === 'rgb(232, 220, 200)', JSON.stringify(tipStyle))
    await click('.tl-search input', 0, 'right')
    check('Right-click in a text field opens the branded menu', (await count('.menu--context .menu__item')) === 4)
    await key('Escape')
    check('Escape closes it', (await count('.menu--context')) === 0)
    await click('.tl-toolbar .select__btn', 0)
    check('Set dropdown is a branded menu', (await count('.menu--select [role="option"]')) >= 1)
    await key('Escape')

    // ---------------- Help, empty Settings, fixed theme ----------------
    await go('/tier-list')
    const tb = await js(`(() => { const b = document.querySelector('.titlebar__buttons'); const c = getComputedStyle(b); return { glass: b.classList.contains('glass'), blur: c.backdropFilter, bg: c.backgroundColor } })()`)
    check('Window buttons sit on a glass backdrop', tb.glass && /blur/.test(tb.blur) && tb.bg !== 'rgba(0, 0, 0, 0)', JSON.stringify(tb))
    const links = await js(`[...document.querySelectorAll('.sidebar__link')].map((l) => l.textContent)`)
    check('Help sits directly above Settings in the sidebar', links.at(-2) === 'Help' && links.at(-1) === 'Settings', links.join(' | '))
    await click('.sidebar__help')
    await wait(300)
    check('Help opens: "HELP" title and nothing else', /#\/help/.test(wc.getURL()) && (await text('.page-title')) === 'Help' && (await count('.page--help > *')) === 1 && (await count('.sidebar__help.active')) === 1)
    await click('.sidebar__settings')
    await wait(300)
    check('Settings opens: "SETTINGS" title and the Live capture card, Off by default', (await text('.page-title')) === 'Settings' && (await count('.page--settings > *')) === 2 && (await count('.page--settings .slider')) === 0 && (await text('.settings__card .card__title')) === 'Live capture' && (await js(`document.querySelector('[data-testid=live-capture-toggle] [aria-checked=true]')?.textContent`)) === 'Off')
    check('Help and Settings have no chips, but keep the chip row space', (await count('.page-chip')) === 0 && (await js(`document.querySelector('.page-head__chips').getBoundingClientRect().height`)) > 10)

    // ---------------- Round 4: title heights, Live game chips + icon, + New comp, overview traits ----------------
    const titleAt = () => js(`(() => { const t = document.querySelector('.page-title').getBoundingClientRect(); return Math.round(t.top * 10) / 10 + '/' + Math.round(t.height * 10) / 10 })()`)
    const titles = {}
    for (const [name, hash] of [['Comps', '/tier-list'], ['Items', '/tier-list?tab=items'], ['Augments', '/tier-list?tab=augments'], ['Best in slot', '/tier-list?tab=bis'], ['Team builder', '/builder?comp=jazz-zeri-test'], ['Comp overview', '/comp-overview/jazz-zeri-test'], ['Live game', '/live-game'], ['Help', '/help'], ['Settings', '/settings'], ['Dev mode', '/dev']]) {
      await go(hash)
      titles[name] = await titleAt()
    }
    check('Every page title sits at exactly the same height', new Set(Object.values(titles)).size === 1, JSON.stringify(titles))
    await go('/live-game')
    const liveChips = await js(`[...document.querySelectorAll('.page-chip')].map((c) => c.textContent)`)
    check('Live game: "Patch 19.1c" and "Live for 00:00" chips above the title', JSON.stringify(liveChips) === '["Patch 19.1c","Live for 00:00"]', liveChips.join(' | '))
    check('Live game: the new sidebar icon (crossed swords), same size and stroke as the others', await js(`(() => { const l = document.querySelector('.sidebar__link[href="#/live-game"] svg'), b = document.querySelector('.sidebar__link[href="#/builder"] svg'); return /M14.5 17.5L3 6V3h3/.test(l.innerHTML) && l.getAttribute('stroke-width') === b.getAttribute('stroke-width') && l.getBoundingClientRect().width === b.getBoundingClientRect().width })()`))

    // + New comp in the builder header, beside the folder button.
    await go('/builder?comp=jazz-zeri-test')
    const headBtns = await js(`[...document.querySelectorAll('.board__actions > .icon-btn, .board__actions > span > .icon-btn')].map((b) => b.getAttribute('aria-label'))`)
    check('Builder header: a + New comp button next to the folder', headBtns[0] === 'New comp' && headBtns[1] === 'My comps', headBtns.join(', '))
    await toastsGone()
    await click(NEW_BTN)
    await wait(400)
    await pickMeta()
    check('+ starts a new empty comp (after the Meta / Personal question)', (await count(UNIT)) === 0 && (await text('.board__name')) === 'New comp' && (await count('.dialog, .modal')) === 0)
    check('…and the jazz comp was kept (opens again)', (await js(`window.squire.comps.list().then((l) => l.entries.some((e) => e.comp.id === 'jazz-zeri-test'))`)))
    await click(MY_COMPS)
    check('"New comp" is still in the folder menu', /New comp/.test((await text('.modal .modal__footer')) ?? ''))
    await key('Escape')

    // Comp overview traits: always two rows tall, "+N" when more than fit.
    const heroTraits = () => js(`(() => { const b = document.querySelector('.hero__chips'), h = document.querySelector('.hero'); const chips = [...b.querySelectorAll('.trait-chip:not(.hero__more)')]; return { box: Math.round(b.getBoundingClientRect().height * 10) / 10, card: Math.round(h.getBoundingClientRect().height * 10) / 10, shown: chips.length, more: b.querySelector('.hero__more')?.textContent ?? null, fits: chips.concat([...b.querySelectorAll('.hero__more')]).every((c) => c.getBoundingClientRect().bottom <= b.getBoundingClientRect().bottom + 0.5), rowH: chips[0] ? chips[0].getBoundingClientRect().height : 0 } })()`)
    const tr = {}
    for (const n of [1, 10, 16]) {
      await go(`/comp-overview/traits-${n}-test`)
      tr[n] = await heroTraits()
    }
    check('Overview traits: the area is the same height (two rows) with 1, 10 and 16 traits', tr[1].box === tr[10].box && tr[10].box === tr[16].box && tr[1].box >= tr[1].rowH * 2 && tr[1].box < tr[1].rowH * 3, JSON.stringify(tr))
    check('Overview traits: 1 trait shows, no "+N"; 10 traits all shown or behind "+N"', tr[1].shown === 1 && tr[1].more === null && tr[10].shown + Number(tr[10].more?.slice(1) ?? 0) === 10 && tr[10].fits)
    check('Overview traits: 16 traits show "+N" as the last chip, inside the two rows', tr[16].more !== null && tr[16].shown + Number(tr[16].more.slice(1)) === 16 && tr[16].fits && tr[16].shown >= 8, JSON.stringify(tr[16]))
    await click('.hero__more')
    await wait(200)
    check('"+N" opens the rest in a small branded popover', (await count('body > .floating.popover .trait-chip')) === Number(tr[16].more.slice(1)))
    mouse('mouseMove', await must('body > .floating.popover .trait-chip', 0))
    await wait(700)
    check('…with trait tooltips', (await count('.tip')) === 1)
    await key('Escape')
    check('Escape closes it', (await count('.floating.popover')) === 0)
    await go('/comp-overview/stress-test')
    check('Overview: 7-cost units have the prismatic border (Characters and Positioning)', /linear-gradient/.test(await js(`getComputedStyle(document.querySelector('.ov-strip .unit-hex[data-cost="7"] .unit-hex__ring')).backgroundImage`)) && /linear-gradient/.test(await js(`getComputedStyle(document.querySelector('.hex-board--overview .hex-cell[data-cost="7"] .hex-cell__glass')).backgroundImage`)))
    await go('/settings')

    const theme = await js(`(() => { const r = getComputedStyle(document.documentElement); const card = getComputedStyle(document.querySelector('.sidebar'))
      return { op: r.getPropertyValue('--glass-opacity').trim(), blur: card.backdropFilter, rem: parseFloat(r.fontSize), k: r.getPropertyValue('--splash-fade-strength').trim(), reach: r.getPropertyValue('--splash-fade-reach').trim(), angle: r.getPropertyValue('--splash-fade-angle').trim(), bg: document.querySelector('.backdrop__img').src, dim: getComputedStyle(document.querySelector('.backdrop__dim')).opacity } })()`)
    check('Glass is fixed at 50% / 12px (at 1920×1080)', Number(theme.op) === 0.5 && Math.abs(parseFloat(theme.blur.replace('blur(', '')) - theme.rem * 0.75) < 0.1, JSON.stringify(theme))
    check('Fade is fixed at 80 / 90 / 90°', Number(theme.k) === 0.8 && Number(theme.reach) === 90 && theme.angle === '90deg')
    check('Set splash is Concert stage, no dim', /concert-stage/.test(theme.bg) && theme.dim === '0' && (await covers()))
    // An old saved Appearance file is ignored (and cleared) on launch.
    await js(`localStorage.setItem('squire.appearance', JSON.stringify({ setSplash: 'old-splash', glassOpacity: 0, glassBlur: 0, fadeStrength: 10 }))`)
    await relaunch()
    check('Old Appearance settings are ignored and cleared', /concert-stage/.test(await js(`document.querySelector('.backdrop__img').src`)) && (await js(`getComputedStyle(document.documentElement).getPropertyValue('--glass-opacity').trim()`)) == 0.5 && (await js(`localStorage.getItem('squire.appearance')`)) === null)
    check('Collapsed rail: Help works there too', await (async () => {
      await click('.sidebar__collapse')
      await click('.sidebar__help')
      await wait(300)
      const ok = (await count('.sidebar[data-collapsed] .sidebar__help.active')) === 1
      await click('.sidebar__collapse')
      return ok
    })())

    // ---------------- Dev mode: meta editing (meta / user split) ----------------
    await go('/tier-list')
    check('Dev mode: a "Dev mode" link above Help in the sidebar', (await count('.sidebar__dev')) === 1 && (await js(`document.querySelector('.sidebar__dev').nextElementSibling?.classList.contains('sidebar__help')`)) === true)
    await click('.sidebar__dev')
    await wait(300)
    check('Dev mode page: title "DEV MODE" (one color, no arrow), the draft changes, Publish / Discard / Lock', /#\/dev/.test(wc.getURL()) && (await text('.page-title')) === 'Dev mode' && (await count('.page-title__second')) === 0 && (await count('.dev-card')) >= 1 && (await count('.dev-actions__publish')) === 1 && (await count('.dev-actions__lock')) === 1)
    check('Dev mode page: the test comps are listed as problems (they could never be published)', /test comp/.test((await text('.dev-card--problems')) ?? '') && (await js(`document.querySelector('.dev-actions__publish').disabled`)) === true)
    // Item popup: champions an item is good on (separate from Best in slot), editable in dev mode.
    await go('/tier-list?tab=items')
    const sIds = () => js(`[...document.querySelectorAll('.tl-row[data-tier-letter="S"] .tl-entry')].map((e) => e.dataset.entryId)`)
    const sBefore = await sIds()
    await click('.tl-edit')
    await click('.tl-row[data-muted] .tl-entry', 0)
    await click('.tl-row[data-tier-letter="S"] .tl-row__items')
    await wait(400)
    await click('.tl-edit')
    const s0 = await sIds()
    check('Edit tiers: a newly ranked item goes to the end of S (tiers are saved as ordered lists)', s0.length === sBefore.length + 1 && s0.length >= 2 && JSON.stringify(readJson(tierListFile).items.S) === JSON.stringify(s0), JSON.stringify(readJson(tierListFile).items))
    const n = s0.length
    await js(`document.querySelectorAll('.tl-row[data-tier-letter="S"] .tl-entry')[${n - 1}].focus()`)
    await key('Left', ['alt'])
    await wait(400)
    const swapped = [...s0.slice(0, n - 2), s0[n - 1], s0[n - 2]]
    check('Dev mode: Alt+Left reorders inside the tier and saves the meta order', JSON.stringify(readJson(tierListFile).items.S) === JSON.stringify(swapped) && JSON.stringify(await sIds()) === JSON.stringify(swapped))
    check('Dev mode: the user ordering file is not used', !existsSync(join(app.getPath('userData'), 'ordering.json')))
    await click('.tl-row[data-tier-letter="S"] .tl-entry', 0)
    await wait(300)
    check('Click an item: a popup of champions it\'s good on ("Good on")', (await count('.item-champs')) === 1 && /Good on/.test((await text('.item-champs')) ?? ''))
    const itemId = (await sIds())[0]
    await click('.item-champs__option', 0)
    await wait(300)
    await click('.item-champs__option', 0)
    await wait(300)
    const icFile = () => readJson(icPath).items?.[itemId]?.champions ?? []
    check('Dev mode: adding champions saves them into item-champions.json (not best-in-slot.json)', icFile().length === 2 && (await count('.item-champs__row')) === 2 && readFileSync(bisPath, 'utf-8') === bisBefore)
    await click('.item-champs__row .icon-btn', 0)
    await wait(300)
    check('Dev mode: removing a champion saves too', icFile().length === 1 && (await count('.item-champs__row')) === 1)
    await key('Escape')
    // My comps: Meta comps and My comps sections; a personal comp goes to user data.
    await go('/builder?comp=jazz-zeri-test')
    await toastsGone()
    await click(MY_COMPS)
    check('Dev mode: My comps has "Meta comps" and "My comps" sections', JSON.stringify(await js(`[...document.querySelectorAll('.comp-list__heading')].map((h) => h.textContent)`)) === '["Meta comps","My comps"]')
    await key('Escape')
    await click(NEW_BTN)
    await wait(300)
    await click('.dialog [data-value="user"]')
    await wait(300)
    check('Dev mode: a personal comp has no Comp stats card', (await count('.stats')) === 0)
    await click('.pool .seg__opt', 0)
    await click('.pool-tile__art', 0)
    await wait(1700)
    const userFiles = () => (existsSync(comps) ? readdirSync(comps).filter((f) => f.endsWith('.json')) : [])
    check('Dev mode: a personal comp saves to user data, not to the meta folder', userFiles().length === 1 && readJson(join(comps, userFiles()[0])).origin === 'user' && readJson(join(comps, userFiles()[0])).onTierList === false)
    await go('/builder?comp=jazz-zeri-test')
    check('Dev mode: a meta comp has the Comp stats card', (await count('.stats')) === 1)
    // Overview: Copy to my comps (meta comps), Edit in team builder (dev mode can edit meta).
    await go('/comp-overview/jazz-zeri-test')
    check('Dev mode overview of a meta comp: "Copy to my comps" and "Edit in team builder"', (await count('.ov-head__mine[aria-label="Copy to my comps"]')) === 1 && /Edit in team builder/.test((await text('.page')) ?? ''))
    const sameAsCopy = await js(`(() => { const a = getComputedStyle(document.querySelector('.ov-head__copy:not(.ov-head__mine)')), b = getComputedStyle(document.querySelector('.ov-head__mine')); return ['width', 'height', 'borderRadius', 'backgroundColor', 'borderColor'].every((k) => a[k] === b[k]) })()`)
    check('Copy to my comps matches the Copy team code button (size, shape, style)', sameAsCopy === true)
    await go('/comp-overview/user-full-test')
    const prioLeft = await js(`(() => { const c = document.querySelector('.ov-prio'); if (!c) return null; const cr = c.getBoundingClientRect(), t = c.querySelector('.card__title').getBoundingClientRect(), i = c.querySelector('.item-path__step').getBoundingClientRect(), pl = parseFloat(getComputedStyle(c).paddingLeft); return Math.abs(t.left - cr.left - pl) < 2 && Math.abs(i.left - cr.left - pl) < 2 })()`)
    check('Item priority card: title and items left aligned', prioLeft === true, String(prioLeft))
    await go('/comp-overview/jazz-zeri-test')
    const metaBefore = readFileSync(jazzFile, 'utf-8')
    const metaPosH = await js(`document.querySelector('.ov-pos').getBoundingClientRect().height`)
    await click('.ov-head__mine')
    await wait(500)
    const copies = userFiles().map((f) => readJson(join(comps, f))).filter((c) => c.name === 'Jazz Zeri high cap (copy)')
    check('Copy to my comps: a user comp copy (with its flex units), the meta comp unchanged', copies.length === 1 && copies[0].origin === 'user' && copies[0].board.length === 9 && copies[0].flexUnits.length === 3 && readFileSync(jazzFile, 'utf-8') === metaBefore && /Copied to My comps/.test(await toastText()))
    await go(`/comp-overview/${copies[0].id}`)
    const posFull = await js(`(() => { const p = document.querySelector('.ov-pos').getBoundingClientRect(), f = document.querySelector('.ov-flex').getBoundingClientRect(), h = document.querySelector('.hero').getBoundingClientRect(); return Math.abs(p.right - f.right) <= 1 && Math.abs(h.bottom - p.bottom) <= 1 && Math.abs(p.height - ${metaPosH}) <= 1 && p.bottom < innerHeight - 100 })()`)
    check('Overview of a user comp: hero, Characters, Flex units, Item priority, Exodia (shown even when empty) and Positioning (no Stats, Conditions or Guide); Positioning the full row width at the meta height, the hero ending level with it', (await count('.hero')) === 1 && (await count('.ov-strip:not(.ov-flex)')) === 1 && (await count('.ov-flex')) === 1 && (await count('.ov-pos')) === 1 && (await count('.ov-stats, .ov-conds, .ov-guide')) === 0 && (await count('.overview .card')) === 6 && (await count('.ov-prio')) === 1 && (await count('.ov-exodia')) === 1 && posFull === true, String(await count('.overview .card')))
    check('…with "Edit in team builder" and no "Copy to my comps"', /Edit in team builder/.test((await text('.page')) ?? '') && (await count('.ov-head__mine')) === 0)
    // The user comp joins the tier list with the My comps toggle; it gets the person badge.
    await go(`/builder?comp=${copies[0].id}`)
    await toastsGone()
    await click(MY_COMPS)
    await click('.comp-list__tl', 0)
    await wait(400)
    check('My comps: "Show on tier list" saves onTierList on the user comp', readJson(join(comps, `${copies[0].id}.json`)).onTierList === true)
    await key('Escape')
    await go('/tier-list')
    check('Tier list: the user comp shows with a person badge, meta comps without', (await count(`[data-comp-id="${copies[0].id}"] .tl-carry__mine`)) === 1 && (await count('.tl-carry__mine')) === 1 && /Your comp/.test((await text('.tl-legend')) ?? ''))
    check('Dev mode: no "Reset to default order" (that\'s for users)', (await count('.tl-reset')) === 0)

    // ---------------- Overflow + layout check (stress + normal comps, every page, 5 sizes) ----------------
    // "Maximized" = a 1920×1080 screen minus the taskbar (the harness window is offscreen).
    const HEX = "document.querySelectorAll('.board__foot .seg__opt')[1].click()"
    const layoutPages = [
      ['/tier-list', 'grid'],
      ['/tier-list', 'list'],
      ['/tier-list?tab=bis'],
      ['/tier-list?tab=items'],
      ['/builder?comp=jazz-zeri-test'],
      ['/builder?comp=jazz-zeri-test', null, HEX],
      ['/builder?comp=stress-test'],
      ['/builder?comp=stress-test', null, HEX],
      ['/builder?comp=stress-test', null, "document.querySelectorAll('.board__foot .seg__opt')[2].click()"],
      ['/builder?comp=user-full-test', null, "document.querySelector('.prio [aria-label=\"Add items to Item priority\"]').click()"],
      ['/comp-overview/user-full-test'],
      ['/builder?comp=stress-test', null, "document.querySelector('.board__actions [aria-label=\"My comps\"]').click()"],
      ['/builder?comp=half-board-test', null, HEX + "; setTimeout(() => document.querySelectorAll('.hex-unit .hex-cell__art')[0].dispatchEvent(new PointerEvent('pointerover', { bubbles: true })), 300)"],
      ['/tier-list?tab=bis', null, "document.querySelector('.tl-bis__tile').click()"],
      ['/tier-list', 'grid', "document.querySelectorAll('.tl-toolbar .select__btn')[1].click()"],
      ['/comp-overview/jazz-zeri-test'],
      ['/comp-overview/stress-test'],
      ['/comp-overview/traits-1-test'],
      ['/comp-overview/traits-16-test', null, "document.querySelector('.hero__more').click()"],
      ['/live-game'],
      ['/help'],
      ['/settings']
    ]
    for (const [w, h, label] of [[1280, 720], [1600, 900], [1920, 1080], [2560, 1440], [1920, 1032, 'maximized']]) {
      win.setContentSize(w, h)
      const size = label ? `${w}×${h} (${label})` : `${w}×${h}`
      for (const [page, view, run] of layoutPages) {
        if (view) await js(`localStorage.setItem('squire.tierListView', '${view}')`)
        await go('/help')
        await go(page)
        if (run) {
          await js(run)
          await wait(500)
        }
        const problems = [...(await js(OVERFLOW_JS)), ...(await js(LAYOUT_JS))]
        const what = `${page}${view ? ` (${view})` : ''}${run ? (run === HEX ? ' (board view)' : run.startsWith(HEX) ? ' (board view, hovered unit)' : ' (dialog / popover / dropdown)') : ''}`
        check(`Layout + overflow: ${what} at ${size}`, problems.length === 0, problems.slice(0, 3).join('; '))
        if (run && run !== HEX) await key('Escape')
      }
      const ends = []
      for (const page of ['/tier-list', '/builder?comp=jazz-zeri-test', '/comp-overview/jazz-zeri-test', '/live-game', '/help', '/settings']) {
        await go(page)
        ends.push(await js(`document.querySelector('.app__page > .page').getBoundingClientRect().right`))
      }
      check(`Every page's content ends at the same x (85% of the width) at ${size}`, ends.every((e) => e === ends[0]) && Math.abs(ends[0] - (await js(`Math.min(innerWidth, parseFloat(getComputedStyle(document.documentElement).fontSize) * 120) * 0.85`))) < 1, ends.join(', '))
    }
    win.setContentSize(1600, 1000)

    // Sidebar collapse is remembered
    await go('/tier-list')
    await click('.sidebar__collapse')
    await go('/tier-list')
    check('Collapsed sidebar is remembered', (await count('.sidebar[data-collapsed]')) === 1)
    await click('.sidebar__collapse')

    await go('/comp-overview/nope')
    check('Unknown comp shows the empty state', /could not be found/.test((await text('.page-state__title')) ?? ''))
  } catch (err) {
    check(`Run stopped: ${err.message}`, false)
  }

  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed} passed, ${failed} failed`)
  win.destroy()
  if (failed) process.exitCode = 1
}
