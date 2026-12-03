import { useEffect, useState } from 'react'
import PageHeader from '../../components/PageHeader'
import { assetUrl } from '../../lib/assets'
import type { Champion, ChampionCost, SetData } from '../../types'

// Proof screen for the harvest pipeline: every champion of the newest harvested set, grouped by
// cost, with its local icon. Data comes through window.squire.sets; images through assetUrl().
// Plain on purpose; real Team Builder design comes later.

const COSTS: ChampionCost[] = [1, 2, 3, 4, 5, 7]

export default function BuilderPage() {
  const [set, setSet] = useState<SetData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    window.squire.sets
      .list()
      .then((sets) => {
        if (sets.length === 0) throw new Error('No harvested sets in data/sets/. Run `npm run harvest`.')
        return window.squire.sets.get(sets[0].setId)
      })
      .then(setSet)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [])

  const subtitle = set
    ? `${set.manifest.setName} (set ${set.manifest.setNumber}, patch ${set.manifest.patch}): ${set.champions.length} champions`
    : 'Build and save a comp.'

  return (
    <section>
      <PageHeader title="Team Builder" subtitle={subtitle} />
      {error && <div className="placeholder-card text-danger">Failed to load set data: {error}</div>}
      {!error && !set && <div className="placeholder-card">Loading champions…</div>}
      {set &&
        COSTS.map((cost) => {
          const champions = set.champions.filter((c) => c.cost === cost)
          if (champions.length === 0) return null
          return (
            <div key={cost} className="champion-group">
              <h2 className="champion-group__title">{cost}-cost</h2>
              <ul className="champion-grid">
                {champions.map((c) => (
                  <ChampionTile key={c.id} champion={c} />
                ))}
              </ul>
            </div>
          )
        })}
    </section>
  )
}

function ChampionTile({ champion }: { champion: Champion }) {
  return (
    <li className="champion-tile" data-testid="champion-tile">
      {champion.iconPath ? (
        <img
          className={`champion-tile__icon champion-tile__icon--cost-${champion.cost}`}
          src={assetUrl(champion.iconPath)}
          alt=""
          draggable={false}
        />
      ) : (
        <span className={`champion-tile__icon champion-tile__icon--cost-${champion.cost}`} />
      )}
      <span className="champion-tile__name">{champion.name}</span>
    </li>
  )
}
