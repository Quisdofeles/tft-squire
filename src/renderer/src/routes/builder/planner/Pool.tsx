// Left panel: Champions / Items tabs, filters, and the scrolling pool of cards.

import { useMemo, useState } from 'react'
import { assetUrl } from '../../../lib/assets'
import type { Champion, ChampionCost, Item, Trait } from '../../../types'
import { activeFilterCount, emptyFilters, type Filters, type PoolTab, usePlanner } from './context'
import { useDnd } from './dnd'
import { ChevronRightIcon, CloseIcon, CoinIcon, FilterIcon, LockIcon, UnlockIcon } from './icons'
import { useTooltip } from './tooltip'
import { TraitIcon } from './tooltips'

export function PoolPanel({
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
  const { filters, setFilters, selectedUid } = usePlanner()
  const [filterOpen, setFilterOpen] = useState(false)
  const [showComponents, setShowComponents] = useState(false)
  const count = activeFilterCount({ ...filters, unlockOnly: false })

  return (
    <section className="pool">
      <div className="pool__tabs" role="tablist">
        {(['champions', 'items'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className="pool__tab" onClick={() => setTab(t)}>
            {t === 'champions' ? 'Champions' : 'Items'}
          </button>
        ))}
      </div>

      {tab === 'champions' ? (
        <>
          <div className="pool__header">
            <button
              className="pl-btn pool__filter-btn"
              data-active={count > 0 || undefined}
              onClick={() => setFilterOpen((o) => !o)}
              aria-expanded={filterOpen}
            >
              <FilterIcon className="pl-icon" />
              Filter
              {count > 0 && <span className="pool__filter-count">{count}</span>}
              <ChevronRightIcon className="pl-icon pool__filter-chevron" />
            </button>
            <UnlockSwitch on={filters.unlockOnly} onToggle={() => setFilters({ ...filters, unlockOnly: !filters.unlockOnly })} />
          </div>
          <ActiveFilters />
          {filterOpen && <FilterPanel onClose={() => setFilterOpen(false)} />}
          <ChampionList onAdd={onAddChampion} />
        </>
      ) : (
        <>
          <div className="pool__header">
            <span className="pool__hint">
              {selectedUid ? 'Click items to add them to the selected unit.' : 'Drag items onto units, or click an empty item slot on a unit first.'}
            </span>
            <label className="pl-check">
              <input type="checkbox" checked={showComponents} onChange={(e) => setShowComponents(e.target.checked)} />
              Components
            </label>
          </div>
          <ItemList showComponents={showComponents} onPick={onPickItem} />
        </>
      )}
    </section>
  )
}

function UnlockSwitch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      className="pl-switch"
      role="switch"
      aria-checked={on}
      aria-label="Show only unlockable champions"
      title={on ? 'Showing only unlockable champions' : 'Show only unlockable champions'}
      onClick={onToggle}
    >
      <span className="pl-switch__knob">{on ? <LockIcon className="pl-icon" /> : <UnlockIcon className="pl-icon" />}</span>
    </button>
  )
}

const COSTS: ChampionCost[] = [1, 2, 3, 4, 5, 7]

