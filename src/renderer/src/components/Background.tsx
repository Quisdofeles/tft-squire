// The app background: a slow "anodized" color sweep behind everything (styles in global.css).
//
// Two blurred diagonal color bands move slowly sideways; fine brushed-metal lines and a vignette
// sit on top. Fixed to the window, so it never scrolls away.
//
// Performance: each band's colors live on an extra-wide inner strip that only moves with
// `transform` (handled by the GPU compositor, no repainting). The animation pauses while the
// window is hidden or minimized, and is off entirely under prefers-reduced-motion (CSS).
// The band tilt is eased on very wide windows so the bands cross the screen at the same visual
// slope at every aspect ratio.

import { useEffect, useRef } from 'react'

/** Window aspect ratio the base tilt (−12° / +9°) is designed for. */
const BASE_ASPECT = 16 / 9

export default function Background() {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const visibility = (): void => {
      el.dataset.paused = document.hidden ? 'true' : 'false'
    }
    const resize = (): void => {
      // Same slope relative to the window: tan(angle) scales with height / width.
      const scale = BASE_ASPECT / (window.innerWidth / window.innerHeight)
      const tilt = (deg: number): string => `${(Math.atan(Math.tan((deg * Math.PI) / 180) * scale) * 180) / Math.PI}deg`
      el.style.setProperty('--tilt-1', tilt(-12))
      el.style.setProperty('--tilt-2', tilt(9))
    }
    visibility()
    resize()
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('resize', resize)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return (
    <div ref={ref} className="sweep" aria-hidden>
      <div className="sweep__band sweep__band--1">
        <div className="sweep__flow" />
      </div>
      <div className="sweep__band sweep__band--2">
        <div className="sweep__flow" />
      </div>
      <div className="sweep__lines" />
      <div className="sweep__vignette" />
    </div>
  )
}
