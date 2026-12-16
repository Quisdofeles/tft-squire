// Trait math. Pure functions over a board and the set data, shared by every page.
//
// Rules (all driven by the data, nothing hard-coded per trait):
// - Each unique champion counts once per trait, however many copies are on the board.
// - An emblem adds its trait to the unit holding it (once per champion, like a base trait).
// - Traits with countBy 'stars' (K/DA) add the champion's star level instead of 1; duplicates
//   use their highest star.
// - The active breakpoint is the highest one whose count is reached; its style colors the badge.

import type { Champion, Item, SetData, Trait, TraitStyle } from '../../types'

export type TraitTier = TraitStyle | 'none'

/** Anything with a champion, a star level and items: a builder unit or a saved BoardUnit. */
export interface UnitLike {
  championId: string
  star?: number
  itemIds?: string[]
}

export interface TraitStatus {
  trait: Trait
  count: number
  /** Index into trait.breakpoints of the active breakpoint, or -1. */
  activeIndex: number
  tier: TraitTier
  /** Next breakpoint, or the last one once maxed. */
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

/** Traits of one unit: base traits plus emblem traits. */
export function unitTraits(unit: UnitLike, lk: Lookups): string[] {
  const base = lk.champions.get(unit.championId)?.traits ?? []
  const fromItems = (unit.itemIds ?? []).map((id) => lk.items.get(id)?.trait).filter((t): t is string => !!t)
  return [...new Set([...base, ...fromItems])]
}

const TIER_RANK: Record<TraitTier, number> = { prismatic: 5, gold: 4, silver: 2, bronze: 1, unique: 0, none: -1 }

/**
 * Every trait on the board. Order: unique traits first, then active traits by tier (highest
 * first) and count, then inactive ones by count.
 */
export function computeTraits(units: UnitLike[], lk: Lookups, bonus?: Record<string, number>): TraitStatus[] {
  // Merge duplicates: one entry per champion with its highest star and all its traits.
  const perChampion = new Map<string, { star: number; traits: Set<string> }>()
  for (const u of units) {
    if (!lk.champions.has(u.championId)) continue
    const entry = perChampion.get(u.championId) ?? { star: 0, traits: new Set<string>() }
    entry.star = Math.max(entry.star, u.star ?? 1)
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

  // Extra counts from outside the board (the live game's learned bonus: an augment, an unseen emblem).
  for (const [traitId, n] of Object.entries(bonus ?? {})) {
    const s = statuses.get(traitId)
    if (s) s.count += n
  }

  for (const s of statuses.values()) {
    const bps = s.trait.breakpoints
    s.activeIndex = bps.reduce((idx, bp, i) => (s.count >= bp.count ? i : idx), -1)
    s.tier = s.activeIndex >= 0 ? bps[s.activeIndex].style : 'none'
    const next = bps.find((bp) => bp.count > s.count)
    s.target = next?.count ?? bps[bps.length - 1]?.count ?? null
  }

  const group = (s: TraitStatus): number => (s.tier === 'unique' ? 0 : s.tier !== 'none' ? 1 : 2)
  return [...statuses.values()].sort(
    (a, b) =>
      group(a) - group(b) ||
      TIER_RANK[b.tier] - TIER_RANK[a.tier] ||
      b.count - a.count ||
      a.trait.name.localeCompare(b.trait.name)
  )
}

/** Active traits that aren't unique (one-champion) traits. This is the number Jazz counts. */
export const activeNonUniqueCount = (statuses: TraitStatus[]): number =>
  statuses.filter((s) => s.tier !== 'none' && s.tier !== 'unique').length

/** Team slots used toward the level cap (most units use 1; some, like Baron Nashor, use more). */
export const teamSlotsUsed = (units: UnitLike[], lk: Lookups): number =>
  units.reduce((sum, u) => sum + (lk.champions.get(u.championId)?.teamSlots ?? 1), 0)

/** Gold value of the board: cost × copies needed for the star level (1, 3, 9). */
export const boardGold = (units: UnitLike[], lk: Lookups): number =>
  units.reduce((sum, u) => sum + (lk.champions.get(u.championId)?.cost ?? 0) * 3 ** ((u.star ?? 1) - 1), 0)
