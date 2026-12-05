// Settings > Appearance: how the splash backgrounds and glass panels look.
//
// Saved in localStorage (which lives in the app's user data folder) and applied live: the glass
// and fade values become CSS variables on <html> (overriding the defaults in tokens.css); the
// splash choice, zoom, focus and dim are read by components/Background.tsx.

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { DEFAULT_SET_SPLASH_ID, SET_SPLASHES } from './backgrounds'

export interface Appearance {
  /** Tier list / Live game splash (id from SET_SPLASHES). */
  setSplash: string
  /** Tier list splash zoom, 100–180 (%). */
  zoom: number
  /** Tier list splash focus, 0–100 (% of the image; 50 = centered). */
  focusX: number
  focusY: number
  /** Black fade from the left: strength 0–100 (%), reach 10–100 (% of the window), angle 0–360°. */
  fadeStrength: number
  fadeReach: number
  fadeAngle: number
  /** Darkens the splash under the fade, 0–60 (%). Set-wide splashes / champion splashes. */
  dimSet: number
  dimChampion: number
  /** Champion backgrounds: 'full' = the full-size League splash, 'set' = the set's 512 art. */
  championArt: 'full' | 'set'
  /** Glass panels: opacity 0–90 (%), blur 0–40 (px at 1920×1080). */
  glassOpacity: number
  glassBlur: number
}

export const APPEARANCE_DEFAULTS: Appearance = {
  setSplash: DEFAULT_SET_SPLASH_ID,
  zoom: 110,
  focusX: 50,
  focusY: 50,
  fadeStrength: 80,
  fadeReach: 90,
  fadeAngle: 90,
  dimSet: 0,
  dimChampion: 25,
  championArt: 'full',
  glassOpacity: 50,
  glassBlur: 12
}

/** Slider ranges, shared by the Settings page and the loader (out-of-range values are clamped). */
export const APPEARANCE_RANGES = {
  zoom: [100, 180],
  focusX: [0, 100],
  focusY: [0, 100],
  fadeStrength: [0, 100],
  fadeReach: [10, 100],
  fadeAngle: [0, 360],
  dimSet: [0, 60],
  dimChampion: [0, 60],
  glassOpacity: [0, 90],
  glassBlur: [0, 40]
} as const satisfies Partial<Record<keyof Appearance, readonly [number, number]>>

const KEY = 'squire.appearance'

function load(): Appearance {
  const out = { ...APPEARANCE_DEFAULTS }
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Appearance, unknown>>
    for (const [k, [min, max]] of Object.entries(APPEARANCE_RANGES) as [keyof typeof APPEARANCE_RANGES, readonly [number, number]][]) {
      const v = raw[k]
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(max, Math.max(min, v))
    }
    if (typeof raw.setSplash === 'string' && SET_SPLASHES.some((s) => s.id === raw.setSplash)) out.setSplash = raw.setSplash
    if (raw.championArt === 'full' || raw.championArt === 'set') out.championArt = raw.championArt
  } catch {
    // Unreadable settings: defaults.
  }
  return out
}

/** Writes the CSS-side values onto <html>, where they override the tokens.css defaults. */
function apply(a: Appearance): void {
  const s = document.documentElement.style
  s.setProperty('--glass-opacity', String(a.glassOpacity / 100))
  s.setProperty('--glass-blur', `${a.glassBlur / 16}rem`)
  s.setProperty('--splash-fade-strength', String(a.fadeStrength / 100))
  s.setProperty('--splash-fade-reach', String(a.fadeReach))
  s.setProperty('--splash-fade-angle', `${a.fadeAngle}deg`)
}

interface AppearanceContextValue {
  appearance: Appearance
  update: (patch: Partial<Appearance>) => void
  reset: () => void
}

const AppearanceContext = createContext<AppearanceContextValue>({
  appearance: APPEARANCE_DEFAULTS,
  update: () => {},
  reset: () => {}
})

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [appearance, setAppearance] = useState(load)
  useEffect(() => {
    apply(appearance)
    try {
      localStorage.setItem(KEY, JSON.stringify(appearance))
    } catch {
      // Storage unavailable: the change still applies for this session.
    }
  }, [appearance])
  const update = useCallback((patch: Partial<Appearance>) => setAppearance((a) => ({ ...a, ...patch })), [])
  const reset = useCallback(() => setAppearance({ ...APPEARANCE_DEFAULTS }), [])
  const value = useMemo(() => ({ appearance, update, reset }), [appearance, update, reset])
  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>
}

export const useAppearance = (): AppearanceContextValue => useContext(AppearanceContext)
