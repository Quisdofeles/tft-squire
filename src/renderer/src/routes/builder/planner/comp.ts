// Converting between the Team builder's state and the saved Comp format, with validation
// against the set data.

import { emptyStages, MAX_ALT_ITEMS, MAX_PRIORITY_ITEMS } from '../../../lib/comp-format'
import { MAX_ITEMS } from '../../../lib/game/items'
import type { Lookups } from '../../../lib/game/traits'
import { COMP_FORMAT, type Augment, type BoardUnit, type Comp, type CompCondition, type StageNote } from '../../../types'
import {
  emptyDoc,
  firstFreeHex,
  firstFreeSlot,
  HEX_COLS,
  HEX_ROWS,
  MAX_UNITS,
  newUid,
  type PlannerDoc,
  type PlannerUnit,
  SLOT_COUNT,
  type Star
} from './state'

/** Typed text outside the undo history. Stat fields are kept as typed until saved. */
export interface Details {
  notes: string
  notesEditedAt: string | null
  avgPlace: string
  top4: string
  win: string
  /** Stage 2, 3, 4 notes (Overview details). */
  stages: StageNote[]
}

export const emptyDetails = (): Details => ({ notes: '', notesEditedAt: null, avgPlace: '', top4: '', win: '', stages: emptyStages() })

/** A readable, file-name-safe id: "jazz-zeri-high-cap-k3f9". */
export function newCompId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return `${slug || 'comp'}-${Math.random().toString(36).slice(2, 6)}`
}

// ---------- stat fields ----------

export interface StatField {
  key: 'avgPlace' | 'top4' | 'win'
  label: string
  min: number
  max: number
  digits: number
}

export const STAT_FIELDS: StatField[] = [
  { key: 'avgPlace', label: 'Avg place', min: 1, max: 8, digits: 2 },
  { key: 'top4', label: 'Top 4', min: 0, max: 100, digits: 1 },
  { key: 'win', label: 'Win', min: 0, max: 100, digits: 1 }
]

/** Parse a typed stat: '' = not set (null), a number in range, or undefined = invalid. */
export function parseStat(text: string, f: StatField): number | null | undefined {
  const t = text.trim().replace(/%$/, '').replace(',', '.')
  if (!t) return null
  if (!/^\d+(\.\d+)?$/.test(t)) return undefined
  const n = Number(t)
  return n >= f.min && n <= f.max ? Number(n.toFixed(f.digits)) : undefined
}

export const formatStat = (n: number | null, f: StatField): string =>
  n === null ? '' : f.key === 'avgPlace' ? n.toFixed(2) : String(n)

/** First invalid stat field's message, or null. */
export function statsError(d: Details): string | null {
  for (const f of STAT_FIELDS) {
    if (parseStat(d[f.key], f) === undefined)
      return `${f.label} must be a number from ${f.min}${f.key === 'avgPlace' ? '.00' : ''} to ${f.max}${f.key === 'avgPlace' ? '.00' : ''}.`
  }
  return null
}

// ---------- doc <-> comp ----------

export function docToComp(
  doc: PlannerDoc,
  details: Details,
  meta: { setId: string; patch: string },
  base: Comp | null,
  id: string
): Comp {
  const board: BoardUnit[] = doc.units.map((u) => ({
    championId: u.championId,
    carry: u.carry,
    core: u.core,
    star: u.star,
    itemIds: u.itemIds,
    slot: u.slot,
    hex: u.hex
  }))
  const stat = (key: 'avgPlace' | 'top4' | 'win'): number | null =>
    parseStat(details[key], STAT_FIELDS.find((f) => f.key === key)!) ?? null
  return {
    format: COMP_FORMAT,
    id,
    name: doc.name.trim() || 'Untitled comp',
    setId: meta.setId,
    patch: meta.patch,
    tier: doc.tier,
    // Tier list position: kept while the tier stays; a new tier starts unplaced (end of the row).
    order: base && base.tier === doc.tier ? base.order : null,
    playstyle: doc.playstyle,
    board,
    itemPriority: doc.itemPriority,
    augments: doc.augments,
    conditions: doc.conditions,
    notes: details.notes,
    notesEditedAt: details.notesEditedAt,
    stats: { avgPlace: stat('avgPlace'), top4: stat('top4'), win: stat('win'), playRate: doc.playRate },
    trend: doc.trend,
    // Only X comps have a "plays at when it hits" tier.
    hitTier: doc.tier === 'X' ? doc.hitTier : null,
    level9: doc.level9,
    earlyUnits: doc.earlyUnits,
    flexUnits: doc.flexUnits,
    altBuilds: doc.altBuilds,
    augmentPath: doc.augmentPath,
    stages: details.stages.map((st) => ({ levels: st.levels.trim(), text: st.text })),
    // Not edited here yet; kept from the loaded comp.
    personalResults: base?.personalResults ?? [],
    updatedAt: new Date().toISOString()
  }
}

