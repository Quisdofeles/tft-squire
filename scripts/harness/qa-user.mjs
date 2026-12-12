// Scripted checks of USER mode (how every launch starts, and all users ever see), hidden.
//
//   npx electron-vite build
//   SQUIRE_HARNESS=scripts/harness/qa-user.mjs SQUIRE_USERDATA=<temp folder> npx electron .
//
// Dev mode stays locked the whole run. The meta data comes from test bundles this script writes: a "bundled" one
// (SQUIRE_META_BUNDLE) and "published" ones served by a small local web server (SQUIRE_META_URL),
// so the fetch / cache / bundle fallbacks and the meta format check can be tried without the
// internet. Nothing here touches data/ in the repo. The window is offscreen (never shown).
//
// Checks: no Dev mode anywhere; the main process refuses meta edits; fetch -> cache -> bundle;
// a newer meta format is ignored quietly; meta comps only reorder inside their tier (the user's
// own order, kept across a meta refresh, cleared on a new app version, "Reset to default
// order"); items reorder inside a tier; the item popup is view only; Best in slot is view only;
// the Team builder shows only user comps, has no Comp stats and can't open meta comps; the Comp
// overview's "Copy to my comps"; user comps on the tier list (badge, any tier); the Augments
// tab's Rarity and Category filters (combined; an augment in two categories shows under each).

import { createServer } from 'node:http'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

