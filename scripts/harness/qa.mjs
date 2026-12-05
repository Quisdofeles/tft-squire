// Scripted UI checks of the built app with real mouse and keyboard events (dev only).
//
//   npx electron-vite build
//   SQUIRE_HARNESS=scripts/harness/qa.mjs SQUIRE_USERDATA=<temp folder> npx electron .
//
// Walks through the Team builder feature list in docs/redesign-plan.md plus the new cards and
// pages, and prints PASS / FAIL per check: board, codes, autosave, the "Save this comp?" dialog
// from every way of leaving, draft restore, tier list drag and drop, Settings > Appearance and
// the branded UI (title bar, tooltips, dialogs, menus). Uses the test comps in fixtures/comps/
// (copied into the temporary user data folder; autosave and tier moves write them there). The
// shipped comps folder is a temporary copy of data/comps/ (SQUIRE_SHIPPED_COMPS), so nothing
// here ever changes the real data/comps/.

import { clipboard } from 'electron'
import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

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
  const hadTierLists = existsSync(resolve('data/tier-lists'))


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

    // ---------------- Row 2 cards ----------------
    await go('/builder?comp=jazz-zeri-test')
    check('?comp= opens that comp', (await text('.board__name')) === 'Jazz Zeri high cap' && (await count('.prow')) === 3)
    await click('.pool .seg__opt', 1)
    const bardRowItems = await count('.prow:nth-child(3) .prow__item')
    await drag('.item-grid .item-tile', 3, '.prow', 2)
    check('Drag an item into an Item priority row', (await count('.prow:nth-child(3) .prow__item')) === bardRowItems + 1)
    await click('.prow:nth-child(3) .prow__item', 0)
    check('Click a priority item removes it', (await count('.prow:nth-child(3) .prow__item')) === bardRowItems)
    const firstRow = await text('.prow .prow__name')
    await drag('.prow__grip', 0, '.prow', 2)
    check('Drag the grip to reorder rows', (await text('.prow:nth-child(3) .prow__name')) === firstRow)
    await key('Z', ['control'])
    check('Undo covers item priority', (await text('.prow .prow__name')) === firstRow)
    await click('.prio__add')
    check('Add a champion row opens the picker', (await count('.modal .picker__champion')) > 0)
    await click('.modal .picker__champion', 0)
    check('Picking a champion adds a row', (await count('.prow')) === 4)
    await click('.prow__empty', (await count('.prow__empty')) - 1)
    await click('.modal .item-tile', 0)
    check('Item picker adds to the row', (await count('.prow:nth-child(4) .prow__item')) === 1)
    await click('.prow__remove', 3)
    check('Remove a row', (await count('.prow')) === 3)

    const augs = await count('.augs__grid .augment-tile')
    await click('.augs__add')
    check('Augment picker opens', (await count('.modal .augment-tile')) > 50)
    const firstFree = await js(`[...document.querySelectorAll('.modal .augment-tile')].findIndex((e) => e.getAttribute('aria-pressed') === 'false')`)
    await click('.modal .augment-tile', firstFree)
    await key('Escape')
    check('Escape closes the modal; augment added', (await count('.modal')) === 0 && (await count('.augs__grid .augment-tile')) === augs + 1)
    await click('.augs__grid .augment-tile', augs)
    check('Click an added augment removes it', (await count('.augs__grid .augment-tile')) === augs)

    await click('.howto__add')
    await click('.modal .seg__opt', 2) // Emblem
    await click('.modal .picker__option:not(:disabled)', 0)
    check('Add a condition', (await count('.howto__when .condition-chip')) === 4)
    await click('.howto__when .condition-chip__x', 3)
    check('Remove a condition', (await count('.howto__when .condition-chip')) === 3)

    // ---------------- Autosave ----------------
    const jazzFile = join(comps, 'jazz-zeri-test.json')
    await wait(1600) // let the edits above autosave
    await click('.stats__tiers .tier-pick', 1)
    check('Tier selector updates the board header tile', (await text('.board__head .tier-tile')) === 'A')
    check('An edit shows "Saving…" next to Save comp', (await text('.save-status')) === 'Saving…')
    await wait(1700)
    check('About a second later it autosaves: "Saved", and the file on disk changed', (await text('.save-status')) === 'Saved' && readJson(jazzFile).tier === 'A')
    await key('Z', ['control'])
    await wait(1700)
    check('Undo still works after an autosave (and that autosaves too)', (await text('.board__head .tier-tile')) === 'S' && readJson(jazzFile).tier === 'S')

    await click('.stats__field input', 0)
    await key('A', ['control'])
    wc.insertText('9')
    await wait(1600)
    check('An invalid field stops autosave ("Not saved")', (await text('.save-status')) === 'Not saved' && readJson(jazzFile).stats.avgPlace !== 9)
    await click('.board__head .btn--primary') // Save
    check('Invalid avg place blocks Save', /Avg place must be/.test(await toastText()) && (await attr('.stats__field input', 'aria-invalid', 0)) === 'true')
    await toastsGone() // the toast sits over Comp stats at this window size
    await click('.stats__field input', 0)
    await key('A', ['control'])
    wc.insertText('3.9')
    await click('.howto__notes')
    wc.insertText(' QA note.')
    await key('Z', ['control'])
    check('Ctrl+Z in the notes undoes typing, not the board', (await text('.board__head .tier-tile')) === 'S')
    await click('.board__head .btn--primary')
    await wait(500)
    check('Save comp still saves right away', /Saved/.test(await toastText()) || (await text('.save-status')) === 'Saved')
    check('Save writes the comp file', readJson(jazzFile).stats.avgPlace === 3.9)

    // My comps
    await click('.board__actions .icon-btn', 0)
    check('My comps lists comps', (await count('.comp-list__row')) >= 4)
    await click('.comp-list__actions .icon-btn', 1) // duplicate first
    await wait(300)
    check('Duplicate adds a comp', /Duplicated/.test(await toastText()))
    await click('.comp-list__actions .btn--danger', 0) // delete first (the duplicate sorts next to it)
    await wait(200)
    check('Delete asks in a branded dialog', (await count('.dialog')) === 1 && /Delete comp/.test((await text('.dialog .modal__title')) ?? ''))
    await click('.dialog [data-value="cancel"]')
    check('Cancel keeps the comp', (await count('.dialog')) === 0 && (await count('.comp-list__row')) >= 4)
    await key('Escape')

    // ---------------- Leaving with a new, unsaved comp ----------------
    // Every way of leaving (sidebar, open another comp, New comp, closing the app) x every
    // answer (Cancel, Don't save, Save).
    let closeCalls = 0
    win.on('close', (e) => {
      e.preventDefault()
      closeCalls++
    })
    const freshComp = async () => {
      if (!/#\/builder/.test(wc.getURL())) {
        await click('.sidebar__link', 1)
        await wait(400)
      }
      await toastsGone()
      await click('.board__actions .icon-btn', 0)
      await click('.modal .modal__footer .btn--primary') // New comp
      await wait(250)
      if (await count('.dialog')) await click('.dialog [data-value="discard"]')
      await wait(200)
      await key('Escape')
      await click('.pool .seg__opt', 0)
      await click('.pool-tile__art', 0)
      await click('.pool-tile__art', 1)
      await wait(150)
      return (await count(UNIT)) === 2 && (await text('.board__name')) === 'New comp'
    }
    const ways = {
      sidebar: async () => click('.sidebar__link', 0),
      open: async () => {
        await click('.board__actions .icon-btn', 0)
        await click('.comp-list__name', 0)
      },
      new: async () => {
        await toastsGone()
        await click('.board__actions .icon-btn', 0)
        await click('.modal .modal__footer .btn--primary')
      },
      close: async () => {
        wc.send('window:close-requested')
        await wait(150)
      }
    }
    const left = {
      sidebar: async () => /#\/tier-list/.test(wc.getURL()),
      open: async () => (await text('.board__name')) !== 'New comp',
      new: async () => (await count(UNIT)) === 0,
      close: async () => closeCalls > 0
    }
    let savedNames = 0
    for (const [way, trigger] of Object.entries(ways)) {
      for (const answer of ['cancel', 'discard', 'save']) {
        const ready = await freshComp()
        closeCalls = 0
        await trigger()
        await wait(250)
        const asked = (await count('.dialog')) === 1 && /Save this comp/.test((await text('.dialog .modal__title')) ?? '')
        await click(`.dialog [data-value="${answer}"]`)
        await wait(250)
        let ok
        if (answer === 'cancel') {
          ok = (await count('.dialog')) === 0 && (await count(UNIT)) === 2 && (await text('.board__name')) === 'New comp' && closeCalls === 0
        } else if (answer === 'discard') {
          ok = await left[way]()
        } else {
          const name = `QA ${way} save ${++savedNames}`
          const prompted = (await count('.dialog input')) === 1
          wc.insertText(name)
          await key('Return')
          await wait(600)
          const file = readdirSync(shipped).find((f) => !shippedBefore.has(f) && readJson(join(shipped, f)).name === name)
          ok = prompted && !!file && (await left[way]())
        }
        check(`Leave by ${way} → ${answer === 'discard' ? "Don't save" : answer === 'save' ? 'Save (asks for a name)' : 'Cancel'}`, ready && asked && ok)
        if ((await count('.modal')) > 0) await key('Escape')
      }
    }
    win.removeAllListeners('close')

    // ---------------- Draft restore after a crash ----------------
    await freshComp()
    await wait(900) // the draft is written ~0.6 s after the last change
    check('Unsaved work keeps a draft in app data', existsSync(join(app.getPath('userData'), 'drafts', 'builder.json')))
    await relaunch() // = the app starting again after a crash
    check('Next launch offers to restore it', (await count('.dialog')) === 1 && /Restore unsaved comp/.test((await text('.dialog .modal__title')) ?? ''))
    await click('.dialog [data-value="restore"]')
    await wait(700)
    check('Restore reopens it in the Team builder', /#\/builder/.test(wc.getURL()) && (await count(UNIT)) === 2 && (await text('.board__name')) === 'New comp')
    await toastsGone()
    await click('.board__actions .icon-btn', 0)
    await click('.modal .modal__footer .btn--primary')
    await wait(250)
    await click('.dialog [data-value="discard"]')
    await wait(900)
    check("Don't save clears the draft", !existsSync(join(app.getPath('userData'), 'drafts', 'builder.json')))

    // ---------------- Overview + tier list ----------------
    await go('/tier-list')
    check('Tier list shows comps by tier', (await count('.tl-carry')) >= 4)
    check('Tier list carries have no hover tooltip', (await js(`document.querySelector('.tl-carry').hasAttribute('data-tip-key')`)) === false)
    await click('.tl-row[data-tier-letter="S"] .tl-carry[aria-label^="Open Jazz Zeri"]', 0)
    await wait(400)
    check('Click a comp opens the overview', /comp-overview/.test(wc.getURL()) && (await count('.hero')) === 1)
    check('Overview positioning shows saved hexes', (await count('.hex-board--overview .hex-cell[data-edge="unit"]')) === 9)
    await click('.ov-pos__names')
    check('Show names', (await count('.hex-cell__name')) === 9)
    check('Overview background is the carry\'s full-size splash', /splash-full.DA_Zeri19/.test((await js(`document.querySelector('.backdrop__img').src`)) ?? ''))
    check('Overview background covers the whole window', await covers())
    await click('.ov-head__edit')
    await wait(500)
    check('Edit in team builder opens the builder with the comp', /builder/.test(wc.getURL()) && (await text('.board__name')) === 'Jazz Zeri high cap')
    check('Builder background is the carry\'s full-size splash', /splash-full.DA_Zeri19/.test((await js(`document.querySelector('.backdrop__img').src`)) ?? ''))
    check('Builder background covers the whole window, dimmed 25%', (await covers()) && (await js(`getComputedStyle(document.querySelector('.backdrop__dim')).opacity`)) === '0.25')
    check('Pool champions have no hover tooltip', (await count('.pool-tile [data-tip-key]')) === 0 && (await count('.unit-card[data-tip-key]')) === 0)

    // Overview details dialog
    await click('.howto__extras')
    await wait(200)
    check('Overview details opens', (await count('.extras')) === 1 && (await count('.extras__unit:not(.extras__unit--add)')) >= 4)
    check('Augment path is full at 3 (no add buttons)', (await count('.extras__add-step')) === 0)
    await key('Tab')
    await key('Tab')
    check('Focus stays inside an open dialog', await js(`!!document.activeElement.closest('.modal__panel')`))
    await key('Escape')

    // Tier list tabs
    await go('/tier-list')
    check('Tier list has the four tabs', (await count('.tl-tabs__tab')) === 4)
    await click('.tl-view__btn', 0)
    check('List view shows comp lines', (await count('.tl-line')) >= 4)
    await click('.tl-view__btn', 1)
    await click('.tl-tabs__tab', 1)
    await wait(300)
    check('Items tab: sub-tabs + tier rows', (await count('.tl-subtabs .chip')) === 4 && (await count('.tl-row')) === 4)
    await click('.tl-edit')
    check('Edit tiers shows the Unranked row', (await count('.tl-row[data-muted] .tl-entry')) > 5)
    await click('.tl-row[data-muted] .tl-entry', 0)
    await click('.tl-row[data-tier-letter="S"] .tl-row__items')
    await wait(400)
    check('Click an item then a tier ranks it', (await count('.tl-row[data-tier-letter="S"] .tl-entry')) === 1)
    await click('.tl-tabs__tab', 2)
    await wait(200)
    check('Augments tab: Silver / Gold / Prismatic', (await count('.tl-subtabs .chip')) === 3)
    await click('.tl-tabs__tab', 3)
    await wait(200)
    check('Best in slot lists champion builds', (await count('.tl-bis__card')) >= 5)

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
    check('Dropping into X keeps the old tier as "hits at"', (await inRow('X')).includes(ahri) && fileOf(ahri).tier === 'X' && fileOf(ahri).hitTier === 'S' && (await count(`[data-comp-id="${ahri}"] .tl-carry__badge`)) === 1)
    await dragTo(await compAt(ahri), await rowEnd('B'))
    await wait(500)
    check('Dragging out of X clears "hits at"', fileOf(ahri).tier === 'B' && fileOf(ahri).hitTier === null)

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
    for (const page of ['/tier-list', '/builder', '/comp-overview', '/settings']) {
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

    // Settings > Appearance
    await go('/settings')
    check('Settings > Appearance has every control', (await count('.page--settings .slider')) === 10 && (await count('.splash-picker__opt')) === 6)
    const glassBefore = await js(`getComputedStyle(document.documentElement).getPropertyValue('--glass-opacity').trim()`)
    await click('.page--settings .slider', 8) // glass opacity
    await key('Home')
    await wait(150)
    const glassAfter = await js(`getComputedStyle(document.documentElement).getPropertyValue('--glass-opacity').trim()`)
    check('Changes apply live', glassBefore === '0.5' && glassAfter === '0', `${glassBefore} -> ${glassAfter}`)
    await click('.splash-picker__opt', 1)
    await wait(300)
    check('Splash choice changes the background', /crystal-stage/.test(await js(`document.querySelector('.backdrop__img').src`)))
    await go('/settings')
    check('…and persist after a restart', (await js(`getComputedStyle(document.documentElement).getPropertyValue('--glass-opacity').trim()`)) === '0' && /crystal-stage/.test(await js(`document.querySelector('.backdrop__img').src`)))
    await click('.settings__reset')
    await click('.dialog [data-value="ok"]')
    await wait(300)
    check('Reset to defaults', (await js(`getComputedStyle(document.documentElement).getPropertyValue('--glass-opacity').trim()`)) === '0.5' && /sky-arena/.test(await js(`document.querySelector('.backdrop__img').src`)))
    check('Tier list background covers the window', await covers())

    // Sidebar collapse is remembered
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

  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed} passed, ${failed} failed`)
  win.destroy()
  if (failed) process.exitCode = 1
}
