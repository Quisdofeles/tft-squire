// Scripted checks of DEV MODE ACCESS and PUBLISHING, hidden, against a local fake of GitHub.
//
//   npx electron-vite build
//   SQUIRE_HARNESS=scripts/harness/qa-dev-access.mjs SQUIRE_USERDATA=<temp folder> npx electron .
//
// Nothing here talks to the real GitHub or touches the repo: SQUIRE_GITHUB_API points the app's
// GitHub calls at a small local server that acts like GitHub's API for the few calls the app makes
// (check the repo, create blobs / trees / commits, read and move the `meta` branch), and
// SQUIRE_META_URL serves what it "published". The window is offscreen (never shown).
//
// Checks: every launch starts locked; Ctrl+Shift+D opens dev setup the first time (token checked
// for push access: an unknown or read-only token is refused, nothing stored); setup stores the
// password + token encrypted (not readable in the file, never in the log) and unlocks; the Dev
// mode page lists the draft's changes in plain words; augment categories (dev editor, users'
// filter); Publish (commit on the meta branch, users see it, the draft is cleared); a failed
// publish (GitHub unreachable) and a conflicting one (published elsewhere meanwhile) keep the
// draft and say why; test comps block a publish; Discard; Lock; the password prompt (wrong
// password, slowing down after 5 wrong tries); Forgot password; Replace token.

import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const GOOD = 'github_pat_TESTGOOD1234567890'
const READONLY = 'github_pat_TESTREADONLY12345'
const NEW_GOOD = 'github_pat_TESTNEWGOOD9876543'
const PASSWORD = 'correct horse'
const PASSWORD2 = 'battery staple'

