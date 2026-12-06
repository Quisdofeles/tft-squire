// Team compositions > Best in slot. Not a tier list: a grid of every champion in the set, each
// with its best three items under the portrait, filtered by the toolbar's search and the cost
// chips here. Click a champion for its detail view: a ranked list of its best builds (full
// 3-item sets) and its best single items, with links to the comps they come from.
//
// The data comes only from the comps (nothing is made up, nothing is edited by hand): every
// unit's items in every comp count as one build for that champion, and every alt build counts
// half. Each use is weighted by the comp's tier (S 5, A 4, B 3, C 2, X 1). Best three items =
// the best full build if there is one, else the best single items. Champions without any items
// in any comp show an empty state.

import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { ItemIcon, TierTile, UnitHex } from '../../components/game'
import { Modal } from '../../components/Modal'
import { MAX_ITEMS, slotsUsed } from '../../lib/game/items'
import type { Lookups } from '../../lib/game/traits'
import { useSetData } from '../../lib/set-data'
import { byTierOrder } from '../../lib/use-comps'
import { type Champion, type ChampionCost, type Comp, COMP_TIERS, type CompTier } from '../../types'

const COSTS: ChampionCost[] = [1, 2, 3, 4, 5, 7]
const TIER_WEIGHT: Record<CompTier, number> = { S: 5, A: 4, B: 3, C: 2, X: 1 }
const ALT_WEIGHT = 0.5
const BEST_COUNT = 3

interface BuildStat {
  itemIds: string[]
  score: number
  /** Comps it comes from, best first. */
  comps: Comp[]
}

interface ItemStat {
  itemId: string
  score: number
  /** Builds (units + alt builds) that have it. */
  uses: number
}

export interface ChampionBis {
  /** Full builds (all item slots used), best first. */
  builds: BuildStat[]
  /** Single items, best first. */
  items: ItemStat[]
  /** What the grid shows: the best full build, else the best single items (up to three). */
  best: string[]
}

const tierRank = (t: CompTier): number => COMP_TIERS.indexOf(t)

/** Every champion's builds and items, from the comps' units and alt builds. */
export function collectBis(comps: Comp[], lk: Lookups): Map<string, ChampionBis> {
  const builds = new Map<string, Map<string, BuildStat>>()
  const items = new Map<string, Map<string, ItemStat>>()
  const add = (championId: string, itemIds: string[], comp: Comp, weight: number): void => {
    const ids = itemIds.filter((id) => lk.items.has(id))
    if (!ids.length || !lk.champions.has(championId)) return
    const byBuild = builds.get(championId) ?? new Map<string, BuildStat>()
    builds.set(championId, byBuild)
    // The same items in another order are the same build.
    const key = [...ids].sort().join('|')
    const b = byBuild.get(key) ?? { itemIds: ids, score: 0, comps: [] }
    b.score += weight
    if (!b.comps.includes(comp)) b.comps.push(comp)
    byBuild.set(key, b)
    const byItem = items.get(championId) ?? new Map<string, ItemStat>()
    items.set(championId, byItem)
    for (const id of new Set(ids)) {
      const it = byItem.get(id) ?? { itemId: id, score: 0, uses: 0 }
      it.score += weight
      it.uses++
      byItem.set(id, it)
    }
  }
  for (const c of comps) {
    const w = TIER_WEIGHT[c.tier]
    for (const u of c.board) add(u.championId, u.itemIds, c, w)
    for (const r of c.altBuilds) add(r.championId, r.itemIds, c, w * ALT_WEIGHT)
  }
  const bestComp = (b: BuildStat): Comp => [...b.comps].sort((x, y) => tierRank(x.tier) - tierRank(y.tier) || byTierOrder(x, y))[0]
  const out = new Map<string, ChampionBis>()
  for (const [id, byBuild] of builds) {
    const full = [...byBuild.values()]
      .filter((b) => slotsUsed(b, lk) >= MAX_ITEMS)
      .map((b) => ({ ...b, comps: [...b.comps].sort((x, y) => tierRank(x.tier) - tierRank(y.tier) || byTierOrder(x, y)) }))
      .sort((a, b) => b.score - a.score || tierRank(bestComp(a).tier) - tierRank(bestComp(b).tier) || (bestComp(a).stats.avgPlace ?? 9) - (bestComp(b).stats.avgPlace ?? 9))
    const single = [...(items.get(id)?.values() ?? [])].sort(
      (a, b) => b.score - a.score || b.uses - a.uses || (lk.items.get(a.itemId)?.name ?? '').localeCompare(lk.items.get(b.itemId)?.name ?? '')
    )
    const best = full[0]?.itemIds ?? single.slice(0, BEST_COUNT).map((s) => s.itemId)
    out.set(id, { builds: full, items: single, best })
  }
  return out
}

