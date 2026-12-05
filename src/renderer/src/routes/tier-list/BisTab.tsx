// Tier list > Best in slot: each champion's best items, built from the comps. Every Item priority
// row and alt build in a comp is one build for its champion; the best build comes from the
// highest-tier comp (then the best average placement). Grouped by cost.
// Grid: one card per champion with its best build. List: every build, with the comp it's from.

import { useNavigate } from 'react-router'
import { ItemIcon, UnitHex } from '../../components/game'
import { useSetData } from '../../lib/set-data'
import { type Champion, type ChampionCost, type Comp, COMP_TIERS, type CompTier } from '../../types'
import type { View } from './TierRows'

interface Build {
  itemIds: string[]
  comp: Comp
  alt: boolean
}

const COSTS: ChampionCost[] = [1, 2, 3, 4, 5, 7]
const tierRank = (t: CompTier): number => COMP_TIERS.indexOf(t)

function collectBuilds(comps: Comp[], has: (id: string) => boolean): Map<string, Build[]> {
  const out = new Map<string, Build[]>()
  const add = (championId: string, itemIds: string[], comp: Comp, alt: boolean): void => {
    if (!itemIds.length || !has(championId)) return
    const list = out.get(championId) ?? []
    // The same items from two comps count once (the better comp keeps it after sorting).
    list.push({ itemIds, comp, alt })
    out.set(championId, list)
  }
  for (const c of comps) {
    for (const r of c.itemPriority) add(r.championId, r.itemIds, c, false)
    for (const r of c.altBuilds) add(r.championId, r.itemIds, c, true)
  }
  for (const [id, list] of out) {
    list.sort(
      (a, b) =>
        Number(a.alt) - Number(b.alt) ||
        tierRank(a.comp.tier) - tierRank(b.comp.tier) ||
        (a.comp.stats.avgPlace ?? 9) - (b.comp.stats.avgPlace ?? 9)
    )
    const seen = new Set<string>()
    out.set(
      id,
      list.filter((b) => {
        const k = b.itemIds.join('|')
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
    )
  }
  return out
}

export function BisTab({ comps, view }: { comps: Comp[]; view: View }) {
  const { lk } = useSetData()
  const builds = collectBuilds(comps, (id) => lk.champions.has(id))
  const champions = [...builds.keys()].map((id) => lk.champions.get(id)!).sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name))
  if (!champions.length) {
    return (
      <div className="card page-state tl-bis__empty">
        <h2 className="page-state__title">No builds yet</h2>
        <p className="page-state__text">Item priority rows and alt builds in your comps show up here as each champion's best items.</p>
      </div>
    )
  }
  return (
    <div className="tl-bis">
      {COSTS.map((cost) => {
        const group = champions.filter((c) => c.cost === cost)
        if (!group.length) return null
        return (
          <section key={cost} className="tl-bis__group" aria-label={`${cost}-cost`}>
            <div className="tl-bis__divider mono" data-cost={cost}>
              <span className="cost-dot" />
              {cost}-cost
            </div>
            <div className="tl-bis__list" data-view={view}>
              {group.map((c) => (
                <BisCard key={c.id} champion={c} builds={builds.get(c.id)!} view={view} />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function BisCard({ champion, builds, view }: { champion: Champion; builds: Build[]; view: View }) {
  const { lk } = useSetData()
  const navigate = useNavigate()
  const shown = view === 'grid' ? builds.slice(0, 1) : builds
  return (
    <div className="tl-bis__card glass" data-view={view}>
      <span className="tl-bis__who">
        <span role="img" aria-label={champion.name}>
          <UnitHex champion={champion} size="sm" />
        </span>
        <span className="tl-bis__name truncate">{champion.name}</span>
      </span>
      <div className="tl-bis__builds">
        {shown.map((b, i) => (
          <div key={i} className="tl-bis__build">
            <span className="tl-bis__items">
              {b.itemIds.map((id, n) => {
                const item = lk.items.get(id)
                return (
                  <span key={`${id}-${n}`} className="tl-bis__item">
                    <ItemIcon item={item} />
                  </span>
                )
              })}
            </span>
            <button className="tl-bis__from truncate" data-tier-letter={b.comp.tier} onClick={() => navigate(`/comp-overview/${encodeURIComponent(b.comp.id)}`)}>
              <span className="tl-bis__tier">{b.comp.tier}</span>
              {b.comp.name}
              {b.alt && <span className="tl-bis__alt"> · alt</span>}
            </button>
          </div>
        ))}
        {view === 'grid' && builds.length > 1 && <span className="tl-bis__more">+{builds.length - 1} more in list view</span>}
      </div>
    </div>
  )
}
