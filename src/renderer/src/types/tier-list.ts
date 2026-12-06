// Item and augment tier lists (the Tier list page's Items and Augments tabs), one file per set:
// data/tier-lists/<set-id>.json (shipped) or %APPDATA%\TFT Squire\tier-lists\<set-id>.json
// (saved on this PC, wins over the shipped one). Ranked by hand on the Tier list page.
// Comps are ranked by their own `tier` field instead (edited in the Team builder).

export type RankTier = 'S' | 'A' | 'B' | 'C'
export const RANK_TIERS: readonly RankTier[] = ['S', 'A', 'B', 'C']

export interface TierLists {
  format: 1
  setId: string
  /** Item id -> tier. Items not listed are unranked. */
  items: Record<string, RankTier>
  /** Augment id -> tier. */
  augments: Record<string, RankTier>
  /** When anything was last saved, ISO date-time. */
  updatedAt: string | null
  /** When the item rankings last changed (the Items tab's "Updated" chip); null = never. */
  itemsUpdatedAt: string | null
  /** When the augment rankings last changed (the Augments tab's chip); null = never. */
  augmentsUpdatedAt: string | null
}

export const emptyTierLists = (setId: string): TierLists => ({
  format: 1,
  setId,
  items: {},
  augments: {},
  updatedAt: null,
  itemsUpdatedAt: null,
  augmentsUpdatedAt: null
})

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function ranks(raw: unknown): Record<string, RankTier> {
  const out: Record<string, RankTier> = {}
  if (!isObj(raw)) return out
  for (const [id, tier] of Object.entries(raw)) {
    if (typeof tier === 'string' && (RANK_TIERS as readonly string[]).includes(tier)) out[id] = tier as RankTier
  }
  return out
}

const date = (v: unknown): string | null => (typeof v === 'string' ? v : null)

/**
 * Any tier list JSON -> a valid TierLists (bad entries dropped). Files from before the per-tab
 * times only have `updatedAt`; it counts for a tab only if that tab has rankings.
 */
export function normalizeTierLists(raw: unknown, setId: string): TierLists {
  const r = isObj(raw) ? raw : {}
  const items = ranks(r.items)
  const augments = ranks(r.augments)
  const updatedAt = date(r.updatedAt)
  const legacy = (list: Record<string, RankTier>): string | null => (Object.keys(list).length ? updatedAt : null)
  return {
    format: 1,
    setId,
    items,
    augments,
    updatedAt,
    itemsUpdatedAt: 'itemsUpdatedAt' in r ? date(r.itemsUpdatedAt) : legacy(items),
    augmentsUpdatedAt: 'augmentsUpdatedAt' in r ? date(r.augmentsUpdatedAt) : legacy(augments)
  }
}
