// The current set's game data, loaded once for the whole app and shared by every page through
// useSetData(). Starts with the newest harvested set; the Tier list's Set dropdown can switch to
// another harvested set (useSetChoice), which every page then uses.

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Augment, SetData, SetManifest } from '../types'
import { type Lookups, makeLookups } from './game/traits'
import { useMode } from './mode'

export interface SetContextValue {
  set: SetData
  lk: Lookups
  augments: Map<string, Augment>
}

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; value: SetContextValue }

interface Choice {
  /** Every harvested set, newest first. */
  sets: SetManifest[]
  setId: string | null
  choose: (setId: string) => void
}

const SetContext = createContext<State>({ status: 'loading' })
const ChoiceContext = createContext<Choice>({ sets: [], setId: null, choose: () => {} })
/** Dev mode: change the loaded set data after a meta edit was saved (Best in slot, item champions, augment categories). */
const PatchContext = createContext<(fn: (set: SetData) => SetData) => void>(() => {})

export function SetDataProvider({ children }: { children: ReactNode }) {
  const [sets, setSets] = useState<SetManifest[]>([])
  const [setId, setSetId] = useState<string | null>(null)
  const [set, setSet] = useState<SetData | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Its meta parts (Best in slot, item champions, augment categories) come from the dev's draft
  // in dev mode: load again when the mode changes.
  const mode = useMode()

  useEffect(() => {
    window.squire.sets
      .list()
      .then((list) => {
        if (list.length === 0) throw new Error('No harvested sets in data/sets/. Run `npm run harvest`.')
        setSets(list)
        setSetId(list[0].setId)
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [])

  useEffect(() => {
    if (!setId) return
    let live = true
    window.squire.sets
      .get(setId)
      .then((data) => live && setSet(data))
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : String(err)))
    return () => {
      live = false
    }
  }, [setId, mode])

  const state = useMemo<State>(() => {
    if (error) return { status: 'error', message: error }
    if (!set) return { status: 'loading' }
    return { status: 'ready', value: { set, lk: makeLookups(set), augments: new Map(set.augments.map((a) => [a.id, a])) } }
  }, [set, error])

  const choose = useCallback((id: string) => setSetId(id), [])
  const patch = useCallback((fn: (s: SetData) => SetData) => setSet((s) => (s ? fn(s) : s)), [])
  const choice = useMemo<Choice>(() => ({ sets, setId, choose }), [sets, setId, choose])

  return (
    <ChoiceContext.Provider value={choice}>
      <PatchContext.Provider value={patch}>
        <SetContext.Provider value={state}>{children}</SetContext.Provider>
      </PatchContext.Provider>
    </ChoiceContext.Provider>
  )
}

/** Loading / error / ready state, for pages that show their own placeholder. */
export const useSetState = (): State => useContext(SetContext)

/** Harvested sets and the one in use, with a way to switch. */
export const useSetChoice = (): Choice => useContext(ChoiceContext)

/** Dev mode: update the loaded set data after saving a meta edit (keeps the page in step). */
export const usePatchSet = (): ((fn: (set: SetData) => SetData) => void) => useContext(PatchContext)

/** The loaded set. Only call below a <SetGate> (or after checking useSetState). */
export function useSetData(): SetContextValue {
  const s = useContext(SetContext)
  if (s.status !== 'ready') throw new Error('useSetData called before the set data loaded')
  return s.value
}
