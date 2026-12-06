// Champions / Items card (left of the Team builder's first row).
//
// Champions: search, cost chips, the trait filter, the Unlockables switch, and the pool grouped
// by cost. Search, cost and Unlockables narrow the list; trait filters dim the champions that
// don't have any of the chosen traits (to about a third), like the mockup.
// Items: search, category chips, and the item grid. Drag items onto a unit, or click an empty
// item slot on a unit first and then click items. Components are alphabetical, except Frying Pan
// and Spatula (the emblem components), which come last, together.

import { useEffect, useMemo, useRef, useState } from 'react'
import { ChampionArt, ItemIcon, TraitIcon } from '../../../components/game'
import { Lock, Search, X } from '../../../components/icons'
import type { Champion, ChampionCost, Item, Trait } from '../../../types'
import { activeFilterCount, emptyFilters, type Filters, type PoolTab, usePlanner } from './context'
import { useDnd } from './dnd'

export function PoolCard({
  tab,
  setTab,
  onAddChampion,
  onPickItem
}: {
  tab: PoolTab
  setTab: (t: PoolTab) => void
  onAddChampion: (id: string) => void
  onPickItem: (id: string) => void
}) {
  const { filters, setFilters } = usePlanner()
  return (
    <section className="card pool" aria-label="Champions and items">
      <div className="card__head">
        <div className="seg seg--display" role="tablist">
          {(['champions', 'items'] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className="seg__opt" onClick={() => setTab(t)}>
              {t === 'champions' ? 'Champions' : 'Items'}
            </button>
          ))}
        </div>
        {tab === 'champions' && (
          <button
            className="switch pool__unlock"
            role="switch"
            aria-checked={filters.unlockOnly}
            onClick={() => setFilters({ ...filters, unlockOnly: !filters.unlockOnly })}
          >
            <span className="switch__track">
              <span className="switch__knob" />
            </span>
            Unlockables
          </button>
        )}
      </div>
      {tab === 'champions' ? <ChampionsTab onAdd={onAddChampion} /> : <ItemsTab onPick={onPickItem} />}
    </section>
  )
}

// ---------- Champions ----------

const COSTS: ChampionCost[] = [1, 2, 3, 4, 5, 7]

/** Narrowing filters: search (name or trait name), cost, Unlockables. */
function listed(c: Champion, f: Filters, traitName: (id: string) => string): boolean {
  const q = f.search.trim().toLowerCase()
  if (q && !c.name.toLowerCase().includes(q) && !c.traits.some((t) => traitName(t).toLowerCase().includes(q))) return false
  if (f.costs.length && !f.costs.includes(c.cost)) return false
  if (f.unlockOnly && !c.unlockable) return false
  return true
}

/** Traits worth filtering by: shared by at least two champions (unique traits are left out). */
function useFilterTraits(): Trait[] {
  const { set } = usePlanner()
  return useMemo(
    () =>
      set.traits
        .filter((t) => set.champions.filter((c) => c.traits.includes(t.id)).length > 1)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [set]
  )
}

