// Splash backgrounds: which image sits behind each page, and how it's framed.
//
// - Tier list and Live game: a set-wide splash from assets/backgrounds/ (default Sky arena).
// - Team builder and Comp overview: the comp's carry champion splash
//   (assets/<set>/champions/splash/), panned right so the champion lands in the open space.
//   The carry is the first champion in the comp's Item priority. No carry, or no splash for it,
//   falls back to the set-wide splash.
//
// Framing: zoom 1–1.8 (100–180%), and X / Y pan 0–100 (50 = centered). The black fade from the
// left (strength / reach / angle) is in tokens.css.

/** Set-wide splashes in assets/backgrounds/. */
export const SET_SPLASHES = [
  { id: 'crystal-stage', label: 'Crystal stage', path: 'backgrounds/crystal-stage.jpg' },
  { id: 'smiling-stage', label: 'Smiling stage', path: 'backgrounds/smiling-stage.jpg' },
  { id: 'smiling-stage-alt', label: 'Smiling stage alt', path: 'backgrounds/smiling-stage-alt.jpg' },
  { id: 'crystal-city', label: 'Crystal city', path: 'backgrounds/crystal-city.jpg' },
  { id: 'set-key-art', label: 'Set key art', path: 'backgrounds/set-key-art.jpg' },
  { id: 'sky-arena', label: 'Sky arena', path: 'backgrounds/sky-arena.jpg' }
] as const

export const DEFAULT_SET_SPLASH = 'backgrounds/sky-arena.jpg'

export interface SplashFrame {
  /** 1 = 100%, up to 1.8. */
  zoom: number
  /** Pan, 0–100; 50 = centered. Lower X moves the image right. */
  x: number
  y: number
}

/** Tier list defaults (mockup 1-tier-list.png). */
export const SET_FRAME: SplashFrame = { zoom: 1.1, x: 50, y: 50 }
/** Carry splash defaults: panned right so the champion sits in the open space. */
export const CARRY_FRAME: SplashFrame = { zoom: 1, x: 17, y: 50 }

export interface Splash {
  /** Image path relative to assets/. */
  path: string
  frame: SplashFrame
}

export const SET_BACKGROUND: Splash = { path: DEFAULT_SET_SPLASH, frame: SET_FRAME }
