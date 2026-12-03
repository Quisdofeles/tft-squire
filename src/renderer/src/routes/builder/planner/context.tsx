// Shared planner context: set data, lookups and the bits of UI state several panels need.

import { createContext, useContext } from 'react'
import type { SetData } from '../../../types'
import type { PlannerAction } from './state'
import type { Lookups } from './traits'

export type PoolTab = 'champions' | 'items'
export type UnlockMode = 'all' | 'hide' | 'only'

export interface Filters {
  search: string
  costs: number[]
  traitId: string | null
  unlock: UnlockMode
}

export const emptyFilters = (): Filters => ({ search: '', costs: [], traitId: null, unlock: 'all' })
export const filtersActive = (f: Filters): boolean => !!f.search || f.costs.length > 0 || !!f.traitId || f.unlock !== 'all'

export interface PlannerContextValue {
  set: SetData
  lk: Lookups
  dispatch: (action: PlannerAction) => void
  /** Trait hovered in the trait column: matching units are highlighted. */
  highlightTrait: string | null
  setHighlightTrait: (id: string | null) => void
  /** Unit selected to receive items (Items tab, click a unit then an item). */
  selectedUid: string | null
  setSelectedUid: (uid: string | null) => void
  tab: PoolTab
  filters: Filters
  setFilters: (f: Filters) => void
}

export const PlannerContext = createContext<PlannerContextValue | null>(null)

export function usePlanner(): PlannerContextValue {
  const ctx = useContext(PlannerContext)
  if (!ctx) throw new Error('usePlanner must be used inside the planner')
  return ctx
}
