// Converting between the Team builder's state and the saved Comp format, with validation
// against the set data.

import { deriveItemPriority, emptyConditions, emptyGuide, MAX_ALT_ITEMS, MAX_GUIDE_UNITS } from '../../../lib/comp-format'
import { MAX_ITEMS } from '../../../lib/game/items'
import type { Lookups } from '../../../lib/game/traits'
import { COMP_FORMAT, type Augment, type BoardUnit, type Comp, type CompOrigin, GUIDE_SECTIONS, type GuideSectionKey } from '../../../types'
import {
  emptyDoc,
  emptyGuideUnits,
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
  avgPlace: string
  top4: string
  win: string
  /** The Guide's text per section (meta comps only). */
  guideText: Record<GuideSectionKey, string>
}

export const emptyGuideText = (): Record<GuideSectionKey, string> =>
  Object.fromEntries(GUIDE_SECTIONS.map((k) => [k, ''])) as unknown as Record<GuideSectionKey, string>
export const emptyDetails = (): Details => ({ avgPlace: '', top4: '', win: '', guideText: emptyGuideText() })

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
  id: string,
  origin: CompOrigin
): Comp {
  const board: BoardUnit[] = doc.units.map((u) => ({
    championId: u.championId,
    carry: u.carry,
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
    origin,
    // User comps: set from My comps (new ones start off the tier list). Meta comps: always on it.
    onTierList: origin === 'meta' || (base?.onTierList ?? false),
    setId: meta.setId,
    patch: meta.patch,
    tier: doc.tier,
    // Tier list position: kept while the tier stays; a new tier starts unplaced (end of the row).
    order: base && base.tier === doc.tier ? base.order : null,
    playstyle: doc.playstyle,
    board,
    itemPriority: deriveItemPriority(board),
    augments: doc.augments,
    // Meta-only: user comps never carry a Guide or Conditions.
    guide:
      origin === 'meta'
        ? (Object.fromEntries(GUIDE_SECTIONS.map((k) => [k, { text: details.guideText[k], championIds: doc.guideUnits[k] }])) as unknown as Comp['guide'])
        : emptyGuide(),
    conditions: origin === 'meta' ? doc.conditions : emptyConditions(),
    stats: { avgPlace: stat('avgPlace'), top4: stat('top4'), win: stat('win'), playRate: doc.playRate },
    trend: doc.trend,
    level9: doc.level9,
    earlyUnits: doc.earlyUnits,
    flexUnits: doc.flexUnits,
    altBuilds: doc.altBuilds,
    augmentPath: doc.augmentPath,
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
    // One carry per comp (older share codes could mark several): the first one keeps it.
    const carry = !!bu.carry && !placed.some((p) => p.carry)
    const slotOk = Number.isInteger(bu.slot) && bu.slot >= 0 && bu.slot < SLOT_COUNT && !placed.some((p) => p.slot === bu.slot)
    const hexOk = inHex(bu.hex) && !placed.some((p) => p.hex.row === bu.hex.row && p.hex.col === bu.hex.col)
    placed.push({
      uid: newUid(),
      championId: bu.championId,
      star: validStar(bu.star),
      itemIds: itemIds.slice(0, MAX_ITEMS),
      slot: slotOk ? bu.slot : firstFreeSlot(placed),
      hex: hexOk ? bu.hex : firstFreeHex(placed)!,
      carry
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
  const augmentIds = comp.augments.filter((id) => {
    if (augments.has(id)) return true
    dropped.push(id)
    return false
  })
  const keep = (ok: boolean, id: string): boolean => {
    if (!ok) dropped.push(id)
    return ok
  }
  const conditions = {
    itemIds: comp.conditions.itemIds.filter((id) => keep(lk.items.has(id), id)),
    units: comp.conditions.units.filter((u) => keep(lk.champions.has(u.championId), u.championId)),
    augmentIds: comp.conditions.augmentIds.filter((id) => keep(augments.has(id), id))
  }
  const guideUnits = emptyGuideUnits()
  for (const k of GUIDE_SECTIONS) guideUnits[k] = comp.guide[k].championIds.filter((id) => keep(lk.champions.has(id), id)).slice(0, MAX_GUIDE_UNITS)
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
      augments: augmentIds,
      conditions,
      guideUnits,
      trend: comp.trend,
      level9,
      earlyUnits,
      flexUnits,
      altBuilds,
      augmentPath: comp.augmentPath
    },
    details: {
      avgPlace: f(comp.stats.avgPlace, 'avgPlace'),
      top4: f(comp.stats.top4, 'top4'),
      win: f(comp.stats.win, 'win'),
      guideText: Object.fromEntries(GUIDE_SECTIONS.map((k) => [k, comp.guide[k].text])) as unknown as Details['guideText']
    },
    warnings
  }
}
