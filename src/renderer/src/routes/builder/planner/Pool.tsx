// Left panel: Champions / Items tabs, filter panel, and the scrolling pool of cards.

import { useMemo, useState } from 'react'
import { assetUrl } from '../../../lib/assets'
import type { Champion, ChampionCost, Item, ItemKind } from '../../../types'
import { emptyFilters, type Filters, filtersActive, type PoolTab, type UnlockMode, usePlanner } from './context'
import { useDnd } from './dnd'
import { ChevronRightIcon, CloseIcon, CoinIcon, FilterIcon, LockIcon, UnlockIcon } from './icons'
import { useTooltip } from './tooltip'
import { ChampionTooltip, ItemTooltip, TraitIcon } from './tooltips'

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
  const { filters, setFilters } = usePlanner()
  const [filterOpen, setFilterOpen] = useState(false)
  const [showComponents, setShowComponents] = useState(false)

  return (
    <section className="pool panel">
      <div className="pool__tabs" role="tablist">
        {(['champions', 'items'] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            className="pool__tab"
            onClick={() => setTab(t)}
          >
            {t === 'champions' ? 'Champions' : 'Items'}
          </button>
        ))}
      </div>

      {tab === 'champions' ? (
        <>
          <div className="pool__header">
            <button
              className="btn-outline pool__filter-btn"
              data-active={filtersActive(filters) || undefined}
              onClick={() => setFilterOpen((o) => !o)}
              aria-expanded={filterOpen}
            >
              <FilterIcon className="icon" />
              Filter
              {filtersActive(filters) && <span className="pool__filter-dot" />}
              <ChevronRightIcon className="icon icon--sm" />
            </button>
            {filtersActive(filters) && (
              <button className="btn-ghost" onClick={() => setFilters(emptyFilters())}>
                Clear filters
              </button>
            )}
            <UnlockSwitch
              hidden={filters.unlock === 'hide'}
              onToggle={() => setFilters({ ...filters, unlock: filters.unlock === 'hide' ? 'all' : 'hide' })}
            />
          </div>
          {filterOpen && <FilterPanel onClose={() => setFilterOpen(false)} />}
          <ChampionList onAdd={onAddChampion} />
        </>
      ) : (
        <>
          <div className="pool__header">
            <span className="pool__hint">Drag onto a unit, or select a unit then click an item.</span>
            <label className="check">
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

function UnlockSwitch({ hidden, onToggle }: { hidden: boolean; onToggle: () => void }) {
  return (
    <button
      className="switch"
      role="switch"
      aria-checked={hidden}
      title={hidden ? 'Unlockable champions hidden' : 'Hide unlockable champions'}
      onClick={onToggle}
    >
      <span className="switch__knob">{hidden ? <LockIcon className="icon icon--sm" /> : <UnlockIcon className="icon icon--sm" />}</span>
    </button>
  )
}

const COSTS: ChampionCost[] = [1, 2, 3, 4, 5, 7]

function matches(c: Champion, f: Filters): boolean {
  if (f.search && !c.name.toLowerCase().includes(f.search.toLowerCase())) return false
  if (f.costs.length && !f.costs.includes(c.cost)) return false
  if (f.traitId && !c.traits.includes(f.traitId)) return false
  if (f.unlock === 'hide' && c.unlockable) return false
  if (f.unlock === 'only' && !c.unlockable) return false
  return true
}

function FilterPanel({ onClose }: { onClose: () => void }) {
  const { set, filters, setFilters } = usePlanner()
  const traits = useMemo(
    () => set.traits.filter((t) => set.champions.some((c) => c.traits.includes(t.id))),
    [set]
  )
  const toggleCost = (cost: number): void =>
    setFilters({ ...filters, costs: filters.costs.includes(cost) ? filters.costs.filter((c) => c !== cost) : [...filters.costs, cost] })

  return (
    <div className="filter-panel" role="dialog" aria-label="Filters">
      <div className="filter-panel__row">
        <input
          className="input"
          type="search"
          placeholder="Search champions…"
          value={filters.search}
          autoFocus
          onChange={(e) => setFilters({ ...filters, search: e.target.value })}
        />
        <button className="icon-btn" onClick={onClose} title="Close filters">
          <CloseIcon className="icon" />
        </button>
      </div>
      <div className="filter-panel__label">Cost</div>
      <div className="chips">
        {COSTS.map((cost) => (
          <button
            key={cost}
            className="chip"
            data-cost={cost}
            aria-pressed={filters.costs.includes(cost)}
            onClick={() => toggleCost(cost)}
          >
            <CoinIcon className="icon icon--sm coin" />
            {cost}
          </button>
        ))}
      </div>
      <div className="filter-panel__label">Unlockables</div>
      <div className="chips">
        {(['all', 'hide', 'only'] as UnlockMode[]).map((m) => (
          <button key={m} className="chip" aria-pressed={filters.unlock === m} onClick={() => setFilters({ ...filters, unlock: m })}>
            {m === 'all' ? 'Show all' : m === 'hide' ? 'Hide unlockables' : 'Only unlockables'}
          </button>
        ))}
      </div>
      <div className="filter-panel__label">Trait</div>
      <div className="chips chips--traits">
        {traits.map((t) => (
          <button
            key={t.id}
            className="chip"
            aria-pressed={filters.traitId === t.id}
            onClick={() => setFilters({ ...filters, traitId: filters.traitId === t.id ? null : t.id })}
          >
            <TraitIcon trait={t} className="chip__icon" />
            {t.name}
          </button>
        ))}
      </div>
      <div className="filter-panel__footer">
        <button className="btn-outline btn-outline--sm" onClick={() => setFilters(emptyFilters())} disabled={!filtersActive(filters)}>
          Clear all filters
        </button>
      </div>
    </div>
  )
}

function ChampionList({ onAdd }: { onAdd: (id: string) => void }) {
  const { set, filters } = usePlanner()
  const shown = set.champions.filter((c) => matches(c, filters))
  if (!shown.length) return <div className="pool__empty">No champions match these filters.</div>
  return (
    <div className="pool__scroll scroll-gold">
      {COSTS.map((cost) => {
        const group = shown.filter((c) => c.cost === cost).sort((a, b) => a.name.localeCompare(b.name))
        if (!group.length) return null
        return (
          <div key={cost} className="pool__group">
            <div className="pool__cost" data-cost={cost}>
              <CoinIcon className="icon coin" />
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

export function ChampionArt({ champion, variant }: { champion: Champion; variant: 'tile' | 'splash' | 'icon' }) {
  const path =
    variant === 'splash'
      ? (champion.splashPath ?? champion.tilePath ?? champion.iconPath)
      : variant === 'tile'
        ? (champion.tilePath ?? champion.iconPath)
        : champion.iconPath
  return path ? <img className={`art art--${variant}`} src={assetUrl(path)} alt="" draggable={false} /> : <span className="art art--empty" />
}

function PoolCard({ champion, onAdd }: { champion: Champion; onAdd: (id: string) => void }) {
  const { lk } = usePlanner()
  const { begin } = useDnd()
  const tip = useTooltip()
  return (
    <div className="pool-card" data-cost={champion.cost}>
      <button
        className="pool-card__frame"
        aria-label={`Add ${champion.name}`}
        {...tip(() => <ChampionTooltip champion={champion} lk={lk} />)}
        onPointerDown={(e) =>
          begin(
            e,
            { kind: 'champion', championId: champion.id },
            <div className="pool-card__frame pool-card__frame--ghost" data-cost={champion.cost}>
              <ChampionArt champion={champion} variant="splash" />
            </div>,
            () => onAdd(champion.id)
          )
        }
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') onAdd(champion.id)
        }}
      >
        <ChampionArt champion={champion} variant="splash" />
        <span className="pool-card__traits">
          {champion.traits.map((t) => (
            <TraitIcon key={t} trait={lk.traits.get(t)} className="pool-card__trait" />
          ))}
        </span>
        {champion.unlockable && (
          <span className="lock-badge" title="Unlockable">
            <LockIcon className="icon" />
          </span>
        )}
      </button>
      <span className="pool-card__name">{champion.name}</span>
    </div>
  )
}

const ITEM_GROUPS: { kind: ItemKind; label: string }[] = [
  { kind: 'completed', label: 'Completed' },
  { kind: 'emblem', label: 'Emblems' },
  { kind: 'radiant', label: 'Radiant' },
  { kind: 'artifact', label: 'Artifacts' },
  { kind: 'support', label: 'Support' },
  { kind: 'component', label: 'Components' }
]

function ItemList({ showComponents, onPick }: { showComponents: boolean; onPick: (id: string) => void }) {
  const { set } = usePlanner()
  return (
    <div className="pool__scroll scroll-gold">
      {ITEM_GROUPS.filter((g) => showComponents || g.kind !== 'component').map((g) => {
        const items = set.items.filter((i) => i.kind === g.kind).sort((a, b) => a.name.localeCompare(b.name))
        if (!items.length) return null
        return (
          <div key={g.kind} className="pool__group">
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
  const { lk, selectedUid } = usePlanner()
  const { begin } = useDnd()
  const tip = useTooltip()
  const icon = item.iconPath ? <img src={assetUrl(item.iconPath)} alt="" draggable={false} /> : null
  return (
    <button
      className="item-tile"
      data-kind={item.kind}
      data-armed={selectedUid ? true : undefined}
      {...tip(() => <ItemTooltip item={item} lk={lk} />)}
      onPointerDown={(e) => begin(e, { kind: 'item', itemId: item.id }, <span className="item-tile item-tile--ghost">{icon}</span>, () => onPick(item.id))}
    >
      <span className="item-tile__icon">{icon}</span>
      <span className="item-tile__name">{item.name}</span>
    </button>
  )
}
