// Shared Team builder context: set data, lookups and the bits of UI state several cards need.

import { createContext, useContext } from 'react'
import type { Lookups } from '../../../lib/game/traits'
import type { Augment, SetData } from '../../../types'
import type { PlannerAction, PlannerDoc } from './state'

export type PoolTab = 'champions' | 'items'

export interface Filters {
  search: string
  /** Costs to show; empty = all. */
  costs: number[]
  /** Highlight champions with ANY of these traits; the rest dim. Empty = none. */
  traitIds: string[]
  /** The Unlockables switch: true = only unlockable champions. */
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
  augments: Map<string, Augment>
  doc: PlannerDoc
  dispatch: (action: PlannerAction) => void
  /** Trait hovered in the trait list: matching units are highlighted. */
  highlightTrait: string | null
  setHighlightTrait: (id: string | null) => void
  /** Unit selected to receive items (click an empty item slot on a unit, then click items). */
  selectedUid: string | null
  selectUnitForItems: (uid: string | null) => void
  tab: PoolTab
  filters: Filters
  setFilters: (f: Filters) => void
  toggleTraitFilter: (traitId: string) => void
  /** Champion ids currently on the board. */
  onBoard: Set<string>
  /** Try to put an item on a unit; refused with a reason shown on the unit when a rule says no. */
  addItem: (uid: string, itemId: string) => void
  /** Add an item to an Item priority row (max 4). */
  addRowItem: (row: number, itemId: string) => void
  rejection: Rejection | null
  toast: (message: string) => void
}

export const PlannerContext = createContext<PlannerContextValue | null>(null)

export function usePlanner(): PlannerContextValue {
  const ctx = useContext(PlannerContext)
  if (!ctx) throw new Error('usePlanner must be used inside the Team builder')
  return ctx
}