export default async function run({ app, BrowserWindow, windowOptions, loadApp, resetMeta }) {
  const ud = app.getPath('userData')
  for (const p of ['comps', 'drafts', 'meta', 'dev', 'ordering.json', 'window-state.json']) rmSync(join(ud, p), { recursive: true, force: true })

  // ---- the "published" meta data to start from: one real-looking meta comp ----
  const metaFormat = Number(/export const META_FORMAT = (\d+)/.exec(readFileSync(resolve('src/renderer/src/types/meta.ts'), 'utf-8'))[1])
  const fixture = (id) => JSON.parse(readFileSync(resolve(`scripts/harness/fixtures/comps/${id}.json`), 'utf-8'))
  const realComp = { ...fixture('jazz-zeri-test'), id: 'jazz-zeri', name: 'Jazz Zeri', tier: 'A', origin: 'meta' }
  const AUG = 'DA_AdvancedLoan'
  const set19 = {
    tierLists: { format: 2, setId: 'set-19', items: { S: [], A: [], B: [], C: [] }, augments: { S: [AUG, 'DA_ThreeFourTime'], A: [], B: [], C: [] }, updatedAt: null, itemsUpdatedAt: null, augmentsUpdatedAt: null },
    bestInSlot: { champions: {} },
    itemChampions: { items: {} },
    augmentCategories: null
  }
  const first = { metaFormat, publishedAt: '2026-12-01T00:00:00.000Z', comps: [realComp], sets: { 'set-19': set19 } }

  // ---- a local stand-in for GitHub's API ----
  const REPO = '/repos/Quisdofeles/tft-squire'
  const tokens = { [GOOD]: 'write', [READONLY]: 'read', [NEW_GOOD]: 'write' }
  const gh = { files: { 'meta.json': JSON.stringify(first) }, ref: 'commit-0', blobs: new Map(), trees: new Map(), commits: [], down: false, calls: [] }
  const sha = (s) => createHash('sha1').update(s).digest('hex')
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    let body = ''
    for await (const c of req) body += c
    const send = (status, data, raw = false) => {
      res.writeHead(status, { 'content-type': raw ? 'text/plain' : 'application/json' })
      res.end(raw ? data : JSON.stringify(data))
    }
    // What every copy of the app fetches on launch (raw.githubusercontent.com).
    if (url.pathname === '/meta.json') return gh.files['meta.json'] ? send(200, gh.files['meta.json'], true) : send(404, 'Not Found', true)
    if (gh.down) return res.destroy()
    gh.calls.push(`${req.method} ${url.pathname}`)
    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '')
    gh.lastToken = token
    const perm = tokens[token]
    if (!perm) return send(401, { message: 'Bad credentials' })
    const json = body ? JSON.parse(body) : null
    const p = url.pathname
    if (req.method === 'GET' && p === REPO) return send(200, { full_name: 'Quisdofeles/tft-squire' })
    if (req.method === 'POST' && p === `${REPO}/git/blobs`) {
      if (perm !== 'write') return send(403, { message: 'Resource not accessible by personal access token' })
      const s = sha(json.content)
      gh.blobs.set(s, json.content)
      return send(201, { sha: s })
    }
    if (req.method === 'GET' && p === `${REPO}/git/ref/heads/meta`) return gh.ref ? send(200, { object: { sha: gh.ref } }) : send(404, { message: 'Not Found' })
    if (req.method === 'GET' && p === `${REPO}/contents/meta.json`) return gh.files['meta.json'] ? send(200, gh.files['meta.json'], true) : send(404, { message: 'Not Found' })
    if (perm !== 'write') return send(403, { message: 'Resource not accessible by personal access token' })
    if (req.method === 'POST' && p === `${REPO}/git/trees`) {
      const s = sha(JSON.stringify(json.tree))
      gh.trees.set(s, Object.fromEntries(json.tree.map((t) => [t.path, gh.blobs.get(t.sha)])))
      return send(201, { sha: s })
    }
    if (req.method === 'POST' && p === `${REPO}/git/commits`) {
      const s = sha(body + Date.now())
      gh.commits.push({ sha: s, tree: json.tree, parents: json.parents, message: json.message })
      return send(201, { sha: s })
    }
    const moveRef = (s) => {
      const c = gh.commits.find((x) => x.sha === s)
      gh.ref = s
      gh.files = gh.trees.get(c.tree)
    }
    if (req.method === 'PATCH' && p === `${REPO}/git/refs/heads/meta`) {
      moveRef(json.sha)
      return send(200, { object: { sha: json.sha } })
    }
    if (req.method === 'POST' && p === `${REPO}/git/refs`) {
      moveRef(json.sha)
      return send(201, { object: { sha: json.sha } })
    }
    return send(404, { message: 'Not Found' })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}`
  process.env.SQUIRE_GITHUB_API = base
  process.env.SQUIRE_META_URL = `${base}/meta.json`
  // No bundled copy (not even a leftover out/meta/meta.json from a build).
  process.env.SQUIRE_META_BUNDLE = join(ud, 'no-bundle.json')
  const published = () => JSON.parse(gh.files['meta.json'])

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
  const click = async (sel, i = 0) => {
    const p = await must(sel, i)
    mouse('mouseMove', p)
    await wait(30)
    mouse('mouseDown', p)
    await wait(30)
    mouse('mouseUp', p)
    await wait(200)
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
  /** Types into a field like a person (React sees the change). */
  const type = async (sel, value, i = 0) => {
    await js(`(() => { const el = document.querySelectorAll(${JSON.stringify(sel)})[${i}]; el.focus();
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    await wait(60)
  }
  const until = async (fn, ms = 8000) => {
    for (let t = 0; t < ms; t += 100) {
      if (await fn()) return true
      await wait(100)
    }
    return false
  }
  const go = async (hash) => {
    try {
      await loadApp(win, hash)
    } catch {
      await loadApp(win, hash)
    }
    await js('document.fonts.ready')
    await wait(700)
  }
  const mode = () => js('window.squire.app.getMode()')
  /** Opens the Dev mode page fresh (it reads the draft when it opens). */
  const openDev = async () => {
    await go('/live-game')
    await go('/dev')
    await until(async () => (await count('.dev-card')) >= 1)
  }
  const shortcut = async () => {
    await key('D', ['control', 'shift'])
    await until(async () => (await count('.dev-access')) === 1, 3000)
  }
  /** Sends the dialog; waits until it closes or shows why not. */
  const submit = async () => {
    await click('.dev-access [data-value="ok"]')
    await until(async () => (await count('.dev-access')) === 0 || (await count('.dev-access__error')) === 1, 8000)
    await wait(300)
  }
  /** A real page reload (a hash change alone keeps the page, and its idea of the mode). */
  const reload = async () => {
    await new Promise((r) => {
      wc.once('did-finish-load', r)
      wc.reload()
    })
    await js('document.fonts.ready')
    await wait(700)
  }
  const error = () => text('.dev-access__error')
  const setupFile = join(ud, 'dev', 'setup.bin')
  const changes = () => js(`[...document.querySelectorAll('.dev-list--changes li')].map((l) => l.textContent)`)
  const confirmDialog = async () => {
    await until(async () => (await count('.dialog [data-value="ok"]')) === 1, 3000)
    await click('.dialog [data-value="ok"]')
  }
  const leakFree = (s) => ![GOOD, READONLY, NEW_GOOD, PASSWORD, PASSWORD2].some((secret) => s.includes(secret))

  try {
    // ---------------- Every launch starts locked ----------------
    resetMeta()
    await go('/tier-list')
    check('Launch: user mode, no Dev mode link, #/dev goes to Team compositions', (await mode()) === 'user' && (await count('.sidebar__dev')) === 0 && (await (async () => {
      await go('/dev')
      return /#\/tier-list/.test(wc.getURL())
    })()))

    // ---------------- First time: dev setup ----------------
    await shortcut()
    check('Ctrl+Shift+D: dev setup (password twice + GitHub token), no button for it anywhere', /Set up dev mode/.test((await text('.dev-access .modal__title')) ?? '') && (await count('.dev-access input')) === 3 && (await count('[aria-label*="Dev mode" i]:not(.dev-access)')) === 0)
    await type('.dev-access input', PASSWORD, 0)
    await type('.dev-access input', 'something else', 1)
    await type('.dev-access input', GOOD, 2)
    await click('.dev-access [data-value="ok"]')
    await wait(300)
    check('Passwords that don\'t match are refused (nothing sent)', /don.t match/.test((await error()) ?? '') && (await mode()) === 'user' && gh.calls.length === 0)
    await type('.dev-access input', 'short', 0)
    await type('.dev-access input', 'short', 1)
    await submit()
    check('A password under 8 characters is refused', /at least 8/.test((await error()) ?? '') && (await mode()) === 'user')
    await type('.dev-access input', PASSWORD, 0)
    await type('.dev-access input', PASSWORD, 1)
    await type('.dev-access input', 'github_pat_NOPE', 2)
    await submit()
    check('An unknown token is refused, in plain words; nothing stored', /didn.t accept/.test((await error()) ?? '') && !existsSync(setupFile) && (await mode()) === 'user', await error())
    await type('.dev-access input', READONLY, 2)
    await submit()
    check('A read-only token is refused (needs Contents: Read and write); nothing stored', /only read/.test((await error()) ?? '') && !existsSync(setupFile) && (await mode()) === 'user', await error())
    check('Error messages never contain the token', leakFree((await error()) ?? ''))
    await type('.dev-access input', GOOD, 2)
    await submit()
    await wait(500)
    check('A token with push access: set up and unlocked, the Dev mode page opens', (await mode()) === 'dev' && /#\/dev/.test(wc.getURL()) && (await count('.sidebar__dev')) === 1 && /Dev mode unlocked/.test(await toastText()))
    const stored = existsSync(setupFile) ? readFileSync(setupFile) : Buffer.from('')
    check('Password and token are stored encrypted (neither readable in the file)', stored.length > 0 && leakFree(stored.toString('latin1')) && leakFree(stored.toString('utf16le')))
    check('The token check left nothing behind but a loose blob (no branch moved, no commit)', gh.ref === 'commit-0' && gh.commits.length === 0)

    // ---------------- The draft: dev edits, listed in plain words ----------------
    await until(async () => (await count('.dev-card')) >= 1)
    check('Dev mode page: no unpublished changes yet, Publish off', /No unpublished changes/.test((await text('.page--dev')) ?? '') && (await js(`document.querySelector('.dev-actions__publish').disabled`)) === true)
    // An augment category, set in the dev editor on the Augments tab.
    await go('/tier-list?tab=augments')
    await click(`.tl-entry[data-entry-id="${AUG}"]`)
    await until(async () => (await count('.aug-cats')) === 1, 3000)
    check('Dev mode: clicking an augment opens its category editor (Combat, Econ, Item)', JSON.stringify(await js(`[...document.querySelectorAll('.aug-cats__toggle')].map((b) => b.textContent)`)) === '["Combat","Econ","Item"]')
    await click('.aug-cats__toggle', 1)
    await wait(300)
    await click('.aug-cats__toggle', 2)
    await wait(300)
    check('Toggles save at once (Econ + Item on)', JSON.stringify(await js(`[...document.querySelectorAll('.aug-cats__toggle')].map((b) => b.getAttribute('aria-pressed'))`)) === '["false","true","true"]')
    await key('Escape')
    await click('.tl-toolbar .select__btn', 2)
    const econ = await js(`[...document.querySelectorAll('.menu--select [role="option"]')].findIndex((o) => o.textContent === 'Econ')`)
    await click('.menu--select [role="option"]', econ)
    await wait(250)
    check('The Category filter uses it right away (dev mode shows the draft)', JSON.stringify(await js(`[...document.querySelectorAll('.tl-row .tl-entry')].map((e) => e.dataset.entryId)`)) === JSON.stringify([AUG]))
    // A meta comp moved to another tier.
    await js(`window.squire.comps.setTiers([{ id: 'jazz-zeri', origin: 'meta', tier: 'S', order: 0 }])`)
    await go('/dev')
    await until(async () => (await changes()).length >= 2)
    const list = await changes()
    check('Dev mode page lists the changes in plain words (a tier move is not also an "edit")', list.includes('Moved comp Jazz Zeri from A to S') && list.includes('Set the categories of Advanced Loan to Econ and Item') && list.length === 2, list.join(' | '))
    check('…users still see the published copy (nothing published yet)', published().comps[0].tier === 'A' && !published().sets['set-19'].augmentCategories)

    // ---------------- Publish ----------------
    await click('.dev-actions__publish')
    await confirmDialog()
    await until(async () => /Published/.test(await toastText()))
    const pub = published()
    check('Publish: one commit on the meta branch, meta.json + README', gh.commits.length === 1 && gh.ref === gh.commits[0].sha && Object.keys(gh.files).sort().join() === 'README.md,meta.json' && gh.commits[0].parents[0] === 'commit-0')
    check('…holding the changes', pub.comps[0].tier === 'S' && JSON.stringify(pub.sets['set-19'].augmentCategories.augments[AUG].categories) === '["econ","item"]' && pub.publishedAt > first.publishedAt)
    check('…the commit message lists the changes', /Moved comp Jazz Zeri from A to S/.test(gh.commits[0].message))
    check('…and the draft is cleared (no unpublished changes)', await until(async () => /No unpublished changes/.test((await text('.page--dev')) ?? '')))
    check('Nothing on GitHub contains the token or the password', leakFree(JSON.stringify(gh.files)) && leakFree(gh.commits.map((c) => c.message).join()))

    // ---------------- Publish failures keep the draft ----------------
    await js(`window.squire.comps.setTiers([{ id: 'jazz-zeri', origin: 'meta', tier: 'B', order: 0 }])`)
    await openDev()
    gh.down = true
    await toastsGone()
    await click('.dev-actions__publish')
    await confirmDialog()
    await until(async () => /Not published/.test((await text('.dialog')) ?? ''))
    check('GitHub unreachable: "Not published", in plain words, the draft is kept', /Couldn.t reach GitHub/.test((await text('.dialog')) ?? '') && /draft is kept/.test((await text('.dialog')) ?? ''))
    await click('.dialog [data-value="ok"]')
    gh.down = false
    check('…the change is still listed', await until(async () => (await changes()).includes('Moved comp Jazz Zeri from S to B')))
    // Someone published from another PC meanwhile.
    const elsewhere = { ...pub, publishedAt: '2026-12-31T00:00:00.000Z' }
    gh.files = { ...gh.files, 'meta.json': JSON.stringify(elsewhere) }
    await click('.dev-actions__publish')
    await confirmDialog()
    await until(async () => /Not published/.test((await text('.dialog')) ?? ''))
    check('Published elsewhere since the draft started: refused, nothing overwritten', /changed after this draft started/.test((await text('.dialog')) ?? '') && published().publishedAt === elsewhere.publishedAt && gh.commits.length === 1)
    await click('.dialog [data-value="ok"]')
    gh.files = { ...gh.files, 'meta.json': JSON.stringify(pub) }

    // ---------------- Test comps never publish ----------------
    await js(`window.squire.comps.save({ ...${JSON.stringify({ ...fixture('smeech-test'), origin: 'meta' })} })`)
    await openDev()
    await until(async () => (await count('.dev-card--problems')) === 1)
    check('A test comp in the draft: listed under "Fix before publishing", Publish off', /looks like a test comp/.test((await text('.dev-card--problems')) ?? '') && (await js(`document.querySelector('.dev-actions__publish').disabled`)) === true)
    const forced = await js('window.squire.dev.publish()')
    check('…and the main process refuses it too', forced.ok === false && forced.problems?.some((p) => /test comp/.test(p)) && gh.commits.length === 1)

    // ---------------- Discard ----------------
    await click('.dev-actions__discard')
    await confirmDialog()
    check('Discard draft: back to the published copy (no changes, no problems)', await until(async () => /No unpublished changes/.test((await text('.page--dev')) ?? '') && (await count('.dev-card--problems')) === 0))
    check('…the test comp is gone from the draft', !existsSync(join(ud, 'dev', 'draft', 'comps', 'smeech-test.json')) && readdirSync(join(ud, 'dev', 'draft', 'comps')).length === 1)

    // ---------------- Lock, then the password prompt ----------------
    await toastsGone()
    await click('.dev-actions__lock')
    await wait(500)
    check('Lock: user mode, Team compositions, no Dev mode link', (await mode()) === 'user' && /#\/tier-list/.test(wc.getURL()) && (await count('.sidebar__dev')) === 0)
    check('…meta edits are refused again', (await js(`window.squire.dev.saveAugmentCategories('set-19', '${AUG}', []).then(() => 'saved', () => 'refused')`)) === 'refused')
    await go('/tier-list?tab=augments')
    await click('.tl-toolbar .select__btn', 2)
    await click('.menu--select [role="option"]', econ)
    await wait(250)
    check('Users see the published categories', JSON.stringify(await js(`[...document.querySelectorAll('.tl-row .tl-entry')].map((e) => e.dataset.entryId)`)) === JSON.stringify([AUG]))
    await shortcut()
    check('Ctrl+Shift+D again: the password prompt (one field, "Forgot password?")', /Dev mode/.test((await text('.dev-access .modal__title')) ?? '') && (await count('.dev-access input')) === 1 && (await count('.dev-access__forgot')) === 1)
    await type('.dev-access input', 'wrong password')
    await submit()
    check('Wrong password: refused, still locked', /Wrong password/.test((await error()) ?? '') && (await mode()) === 'user')
    await type('.dev-access input', PASSWORD)
    await submit()
    await wait(400)
    check('Right password: unlocked, the Dev mode page', (await mode()) === 'dev' && /#\/dev/.test(wc.getURL()))
    // Too many wrong tries in a row slow it down (main process).
    await js('window.squire.devAccess.lock()')
    const tries = []
    for (let i = 0; i < 6; i++) tries.push((await js(`window.squire.devAccess.unlock('nope ${i}')`)).message)
    check('After 5 wrong passwords in a row, the next try has to wait', /Too many wrong passwords/.test(tries[5]) && (await js(`window.squire.devAccess.unlock(${JSON.stringify(PASSWORD)})`)).ok === false, tries[5])

    // ---------------- Forgot password, Replace token ----------------
    await go('/tier-list')
    await reload()
    await shortcut()
    await click('.dev-access__forgot')
    await wait(200)
    check('Forgot password? = set up again with a token', /again/.test((await text('.dev-access .modal__title')) ?? '') && (await count('.dev-access input')) === 3)
    await type('.dev-access input', PASSWORD2, 0)
    await type('.dev-access input', PASSWORD2, 1)
    await type('.dev-access input', GOOD, 2)
    await submit()
    await wait(400)
    check('…the new password works (and unlocks)', (await mode()) === 'dev' && (await js(`window.squire.devAccess.lock().then(() => window.squire.devAccess.unlock(${JSON.stringify(PASSWORD2)}))`)).ok === true)
    await go('/dev')
    await click('.dev-actions__token')
    await type('.dev-access input', READONLY)
    await submit()
    check('Replace token: a read-only token is refused', /only read/.test((await error()) ?? ''))
    await type('.dev-access input', NEW_GOOD)
    await submit()
    check('…a token with push access replaces it', /Token replaced/.test(await toastText()) && (await count('.dev-access')) === 0)
    await js(`window.squire.comps.setTiers([{ id: 'jazz-zeri', origin: 'meta', tier: 'C', order: 0 }])`)
    const before = gh.commits.length
    const r = await js('window.squire.dev.publish()')
    check('Publishing uses the new token', r.ok === true && gh.commits.length === before + 1 && gh.lastToken === NEW_GOOD)

    // ---------------- Secrets never in the log ----------------
    const logDir = app.getPath('logs')
    const logs = existsSync(logDir) ? readdirSync(logDir).map((f) => readFileSync(join(logDir, f), 'utf-8')).join('\n') : ''
    check('The log never contains the token or the password', leakFree(logs))
  } catch (err) {
    check(`Run stopped: ${err.message}`, false)
  }

  // Leave the next run a clean slate.
  rmSync(join(ud, 'dev'), { recursive: true, force: true })
  server.close()
  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed} passed, ${failed} failed`)
  win.destroy()
  if (failed) process.exitCode = 1
}
