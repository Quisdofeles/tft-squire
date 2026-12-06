// Dev mode vs user mode, for the page. The main process decides (src/main/dev-access.ts) and
// refuses every meta edit unless dev mode is unlocked; this only decides what the page shows.
//
// Every launch starts in user mode. Ctrl+Shift+D unlocks dev mode with the dev password
// (components/DevAccess.tsx); Lock (Dev mode page) or closing the app ends it. When the mode
// changes, App remounts the current page (keyed by the mode), so code can read isDev() while
// rendering and always get the current mode.

import { useSyncExternalStore } from 'react'
import type { AppMode } from '../types'

let mode: AppMode = 'user'
const listeners = new Set<() => void>()

/** Asks the main process once, before the app renders (main.tsx). */
export async function loadMode(): Promise<void> {
  try {
    mode = await window.squire.app.getMode()
  } catch {
    mode = 'user'
  }
}

/** After unlocking / locking (the main process has already changed). */
export function setMode(next: AppMode): void {
  if (next === mode) return
  mode = next
  for (const l of listeners) l()
}

export const isDev = (): boolean => mode === 'dev'

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** The current mode, re-rendering when it changes. */
export const useMode = (): AppMode => useSyncExternalStore(subscribe, () => mode)