export function BisTab({ comps, search, costs, setCosts }: { comps: Comp[]; search: string; costs: number[]; setCosts: (c: number[]) => void }) {
  const { set, lk } = useSetData()
  const [open, setOpen] = useState<string | null>(null)
  const data = useMemo(() => collectBis(comps, lk), [comps, lk])
  const q = search.trim().toLowerCase()
  const shown = set.champions.filter(
    (c) =>
      (!costs.length || costs.includes(c.cost)) &&
      (!q || c.name.toLowerCase().includes(q) || c.traits.some((t) => lk.traits.get(t)?.name.toLowerCase().includes(q)))
  )
  const toggleCost = (cost: number): void => setCosts(costs.includes(cost) ? costs.filter((c) => c !== cost) : [...costs, cost])
  const opened = open ? lk.champions.get(open) : undefined
  return (
    <div className="tl-bis">
      <div className="tl-subbar">
        <div className="tl-subtabs" role="group" aria-label="Cost">
          <button className="chip" aria-pressed={costs.length === 0} onClick={() => setCosts([])}>
            All
          </button>
          {COSTS.map((cost) => (
            <button key={cost} className="chip mono" data-cost={cost} aria-pressed={costs.includes(cost)} onClick={() => toggleCost(cost)}>
              <span className="cost-dot" />
              {cost}
            </button>
          ))}
        </div>
        <span className="tl-bis__note">From the items on units in your comps and their alt builds.</span>
      </div>
      {shown.length === 0 ? (
        <div className="card page-state">
          <p className="page-state__text">No champions match.</p>
        </div>
      ) : (
        COSTS.map((cost) => {
          const group = shown.filter((c) => c.cost === cost).sort((a, b) => a.name.localeCompare(b.name))
          if (!group.length) return null
          return (
            <section key={cost} className="tl-bis__group" aria-label={`${cost}-cost`}>
              <div className="tl-bis__divider mono" data-cost={cost}>
                <span className="cost-dot" />
                {cost}-cost
              </div>
              <div className="tl-bis__grid">
                {group.map((c) => (
                  <BisTile key={c.id} champion={c} bis={data.get(c.id)} onOpen={() => setOpen(c.id)} />
                ))}
              </div>
            </section>
          )
        })
      )}
      {opened && <BisDetail champion={opened} bis={data.get(opened.id)} onClose={() => setOpen(null)} />}
    </div>
  )
}

function BisTile({ champion, bis, onOpen }: { champion: Champion; bis: ChampionBis | undefined; onOpen: () => void }) {
  const { lk } = useSetData()
  const best = bis?.best ?? []
  return (
    <button className="tl-bis__tile glass" data-empty={!best.length || undefined} aria-label={`${champion.name}: best items`} onClick={onOpen}>
      <UnitHex champion={champion} size="md" />
      <span className="tl-bis__name truncate">{champion.name}</span>
      <span className="tl-bis__best">
        {best.length > 0 ? (
          best.map((id, i) => (
            <span key={`${id}-${i}`} className="tl-bis__item">
              <ItemIcon item={lk.items.get(id)} />
            </span>
          ))
        ) : (
          <span className="tl-bis__none">No builds yet</span>
        )}
      </span>
    </button>
  )
}

function BisDetail({ champion, bis, onClose }: { champion: Champion; bis: ChampionBis | undefined; onClose: () => void }) {
  const { lk } = useSetData()
  const navigate = useNavigate()
  const location = useLocation()
  const openComp = (c: Comp): void => void navigate(`/comp-overview/${encodeURIComponent(c.id)}`, { state: { from: location.pathname + location.search } })
  const builds = bis?.builds ?? []
  const items = bis?.items ?? []
  return (
    <Modal title={champion.name} onClose={onClose} size="lg" className="bis-detail">
      <div className="bis-detail__body scroll-area">
        <div className="bis-detail__who">
          <UnitHex champion={champion} size="lg" />
          <p className="bis-detail__note">
            Ranked by how often your comps use them, weighted by the comp's tier (S counts most). Alt builds count half.
          </p>
        </div>
        {!items.length ? (
          <p className="empty-note bis-detail__empty">No comp gives {champion.name} items yet. Equip items on {champion.name} in a comp to see them here.</p>
        ) : (
          <>
            <section className="bis-detail__section" aria-label="Best builds">
              <h3 className="card__title card__title--sm">Best builds</h3>
              {builds.length === 0 ? (
                <p className="empty-note">No full {MAX_ITEMS}-item build yet.</p>
              ) : (
                <ol className="bis-detail__builds">
                  {builds.map((b, i) => (
                    <li key={b.itemIds.join('|')} className="bis-detail__build">
                      <span className="bis-detail__rank mono">{i + 1}</span>
                      <span className="bis-detail__items">
                        {b.itemIds.map((id, n) => (
                          <span key={`${id}-${n}`} className="bis-detail__item">
                            <ItemIcon item={lk.items.get(id)} />
                          </span>
                        ))}
                      </span>
                      <span className="bis-detail__names">{b.itemIds.map((id) => lk.items.get(id)?.name ?? id).join(' · ')}</span>
                      <span className="bis-detail__from">
                        {b.comps.map((c) => (
                          <button key={c.id} className="bis-detail__comp" onClick={() => openComp(c)}>
                            <TierTile tier={c.tier} />
                            <span className="truncate">{c.name}</span>
                          </button>
                        ))}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <section className="bis-detail__section" aria-label="Best items">
              <h3 className="card__title card__title--sm">Best items</h3>
              <ol className="bis-detail__singles">
                {items.map((it, i) => {
                  const item = lk.items.get(it.itemId)
                  return (
                    <li key={it.itemId} className="bis-detail__single">
                      <span className="bis-detail__rank mono">{i + 1}</span>
                      <span className="bis-detail__item">
                        <ItemIcon item={item} />
                      </span>
                      <span className="bis-detail__single-text">
                        <span className="bis-detail__single-name">{item?.name ?? it.itemId}</span>
                        <span className="bis-detail__uses mono">
                          {it.uses} build{it.uses === 1 ? '' : 's'}
                        </span>
                      </span>
                    </li>
                  )
                })}
              </ol>
            </section>
          </>
        )}
      </div>
    </Modal>
  )
}
