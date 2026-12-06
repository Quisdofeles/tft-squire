// The user's own order inside tiers (user mode): merging it with the meta (dev) order.
// Saved per set and per list by the main process (src/main/ipc/ordering.ts, ordering.json).

/**
 * The order to show one tier in: the user's saved order for the ids that are still in this tier,
 * with every other id (new to the tier, or never ordered) at its default spot. Ids no longer in
 * the tier are dropped. No saved order = the default order.
 */
export function mergeOrder(defaults: readonly string[], saved: readonly string[] | undefined): string[] {
  if (!saved?.length) return [...defaults]
  const members = new Set(defaults)
  const out = saved.filter((id) => members.has(id))
  const kept = new Set(out)
  defaults.forEach((id, i) => {
    if (!kept.has(id)) out.splice(Math.min(i, out.length), 0, id)
  })
  return out
}

/**
 * `full` with the members of `subset` put in `subset`'s order, in the places they already hold
 * (used when only part of a tier is on screen, e.g. one item category).
 */
export function reorderSubset(full: readonly string[], subset: readonly string[]): string[] {
  const members = new Set(subset)
  let i = 0
  return full.map((id) => (members.has(id) ? subset[i++] : id))
}

/** `list` with `id` moved to `index` (counted without it). */
export function moveTo(list: readonly string[], id: string, index: number): string[] {
  const rest = list.filter((x) => x !== id)
  rest.splice(Math.max(0, Math.min(index, rest.length)), 0, id)
  return rest
}
