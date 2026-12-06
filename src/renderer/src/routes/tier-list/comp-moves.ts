// Tier list drag and drop (and Alt+arrow keys): what moving a comp changes.
//
// What's on screen per tier (displayOrder):
//   default = meta comps (by their meta `order`), then the user's own comps on the tier list;
//   user mode: the user's saved order inside the tier on top of that (lib/ordering.ts).
// Who may move what (canMove):
//   dev mode: anything, anywhere (meta tier + order are saved to the dev's draft).
//   user mode: meta comps only inside their tier (the user's own ordering); their own comps
//   anywhere (the new tier is saved in their comp file, the place in the ordering).

import { mergeOrder } from '../../lib/ordering'
import { byTierOrder } from '../../lib/use-comps'
import { COMP_TIERS, type Comp, type CompTier, type CompTierPatch, type UserOrdering } from '../../types'

export type TierMap = Record<CompTier, Comp[]>

const emptyMap = (): TierMap => ({ S: [], A: [], B: [], C: [], X: [] })

/** Every comp per tier, in the order shown. `ordering` = the user's own (user mode), else null. */
export function displayOrder(comps: readonly Comp[], ordering: UserOrdering['comps'] | null): TierMap {
  const out = emptyMap()
  for (const tier of COMP_TIERS) {
    const inTier = comps.filter((c) => c.tier === tier)
    const defaults = [...inTier.filter((c) => c.origin === 'meta').sort(byTierOrder), ...inTier.filter((c) => c.origin === 'user').sort(byTierOrder)]
    if (!ordering) {
      out[tier] = defaults
      continue
    }
    const byId = new Map(defaults.map((c) => [c.id, c]))
    out[tier] = mergeOrder(
      defaults.map((c) => c.id),
      ordering[tier]
    ).map((id) => byId.get(id)!)
  }
  return out
}

/** Whether `comp` may go to `tier`. */
export function canMove(comp: Comp, tier: CompTier, dev: boolean): boolean {
  return dev || comp.origin === 'user' || comp.tier === tier
}

export interface MovePlan {
  moving: Comp
  fromTier: CompTier
  toTier: CompTier
  /** The full new order of each tier that changed (the source and the target tier). */
  next: Partial<TierMap>
}

/**
 * Plan moving `id` into `toTier` at `toIndex`. The index counts the comps shown in that tier
 * (search / playstyle filters may hide some), without the moved comp; hidden comps keep their
 * places around it. Returns null when nothing would change.
 */
export function planMove(display: TierMap, shown: readonly Comp[], id: string, toTier: CompTier, toIndex: number): MovePlan | null {
  const fromTier = COMP_TIERS.find((t) => display[t].some((c) => c.id === id))
  if (!fromTier) return null
  const moving = display[fromTier].find((c) => c.id === id)!
  const target = display[toTier].filter((c) => c.id !== id)
  const shownTarget = shown.filter((c) => c.tier === toTier && c.id !== id)
  // Insert before the shown comp now at toIndex; past the end = after the last shown one.
  const anchor = shownTarget[toIndex]
  const last = shownTarget[shownTarget.length - 1]
  const at = anchor ? target.findIndex((c) => c.id === anchor.id) : last ? target.findIndex((c) => c.id === last.id) + 1 : target.length
  const nextTarget = [...target.slice(0, at), { ...moving, tier: toTier }, ...target.slice(at)]
  // Dropped back where it was: nothing visible changes, so it isn't a move.
  if (fromTier === toTier && nextTarget.map((c) => c.id).join() === display[toTier].map((c) => c.id).join()) return null
  const next: Partial<TierMap> = { [toTier]: nextTarget }
  if (fromTier !== toTier) next[fromTier] = display[fromTier].filter((c) => c.id !== id)
  return { moving, fromTier, toTier, next }
}

/**
 * Dev mode: the comp files' tier / order for a plan. Meta comps and the dev's own comps are
 * numbered separately (meta comps always show first in a tier).
 */
export function devPatches(all: readonly Comp[], next: Partial<TierMap>): { patches: CompTierPatch[]; inverse: CompTierPatch[] } {
  const patches: CompTierPatch[] = []
  const inverse: CompTierPatch[] = []
  for (const tier of COMP_TIERS) {
    const list = next[tier]
    if (!list) continue
    const count = { meta: 0, user: 0 }
    for (const c of list) {
      const order = count[c.origin]++
      const before = all.find((x) => x.id === c.id && x.origin === c.origin)!
      if (before.tier === tier && before.order === order) continue
      patches.push({ id: c.id, origin: c.origin, tier, order })
      inverse.push({ id: before.id, origin: before.origin, tier: before.tier, order: before.order })
    }
  }
  return { patches, inverse }
}

/** Applies saved patches to the local comp list. */
export function applyPatches(all: Comp[], patches: CompTierPatch[]): Comp[] {
  const byId = new Map(patches.map((p) => [`${p.origin}:${p.id}`, p]))
  return all.map((c) => {
    const p = byId.get(`${c.origin}:${c.id}`)
    return p ? { ...c, tier: p.tier, order: p.order } : c
  })
}

/** The tier above / below (S is the top, X the bottom). */
export function stepTier(t: CompTier, dir: -1 | 1): CompTier | null {
  return COMP_TIERS[COMP_TIERS.indexOf(t) + dir] ?? null
}