function ChampionsTab({ onAdd }: { onAdd: (id: string) => void }) {
  const { set, lk, filters, setFilters, toggleTraitFilter } = usePlanner()
  const [traitsOpen, setTraitsOpen] = useState(false)
  const traitName = (id: string): string => lk.traits.get(id)?.name ?? ''
  const shown = set.champions.filter((c) => listed(c, filters, traitName))
  const toggleCost = (cost: number): void =>
    setFilters({ ...filters, costs: filters.costs.includes(cost) ? filters.costs.filter((c) => c !== cost) : [...filters.costs, cost] })

  return (
    <>
      <label className="search pool__search">
        <Search />
        <input
          className="field"
          type="search"
          placeholder="Search champions or traits"
          value={filters.search}
          onChange={(e) => setFilters({ ...filters, search: e.target.value })}
        />
      </label>
      <div className="pool__chips">
        <button className="chip" aria-pressed={filters.costs.length === 0} onClick={() => setFilters({ ...filters, costs: [] })}>
          All
        </button>
        {COSTS.map((cost) => (
          <button key={cost} className="chip mono" data-cost={cost} aria-pressed={filters.costs.includes(cost)} onClick={() => toggleCost(cost)}>
            <span className="cost-dot" />
            {cost}
          </button>
        ))}
        <button className="chip" aria-pressed={traitsOpen} aria-expanded={traitsOpen} onClick={() => setTraitsOpen((o) => !o)}>
          Traits{filters.traitIds.length > 0 && <span className="mono"> {filters.traitIds.length}</span>}
        </button>
      </div>
      {traitsOpen && <TraitFilter onClose={() => setTraitsOpen(false)} />}
      {activeFilterCount(filters) > 0 && (
        <div className="pool__active" aria-label="Active filters">
          {filters.traitIds.map((id) => {
            const t = lk.traits.get(id)
            return (
              <button key={id} className="chip chip--selected" onClick={() => toggleTraitFilter(id)} aria-label={`Remove ${t?.name ?? id} filter`}>
                <TraitIcon trait={t} />
                {t?.name ?? id}
                <X className="chip__x" />
              </button>
            )
          })}
          <button className="text-btn" onClick={() => setFilters(emptyFilters())}>
            Clear all
          </button>
        </div>
      )}
      {shown.length === 0 ? (
        <p className="pool__empty empty-note">No champions match.</p>
      ) : (
        <div className="pool__scroll scroll-area">
          {COSTS.map((cost) => {
            const group = shown.filter((c) => c.cost === cost).sort((a, b) => a.name.localeCompare(b.name))
            if (!group.length) return null
            return (
              <div key={cost} className="pool__group">
                <div className="pool__divider mono" data-cost={cost}>
                  <span className="cost-dot" />
                  {cost}-cost
                </div>
                <div className="pool__grid">
                  {group.map((c) => (
                    <PoolTile key={c.id} champion={c} onAdd={onAdd} dim={filters.traitIds.length > 0 && !filters.traitIds.some((t) => c.traits.includes(t))} />
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

function TraitFilter({ onClose }: { onClose: () => void }) {
  const { filters, toggleTraitFilter } = usePlanner()
  const traits = useFilterTraits()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const away = (e: PointerEvent): void => {
      const t = e.target as Element
      if (!ref.current?.contains(t) && !t.closest?.('[aria-expanded]')) onClose()
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', key)
    }
  }, [onClose])
  const groups: { label: string; list: Trait[] }[] = [
    { label: 'Origins', list: traits.filter((t) => t.type === 'origin') },
    { label: 'Classes', list: traits.filter((t) => t.type === 'class') },
    { label: 'Other', list: traits.filter((t) => !t.type) }
  ]
  return (
    <div ref={ref} className="trait-filter scroll-area" role="dialog" aria-label="Filter by trait">
      {groups
        .filter((g) => g.list.length)
        .map((g) => (
          <div key={g.label} className="trait-filter__group">
            <div className="label">{g.label}</div>
            <div className="trait-filter__grid">
              {g.list.map((t) => (
                <button key={t.id} className="trait-option" aria-pressed={filters.traitIds.includes(t.id)} onClick={() => toggleTraitFilter(t.id)}>
                  <span className="trait-hex" data-size="sm" data-level={filters.traitIds.includes(t.id) ? 'silver' : 'none'}>
                    <TraitIcon trait={t} className="trait-hex__icon" />
                  </span>
                  <span className="truncate">{t.name}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
    </div>
  )
}

function PoolTile({ champion, onAdd, dim }: { champion: Champion; onAdd: (id: string) => void; dim: boolean }) {
  const { lk, onBoard } = usePlanner()
  const { begin } = useDnd()
  return (
    <div className="pool-tile" data-cost={champion.cost} data-dim={dim || undefined} data-on-board={onBoard.has(champion.id) || undefined}>
      <button
        className="pool-tile__art"
        aria-label={`Add ${champion.name}`}
        onPointerDown={(e) =>
          begin(
            e,
            { kind: 'champion', championId: champion.id },
            <span className="pool-tile__art pool-tile__art--ghost" data-cost={champion.cost}>
              <ChampionArt champion={champion} variant="portrait" />
            </span>,
            () => onAdd(champion.id)
          )
        }
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onAdd(champion.id)
          }
        }}
      >
        <ChampionArt champion={champion} variant="portrait" />
        {champion.unlockable && (
          <span className="pool-tile__lock" aria-label="Unlockable">
            <Lock />
          </span>
        )}
      </button>
      <span className="pool-tile__traits">
        {champion.traits.map((t) => (
          <TraitIcon key={t} trait={lk.traits.get(t)} className="pool-tile__trait" />
        ))}
      </span>
      <span className="pool-tile__name truncate">{champion.name}</span>
    </div>
  )
}

// ---------- Items ----------

type ItemCategory = 'completed' | 'radiant' | 'artifact' | 'emblem' | 'support' | 'component'

/** Components that only make emblems: listed together at the end of the components. */
const LAST_COMPONENTS = ['Frying Pan', 'Spatula']
const componentRank = (i: Item): number => (i.kind === 'component' ? LAST_COMPONENTS.indexOf(i.name) + 1 : 0)

const CATEGORIES: { key: ItemCategory; label: string }[] = [
  { key: 'completed', label: 'Craftable' },
  { key: 'radiant', label: 'Radiant' },
  { key: 'artifact', label: 'Artifact' },
  { key: 'emblem', label: 'Emblem' },
  { key: 'support', label: 'Support' },
  { key: 'component', label: 'Components' }
]

function ItemsTab({ onPick }: { onPick: (id: string) => void }) {
  const { set, lk, selectedUid, doc } = usePlanner()
  const [category, setCategory] = useState<ItemCategory>('completed')
  const [search, setSearch] = useState('')
  const q = search.trim().toLowerCase()
  const selected = doc.units.find((u) => u.uid === selectedUid)
  const selectedName = selected ? lk.champions.get(selected.championId)?.name : null
  // Emblems are sorted by their trait's name; everything else by item name.
  const sortName = (i: Item): string => (i.kind === 'emblem' && i.trait ? (lk.traits.get(i.trait)?.name ?? i.name) : i.name)
  const sorted = (list: Item[]): Item[] => [...list].sort((a, b) => componentRank(a) - componentRank(b) || sortName(a).localeCompare(sortName(b)))

  let groups: { label: string | null; items: Item[] }[]
  if (q) {
    // Searching looks through every category.
    groups = [{ label: null, items: sorted(set.items.filter((i) => i.name.toLowerCase().includes(q))) }]
  } else if (category === 'emblem') {
    const type = (i: Item): Trait['type'] => (i.trait ? lk.traits.get(i.trait)?.type : undefined)
    const emblems = set.items.filter((i) => i.kind === 'emblem')
    groups = [
      { label: 'Origins', items: sorted(emblems.filter((i) => type(i) === 'origin')) },
      { label: 'Classes', items: sorted(emblems.filter((i) => type(i) === 'class')) },
      { label: 'Other', items: sorted(emblems.filter((i) => !type(i))) }
    ]
  } else {
    groups = [{ label: null, items: sorted(set.items.filter((i) => i.kind === category)) }]
  }
  groups = groups.filter((g) => g.items.length)

  return (
    <>
      <label className="search pool__search">
        <Search />
        <input className="field" type="search" placeholder="Search items" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      <div className="pool__chips">
        {CATEGORIES.map((c) => (
          <button key={c.key} className="chip" aria-pressed={!q && category === c.key} onClick={() => {
              setCategory(c.key)
              setSearch('')
            }}>
            {c.label}
          </button>
        ))}
      </div>
      <p className="pool__hint" data-armed={selected ? true : undefined}>
        {selected ? `Click items to give them to ${selectedName}. Esc to stop.` : 'Drag onto a unit, or click an empty item slot on a unit first.'}
      </p>
      {groups.length === 0 ? (
        <p className="pool__empty empty-note">No items match.</p>
      ) : (
        <div className="pool__scroll scroll-area">
          {groups.map((g, i) => (
            <div key={g.label ?? i} className="pool__group">
              {g.label && <div className="pool__divider">{g.label}</div>}
              <div className="item-grid">
                {g.items.map((item) => (
                  <ItemTile key={item.id} item={item} onPick={onPick} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

function ItemTile({ item, onPick }: { item: Item; onPick: (id: string) => void }) {
  const { begin } = useDnd()
  return (
    <button
      className="item-tile"
      aria-label={item.name}
      onPointerDown={(e) =>
        begin(
          e,
          { kind: 'item', itemId: item.id },
          <span className="item-tile item-tile--ghost">
            <ItemIcon item={item} />
          </span>,
          () => onPick(item.id)
        )
      }
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onPick(item.id)
        }
      }}
    >
      <ItemIcon item={item} />
    </button>
  )
}

