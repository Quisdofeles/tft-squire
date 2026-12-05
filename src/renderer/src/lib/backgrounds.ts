// Splash backgrounds: which image sits behind each page, and how it's framed.
//
// - Tier list, Live game, Settings: a set-wide splash from assets/backgrounds/ (default Sky
//   arena). Settings > Appearance picks the image, zoom and focus point.
// - Team builder and Comp overview: the comp's carry champion (the first Item priority row).
//   Its full-size splash (assets/<set>/champions/splash-full/: the set's own art, ~1006 wide,
//   from the harvest) is preferred; then the set's 512 art (champions/splash/); then the set-wide splash.
//
// Framing (components/Background.tsx) never shows an uncovered edge: the image is always at
// least "cover" size, and placed by a focus point (x / y in % of the image), never translated
// past its edges. Set splashes: the focus point lines up with the same point of the window
// (like CSS object-position), and zoom scales up from cover. Champion splashes: the focus point
// is the face ("splashFocus", computed by the harvest; default x 50 / y 30); it is placed in the open space
// right of the page content, enlarging the art past cover only as much as that needs.

import type { Champion } from '../types'

/** Set-wide splashes in assets/backgrounds/. */
export const SET_SPLASHES = [
  { id: 'sky-arena', label: 'Sky arena', path: 'backgrounds/sky-arena.jpg' },
  { id: 'crystal-stage', label: 'Crystal stage', path: 'backgrounds/crystal-stage.jpg' },
  { id: 'smiling-stage', label: 'Smiling stage', path: 'backgrounds/smiling-stage.jpg' },
  { id: 'smiling-stage-alt', label: 'Smiling stage alt', path: 'backgrounds/smiling-stage-alt.jpg' },
  { id: 'crystal-city', label: 'Crystal city', path: 'backgrounds/crystal-city.jpg' },
  { id: 'set-key-art', label: 'Set key art', path: 'backgrounds/set-key-art.jpg' }
] as const

export const DEFAULT_SET_SPLASH_ID = 'sky-arena'

/** Where the face is in a champion splash when overrides.json doesn't say. */
export const DEFAULT_FACE = { x: 50, y: 30 }
/** The set's 512 art is a square crop centered on the champion; its face sits about here. */
export const SET_ART_FACE = { x: 50, y: 40 }

/** What a page asks for. */
export type PageSplash = { kind: 'set' } | { kind: 'champion'; champion: Champion }

/** A resolved background image. */
export interface Splash {
  kind: 'set' | 'champion'
  /** Image paths relative to assets/, best first; the next is used if one fails to load. */
  paths: string[]
  /** Set splashes: the point of the image lined up with the same point of the window (0–100). */
  focus: { x: number; y: number }
  /** Set splashes only: 1 = cover, up to 1.8. */
  zoom: number
  /** 0–0.6: black over the image, under the fade. */
  dim: number
  /** Shown mirrored; `focus` is given in the original image and mirrored here. */
  flip?: boolean
}

/** Image size + window geometry in, image box out (all px). */
export interface FrameInput {
  imgW: number
  imgH: number
  winW: number
  winH: number
  kind: 'set' | 'champion'
  focus: { x: number; y: number }
  zoom: number
  /** Champion splashes: x where the page content ends (the open space starts). */
  contentRight: number
  /** Champion splashes: the face's height in the window (share, e.g. 0.36). */
  faceY: number
  /** Champion splashes: most the art may grow past cover to place the face. */
  maxZoom: number
}

export interface FrameBox {
  left: number
  top: number
  width: number
  height: number
}

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v))

/**
 * Places the image. Always covers the window (left ≤ 0, right ≥ window, same vertically), so
 * there is never an uncovered strip.
 */
export function frameSplash(f: FrameInput): FrameBox {
  const cover = Math.max(f.winW / f.imgW, f.winH / f.imgH)
  const fx = clamp(f.focus.x, 0, 100) / 100
  const fy = clamp(f.focus.y, 0, 100) / 100
  if (f.kind === 'set') {
    const s = cover * Math.max(1, f.zoom)
    const width = f.imgW * s
    const height = f.imgH * s
    return { left: (f.winW - width) * fx, top: (f.winH - height) * fy, width, height }
  }
  // Champion: put the face in the middle of the open space, as close to it as the art allows.
  const openLeft = clamp(f.contentRight, 0, f.winW)
  const tx = openLeft + (f.winW - openLeft) / 2
  const ty = f.winH * f.faceY
  // Smallest scale (≥ cover) where the face can sit at tx without exposing an edge.
  let s = cover
  if (fx > 0) s = Math.max(s, tx / (fx * f.imgW))
  if (fx < 1) s = Math.max(s, (f.winW - tx) / ((1 - fx) * f.imgW))
  s = Math.min(s, cover * f.maxZoom)
  const width = f.imgW * s
  const height = f.imgH * s
  const left = clamp(tx - fx * width, f.winW - width, 0)
  const top = clamp(ty - fy * height, f.winH - height, 0)
  return { left, top, width, height }
}