function matches(c: Champion, f: Filters): boolean {
  if (f.search && !c.name.toLowerCase().includes(f.search.trim().toLowerCase())) return false
  if (f.costs.length && !f.costs.includes(c.cost)) return false
  if (f.traitIds.length && !f.traitIds.some((t) => c.traits.includes(t))) return false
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

/** One removable chip per active filter, plus "Clear all". */
function ActiveFilters() {
  const { filters, setFilters, lk } = usePlanner()
  if (activeFilterCount(filters) === 0) return null
  const chips: { key: string; label: React.ReactNode; remove: () => void }[] = []
  if (filters.search) chips.push({ key: 'search', label: `“${filters.search}”`, remove: () => setFilters({ ...filters, search: '' }) })
  for (const cost of filters.costs)
    chips.push({
      key: `cost-${cost}`,
      label: (
        <>
          <CoinIcon className="pl-icon pl-coin" /> {cost}
        </>
      ),
      remove: () => setFilters({ ...filters, costs: filters.costs.filter((c) => c !== cost) })
    })
  for (const id of filters.traitIds) {
    const t = lk.traits.get(id)
    chips.push({
      key: `trait-${id}`,
      label: (
        <>
          <TraitIcon trait={t} className="pl-chip__icon" /> {t?.name ?? id}
        </>
      ),
      remove: () => setFilters({ ...filters, traitIds: filters.traitIds.filter((x) => x !== id) })
    })
  }
  if (filters.unlockOnly)
    chips.push({
      key: 'unlock',
      label: (
        <>
          <LockIcon className="pl-icon" /> Unlockables only
        </>
      ),
      remove: () => setFilters({ ...filters, unlockOnly: false })
    })
  return (
    <div className="active-filters" aria-label="Active filters">
      {chips.map((c) => (
        <button key={c.key} className="pl-chip pl-chip--active" onClick={c.remove} title="Remove this filter">
          {c.label}
          <CloseIcon className="pl-icon pl-chip__x" />
        </button>
      ))}
      <button className="pl-link" onClick={() => setFilters(emptyFilters())}>
        Clear all
      </button>
    </div>
  )
}

function FilterPanel({ onClose }: { onClose: () => void }) {
  const { filters, setFilters, toggleTraitFilter } = usePlanner()
  const traits = useFilterTraits()
  const toggleCost = (cost: number): void =>
    setFilters({ ...filters, costs: filters.costs.includes(cost) ? filters.costs.filter((c) => c !== cost) : [...filters.costs, cost] })

  return (
    <div className="filter-panel pl-scroll" role="dialog" aria-label="Filters">
      <header className="filter-panel__head">
        <h3 className="filter-panel__title">Filters</h3>
        <button className="pl-link" onClick={() => setFilters(emptyFilters())} disabled={activeFilterCount(filters) === 0}>
          Clear all
        </button>
        <button className="pl-icon-btn" onClick={onClose} title="Close filters">
          <CloseIcon className="pl-icon" />
        </button>
      </header>
      <input
        className="pl-input"
        type="search"
        placeholder="Search champions…"
        value={filters.search}
        autoFocus
        onChange={(e) => setFilters({ ...filters, search: e.target.value })}
      />
      <div className="filter-panel__label">Cost</div>
      <div className="filter-panel__costs">
        {COSTS.map((cost) => (
          <button key={cost} className="pl-chip" data-cost={cost} aria-pressed={filters.costs.includes(cost)} onClick={() => toggleCost(cost)}>
            <CoinIcon className="pl-icon pl-coin" />
            {cost}
          </button>
        ))}
      </div>
      <div className="filter-panel__label">Traits</div>
      <div className="filter-panel__traits">
        {traits.map((t) => (
          <button key={t.id} className="trait-option" aria-pressed={filters.traitIds.includes(t.id)} onClick={() => toggleTraitFilter(t.id)}>
            <span className="trait-option__hex">
              <TraitIcon trait={t} className="trait-option__icon" />
            </span>
            {t.name}
          </button>
        ))}
      </div>
    </div>
  )
}

function ChampionList({ onAdd }: { onAdd: (id: string) => void }) {
  const { set, filters } = usePlanner()
  const shown = set.champions.filter((c) => matches(c, filters))
  if (!shown.length) return <div className="pool__empty">No champions match these filters.</div>
  return (
    <div className="pool__scroll pl-scroll">
      {COSTS.map((cost) => {
        const group = shown.filter((c) => c.cost === cost).sort((a, b) => a.name.localeCompare(b.name))
        if (!group.length) return null
        return (
          <div key={cost} className="pool__group">
            <div className="pool__cost" data-cost={cost}>
              <CoinIcon className="pl-icon pl-coin" />
              {cost}
            </div>
            <div className="pool__grid">
              {group.map((c) => (
                <PoolCard key={c.id} champion={c} onAdd={onAdd} />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** Champion art by use: the in-game planner portrait (pool) or card art (board), with fallbacks. */
export function ChampionArt({ champion, variant }: { champion: Champion; variant: 'portrait' | 'card' | 'icon' }) {
  const path =
    variant === 'portrait'
      ? (champion.plannerPortraitPath ?? champion.iconPath)
      : variant === 'card'
        ? (champion.plannerSplashPath ?? champion.splashPath ?? champion.iconPath)
        : champion.iconPath
  return path ? <img className={`art art--${variant}`} src={assetUrl(path)} alt="" draggable={false} /> : <span className="art art--empty" />
}

function PoolCard({ champion, onAdd }: { champion: Champion; onAdd: (id: string) => void }) {
  const { lk, onBoard } = usePlanner()
  const { begin } = useDnd()
  const tip = useTooltip()
  return (
    <div className="pool-card" data-cost={champion.cost} data-on-board={onBoard.has(champion.id) || undefined}>
      <button
        className="pool-card__frame"
        aria-label={`Add ${champion.name}`}
        {...tip({ kind: 'champion', id: champion.id })}
        onPointerDown={(e) =>
          begin(
            e,
            { kind: 'champion', championId: champion.id },
            <div className="pool-card pool-card--ghost" data-cost={champion.cost}>
              <span className="pool-card__frame">
                <span className="pool-card__art">
                  <ChampionArt champion={champion} variant="portrait" />
                </span>
              </span>
            </div>,
            () => onAdd(champion.id)
          )
        }
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') onAdd(champion.id)
        }}
      >
        <span className="pool-card__art">
          <ChampionArt champion={champion} variant="portrait" />
        </span>
        <span className="pool-card__traits">
          {champion.traits.map((t) => (
            <TraitIcon key={t} trait={lk.traits.get(t)} className="pool-card__trait" />
          ))}
        </span>
      </button>
      {champion.unlockable && (
        <span className="lock-badge" title="Unlockable">
          <LockIcon className="pl-icon" />
        </span>
      )}
      <span className="pool-card__name">{champion.name}</span>
    </div>
  )
}

/** Item groups, in order. Emblems are split into origins and classes (from trait.type). */
interface ItemGroup {
  key: string
  label: string
  test: (item: Item, traitType: (id: string | undefined) => Trait['type']) => boolean
}
const ITEM_GROUPS: ItemGroup[] = [
  { key: 'completed', label: 'Completed', test: (i) => i.kind === 'completed' },
  { key: 'emblem-origin', label: 'Emblems · Origins', test: (i, type) => i.kind === 'emblem' && type(i.trait) === 'origin' },
  { key: 'emblem-class', label: 'Emblems · Classes', test: (i, type) => i.kind === 'emblem' && type(i.trait) === 'class' },
  { key: 'emblem-other', label: 'Emblems · Other', test: (i, type) => i.kind === 'emblem' && !type(i.trait) },
  { key: 'radiant', label: 'Radiant', test: (i) => i.kind === 'radiant' },
  { key: 'artifact', label: 'Artifacts', test: (i) => i.kind === 'artifact' },
  { key: 'support', label: 'Support', test: (i) => i.kind === 'support' },
  { key: 'component', label: 'Components', test: (i) => i.kind === 'component' }
]

function ItemList({ showComponents, onPick }: { showComponents: boolean; onPick: (id: string) => void }) {
  const { set, lk } = usePlanner()
  const traitType = (id: string | undefined): Trait['type'] => (id ? lk.traits.get(id)?.type : undefined)
  // Emblems are sorted by their trait's name; everything else by item name.
  const sortName = (i: Item): string => (i.kind === 'emblem' && i.trait ? (lk.traits.get(i.trait)?.name ?? i.name) : i.name)
  return (
    <div className="pool__scroll pl-scroll">
      {ITEM_GROUPS.filter((g) => showComponents || g.key !== 'component').map((g) => {
        const items = set.items.filter((i) => g.test(i, traitType)).sort((a, b) => sortName(a).localeCompare(sortName(b)))
        if (!items.length) return null
        return (
          <div key={g.key} className="pool__group">
            <div className="pool__group-title">{g.label}</div>
            <div className="item-grid">
              {items.map((i) => (
                <ItemTile key={i.id} item={i} onPick={onPick} />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function ItemTile({ item, onPick }: { item: Item; onPick: (id: string) => void }) {
  const { selectedUid } = usePlanner()
  const { begin } = useDnd()
  const tip = useTooltip()
  const icon = item.iconPath ? <img src={assetUrl(item.iconPath)} alt="" draggable={false} /> : null
  return (
    <button
      className="item-tile"
      data-kind={item.kind}
      data-armed={selectedUid ? true : undefined}
      {...tip({ kind: 'item', id: item.id })}
      onPointerDown={(e) => begin(e, { kind: 'item', itemId: item.id }, <span className="item-tile__icon item-tile__icon--ghost">{icon}</span>, () => onPick(item.id))}
    >
      <span className="item-tile__icon">{icon}</span>
      <span className="item-tile__name">{item.name}</span>
    </button>
  )
}
