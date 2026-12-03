import { useEffect, useState } from 'react'
import PageHeader from '../../components/PageHeader'
import type { Comp } from '../../types'

// Placeholder. Proves the data path: main process reads data/comps/*.json -> preload -> React.
export default function CompsPage() {
  const [comps, setComps] = useState<Comp[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.squire.comps
      .list()
      .then((list) => setComps(list.entries.map((e) => e.comp)))
      .catch((err: unknown) => setError(String(err)))
  }, [])

  return (
    <section>
      <PageHeader title="Tier List" subtitle="Team comps ranked by tier." />
      <div className="placeholder-card">
        {error && <span className="text-danger">Failed to load comps: {error}</span>}
        {!error && comps === null && 'Loading comps…'}
        {comps && comps.length === 0 && 'No comps found in data/comps/.'}
        {comps && comps.length > 0 && (
          <>
            Loaded {comps.length} comp{comps.length === 1 ? '' : 's'}:{' '}
            <strong data-testid="comp-name">{comps.map((c) => c.name).join(', ')}</strong>
          </>
        )}
      </div>
    </section>
  )
}
