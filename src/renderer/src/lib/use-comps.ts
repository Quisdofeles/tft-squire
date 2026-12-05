import { type Dispatch, type SetStateAction, useEffect, useState } from 'react'
import type { CompEntry } from '../types'

/** Every comp (shipped + saved on this PC), loaded once when the page opens. */
export function useComps(): {
  entries: CompEntry[] | null
  error: string | null
  /** Replace entries locally (e.g. after a Tier list move was saved). */
  setEntries: Dispatch<SetStateAction<CompEntry[] | null>>
} {
  const [entries, setEntries] = useState<CompEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    window.squire.comps
      .list()
      .then((list) => setEntries(list.entries))
      .catch((err: unknown) => {
        console.error('Loading comps failed', err)
        setError('The comps could not be loaded.')
      })
  }, [])
  return { entries, error, setEntries }
}

/** Tier list order inside a tier: placed comps first (by order), then best average place, then name. */
export function byTierOrder(a: { order: number | null; stats: { avgPlace: number | null }; name: string }, b: typeof a): number {
  const oa = a.order ?? Number.MAX_SAFE_INTEGER
  const ob = b.order ?? Number.MAX_SAFE_INTEGER
  return oa - ob || (a.stats.avgPlace ?? 9) - (b.stats.avgPlace ?? 9) || a.name.localeCompare(b.name)
}
