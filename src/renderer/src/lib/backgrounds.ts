// Splash backgrounds: which image sits behind each page, and how it's framed.
//
// - Tier list, Live game, Help, Settings: the set-wide splash (Concert stage, THEME_SPLASH below).
// - Team builder and Comp overview: the comp's carry champion (the crowned unit, else the first
//   unit with items, else the first unit; carryUnit() in lib/comp-format.ts).
//   Its full-size splash (assets/<set>/champions/splash-full/: the set's own art, ~1006 wide,
//   from the harvest); if it's missing or fails to load, the set-wide splash.
//
// Framing (components/Background.tsx) never shows an uncovered edge: the image is always at
// least "cover" size, and placed by a focus point (x / y in % of the image), never translated
// past its edges. Set splashes: the focus point lines up with the same point of the window
// (like CSS object-position), and zoom scales up from cover. Champion splashes: the focus point
// is the face ("splashFocus", set by hand; default x 50 / y 30); it is placed in the middle of the
// open space right of the page content (but never cut by the window's right edge), enlarging the
// art past cover only as much as that needs (at most --splash-max-zoom).

import type { Champion } from '../types'

/**
 * The fixed background theme (Settings > Appearance was removed in Layout round 2; these are the
 * values it was set to). The fade and glass values are in tokens.css.
 */
export const THEME_SPLASH = {
  /**
   * Set-wide splash (Tier list, Live game, Help, Settings): Concert stage (3439×1439, the file is
   * already mirrored left to right), left edge aligned (focus 0 / 50) and zoomed 135%, so the
   * stage (about the middle of the art) lands in the open space right of the page. No dim.
   */
  set: { path: 'backgrounds/concert-stage.jpg', zoom: 1.3, focus: { x: 0, y: 50 }, dim: 0 },
  /** Champion splashes (Team builder, Comp overview): the full-size art, dimmed 20%. */
  championDim: 0.2
} as const

/** Settings > Appearance's old saved values (localStorage). Ignored and cleared on launch. */
export const OLD_APPEARANCE_KEY = 'squire.appearance'

/** Where the face is in a champion splash when overrides.json doesn't say. */
export const DEFAULT_FACE = { x: 50, y: 30 }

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
  /** Champion splashes: the face's height in the window (share, e.g. 0.39). */
  faceY: number
  /** Champion splashes: most the art may grow past cover to place the face. */
  maxZoom: number
  /** Champion splashes: about half a face's width, as a share of the art's width. The face
   *  never goes closer than this to the window's right edge (so it's never cut off there). */
  faceHalf: number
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
  // Champion: put the face in the middle of the open space, as close to it as the art allows,
  // but never so far right that the window's edge cuts it (a narrow open space: the face's left
  // side then sits a little behind the page instead).
  const openLeft = clamp(f.contentRight, 0, f.winW)
  const ty = f.winH * f.faceY
  // Smallest scale (≥ cover, ≤ the zoom limit) where the face can sit at x without exposing an edge.
  const scaleFor = (x: number): number => {
    let s = cover
    if (fx > 0) s = Math.max(s, x / (fx * f.imgW))
    if (fx < 1) s = Math.max(s, (f.winW - x) / ((1 - fx) * f.imgW))
    return Math.min(s, cover * f.maxZoom)
  }
  let tx = openLeft + (f.winW - openLeft) / 2
  tx = Math.min(tx, f.winW - f.faceHalf * f.imgW * scaleFor(tx))
  const s = scaleFor(tx)
  const width = f.imgW * s
  const height = f.imgH * s
  const left = clamp(tx - fx * width, f.winW - width, 0)
  const top = clamp(ty - fy * height, f.winH - height, 0)
  return { left, top, width, height }
}
