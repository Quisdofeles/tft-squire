// Live game state from the main process (src/main/live/), kept up to date by its pushes.

import { useEffect, useState } from 'react'
import type { LiveState } from '../types/live'

/**
 * The live state, kept up to date. `start` also starts the engine if it isn't running (the Live
 * game page); without it nothing is started (Settings, the sidebar's dot).
 */
export function useLiveState(start: boolean): LiveState | null {
  const [state, setState] = useState<LiveState | null>(null)
  useEffect(() => {
    let alive = true
    const off = window.squire.live.onState((s) => alive && setState(s))
    void (start ? window.squire.live.start() : window.squire.live.getState()).then((s) => alive && setState(s))
    return () => {
      alive = false
      off()
    }
  }, [start])
  return state
}

/** A clock that ticks every `ms` (for "Live for 00:00" and "updated 3 s ago"). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

/** "04:07" from a duration in ms. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** "now", "4 s ago", "2 min ago". */
export function secondsAgo(at: number | null, now: number): string {
  if (at === null) return 'never'
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 2) return 'now'
  if (s < 60) return `${s} s ago`
  return `${Math.floor(s / 60)} min ago`
}
