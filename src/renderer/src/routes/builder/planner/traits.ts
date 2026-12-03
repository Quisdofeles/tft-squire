// Trait math for the planner. Pure functions over the board and the set data.
//
// Rules (all driven by the data, nothing hard-coded per trait):
// - Each unique champion counts once per trait, however many copies are on the board.
// - An emblem adds its trait to the unit holding it (once per champion, like a base trait).
// - Traits with countBy 'stars' (K/DA) add the champion's star level instead of 1; duplicates
//   use their highest star.
// - The active breakpoint is the highest one whose count is reached; its style colors the badge.

import type { Champion, Item, SetData, Trait, TraitStyle } from '../../../types'
import type { PlannerUnit } from './state'

export type TraitTier = TraitStyle | 'none'

export interface TraitStatus {
  trait: Trait
  count: number
  /** Index into trait.breakpoints of the active breakpoint, or -1. */
  activeIndex: number
  tier: TraitTier
  /** Count shown after the slash: next breakpoint, or the last one once maxed. */
  target: number | null
  /** Champion ids contributing to this trait. */
  championIds: Set<string>
}

export interface Lookups {
  champions: Map<string, Champion>
  traits: Map<string, Trait>
  items: Map<string, Item>
}

export function makeLookups(set: SetData): Lookups {
  return {
    champions: new Map(set.champions.map((c) => [c.id, c])),
    traits: new Map(set.traits.map((t) => [t.id, t])),
    items: new Map(set.items.map((i) => [i.id, i]))
  }
}

/** Traits of one placed unit: base traits plus emblem traits. */
export function unitTraits(unit: PlannerUnit, lk: Lookups): string[] {
  const base = lk.champions.get(unit.championId)?.traits ?? []
  const fromItems = unit.itemIds.map((id) => lk.items.get(id)?.trait).filter((t): t is string => !!t)
  return [...new Set([...base, ...fromItems])]
}

const TIER_RANK: Record<TraitTier, number> = { prismatic: 5, gold: 4, unique: 3, silver: 2, bronze: 1, none: 0 }

export function computeTraits(units: PlannerUnit[], lk: Lookups): TraitStatus[] {
  // Merge duplicates: one entry per champion with its highest star and all its traits.
  const perChampion = new Map<string, { star: number; traits: Set<string> }>()
  for (const u of units) {
    if (!lk.champions.has(u.championId)) continue
    const entry = perChampion.get(u.championId) ?? { star: 0, traits: new Set<string>() }
    entry.star = Math.max(entry.star, u.star)
    for (const t of unitTraits(u, lk)) entry.traits.add(t)
    perChampion.set(u.championId, entry)
  }

  const statuses = new Map<string, TraitStatus>()
  for (const [championId, { star, traits }] of perChampion) {
    for (const traitId of traits) {
      const trait = lk.traits.get(traitId)
      if (!trait) continue
      const s =
        statuses.get(traitId) ??
        ({ trait, count: 0, activeIndex: -1, tier: 'none', target: null, championIds: new Set() } as TraitStatus)
      s.count += trait.countBy === 'stars' ? star : 1
      s.championIds.add(championId)
      statuses.set(traitId, s)
    }
  }

  for (const s of statuses.values()) {
    const bps = s.trait.breakpoints
    s.activeIndex = bps.reduce((idx, bp, i) => (s.count >= bp.count ? i : idx), -1)
    s.tier = s.activeIndex >= 0 ? bps[s.activeIndex].style : 'none'
    const next = bps.find((bp) => bp.count > s.count)
    s.target = next?.count ?? bps[bps.length - 1]?.count ?? null
  }

  // TFT order: highest active tier first, then higher count, then name.
  return [...statuses.values()].sort(
    (a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || b.count - a.count || a.trait.name.localeCompare(b.trait.name)
  )
}

/** Active traits that aren't unique (one-champion) traits. This is the number Jazz counts. */
export const activeNonUniqueCount = (statuses: TraitStatus[]): number =>
  statuses.filter((s) => s.tier !== 'none' && s.tier !== 'unique').length

/** Team slots used toward the level cap (most units use 1; some, like Baron Nashor, use more). */
export const teamSlotsUsed = (units: PlannerUnit[], lk: Lookups): number =>
  units.reduce((sum, u) => sum + (lk.champions.get(u.championId)?.teamSlots ?? 1), 0)
