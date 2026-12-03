// Converting between the planner's board and the saved Comp format, with validation.

import type { BoardUnit, CarryItems, Comp } from '../../../types'
import type { Lookups } from './traits'
import {
  firstFreeHex,
  firstFreeSlot,
  HEX_COLS,
  HEX_ROWS,
  MAX_ITEMS,
  MAX_UNITS,
  newUid,
  type PlannerDoc,
  type PlannerUnit,
  SLOT_COUNT,
  type Star
} from './state'

/** A readable, file-name-safe id: "jazz-zeri-high-cap-k3f9". */
export function newCompId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return `${slug || 'comp'}-${Math.random().toString(36).slice(2, 6)}`
}

export function docToComp(doc: PlannerDoc, setId: string, base: Comp | null, id: string): Comp {
  const finalBoard: BoardUnit[] = doc.units.map((u) => ({
    championId: u.championId,
    carry: u.carry,
    core: u.core,
    star: u.star,
    itemIds: u.itemIds,
    slot: u.slot,
    hex: u.hex
  }))
  // Carries' items double as the comp's priority items.
  const priorityItems: CarryItems[] = doc.units
    .filter((u) => u.carry && u.itemIds.length)
    .map((u) => ({ championId: u.championId, itemIds: u.itemIds }))
  return {
    // Fields this page doesn't edit are kept from the loaded comp (or defaulted for new ones).
    tier: 'X',
    recommendedAugments: [],
    conditions: [],
    stats: null,
    personalResults: [],
    notes: '',
    ...base,
    id,
    name: doc.name.trim() || 'Untitled comp',
    setId,
    level: doc.level,
    finalBoard,
    priorityItems
  }
}

export interface LoadResult {
  doc: PlannerDoc
  /** Human-readable problems found while loading (missing ids, wrong set...). */
  warnings: string[]
}

const validStar = (s: unknown): Star => (s === 2 || s === 3 ? s : 1)
const inHex = (h: { row: number; col: number } | undefined): boolean =>
  !!h && Number.isInteger(h.row) && Number.isInteger(h.col) && h.row >= 0 && h.row < HEX_ROWS && h.col >= 0 && h.col < HEX_COLS

/**
 * Build a board from saved units, keeping everything that still exists in the set data and
 * listing what doesn't. Missing or clashing positions are reassigned.
 */
export function unitsToDoc(
  units: BoardUnit[],
  meta: { name: string; level?: number; setId: string },
  currentSetId: string,
  lk: Lookups
): LoadResult {
  const warnings: string[] = []
  if (meta.setId !== currentSetId) warnings.push(`This comp is for ${meta.setId}; it's shown with ${currentSetId} data.`)
  const placed: PlannerUnit[] = []
  const missingChamps: string[] = []
  const missingItems: string[] = []
  for (const bu of units) {
    if (!lk.champions.has(bu.championId)) {
      missingChamps.push(bu.championId)
      continue
    }
    if (placed.length >= MAX_UNITS) {
      warnings.push(`More than ${MAX_UNITS} units; extra units were dropped.`)
      break
    }
    const itemIds = (bu.itemIds ?? []).filter((id) => {
      if (lk.items.has(id)) return true
      missingItems.push(id)
      return false
    })
    const slotOk =
      Number.isInteger(bu.slot) && bu.slot! >= 0 && bu.slot! < SLOT_COUNT && !placed.some((p) => p.slot === bu.slot)
    const hexOk = inHex(bu.hex) && !placed.some((p) => p.hex.row === bu.hex!.row && p.hex.col === bu.hex!.col)
    placed.push({
      uid: newUid(),
      championId: bu.championId,
      star: validStar(bu.star),
      itemIds: itemIds.slice(0, MAX_ITEMS),
      slot: slotOk ? bu.slot! : firstFreeSlot(placed),
      hex: hexOk ? bu.hex! : firstFreeHex(placed)!,
      carry: !!bu.carry,
      core: !!bu.core
    })
  }
  if (missingChamps.length) warnings.push(`Champions no longer in the set data were skipped: ${missingChamps.join(', ')}.`)
  if (missingItems.length) warnings.push(`Items no longer in the set data were removed: ${missingItems.join(', ')}.`)
  const level = Number.isInteger(meta.level) ? Math.max(1, Math.min(10, meta.level!)) : 8
  return { doc: { name: meta.name, level, units: placed }, warnings }
}

export const compToDoc = (comp: Comp, currentSetId: string, lk: Lookups): LoadResult =>
  unitsToDoc(comp.finalBoard ?? [], { name: comp.name, level: comp.level, setId: comp.setId }, currentSetId, lk)
