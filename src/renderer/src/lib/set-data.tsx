// The current set's game data, loaded once for the whole app (newest harvested set) and shared
// by every page through useSetData().

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react'
import type { Augment, SetData } from '../types'
import { type Lookups, makeLookups } from './game/traits'

export interface SetContextValue {
  set: SetData
  lk: Lookups
  augments: Map<string, Augment>
}

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; value: SetContextValue }

const SetContext = createContext<State>({ status: 'loading' })

export function SetDataProvider({ children }: { children: ReactNode }) {
  const [set, setSet] = useState<SetData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.squire.sets
      .list()
      .then((sets) => {
        if (sets.length === 0) throw new Error('No harvested sets in data/sets/. Run `npm run harvest`.')
        return window.squire.sets.get(sets[0].setId)
      })
      .then(setSet)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [])

  const state = useMemo<State>(() => {
    if (error) return { status: 'error', message: error }
    if (!set) return { status: 'loading' }
    return { status: 'ready', value: { set, lk: makeLookups(set), augments: new Map(set.augments.map((a) => [a.id, a])) } }
  }, [set, error])

  return <SetContext.Provider value={state}>{children}</SetContext.Provider>
}

/** Loading / error / ready state, for pages that show their own placeholder. */
export const useSetState = (): State => useContext(SetContext)

/** The loaded set. Only call below a <SetGate> (or after checking useSetState). */
export function useSetData(): SetContextValue {
  const s = useContext(SetContext)
  if (s.status !== 'ready') throw new Error('useSetData called before the set data loaded')
  return s.value
}
