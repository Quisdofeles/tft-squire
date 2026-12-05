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
  updatedAt: string | null
}

export const emptyTierLists = (setId: string): TierLists => ({ format: 1, setId, items: {}, augments: {}, updatedAt: null })

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function ranks(raw: unknown): Record<string, RankTier> {
  const out: Record<string, RankTier> = {}
  if (!isObj(raw)) return out
  for (const [id, tier] of Object.entries(raw)) {
    if (typeof tier === 'string' && (RANK_TIERS as readonly string[]).includes(tier)) out[id] = tier as RankTier
  }
  return out
}

/** Any tier list JSON -> a valid TierLists (bad entries dropped). */
export function normalizeTierLists(raw: unknown, setId: string): TierLists {
  const r = isObj(raw) ? raw : {}
  return {
    format: 1,
    setId,
    items: ranks(r.items),
    augments: ranks(r.augments),
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : null
  }
}
