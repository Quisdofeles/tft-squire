// The app background: a full-window splash image behind everything, with a black fade from the
// left so the UI stays readable and the art shows on the right (styles: .backdrop in global.css).
//
// Pages pick their splash with usePageBackground() (see lib/backgrounds.ts); pages that don't
// call it get the set-wide splash. If an image fails to load (e.g. a carry without a splash
// file), the set-wide splash shows instead.

import { createContext, type CSSProperties, type ReactNode, useContext, useEffect, useState } from 'react'
import { assetUrl } from '../lib/assets'
import { SET_BACKGROUND, type Splash } from '../lib/backgrounds'

const BackgroundContext = createContext<(s: Splash | null) => void>(() => {})

export function BackgroundProvider({ children }: { children: ReactNode }) {
  const [splash, setSplash] = useState<Splash | null>(null)
  return (
    <BackgroundContext.Provider value={setSplash}>
      <Backdrop splash={splash ?? SET_BACKGROUND} />
      {children}
    </BackgroundContext.Provider>
  )
}

/**
 * Sets this page's background while it's shown. `null` = the set-wide splash. Pass a stable
 * value (or the same path / frame numbers) to avoid re-rendering the background.
 */
export function usePageBackground(splash: Splash | null): void {
  const set = useContext(BackgroundContext)
  const key = splash ? `${splash.path}|${splash.frame.zoom}|${splash.frame.x}|${splash.frame.y}` : ''
  useEffect(() => {
    set(splash)
    return () => set(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, set])
}

function Backdrop({ splash }: { splash: Splash }) {
  // Paths that failed to load; they fall back to the set-wide splash.
  const [failed, setFailed] = useState<Set<string>>(() => new Set())
  const shown = failed.has(splash.path) ? SET_BACKGROUND : splash
  const style = {
    '--splash-zoom': shown.frame.zoom,
    '--splash-x': shown.frame.x,
    '--splash-y': shown.frame.y
  } as CSSProperties
  return (
    <div className="backdrop" aria-hidden style={style}>
      <img
        key={shown.path}
        className="backdrop__img"
        src={assetUrl(shown.path)}
        alt=""
        draggable={false}
        onError={() => setFailed((f) => new Set(f).add(shown.path))}
      />
      <div className="backdrop__fade" />
    </div>
  )
}
