// Tier list drag and drop (and Alt+arrow keys): what moving a comp changes.
//
// A move puts one comp at a position inside a tier. Every comp in the target tier (and the tier
// it left) gets a fresh `order`, so the order on screen is exactly what's saved. The tier is the
// same field the Team builder's Comp stats tier buttons edit, so the two always match.
// X tier: a comp dropped into X keeps the tier it came from as its "hits at" badge (editable in
// Comp stats); a comp dragged out of X loses its "hits at".

import { byTierOrder } from '../../lib/use-comps'
import { COMP_TIERS, type Comp, type CompTier, type CompTierPatch, type HitTier } from '../../types'

export interface MovePlan {
  /** What to save. */
  patches: CompTierPatch[]
  /** What puts it back (for undo). */
  inverse: CompTierPatch[]
}

const patchOf = (c: Comp): CompTierPatch => ({ id: c.id, tier: c.tier, hitTier: c.hitTier, order: c.order })

/**
 * Plan moving `id` into `toTier` at `toIndex`. The index counts the comps shown in that tier
 * (search / playstyle filters may hide some), without the moved comp; hidden comps keep their
 * places around it. Returns null when nothing would change.
 */
export function planMove(all: Comp[], shown: Comp[], id: string, toTier: CompTier, toIndex: number): MovePlan | null {
  const moving = all.find((c) => c.id === id)
  if (!moving) return null
  const fromTier = moving.tier
  const inTier = (t: CompTier): Comp[] => all.filter((c) => c.tier === t && c.id !== id).sort(byTierOrder)

  const target = inTier(toTier)
  const shownTarget = shown.filter((c) => c.tier === toTier && c.id !== id).sort(byTierOrder)
  // Insert before the shown comp now at toIndex; past the end = after the last shown one.
  const anchor = shownTarget[toIndex]
  const last = shownTarget[shownTarget.length - 1]
  const at = anchor ? target.indexOf(anchor) : last ? target.indexOf(last) + 1 : target.length
  const hitTier: HitTier | null = toTier === 'X' ? (fromTier === 'X' ? moving.hitTier : (fromTier as HitTier)) : null
  const placed: Comp = { ...moving, tier: toTier, hitTier }
  const nextTarget = [...target.slice(0, at), placed, ...target.slice(at)]

  const next = new Map<string, CompTierPatch>()
  nextTarget.forEach((c, order) => next.set(c.id, { id: c.id, tier: toTier, hitTier: c.id === id ? hitTier : c.hitTier, order }))
  if (fromTier !== toTier) inTier(fromTier).forEach((c, order) => next.set(c.id, { id: c.id, tier: fromTier, hitTier: c.hitTier, order }))

  const patches: CompTierPatch[] = []
  const inverse: CompTierPatch[] = []
  for (const p of next.values()) {
    const c = all.find((x) => x.id === p.id)!
    if (c.tier === p.tier && c.hitTier === p.hitTier && c.order === p.order) continue
    patches.push(p)
    inverse.push(patchOf(c))
  }
  // Dropped back where it was: nothing visible changes, so it isn't a move (even if the tier's
  // order numbers were still empty).
  const before = all.filter((c) => c.tier === toTier).sort(byTierOrder).map((c) => c.id).join()
  const unchanged = fromTier === toTier && nextTarget.map((c) => c.id).join() === before
  if (!patches.length || unchanged) return null
  return { patches, inverse }
}

/** Applies saved patches to the local comp list. */
export function applyPatches(all: Comp[], patches: CompTierPatch[]): Comp[] {
  const byId = new Map(patches.map((p) => [p.id, p]))
  return all.map((c) => {
    const p = byId.get(c.id)
    return p ? { ...c, tier: p.tier, hitTier: p.hitTier, order: p.order } : c
  })
}

/** The tier above / below (S is the top, X the bottom). */
export function stepTier(t: CompTier, dir: -1 | 1): CompTier | null {
  return COMP_TIERS[COMP_TIERS.indexOf(t) + dir] ?? null
}
