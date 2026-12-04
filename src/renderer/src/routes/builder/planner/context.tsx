// Shared planner context: set data, lookups and the bits of UI state several panels need.

import { createContext, useContext } from 'react'
import type { SetData } from '../../../types'
import type { PlannerAction } from './state'
import type { Lookups } from './traits'

export type PoolTab = 'champions' | 'items'

export interface Filters {
  search: string
  /** Costs to show; empty = all. */
  costs: number[]
  /** Show champions with ANY of these traits; empty = all. */
  traitIds: string[]
  /** The unlockables switch: true = only unlockable champions. */
  unlockOnly: boolean
}

export const emptyFilters = (): Filters => ({ search: '', costs: [], traitIds: [], unlockOnly: false })
export const activeFilterCount = (f: Filters): number =>
  (f.search ? 1 : 0) + f.costs.length + f.traitIds.length + (f.unlockOnly ? 1 : 0)

/** Short message shown on a unit when an edit isn't allowed (e.g. an emblem it can't hold). */
export interface Rejection {
  uid: string
  message: string
  /** Changes every time, so the same message shows again (and restarts its timer). */
  stamp: number
}

export interface PlannerContextValue {
  set: SetData
  lk: Lookups
  dispatch: (action: PlannerAction) => void
  /** Trait hovered in the trait column: matching units are highlighted. */
  highlightTrait: string | null
  setHighlightTrait: (id: string | null) => void
  /** Unit selected to receive items (click an empty item slot on a unit, then click items). */
  selectedUid: string | null
  selectUnitForItems: (uid: string | null) => void
  tab: PoolTab
  filters: Filters
  setFilters: (f: Filters) => void
  toggleTraitFilter: (traitId: string) => void
  /** Champion ids currently on the board (their pool cards are shown greyed out, like the game). */
  onBoard: Set<string>
  /** Try to put an item on a unit; refused with a reason shown on the unit when a rule says no. */
  addItem: (uid: string, itemId: string) => void
  rejection: Rejection | null
}

export const PlannerContext = createContext<PlannerContextValue | null>(null)

export function usePlanner(): PlannerContextValue {
  const ctx = useContext(PlannerContext)
  if (!ctx) throw new Error('usePlanner must be used inside the planner')
  return ctx
}
