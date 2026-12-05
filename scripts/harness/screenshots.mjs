// Screenshots of every page at several window sizes, from the built app (dev only).
//
//   npx electron-vite build
//   SQUIRE_HARNESS=scripts/harness/screenshots.mjs SQUIRE_USERDATA=<temp folder> npx electron .
//
// Options (environment variables):
//   SQUIRE_OUT     output folder (default: screenshots/, gitignored)
//   SQUIRE_SIZES   e.g. "1280x720,1920x1080" (default: the five sizes in docs/redesign-plan.md)
//   SQUIRE_ROUTES  e.g. "builder,comp-overview" (default: every page)
//
// Uses an offscreen window, so sizes bigger than the screen work. Test comps from
// fixtures/comps/ are copied into the temporary user data folder; nothing touches data/comps/.
// Also prints layout problems it can see: a horizontal page scrollbar, and cards whose
// content is wider than the card.

import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const DEFAULT_SIZES = '1280x720,1600x900,1920x1080,2560x1440,3440x1440'
const DEFAULT_ROUTES = 'tier-list,builder,comp-overview,live-game'

const settle = `(async () => {
  await document.fonts.ready
  await new Promise((r) => setTimeout(r, 900))
  await Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r }))))
  await new Promise((r) => setTimeout(r, 400))
  const de = document.documentElement
  const overflowing = [...document.querySelectorAll('.card')]
    .filter((c) => c.scrollWidth > c.clientWidth + 1)
    .map((c) => (c.getAttribute('aria-label') || c.className) + ' (' + c.scrollWidth + ' > ' + c.clientWidth + ')')
  return { w: innerWidth, h: innerHeight, scrollH: de.scrollHeight, scrollW: de.scrollWidth, rem: parseFloat(getComputedStyle(de).fontSize), overflowing }
})()`

export default async function run({ app, BrowserWindow, windowOptions, loadApp }) {
  const out = resolve(process.env.SQUIRE_OUT ?? 'screenshots')
  mkdirSync(out, { recursive: true })
  const comps = join(app.getPath('userData'), 'comps')
  rmSync(comps, { recursive: true, force: true })
  cpSync(resolve('scripts/harness/fixtures/comps'), comps, { recursive: true })
  // Shipped comps from a temporary copy, so nothing can change data/comps/.
  const shipped = join(app.getPath('userData'), 'shipped-comps')
  rmSync(shipped, { recursive: true, force: true })
  cpSync(resolve('data/comps'), shipped, { recursive: true })
  process.env.SQUIRE_SHIPPED_COMPS = shipped

  const sizes = (process.env.SQUIRE_SIZES ?? DEFAULT_SIZES).split(',').map((s) => s.split('x').map(Number))
  const routes = (process.env.SQUIRE_ROUTES ?? DEFAULT_ROUTES).split(',')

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

  for (const [w, h] of sizes) {
    for (const route of routes) {
      win.setContentSize(w, h)
      await load(win, `/${route}`)
      const info = await win.webContents.executeJavaScript(settle)
      const name = `${route}-${w}x${h}`
      writeFileSync(join(out, `${name}.png`), (await win.webContents.capturePage()).toPNG())
      const notes = []
      if (info.scrollW > info.w) notes.push(`HORIZONTAL OVERFLOW ${info.scrollW} > ${info.w}`)
      if (info.overflowing.length) notes.push(`cards overflowing: ${info.overflowing.join('; ')}`)
      console.log(`${name}: rem ${info.rem.toFixed(1)}px, page ${info.scrollH}px tall${notes.length ? ' | ' + notes.join(' | ') : ''}`)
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
  win.destroy()
}
