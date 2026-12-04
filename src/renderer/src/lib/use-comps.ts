import { useEffect, useState } from 'react'
import type { CompEntry } from '../types'

/** Every comp (shipped + saved on this PC), loaded once when the page opens. */
export function useComps(): { entries: CompEntry[] | null; error: string | null } {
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
  return { entries, error }
}