export interface LoadResult {
  doc: PlannerDoc
  details: Details
  /** Human-readable problems found while loading (missing ids, wrong set...). */
  warnings: string[]
}

const validStar = (s: unknown): Star => (s === 2 || s === 3 ? s : 1)
const inHex = (h: { row: number; col: number } | undefined): boolean =>
  !!h && Number.isInteger(h.row) && Number.isInteger(h.col) && h.row >= 0 && h.row < HEX_ROWS && h.col >= 0 && h.col < HEX_COLS

/**
 * Board units -> placed planner units, keeping everything that still exists in the set data and
 * listing what doesn't. Missing or clashing positions are reassigned.
 */
export function unitsFromBoard(board: BoardUnit[], lk: Lookups, warnings: string[]): PlannerUnit[] {
  const placed: PlannerUnit[] = []
  const missingChamps: string[] = []
  const missingItems: string[] = []
  for (const bu of board) {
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
    const slotOk = Number.isInteger(bu.slot) && bu.slot >= 0 && bu.slot < SLOT_COUNT && !placed.some((p) => p.slot === bu.slot)
    const hexOk = inHex(bu.hex) && !placed.some((p) => p.hex.row === bu.hex.row && p.hex.col === bu.hex.col)
    placed.push({
      uid: newUid(),
      championId: bu.championId,
      star: validStar(bu.star),
      itemIds: itemIds.slice(0, MAX_ITEMS),
      slot: slotOk ? bu.slot : firstFreeSlot(placed),
      hex: hexOk ? bu.hex : firstFreeHex(placed)!,
      carry: !!bu.carry,
      core: !!bu.core
    })
  }
  if (missingChamps.length) warnings.push(`Champions no longer in the set data were skipped: ${missingChamps.join(', ')}.`)
  if (missingItems.length) warnings.push(`Items no longer in the set data were removed: ${[...new Set(missingItems)].join(', ')}.`)
  return placed
}

export function compToDoc(comp: Comp, currentSetId: string, lk: Lookups, augments: Map<string, Augment>): LoadResult {
  const warnings: string[] = []
  if (comp.setId && comp.setId !== currentSetId) warnings.push(`This comp is for ${comp.setId}; it's shown with ${currentSetId} data.`)
  const units = unitsFromBoard(comp.board, lk, warnings)

  const dropped: string[] = []
  const itemPriority = comp.itemPriority
    .filter((r) => {
      if (lk.champions.has(r.championId)) return true
      dropped.push(r.championId)
      return false
    })
    .map((r) => ({ championId: r.championId, itemIds: r.itemIds.filter((id) => lk.items.has(id)).slice(0, MAX_PRIORITY_ITEMS) }))
  const augmentIds = comp.augments.filter((id) => {
    if (augments.has(id)) return true
    dropped.push(id)
    return false
  })
  const conditions = comp.conditions.filter((c: CompCondition) => {
    const ok = c.type === 'opener' ? lk.traits.has(c.id) : c.type === 'augment' ? augments.has(c.id) : lk.items.has(c.id)
    if (!ok) dropped.push(c.id)
    return ok
  })
  const champs = (ids: string[]): string[] =>
    ids.filter((id) => {
      if (lk.champions.has(id)) return true
      dropped.push(id)
      return false
    })
  const altBuilds = comp.altBuilds
    .filter((r) => {
      if (lk.champions.has(r.championId)) return true
      dropped.push(r.championId)
      return false
    })
    .map((r) => ({ championId: r.championId, itemIds: r.itemIds.filter((id) => lk.items.has(id)).slice(0, MAX_ALT_ITEMS) }))
  const level9 = champs(comp.level9)
  const earlyUnits = champs(comp.earlyUnits)
  const flexUnits = champs(comp.flexUnits)
  if (dropped.length) warnings.push(`Entries no longer in the set data were removed: ${dropped.join(', ')}.`)

  const f = (n: number | null, key: 'avgPlace' | 'top4' | 'win'): string =>
    formatStat(n, { key, label: '', min: 0, max: 0, digits: 0 })
  return {
    doc: {
      ...emptyDoc(),
      name: comp.name,
      tier: comp.tier,
      playstyle: comp.playstyle,
      playRate: comp.stats.playRate,
      units,
      itemPriority,
      augments: augmentIds,
      conditions,
      trend: comp.trend,
      hitTier: comp.hitTier,
      level9,
      earlyUnits,
      flexUnits,
      altBuilds,
      augmentPath: comp.augmentPath
    },
    details: {
      notes: comp.notes,
      notesEditedAt: comp.notesEditedAt,
      avgPlace: f(comp.stats.avgPlace, 'avgPlace'),
      top4: f(comp.stats.top4, 'top4'),
      win: f(comp.stats.win, 'win'),
      stages: comp.stages.map((st) => ({ ...st }))
    },
    warnings
  }
}