export default async function run({ app, BrowserWindow, windowOptions, loadApp, resetMeta }) {
  const ud = app.getPath('userData')
  const comps = join(ud, 'comps')
  const orderingFile = join(ud, 'ordering.json')
  const cacheFile = join(ud, 'meta', 'meta.json')
  for (const p of [comps, join(ud, 'drafts'), join(ud, 'meta'), orderingFile, join(ud, 'window-state.json')]) rmSync(p, { recursive: true, force: true })

  // ---- test meta data ----
  const metaFormat = Number(/export const META_FORMAT = (\d+)/.exec(readFileSync(resolve('src/renderer/src/types/meta.ts'), 'utf-8'))[1])
  const fixture = (id) => JSON.parse(readFileSync(resolve(`scripts/harness/fixtures/comps/${id}.json`), 'utf-8'))
  const META_IDS = ['jazz-zeri-test', 'smeech-test', 'tl-da-bard19-test', 'tl-da-vi19-test', 'tl-da-draven19-test', 'tl-da-lucian19-test', 'tl-da-jinx19-test']
  // The Zeri comp carries a filled Guide and Conditions (format 9) and Exodia items (format 10), from
  // fixtures/meta/. It's an old file (format 3): its flex units stay, its Item priority starts empty.
  const guideFixture = JSON.parse(readFileSync(resolve('scripts/harness/fixtures/meta/meta-guide-test.json'), 'utf-8'))
  const baseComps = META_IDS.map(fixture).map((c) => (c.id === 'jazz-zeri-test' ? { ...c, guide: guideFixture.guide, conditions: guideFixture.conditions, exodia: guideFixture.exodia } : c))
  const items = JSON.parse(readFileSync(resolve('data/sets/set-19/items.json'), 'utf-8')).filter((i) => i.kind === 'completed').sort((a, b) => a.name.localeCompare(b.name))
  const S_ITEMS = items.slice(0, 3).map((i) => i.id)
  // Augments: one of each rarity plus one with no rarity in the game data; categories set on
  // three of them (one in two categories).
  const AUG = { silver: 'DA_ThreeFourTime', gold: 'DA_AdvancedLoan', gold2: 'DA_AdvancedLoanPlus', prismatic: 'DA_19_ArcanistCirclet', none: 'DA_JeweledLotus_I' }
  const set19 = {
    tierLists: { format: 2, setId: 'set-19', items: { S: S_ITEMS, A: [], B: [], C: [] }, augments: { S: [AUG.silver, AUG.gold], A: [AUG.prismatic, AUG.gold2], B: [AUG.none], C: [] }, updatedAt: null, itemsUpdatedAt: '2026-12-01T00:00:00.000Z', augmentsUpdatedAt: '2026-12-01T00:00:00.000Z' },
    bestInSlot: { champions: { DA_Zeri19: { name: 'Zeri', builds: [['DA_InfinityEdge', 'DA_LastWhisper', 'DA_GiantSlayer']] } } },
    itemChampions: { items: { [S_ITEMS[0]]: { name: items[0].name, champions: ['DA_Zeri19', 'DA_Jinx19'] } } },
    augmentCategories: { augments: { [AUG.gold]: { categories: ['econ'] }, [AUG.silver]: { categories: ['combat', 'item'] }, [AUG.prismatic]: { categories: ['econ', 'item'] } } }
  }
  const bundle = (publishedAt, compList, extra = {}) => ({ metaFormat, publishedAt, comps: compList, sets: { 'set-19': set19 }, ...extra })
  const bundled = bundle('2026-12-01T00:00:00.000Z', baseComps)
  const published = bundle('2026-12-02T00:00:00.000Z', [...baseComps, { ...fixture('tl-da-kaisa19-test'), name: 'Published only' }])
  const bundleFile = join(ud, 'test-bundle.json')
  writeFileSync(bundleFile, JSON.stringify(bundled))
  process.env.SQUIRE_META_BUNDLE = bundleFile

  // ---- a local stand-in for GitHub ----
  let serve = { status: 200, body: JSON.stringify(published) }
  let hits = 0
  const server = createServer((req, res) => {
    hits++
    res.writeHead(serve.status, { 'content-type': 'application/json' })
    res.end(serve.status === 200 ? serve.body : 'nope')
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  process.env.SQUIRE_META_URL = `http://127.0.0.1:${server.address().port}/meta.json`

  const win = new BrowserWindow(windowOptions({ width: 1600, height: 1000, minWidth: 0, minHeight: 0, useContentSize: true, webPreferences: { offscreen: true } }))
  win.webContents.setFrameRate(60)
  const wc = win.webContents
  const js = (code) => wc.executeJavaScript(code)
  const results = []
  const check = (name, ok, detail = '') => {
    results.push({ name, ok })
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  }

  // ---- input helpers (same as qa.mjs) ----
  const center = (sel, i = 0) =>
    js(`(() => { const e = document.querySelectorAll(${JSON.stringify(sel)})[${i}]; if (!e) return null;
      e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`)
  const must = async (sel, i = 0) => {
    const p = await center(sel, i)
    if (!p) throw new Error(`Element not found: ${sel} [${i}]`)
    return p
  }
  const mouse = (type, { x, y }) => wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 })
  const clickAt = async (p) => {
    mouse('mouseMove', p)
    await wait(30)
    mouse('mouseDown', p)
    await wait(30)
    mouse('mouseUp', p)
    await wait(200)
  }
  const click = async (sel, i = 0) => clickAt(await must(sel, i))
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
    await wait(500)
  }
  const key = async (keyCode, modifiers = []) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
    await wait(200)
  }
  const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`)
  const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`)
  const toastText = () => js(`[...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')`)
  const toastsGone = async () => {
    for (let i = 0; i < 60 && (await count('.toast')); i++) await wait(100)
  }
  const readJson = (path) => JSON.parse(readFileSync(path, 'utf-8'))
  const go = async (hash) => {
    try {
      await loadApp(win, hash)
    } catch {
      await loadApp(win, hash)
    }
    await js('document.fonts.ready')
    await wait(700)
  }
  /** A new launch: meta data loads again (fetch, cache, bundle) and the page starts over. */
  const launch = async (hash = '/tier-list') => {
    resetMeta()
    await go(hash)
    // Same page, other hash = no reload; a real reload starts the page from scratch.
    await new Promise((r) => {
      wc.once('did-finish-load', r)
      wc.reload()
    })
    await js('document.fonts.ready')
    await wait(900)
  }
  const row = (t) => `.tl-row[data-tier-letter="${t}"]`
  const inRow = (t) => js(`[...document.querySelectorAll('${row(t)} [data-comp-id]')].map((e) => e.dataset.compId)`)
  const rowEnd = (t) => js(`(() => { const r = document.querySelector('${row(t)} .tl-row__items').getBoundingClientRect(); return { x: Math.round(r.right - 30), y: Math.round(r.top + r.height / 2) } })()`)
  const compAt = (id) => must(`[data-comp-id="${id}"]`)
  const ordering = () => (existsSync(orderingFile) ? readJson(orderingFile) : null)

  try {
    // ---------------- No dev mode ----------------
    await launch('/tier-list')
    check('User mode: the app reports "user"', (await js('window.squire.app.getMode()')) === 'user')
    check('No "Dev mode" link in the sidebar', (await count('.sidebar__dev')) === 0 && !/Dev mode/.test((await text('.sidebar')) ?? ''))
    await go('/dev')
    check('#/dev does not exist (goes to Team compositions)', /#\/tier-list/.test(wc.getURL()))
    check('Ctrl+Shift+D (no dev setup on this PC): the dev setup prompt, nothing unlocked', await (async () => {
      await key('D', ['control', 'shift'])
      await wait(300)
      const ok = (await count('.dev-access')) === 1 && /Set up dev mode/.test((await text('.modal__title')) ?? '') && (await js('window.squire.app.getMode()')) === 'user'
      await key('Escape')
      await wait(200)
      return ok && (await count('.dev-access')) === 0
    })())
    const refusals = await js(`Promise.all([
      window.squire.dev.saveAugmentCategories('set-19', 'DA_AdvancedLoan', ['combat']).then(() => 'saved', () => 'refused'),
      window.squire.dev.saveItemChampions('set-19', 'DA_InfinityEdge', []).then(() => 'saved', () => 'refused'),
      window.squire.dev.draftStatus().then(() => 'saved', () => 'refused'),
      window.squire.dev.discardDraft().then(() => 'saved', () => 'refused'),
      window.squire.dev.publish().then((r) => (r.ok ? 'saved' : 'refused'), () => 'refused'),
      window.squire.devAccess.replaceToken('x').then((r) => (r.ok ? 'saved' : 'refused'), () => 'refused'),
      window.squire.dev?.saveTierLists?.({ format: 2, setId: 'set-19', items: { S: [], A: [], B: [], C: [] }, augments: { S: [], A: [], B: [], C: [] } }).then(() => 'saved', () => 'refused') ?? 'absent',
      window.squire.dev?.saveBestInSlot?.('set-19', 'DA_Zeri19', []).then(() => 'saved', () => 'refused') ?? 'absent',
      window.squire.comps.list().then((l) => window.squire.comps.save(l.entries.find((e) => e.comp.origin === 'meta').comp)).then(() => 'saved', () => 'refused'),
      window.squire.comps.setTiers([{ id: 'jazz-zeri-test', origin: 'meta', tier: 'C', order: 0 }]).then(() => 'saved', () => 'refused'),
      window.squire.comps.delete('jazz-zeri-test', 'meta').then(() => 'saved', () => 'refused')
    ])`)
    check('The main process refuses every meta edit while locked (categories, item champions, draft, publish, token, tier lists, Best in slot, comps, tiers, delete)', refusals.every((r) => r === 'refused'), refusals.join(', '))

    // ---------------- Meta data: fetch, cache, bundle, format ----------------
    check('On launch the published meta data is fetched and used', hits >= 1 && (await count('.tl-carry[aria-label^="Open Published only"]')) === 1)
    check('…and cached in the user data folder', existsSync(cacheFile) && readJson(cacheFile).publishedAt === published.publishedAt)
    serve = { status: 500 }
    await launch()
    check('Offline / fetch fails: the cached copy is used, no error shown', (await count('.tl-carry[aria-label^="Open Published only"]')) === 1 && (await count('.toast, .dialog')) === 0)
    serve = { status: 200, body: JSON.stringify({ ...bundle('2026-12-09T00:00:00.000Z', [{ ...fixture('tl-da-vayne19-test'), name: 'From the future' }]), metaFormat: metaFormat + 1 }) }
    await launch()
    check('A newer meta format is ignored quietly: the cache stays in use and stays as it was', (await count('.tl-carry[aria-label^="Open From the future"]')) === 0 && (await count('.tl-carry[aria-label^="Open Published only"]')) === 1 && readJson(cacheFile).publishedAt === published.publishedAt && (await count('.toast, .dialog')) === 0)
    rmSync(join(ud, 'meta'), { recursive: true, force: true })
    serve = { status: 500 }
    await launch()
    check('No cache and no connection: the meta data bundled with the app is used', (await count('.tl-carry[aria-label^="Open Published only"]')) === 0 && (await count('.tl-carry[aria-label^="Open Jazz Zeri"]')) === 1)
    serve = { status: 200, body: JSON.stringify(published) }
    await launch()

    // ---------------- Comps tab: reorder inside a tier only ----------------
    const bard = 'tl-da-bard19-test'
    const cBefore = await inRow('C')
    check('No "Edit tiers" anywhere, a "Reset to default order" button (nothing to reset yet)', (await count('.tl-edit')) === 0 && (await count('.tl-reset')) === 1 && (await js(`document.querySelector('.tl-reset').disabled`)) === true)
    await dragTo(await compAt(bard), await rowEnd('A'))
    check('A meta comp can\'t be dragged to another tier', JSON.stringify(await inRow('C')) === JSON.stringify(cBefore) && !(await inRow('A')).includes(bard))
    await js(`document.querySelector('[data-comp-id="${bard}"]').focus()`)
    await key('Up', ['alt'])
    check('…nor moved with Alt+Up', (await inRow('C')).includes(bard))
    check('C tier has at least 3 comps to reorder', cBefore.length >= 3, cBefore.join(', '))
    const firstC = cBefore[0]
    const lastC = cBefore.at(-1)
    const firstPos = await compAt(firstC)
    await dragTo(await compAt(lastC), { x: firstPos.x - 20, y: firstPos.y })
    const cAfter = await inRow('C')
    check('Dragging inside its tier reorders it: saved as the user\'s own order', cAfter[0] === lastC && JSON.stringify(ordering()?.sets?.['set-19']?.comps?.C) === JSON.stringify(cAfter), JSON.stringify(ordering()))
    check('…the meta data is unchanged', readJson(cacheFile).comps.find((c) => c.id === lastC).order === published.comps.find((c) => c.id === lastC).order)
    await key('Z', ['control'])
    await wait(400)
    check('Ctrl+Z undoes it', JSON.stringify(await inRow('C')) === JSON.stringify(cBefore))
    await key('Z', ['control']) // nothing left: no harm
    await dragTo(await compAt(lastC), { x: (await compAt(firstC)).x - 20, y: (await compAt(firstC)).y })
    await launch()
    check('The user\'s order survives a new launch', (await inRow('C'))[0] === lastC)

    // Meta refresh in the same app version: a comp moves tier, a new one appears, one is removed.
    const moved = cBefore.find((id) => id !== lastC && id !== firstC) ?? firstC
    const refreshed = bundle('2026-12-03T00:00:00.000Z', [
      ...published.comps.filter((c) => c.id !== 'smeech-test').map((c) => (c.id === moved ? { ...c, tier: 'A' } : c)),
      { ...fixture('tl-da-sona19-test'), tier: 'C', name: 'Brand new' }
    ])
    serve = { status: 200, body: JSON.stringify(refreshed) }
    await launch()
    const cNow = await inRow('C')
    check('Meta refresh: the user\'s order is kept', cNow[0] === lastC, cNow.join(', '))
    check('…a comp that changed tier shows in its new tier and leaves the old one', (await inRow('A')).includes(moved) && !cNow.includes(moved))
    check('…a new comp shows at its default spot, a removed one is gone', cNow.includes('tl-da-sona19-test') && (await count('[data-comp-id="smeech-test"]')) === 0)
    await click('.tl-reset')
    await wait(200)
    check('Reset to default order asks first (branded dialog)', (await count('.dialog')) === 1)
    await click('.dialog [data-value="ok"]')
    await wait(400)
    const defaults = await inRow('C')
    check('…then goes back to the default order', defaults[0] !== lastC && Object.keys(ordering()?.sets?.['set-19']?.comps ?? {}).length === 0 && (await js(`document.querySelector('.tl-reset').disabled`)) === true, defaults.join(', '))

    // New app version: every saved order is cleared.
    await dragTo(await compAt(defaults.at(-1)), { x: (await compAt(defaults[0])).x - 20, y: (await compAt(defaults[0])).y })
    const saved = ordering()
    writeFileSync(orderingFile, JSON.stringify({ ...saved, appVersion: '0.0.1-older' }))
    await launch()
    check('A new app version clears the user\'s order (dev order shown, file removed)', JSON.stringify(await inRow('C')) === JSON.stringify(defaults) && !existsSync(orderingFile))

    // ---------------- Items / Augments ----------------
    await go('/tier-list?tab=items')
    const sItems = () => js(`[...document.querySelectorAll('${row('S')} .tl-entry')].map((e) => e.dataset.entryId)`)
    check('Items: the dev\'s tiers and order on first launch, no Edit tiers', JSON.stringify(await sItems()) === JSON.stringify(S_ITEMS) && (await count('.tl-edit')) === 0 && (await count('.tl-reset')) === 1)
    await js(`document.querySelectorAll('${row('S')} .tl-entry')[2].focus()`)
    await key('Left', ['alt'])
    await wait(300)
    const swapped = [S_ITEMS[0], S_ITEMS[2], S_ITEMS[1]]
    check('Items: Alt+Left reorders inside the tier (saved as the user\'s order)', JSON.stringify(await sItems()) === JSON.stringify(swapped) && JSON.stringify(ordering()?.sets?.['set-19']?.items?.S) === JSON.stringify(swapped))
    await click(`${row('S')} .tl-entry`, 0)
    await wait(300)
    check('Click an item: its popup lists the champions it\'s good on', (await count('.item-champs')) === 1 && (await count('.item-champs__row')) === 2)
    check('…view only: no add or remove controls', (await count('.item-champs__add, .item-champs__row .icon-btn, .item-champs input')) === 0)
    await key('Escape')
    await click('.tl-reset')
    await click('.dialog [data-value="ok"]')
    await wait(400)
    check('Items: Reset to default order', JSON.stringify(await sItems()) === JSON.stringify(S_ITEMS))
    await go('/tier-list?tab=augments')
    check('Augments: no Edit tiers', (await count('.tl-edit')) === 0)
    const augShown = () => js(`[...document.querySelectorAll('.tl-row .tl-entry')].map((e) => e.dataset.entryId).sort()`)
    const pick = async (n, label) => {
      await click('.tl-toolbar .select__btn', n)
      const i = await js(`[...document.querySelectorAll('.menu--select [role="option"]')].findIndex((o) => o.textContent === ${JSON.stringify(label)})`)
      if (i < 0) throw new Error(`No option ${label}`)
      await click('.menu--select [role="option"]', i)
      await wait(250)
    }
    const same = (a, b) => JSON.stringify(a) === JSON.stringify([...b].sort())
    const btns = await js(`[...document.querySelectorAll('.tl-toolbar .select__btn')].map((b) => b.textContent)`)
    check('Augments: Rarity and Category filters, both "Show All" (no Silver / Gold / Prismatic tabs)', (await count('.tl-toolbar .select__btn')) === 3 && /Show All/.test(btns[1]) && /Show All/.test(btns[2]) && (await count('.tl-subtabs .chip')) === 0, btns.join(' | '))
    await click('.tl-toolbar .select__btn', 1)
    const rarityOpts = await js(`[...document.querySelectorAll('.menu--select [role="option"]')].map((o) => o.textContent)`)
    await key('Escape')
    await click('.tl-toolbar .select__btn', 2)
    const catOpts = await js(`[...document.querySelectorAll('.menu--select [role="option"]')].map((o) => o.textContent)`)
    await key('Escape')
    check('Rarity: Show All, Silver, Gold, Prismatic; Category: Show All, Combat, Econ, Item', JSON.stringify(rarityOpts) === '["Show All","Silver","Gold","Prismatic"]' && JSON.stringify(catOpts) === '["Show All","Combat","Econ","Item"]', rarityOpts.join(', ') + ' / ' + catOpts.join(', '))
    check('Show All / Show All: every ranked augment (also one with no rarity)', same(await augShown(), Object.values(AUG)))
    await pick(1, 'Gold')
    check('Rarity Gold: only gold augments', same(await augShown(), [AUG.gold, AUG.gold2]))
    await pick(2, 'Econ')
    check('Gold + Econ combine: gold augments in Econ only', same(await augShown(), [AUG.gold]))
    await pick(1, 'Show All')
    check('Econ (any rarity): every augment in Econ', same(await augShown(), [AUG.gold, AUG.prismatic]))
    await pick(2, 'Item')
    check('An augment in two categories shows under each (Item: the silver and prismatic ones)', same(await augShown(), [AUG.silver, AUG.prismatic]))
    await pick(2, 'Combat')
    check('…and under Combat too', same(await augShown(), [AUG.silver]))
    await pick(2, 'Show All')
    await pick(1, 'Silver')
    check('An augment with no rarity shows only under Show All', !(await augShown()).includes(AUG.none) && (await augShown()).includes(AUG.silver))
    await pick(1, 'Show All')
    await click(`.tl-entry[data-entry-id="${AUG.gold}"]`)
    await wait(300)
    check('Users: clicking an augment opens nothing (no category editor)', (await count('.modal, .aug-cats')) === 0)

    // ---------------- Best in slot: view only ----------------
    await go('/tier-list?tab=bis')
    await click('.tl-bis__tile[aria-label^="Zeri:"]')
    await wait(300)
    check('Best in slot: builds show, nothing can be changed', (await count('.bis-detail__build')) === 1 && (await count('.bis-detail__actions, .bis-detail__add, .bis-editor')) === 0)
    await key('Escape')

    // ---------------- Team builder ----------------
    await go('/builder')
    await click('.board__actions [aria-label="My comps"]')
    check('My comps: only the user\'s own comps (none yet), no Meta comps section', (await count('.comp-list__row')) === 0 && (await count('.comp-list__heading')) === 0)
    await key('Escape')
    await click('.board__actions .board__new')
    await wait(300)
    check('New comp: no Meta / Personal question', (await count('.dialog')) === 0)
    check('No Comp stats card for user comps', (await count('.stats')) === 0)
    await go('/builder?comp=jazz-zeri-test')
    await wait(300)
    check('A meta comp can\'t be opened in the Team builder', (await text('.board__name')) !== 'Jazz Zeri high cap' && /can.t be changed/.test(await toastText()))

    // ---------------- Comp overview ----------------
    await toastsGone()
    await go('/comp-overview/jazz-zeri-test')
    check('Meta comp overview: every card, "Copy to my comps", no "Edit in team builder"', (await count('.ov-stats')) === 1 && (await count('.ov-head__mine[aria-label="Copy to my comps"]')) === 1 && !/Edit in team builder/.test((await text('.page')) ?? ''))
    check('Meta comp overview: Guide (4 sections) and Conditions (3 rows), read only', (await count('.ov-guide .guide__section')) === 4 && (await count('.ov-conds .conds__row')) === 3 && (await count('.ov-guide textarea, .ov-guide button, .ov-conds button, .ov-conds .meta-chip__x')) === 0 && (await count('.ov-conds .meta-unit__star[data-filled]')) === 6)
    await click('.ov-head__mine')
    await wait(500)
    const files = () => (existsSync(comps) ? readdirSync(comps).filter((f) => f.endsWith('.json')) : [])
    const copy = files().map((f) => readJson(join(comps, f))).find((c) => c.name === 'Jazz Zeri high cap (copy)')
    check('Copy to my comps: a user comp in the user data folder, off the tier list', !!copy && copy.origin === 'user' && copy.onTierList === false && copy.board.length === 9)
    check('…carrying its Flex units and Exodia items', !!copy && copy.flexUnits.length === 3 && JSON.stringify(copy.exodia) === JSON.stringify(guideFixture.exodia) && Array.isArray(copy.itemPriority))
    check('…with no Guide or Conditions (meta-only data)', !!copy && Object.values(copy.guide).every((g) => g.text === '' && g.championIds.length === 0) && copy.conditions.itemIds.length === 0 && copy.conditions.units.length === 0 && copy.conditions.augmentIds.length === 0)
    await click('.toast__action')
    await wait(600)
    check('"Open in Team builder" opens the copy, editable', /#\/builder/.test(wc.getURL()) && (await text('.board__name')) === 'Jazz Zeri high cap (copy)' && (await count('.stats')) === 0)
    check('No Guide or Conditions card for user comps in the Team builder', (await count('.guide-card, .conds-card')) === 0)
    check('Users get Item priority, Exodia (with their + pickers) and the Flex view', (await count('.prio [aria-label="Add items to Item priority"]')) === 1 && (await count('.exodia .item-list .edit-chip__body')) === 6 && (await count('.board__foot .seg__opt')) === 3)
    await click('.prio [aria-label="Add items to Item priority"]')
    await click('.modal .picker__pick', 0)
    await click('.modal .modal__footer .btn--primary')
    await wait(1700)
    check('…and their Item priority edits save to their own comp', readJson(join(comps, `${copy.id}.json`)).itemPriority.length === 1)
    await click('.board__actions [aria-label="My comps"]')
    check('My comps now lists the copy', (await count('.comp-list__row')) === 1)
    await click('.comp-list__tl')
    await wait(400)
    check('"Show on tier list" puts it on (saved in the comp file)', readJson(join(comps, `${copy.id}.json`)).onTierList === true)
    await key('Escape')

    // ---------------- The user's own comp on the tier list ----------------
    await go('/tier-list')
    check('The user comp shows with a person badge ("Your comp" in the legend)', (await count(`[data-comp-id="${copy.id}"] .tl-carry__mine`)) === 1 && /Your comp/.test((await text('.tl-legend')) ?? ''))
    const fromTier = copy.tier
    const toTier = fromTier === 'B' ? 'C' : 'B'
    await dragTo(await compAt(copy.id), await rowEnd(toTier))
    check('The user can move their own comp to any tier (saved in their comp file)', (await inRow(toTier)).includes(copy.id) && readJson(join(comps, `${copy.id}.json`)).tier === toTier)
    await go(`/comp-overview/${copy.id}`)
    check('User comp overview: hero, Characters, Flex units, Item priority, Exodia, Positioning; no Stats, Conditions or Guide', (await count('.overview .card')) === 6 && (await count('.ov-flex')) === 1 && (await count('.ov-prio')) === 1 && (await count('.ov-exodia')) === 1 && (await count('.ov-stats, .ov-conds, .ov-guide')) === 0)

    // ---------------- Same for users and devs ----------------
    for (const page of ['/live-game', '/help', '/settings']) {
      await go(page)
      check(`${page} works as before`, (await count('.page-title')) === 1 && new RegExp(page).test(wc.getURL()))
    }
  } catch (err) {
    check(`Run stopped: ${err.message}`, false)
  }

  server.close()
  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed} passed, ${failed} failed`)
  win.destroy()
  if (failed) process.exitCode = 1
}
