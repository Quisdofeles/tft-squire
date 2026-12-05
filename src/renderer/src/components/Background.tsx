// The app background: a full-window splash image behind everything, a dim layer, and a black
// fade from the left so the UI stays readable and the art shows on the right (styles:
// .backdrop in global.css). Framing rules are in lib/backgrounds.ts (frameSplash).
//
// Pages pick their splash with usePageBackground(); pages that don't call it get the set-wide
// splash from Settings > Appearance. If an image fails to load, the next path is tried, and
// finally the set-wide splash.

import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { useAppearance } from '../lib/appearance'
import { assetUrl } from '../lib/assets'
import { DEFAULT_FACE, frameSplash, type PageSplash, SET_ART_FACE, SET_SPLASHES, type Splash } from '../lib/backgrounds'
import type { Champion } from '../types'

const BackgroundContext = createContext<(s: PageSplash | null) => void>(() => {})

export function BackgroundProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<PageSplash | null>(null)
  const { appearance: a } = useAppearance()
  const setSplash = useMemo<Splash>(() => {
    const path = SET_SPLASHES.find((s) => s.id === a.setSplash)?.path ?? SET_SPLASHES[0].path
    return { kind: 'set', paths: [path], focus: { x: a.focusX, y: a.focusY }, zoom: a.zoom / 100, dim: a.dimSet / 100 }
  }, [a.setSplash, a.focusX, a.focusY, a.zoom, a.dimSet])
  const splash = useMemo<Splash>(() => {
    if (request?.kind !== 'champion') return setSplash
    const c = request.champion
    const full = a.championArt === 'full' && c.splashFullPath ? c.splashFullPath : null
    const paths = [full, c.splashPath].filter((p): p is string => !!p)
    if (!paths.length) return setSplash
    return {
      kind: 'champion',
      paths,
      // splashFocus describes the full splash; a champion without one has it for the set art.
      focus: full ? (c.splashFocus ?? DEFAULT_FACE) : c.splashFullPath ? SET_ART_FACE : (c.splashFocus ?? SET_ART_FACE),
      zoom: 1,
      dim: a.dimChampion / 100,
      flip: !!(full && c.splashFlip)
    }
  }, [request, setSplash, a.championArt, a.dimChampion])
  return (
    <BackgroundContext.Provider value={setRequest}>
      <Backdrop splash={splash} fallback={setSplash} />
      {children}
    </BackgroundContext.Provider>
  )
}

/**
 * Sets this page's background while it's shown: the champion's splash, or the set-wide splash
 * for null / undefined.
 */
export function usePageBackground(champion: Champion | null | undefined): void {
  const set = useContext(BackgroundContext)
  useEffect(() => {
    set(champion ? { kind: 'champion', champion } : null)
    return () => set(null)
  }, [champion, set])
}

/** Right edge of the page content, in px (where the open space starts). Follows resizes. */
function useContentRight(): number {
  const [right, setRight] = useState(0)
  useEffect(() => {
    let frame = 0
    const measure = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const page = document.querySelector('.app__page > .page')
        setRight(page ? page.getBoundingClientRect().right : window.innerWidth * 0.75)
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    const main = document.querySelector('.app__page')
    if (main) ro.observe(main)
    // Page changes (new .page element) and the sidebar collapsing (margin transition).
    const mo = new MutationObserver(measure)
    if (main) mo.observe(main, { childList: true })
    const app = document.querySelector('.app')
    if (app) mo.observe(app, { attributes: true, attributeFilter: ['data-sidebar'] })
    window.addEventListener('resize', measure)
    window.addEventListener('transitionend', measure)
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      mo.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('transitionend', measure)
    }
  }, [])
  return right
}

function useWindowSize(): { w: number; h: number } {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    const on = (): void => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return size
}

/** Reads a unitless number token from tokens.css (e.g. --splash-face-y). */
function tokenNumber(name: string, fallback: number): number {
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name))
  return Number.isFinite(v) ? v : fallback
}

function Backdrop({ splash, fallback }: { splash: Splash; fallback: Splash }) {
  // Paths that failed to load are skipped; with none left, the set-wide splash shows.
  const [failed, setFailed] = useState<Set<string>>(() => new Set())
  const path = splash.paths.find((p) => !failed.has(p))
  const shown = path ? splash : fallback
  const src = path ?? fallback.paths[0]
  // Mirroring only applies to the full splash (the first path), not a fallback.
  const flip = !!shown.flip && src === shown.paths[0]
  const [natural, setNatural] = useState<{ src: string; w: number; h: number } | null>(null)
  const win = useWindowSize()
  const contentRight = useContentRight()
  const [tokens, setTokens] = useState({ faceY: 0.36, maxZoom: 2.1 })
  useLayoutEffect(() => {
    setTokens({ faceY: tokenNumber('--splash-face-y', 0.36), maxZoom: tokenNumber('--splash-max-zoom', 2.1) })
  }, [])

  // Until the image's size is known it covers the window via object-fit.
  const box =
    natural && natural.src === src
      ? frameSplash({
          imgW: natural.w,
          imgH: natural.h,
          winW: win.w,
          winH: win.h,
          kind: shown.kind,
          // A champion whose full splash failed shows the set art, with the set art's face spot.
          // Mirrored art: the face is mirrored too.
          focus:
            shown.kind === 'champion' && path !== splash.paths[0]
              ? SET_ART_FACE
              : flip
                ? { x: 100 - shown.focus.x, y: shown.focus.y }
                : shown.focus,
          zoom: shown.zoom,
          contentRight,
          faceY: tokens.faceY,
          maxZoom: tokens.maxZoom
        })
      : null

  return (
    <div className="backdrop" aria-hidden data-kind={shown.kind}>
      <img
        key={src}
        className="backdrop__img"
        src={assetUrl(src)}
        alt=""
        draggable={false}
        data-framed={box ? true : undefined}
        data-flip={flip || undefined}
        style={box ? { left: box.left, top: box.top, width: box.width, height: box.height } : undefined}
        onLoad={(e) => setNatural({ src, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        onError={() => setFailed((f) => new Set(f).add(src))}
      />
      <div className="backdrop__dim" style={{ opacity: shown.dim }} />
      <div className="backdrop__fade" />
    </div>
  )
}
