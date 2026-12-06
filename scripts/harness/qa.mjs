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
// page with stress data (overflow.mjs) and the branded UI (title bar, tooltips, dialogs, menus). Uses the test comps in fixtures/comps/
// (copied into the temporary user data folder; autosave and tier moves write them there). The
// shipped comps folder is a temporary copy of data/comps/ (SQUIRE_SHIPPED_COMPS), so nothing
// here ever changes the real data/comps/.

import { clipboard } from 'electron'
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { LAYOUT_JS, OVERFLOW_JS } from './overflow.mjs'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

export default async function run({ app, BrowserWindow, windowOptions, loadApp }) {
  const comps = join(app.getPath('userData'), 'comps')
  rmSync(comps, { recursive: true, force: true })
  rmSync(join(app.getPath('userData'), 'drafts'), { recursive: true, force: true })
  rmSync(join(app.getPath('userData'), 'window-state.json'), { force: true })
  cpSync(resolve('scripts/harness/fixtures/comps'), comps, { recursive: true })
  // Shipped comps: a temporary copy of data/comps/ (dev builds save there).
  const shipped = join(app.getPath('userData'), 'shipped-comps')
  rmSync(shipped, { recursive: true, force: true })
  cpSync(resolve('data/comps'), shipped, { recursive: true })
  process.env.SQUIRE_SHIPPED_COMPS = shipped
  const shippedBefore = new Set(readdirSync(shipped))
  // Dev saves item / augment rankings to data/tier-lists/; the ranking check below puts back
  // whatever was there.
  const tierListFile = resolve('data/tier-lists/set-19.json')
  const hadTierLists = existsSync(resolve('data/tier-lists'))
  const tierListBefore = existsSync(tierListFile) ? readFileSync(tierListFile, 'utf-8') : null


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

    // Carry / core
    const coreBefore = await attr(slotUnit(1) + ' .unit-flags__flag[data-flag="core"]', 'aria-pressed')
    mouse('mouseMove', await must(slotUnit(1)))
    await wait(150)
    await click(slotUnit(1) + ' .unit-flags__flag[data-flag="core"]')
    check('Core toggle', (await attr(slotUnit(1) + ' .unit-flags__flag[data-flag="core"]', 'aria-pressed')) !== coreBefore)
    check('Core toggle does not remove the unit', (await count(UNIT)) === 9)

    // Trait hover + click
    mouse('mouseMove', await must('.traits__list .trait-row', 4))
    await wait(250)
    check('Trait hover dims units without it', (await count('.unit-card[data-dim]')) > 0 && (await count('.tip')) === 1)
    await click('.traits__list .trait-row', 4)
    check('Trait click adds a pool filter chip and dims the rest', (await count('.pool__active .chip--selected')) === 1 && (await count('.pool-tile[data-dim]')) > 0)
    await click('.pool__active .text-btn')
    check('Clear all removes filters', (await count('.pool__active')) === 0)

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
    check('Pasting a game code imports it (the saved comp autosaves, no prompt)', (await count(UNIT)) === 9 && (await count('.dialog')) === 0 && (await text('.board__name')) === 'Imported team')
    await click('.copy-btn .icon-btn')
    check('Game code round-trips', (await clipboard.readText()) === gameCode)
    // TFT Squire code via the menu
    await click(slotUnit(0), 0, 'right')
    await click('.copy-btn', 0, 'right')
    check('Right-click on Copy opens the code menu', (await count('.copy-btn .menu')) === 1)
    await click('.copy-btn .menu__item', 1)
    const squire = (await clipboard.readText())
    check('TFT Squire code copied', squire.startsWith('TSQ1.'))
    await click('.board__foot .btn--ghost') // Clear
    check('Clear empties the board', (await count(UNIT)) === 0)
    clipboard.writeText(squire)
    await click('.paste-btn .icon-btn')
    await wait(200)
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
    // Item priority = the units' items, carry first, each once.
    const unitItems = (sel) => js(`[...document.querySelectorAll('${sel} .unit-items__item')].map((b) => b.getAttribute('aria-label').replace(/^Remove /, ''))`)
    const prioItems = () => js(`[...document.querySelectorAll('.prio__items .item-icon')].map((i) => i.alt)`)
    const allUnitItems = () => js(`[...document.querySelectorAll('${UNIT}')].sort((a, b) => a.closest('.slot').dataset.slot - b.closest('.slot').dataset.slot).flatMap((u) => [...u.querySelectorAll('.unit-items__item')].map((b) => b.getAttribute('aria-label').replace(/^Remove /, '')))`)
    const zeriSlot = await js(`[...document.querySelectorAll('${UNIT}')].find((u) => u.querySelector('.unit-card__name').textContent === 'Zeri').closest('.slot').dataset.slot`)
    const zeriItems = await unitItems(slotUnit(zeriSlot))
    const prio0 = await prioItems()
    check('Item priority shows the equipped items, carry first, each once', zeriItems.length > 0 && JSON.stringify(prio0.slice(0, zeriItems.length)) === JSON.stringify(zeriItems) && new Set(prio0).size === prio0.length && new Set(await allUnitItems()).size === prio0.length, prio0.join(', '))
    check('Item priority has arrows and no champion names', (await count('.prio .item-path__arrow')) === prio0.length - 1 && (await count('.prio .prow, .prio .prow__name')) === 0)
    // Live: an item added to another unit shows up; removed, it goes.
    await click('.pool .seg__opt', 1)
    const emptyUnit = await js(`[...document.querySelectorAll('${UNIT}')].findIndex((u) => !u.querySelector('.unit-items__item'))`)
    const newItem = await js(`[...document.querySelectorAll('.item-grid .item-tile')].map((t) => t.getAttribute('aria-label')).find((n) => !${JSON.stringify(prio0)}.includes(n))`)
    const newIdx = await js(`[...document.querySelectorAll('.item-grid .item-tile')].findIndex((t) => t.getAttribute('aria-label') === ${JSON.stringify(newItem)})`)
    await drag('.item-grid .item-tile', newIdx, UNIT, emptyUnit)
    check('Item priority updates live when an item is equipped', (await prioItems()).includes(newItem) && (await prioItems()).length === prio0.length + 1, newItem)
    await click(UNIT + ' .unit-items__item', await js(`[...document.querySelectorAll('${UNIT} .unit-items__item')].findIndex((b) => b.getAttribute('aria-label') === 'Remove ' + ${JSON.stringify(newItem)})`))
    check('…and when it is removed', !(await prioItems()).includes(newItem))
    // Crown another unit: one carry, its items lead, the background follows.
    const leonaSlot = await js(`[...document.querySelectorAll('${UNIT}')].find((u) => u.querySelector('.unit-card__name').textContent === 'Leona').closest('.slot').dataset.slot`)
    const unitsBefore = await count(UNIT)
    mouse('mouseMove', await must(slotUnit(leonaSlot)))
    await wait(120)
    await click(slotUnit(leonaSlot) + ' .unit-flags__flag[data-flag="carry"]')
    await wait(300)
    check('Crowning a unit moves the carry (only one)', JSON.stringify(await crowned()) === '["Leona"]' && (await count(UNIT)) === unitsBefore)
    const leonaItems = await unitItems(slotUnit(leonaSlot))
    check("The new carry's items come first in Item priority", JSON.stringify((await prioItems()).slice(0, leonaItems.length)) === JSON.stringify(leonaItems))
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
    const firstWithItems = await js(`[...document.querySelectorAll('${UNIT}')].sort((a, b) => a.closest('.slot').dataset.slot - b.closest('.slot').dataset.slot).find((u) => u.querySelector('.unit-items__item'))?.querySelector('.unit-items__item').getAttribute('aria-label').replace(/^Remove /, '') ?? null`)
    const bg = await js(`document.querySelector('.backdrop__img').src`)
    check('Removing the carry clears it and falls back to the first unit with items', (await crowned()).length === 0 && !!firstWithItems && (await prioItems())[0] === firstWithItems && !/Leona19/.test(bg), `${firstWithItems} · ${bg.split('/').pop()}`)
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

    // Playstyle in Comp stats.
    await click('.stats [aria-label="Playstyle"] .pick', 0)
    check('Comp stats has a Playstyle control', (await attr('.stats [aria-label="Playstyle"] .pick', 'aria-checked', 0)) === 'true' && (await count('.stats [aria-label="Playstyle"] .pick')) === 6)

    // Items menu: components alphabetical, Frying Pan + Spatula last.
    await click('.pool__chips .chip', 5) // Components
    const comps0 = await js(`[...document.querySelectorAll('.item-grid .item-tile')].map((t) => t.getAttribute('aria-label'))`)
    const head = comps0.slice(0, -2)
    check('Components: alphabetical, Frying Pan and Spatula together at the end', JSON.stringify(comps0.slice(-2)) === '["Frying Pan","Spatula"]' && JSON.stringify(head) === JSON.stringify([...head].sort((x, y) => x.localeCompare(y))), comps0.join(', '))
    await click('.pool .seg__opt', 0)

    // 7-cost prismatic styling.
    const grad = (sel, pseudo = null) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e ? getComputedStyle(e, ${JSON.stringify(pseudo)}).backgroundImage : '' })()`)
    check('7-cost dot in the cost filter is the prismatic gradient', /linear-gradient/.test(await grad('.pool__chips .chip[data-cost="7"] .cost-dot')))
    check('Cost dots in the filter chips are larger', (await js(`document.querySelector('.pool__chips .cost-dot').getBoundingClientRect().width`)) > (await js(`parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.4`)))
    check('7-cost pool portraits have the prismatic border', /linear-gradient/.test(await grad('.pool-tile[data-cost="7"] .pool-tile__art')) && !/linear-gradient/.test(await grad('.pool-tile[data-cost="5"] .pool-tile__art')))
    const smeechSlot = await js(`[...document.querySelectorAll('${UNIT}')].find((u) => u.dataset.cost === '7')?.closest('.slot').dataset.slot ?? null`)
    check('7-cost board card divider is the prismatic gradient', smeechSlot !== null && /linear-gradient/.test(await grad(slotUnit(smeechSlot) + ' .unit-card__name', '::before')))
    await wait(1600) // autosave the edits above

    // ---------------- Item priority: 9 on one row, +N, carry first, tank / damage (round 3) ----------------
    // prio-roles-test: carry (Zeri) has 3 damage items; then 8 more damage items and 2 tank items
    // last in board order. Plain board order would leave both tank items out.
    await go('/builder?comp=prio-roles-test')
    const shownItems = () => js(`[...document.querySelectorAll('.prio__items .item-icon')].map((i) => i.alt)`)
    const shownTags = () => js(`[...document.querySelectorAll('.prio__items .item-path__step[data-tag]')].map((s) => s.dataset.tag)`)
    const oneRow = () =>
      js(`(() => { const l = document.querySelector('.prio__items'); const tops = new Set([...l.querySelectorAll('.item-path__item, .prio__more')].map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2))); const box = document.querySelector('.prio').getBoundingClientRect(); return tops.size === 1 && [...l.querySelectorAll('.item-path__item, .prio__more')].every((e) => e.getBoundingClientRect().right <= box.right + 0.5) && getComputedStyle(l).overflowY !== 'auto' })()`)
    const sh = await shownItems()
    check('Item priority shows at most 9 items, then "+N"', sh.length === 9 && (await text('.prio__more')) === '+4', sh.length + ' ' + (await text('.prio__more')))
    check('…all on one row, inside the card, no scrollbar', await oneRow())
    check("The carry's items come first, in equipped order", JSON.stringify(sh.slice(0, 3)) === '["Infinity Edge","Last Whisper","Giant Slayer"]')
    check('Both tank items make the cut (11 damage + 2 tank)', sh.includes('Bramble Vest') && sh.includes("Warmog's Armor") && (await shownTags()).filter((t) => t === 'tank').length === 2)
    check('At least 3 damage items', (await shownTags()).filter((t) => t === 'damage').length >= 3)
    check('The rest fill in board order', JSON.stringify(sh) === JSON.stringify(['Infinity Edge', 'Last Whisper', 'Giant Slayer', 'Deathblade', "Rabadon's Deathcap", 'Jeweled Gauntlet', "Guinsoo's Rageblade", 'Bramble Vest', "Warmog's Armor"]), sh.join(', '))
    const prioRect = () => js(`JSON.stringify(document.querySelector('.prio').getBoundingClientRect())`)
    const prioBefore = await prioRect()
    await click('.prio__more')
    await wait(200)
    const popRows = await js(`[...document.querySelectorAll('.prio-pop .prio-pop__name')].map((n) => n.textContent)`)
    check('"+N" opens a branded popover with the full ordered list', (await count('.popover.prio-pop')) === 1 && popRows.length === 13 && popRows[0] === 'Infinity Edge' && popRows.at(-1) === "Warmog's Armor" && popRows[9] === 'Red Buff', popRows.join(', '))
    check('…and the card does not change size', (await prioRect()) === prioBefore)
    await key('Escape')
    check('Escape closes the popover', (await count('.prio-pop')) === 0)
    await go('/builder?comp=stress-test')
    const st = await shownTags()
    check('Stress comp (30 items): 9 shown, "+21", at least 3 tank and 3 damage, one row', st.length === 9 && (await text('.prio__more')) === '+21' && st.filter((t) => t === 'tank').length >= 3 && st.filter((t) => t === 'damage').length >= 3 && (await oneRow()))

    // ---------------- Card sizes never change with content (round 3) ----------------
    const cardSizes = () =>
      js(`JSON.stringify(['.pool', '.board', '.prio', '.traits', '.stats'].map((s) => { const r = document.querySelector('.builder ' + s).getBoundingClientRect(); return [s, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] }))`)
    await toastsGone()
    await click('.board__actions .icon-btn', 0)
    await click('.modal .modal__footer .btn--primary') // New comp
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
    check('Card sizes: same after 1 item', (await cardSizes()) === emptySizes && (await count('.prio__items .item-path__item')) === 1)
    await giveTo(0, 2)
    check('Card sizes: same after 3 items', (await cardSizes()) === emptySizes && (await count('.prio__items .item-path__item')) === 3)
    await giveTo(1, 3)
    await giveTo(2, 3)
    check('Card sizes: same after 9 items', (await cardSizes()) === emptySizes && (await count('.prio__items .item-path__item')) === 9 && (await count('.prio__more')) === 0)
    await giveTo(3, 3)
    check('Card sizes: same after 12 items ("+3")', (await cardSizes()) === emptySizes && (await count('.prio__items .item-path__item')) === 9 && (await text('.prio__more')) === '+3', await cardSizes())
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
    let undoSteps = 0
    let starsOk = true
    const starFails = []
    for (let u = 0; u < ctrlCount; u++) {
      for (const n of [1, 3, 2]) {
        const sel = '.hex-unit__controls .stars__btn'
        const idx = u * 3 + (n - 1)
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
    check('Every star on a full board is on top and sets that level', starsOk, starFails.join(', '))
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
    const jazzFile = join(comps, 'jazz-zeri-test.json')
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
    check('Saved file: format 6, one carry, item priority = item ids (carry first), no hitTier', saved.format === 6 && !('hitTier' in saved) && saved.board.filter((u) => u.carry).length === 1 && saved.board.find((u) => u.carry).championId === 'DA_Zeri19' && Array.isArray(saved.itemPriority) && saved.itemPriority.every((x) => typeof x === 'string') && saved.itemPriority[0] === saved.board.find((u) => u.carry).itemIds[0])
    check('Saved file: playstyle from Comp stats', saved.playstyle.speed === 'fast8')
    check('Saved file keeps augments, conditions and notes (not editable here now)', saved.augments.length > 0 && saved.conditions.length > 0 && saved.notes.length > 0)

    // My comps
    await click('.board__actions .icon-btn', 0)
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
    await click('.board__actions .icon-btn', 0)
    await click('.modal .modal__footer .btn--primary') // New comp
    await wait(400)
    check('New comp opens without asking', (await count('.dialog')) === 0 && (await count(UNIT)) === 0 && (await text('.board__name')) === 'New comp')
    const filesBefore = newFiles().length
    await wait(1500)
    check('An empty new comp is not saved', newFiles().length === filesBefore)
    await click('.pool .seg__opt', 0)
    await click('.pool-tile__art', 0)
    await wait(1700)
    const created = newFiles().filter((f) => readJson(join(shipped, f)).name === 'New comp')
    check('A new comp autosaves as soon as it has a unit', newFiles().length === filesBefore + 1 && created.length >= 1 && readJson(join(shipped, created.at(-1))).board.length === 1)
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
    await click('.board__actions .icon-btn', 0)
    const currentRow = await js(`[...document.querySelectorAll('.comp-list__row')].findIndex((r) => r.hasAttribute('data-current'))`)
    await click('.comp-list__row .btn--danger', currentRow)
    await wait(200)
    await click('.dialog [data-value="ok"]')
    await wait(500)
    check('Deleting the open comp removes its file and clears the board', !existsSync(join(shipped, `${newId}.json`)) && (await count(UNIT)) === 0 && /Deleted/.test(await toastText()))
    await key('Escape')
    await wait(1600)
    check('…and it is not saved again', !existsSync(join(shipped, `${newId}.json`)))

    // ---------------- Overview + tier list ----------------
    await js("localStorage.removeItem('squire.tierListView')")
    await go('/tier-list')
    check('Team compositions: sidebar label and title', /Team compositions/.test((await text('.sidebar__link.active')) ?? '') && (await text('.page-title')) === 'TeamCompositions')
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
    check('Overview item priority: every equipped item, carry first, with arrows', (await count('.ov-mini__items .item-path__item')) >= 4 && (await count('.ov-mini__items .item-path__arrow')) === (await count('.ov-mini__items .item-path__item')) - 1)
    await click('.ov-head__back')
    await wait(400)
    check('Back returns to Team compositions', /#\/tier-list/.test(wc.getURL()) && (await count('.tl-carry')) >= 4)
    await click('.tl-row[data-tier-letter="S"] .tl-carry[aria-label^="Open Jazz Zeri"]', 0)
    await wait(400)
    check('Overview positioning shows saved hexes', (await count('.hex-board--overview .hex-cell[data-edge="unit"]')) === 9)
    await click('.ov-pos__names')
    check('Show names', (await count('.hex-cell__name')) === 9)
    check('Overview background is the carry\'s full-size splash', /splash-full.DA_Zeri19/.test((await js(`document.querySelector('.backdrop__img').src`)) ?? ''))
    check('Overview background covers the whole window', await covers())
    await click('.ov-head__edit')
    await wait(500)
    check('Edit in team builder opens the builder with the comp', /builder/.test(wc.getURL()) && (await text('.board__name')) === 'Jazz Zeri high cap')
    check('Builder background is the carry\'s full-size splash', /splash-full.DA_Zeri19/.test((await js(`document.querySelector('.backdrop__img').src`)) ?? ''))
    check('Builder background covers the whole window, dimmed 20% (fixed theme value)', (await covers()) && (await js(`getComputedStyle(document.querySelector('.backdrop__dim')).opacity`)) === '0.2')
    check('Pool champions have no hover tooltip', (await count('.pool-tile [data-tip-key]')) === 0 && (await count('.unit-card[data-tip-key]')) === 0)

    // My comps dialog: focus stays inside it.
    await click('.board__actions .icon-btn', 0)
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
    check('Stress comp row: "+" and the level 9 adds', (await count('.tl-crow[aria-label^="Open Stress test"] .tl-crow__plus')) === 1 && (await count('.tl-crow[aria-label^="Open Stress test"] .tl-crow__unit--nine')) === 2)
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
    const bardFile = () => readJson(join(comps, 'tl-da-bard19-test.json'))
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
    // Playstyle filter uses the playstyle set in the builder (Jazz Zeri was set to Fast 8 above).
    await click('.tl-toolbar .select__btn', 1)
    await click('.menu--select [role="option"]', 0)
    await wait(200)
    check('Playstyle filter uses the builder\'s playstyle', (await count('.tl-carry[aria-label^="Open Jazz Zeri"]')) === 1 && (await count('.tl-carry[aria-label^="Open Smeech"]')) === 0)
    await go('/tier-list')
    await click('.tl-tabs__tab', 1)
    await wait(300)
    check('Items tab: sub-tabs + tier rows', (await count('.tl-subtabs .chip')) === 4 && (await count('.tl-row')) === 4)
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
    check('Augments tab: Silver / Gold / Prismatic', (await count('.tl-subtabs .chip')) === 3)
    check('Augments tab keeps its own chip', (await chip()) === 'Not ranked yet', await chip())
    await click('.tl-tabs__tab', 3)
    await wait(300)
    // ---- Best in slot ----
    const champCount = await js("window.squire.sets.get('set-19').then((s) => s.champions.length)")
    check('Best in slot: a grid of every champion', (await count('.tl-bis__tile')) === champCount, String(champCount))
    check('Best in slot: "Updated" chip and no tier rows', /^Updated /.test((await chip()) ?? '') && (await count('.tl-row')) === 0 && (await count('.tl-view')) === 0)
    const zeriTile = '.tl-bis__tile[aria-label^="Zeri:"]'
    check('Zeri shows its best three items (from the comps)', (await count(zeriTile + ' .tl-bis__item')) === 3)
    check('Champions with no data show an empty state', (await count('.tl-bis__tile[data-empty] .tl-bis__none')) > 0 && (await count('.tl-bis__tile[data-empty] .tl-bis__item')) === 0)
    await click('.tl-bis .chip[data-cost="5"]')
    check('Cost filter', (await count('.tl-bis__tile')) > 0 && (await count('.tl-bis__group')) === 1)
    await click('.tl-bis .chip', 0)
    await click('.tl-search input')
    wc.insertText('zeri')
    await wait(200)
    check('Search', (await count('.tl-bis__tile')) === 1)
    await click(zeriTile)
    await wait(300)
    check('Detail: ranked full builds and single items', (await count('.bis-detail__build')) >= 1 && (await count('.bis-detail__build .bis-detail__item')) % 3 === 0 && (await count('.bis-detail__single')) >= 3)
    await click('.bis-detail__comp', 0)
    await wait(400)
    check('Detail comp links open the Comp overview', /comp-overview/.test(wc.getURL()) && (await count('.hero')) === 1)
    await go('/tier-list?tab=bis')
    await click('.tl-bis__tile[data-empty]', 0)
    await wait(300)
    check('Detail for a champion with no data: an empty state, no items', (await count('.bis-detail__empty')) === 1 && (await count('.bis-detail__item')) === 0)
    await key('Escape')

    // ---- Migration: the stress comp (format 4, old item priority row headed by Sona) ----
    await go('/builder?comp=stress-test')
    check('Migration: the old first item priority champion becomes the carry', JSON.stringify(await crowned()) === '["Sona"]')
    check('Migration: Item priority = carry items first (9 shown + "+21")', (await count('.prio__items .item-path__item')) === 9 && (await text('.prio__more')) === '+21' && (await js(`document.querySelector('.prio__items .item-icon').alt`)) === 'Blue Buff')
    await go('/builder?comp=old-format-test')
    check('Migration: format 1 carry kept', JSON.stringify(await crowned()) === '["Kobuko"]' && (await count('.prio__items .item-path__item')) === 1)

    // ---------------- Tier list drag and drop ----------------
    await go('/tier-list')
    const row = (t) => `.tl-row[data-tier-letter="${t}"]`
    const inRow = (t) => js(`[...document.querySelectorAll('${row(t)} [data-comp-id]')].map((e) => e.dataset.compId)`)
    const rowEnd = (t) =>
      js(`(() => { const r = document.querySelector('${row(t)} .tl-row__items').getBoundingClientRect(); return { x: Math.round(r.right - 30), y: Math.round(r.top + r.height / 2) } })()`)
    const compAt = (id) => must(`[data-comp-id="${id}"]`)
    // Test comps are in the user folder; comps from data/comps/ are in its temporary copy.
    const fileOf = (id) => readJson(existsSync(join(comps, `${id}.json`)) ? join(comps, `${id}.json`) : join(shipped, `${id}.json`))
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
    check('Settings opens: "SETTINGS" title and nothing else', (await text('.page-title')) === 'Settings' && (await count('.page--settings > *')) === 1 && (await count('.page--settings .slider, .page--settings .card')) === 0)
    const theme = await js(`(() => { const r = getComputedStyle(document.documentElement); const card = getComputedStyle(document.querySelector('.sidebar'))
      return { op: r.getPropertyValue('--glass-opacity').trim(), blur: card.backdropFilter, rem: parseFloat(r.fontSize), k: r.getPropertyValue('--splash-fade-strength').trim(), reach: r.getPropertyValue('--splash-fade-reach').trim(), angle: r.getPropertyValue('--splash-fade-angle').trim(), bg: document.querySelector('.backdrop__img').src, dim: getComputedStyle(document.querySelector('.backdrop__dim')).opacity } })()`)
    check('Glass is fixed at 50% / 12px (at 1920×1080)', Number(theme.op) === 0.5 && Math.abs(parseFloat(theme.blur.replace('blur(', '')) - theme.rem * 0.75) < 0.1, JSON.stringify(theme))
    check('Fade is fixed at 80 / 90 / 90°', Number(theme.k) === 0.8 && Number(theme.reach) === 90 && theme.angle === '90deg')
    check('Set splash is Sky arena, no dim', /sky-arena/.test(theme.bg) && theme.dim === '0' && (await covers()))
    // An old saved Appearance file is ignored (and cleared) on launch.
    await js(`localStorage.setItem('squire.appearance', JSON.stringify({ setSplash: 'crystal-stage', glassOpacity: 0, glassBlur: 0, fadeStrength: 10 }))`)
    await relaunch()
    check('Old Appearance settings are ignored and cleared', /sky-arena/.test(await js(`document.querySelector('.backdrop__img').src`)) && (await js(`getComputedStyle(document.documentElement).getPropertyValue('--glass-opacity').trim()`)) == 0.5 && (await js(`localStorage.getItem('squire.appearance')`)) === null)
    check('Collapsed rail: Help works there too', await (async () => {
      await click('.sidebar__collapse')
      await click('.sidebar__help')
      await wait(300)
      const ok = (await count('.sidebar[data-collapsed] .sidebar__help.active')) === 1
      await click('.sidebar__collapse')
      return ok
    })())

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
      ['/builder?comp=stress-test', null, "document.querySelector('.prio__more').click()"],
      ['/builder?comp=stress-test', null, "document.querySelector('.board__actions .icon-btn').click()"],
      ['/tier-list?tab=bis', null, "document.querySelector('.tl-bis__tile:not([data-empty])').click()"],
      ['/comp-overview/jazz-zeri-test'],
      ['/comp-overview/stress-test'],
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
        const what = `${page}${view ? ` (${view})` : ''}${run ? (run === HEX ? ' (board view)' : ' (dialog / popover)') : ''}`
        check(`Layout + overflow: ${what} at ${size}`, problems.length === 0, problems.slice(0, 3).join('; '))
        if (run && run !== HEX) await key('Escape')
      }
      const ends = []
      for (const page of ['/tier-list', '/builder?comp=jazz-zeri-test', '/comp-overview/jazz-zeri-test', '/live-game', '/help', '/settings']) {
        await go(page)
        ends.push(await js(`document.querySelector('.app__page > .page').getBoundingClientRect().right`))
      }
      check(`Every page's content ends at the same x (80% of the width) at ${size}`, ends.every((e) => e === ends[0]) && Math.abs(ends[0] - (await js(`Math.min(innerWidth, parseFloat(getComputedStyle(document.documentElement).fontSize) * 120) * 0.8`))) < 1, ends.join(', '))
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

  // Clean up the tier list ranking check (dev saves to data/tier-lists/).
  if (!hadTierLists) rmSync(resolve('data/tier-lists'), { recursive: true, force: true })
  else if (tierListBefore !== null) writeFileSync(tierListFile, tierListBefore)
  else rmSync(tierListFile, { force: true })

  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed} passed, ${failed} failed`)
  win.destroy()
  if (failed) process.exitCode = 1
}
