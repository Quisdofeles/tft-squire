// Item and augment tier lists (the Tier list page's Items and Augments tabs), one file per set:
// tier-lists/<set-id>.json in the meta data. They are META data: ranked by the dev ("Edit tiers",
// dev mode only) and published to users from the Dev mode page. Users see them read-only and can only
// reorder entries inside a tier, which is saved separately as their own ordering (UserOrdering).
// Comps are ranked by their own `tier` field instead (edited in the Team builder).
//
// Format 2: each tier is an ordered list of ids (format 1 was a map id -> tier, no order).

import type { CompTier } from './comp'

export type RankTier = 'S' | 'A' | 'B' | 'C'
export const RANK_TIERS: readonly RankTier[] = ['S', 'A', 'B', 'C']

/** Tier -> ids in that tier, best first. An id is in at most one tier; unlisted ids are unranked. */
export type TierOrder = Record<RankTier, string[]>

export interface TierLists {
  format: 2
  setId: string
  items: TierOrder
  augments: TierOrder
  /** When anything was last saved, ISO date-time. */
  updatedAt: string | null
  /** When the item rankings last changed (the Items tab's "Updated" chip); null = never. */
  itemsUpdatedAt: string | null
  /** When the augment rankings last changed (the Augments tab's chip); null = never. */
  augmentsUpdatedAt: string | null
}

export const emptyTierOrder = (): TierOrder => ({ S: [], A: [], B: [], C: [] })

export const emptyTierLists = (setId: string): TierLists => ({
  format: 2,
  setId,
  items: emptyTierOrder(),
  augments: emptyTierOrder(),
  updatedAt: null,
  itemsUpdatedAt: null,
  augmentsUpdatedAt: null
})

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isTier = (v: unknown): v is RankTier => typeof v === 'string' && (RANK_TIERS as readonly string[]).includes(v)

/** Format 2 lists, or a format 1 map (id -> tier, in file order). Duplicates keep the first. */
function tierOrder(raw: unknown): TierOrder {
  const out = emptyTierOrder()
  if (!isObj(raw)) return out
  const seen = new Set<string>()
  const add = (tier: RankTier, id: unknown): void => {
    if (typeof id !== 'string' || !id || seen.has(id)) return
    seen.add(id)
    out[tier].push(id)
  }
  for (const [key, value] of Object.entries(raw)) {
    if (isTier(key) && Array.isArray(value)) value.forEach((id) => add(key, id))
    else if (isTier(value)) add(value, key)
  }
  return out
}

/** Which tier `id` is in, or null when unranked. */
export function tierOf(order: TierOrder, id: string): RankTier | null {
  return RANK_TIERS.find((t) => order[t].includes(id)) ?? null
}

/** Copy of `order` with `id` moved to `tier` at `index` (end when omitted); null tier = unranked. */
export function placeIn(order: TierOrder, id: string, tier: RankTier | null, index?: number): TierOrder {
  const next = emptyTierOrder()
  for (const t of RANK_TIERS) next[t] = order[t].filter((x) => x !== id)
  if (tier) {
    const list = next[tier]
    list.splice(Math.max(0, Math.min(index ?? list.length, list.length)), 0, id)
  }
  return next
}

const date = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const ranked = (o: TierOrder): boolean => RANK_TIERS.some((t) => o[t].length > 0)

/**
 * Any tier list JSON -> a valid TierLists (bad entries dropped). Files from before the per-tab
 * times only have `updatedAt`; it counts for a tab only if that tab has rankings.
 */
export function normalizeTierLists(raw: unknown, setId: string): TierLists {
  const r = isObj(raw) ? raw : {}
  const items = tierOrder(r.items)
  const augments = tierOrder(r.augments)
  const updatedAt = date(r.updatedAt)
  const legacy = (o: TierOrder): string | null => (ranked(o) ? updatedAt : null)
  return {
    format: 2,
    setId,
    items,
    augments,
    updatedAt,
    itemsUpdatedAt: 'itemsUpdatedAt' in r ? date(r.itemsUpdatedAt) : legacy(items),
    augmentsUpdatedAt: 'augmentsUpdatedAt' in r ? date(r.augmentsUpdatedAt) : legacy(augments)
  }
}

// ---------- the user's own order inside tiers (user data) ----------

/** Which list an ordering belongs to. */
export type OrderPart = 'comps' | 'items' | 'augments'

/**
 * A user's own order inside tiers, per set: tier -> ids in the order they put them. USER data
 * (%APPDATA%\TFT Squire\ordering.json), never in the repo. It never changes which tier anything
 * is in (that's meta data), only the order. Cleared when the app version changes.
 */
export type UserOrdering = Record<OrderPart, Partial<Record<CompTier, string[]>>>

export const emptyUserOrdering = (): UserOrdering => ({ comps: {}, items: {}, augments: {} })
