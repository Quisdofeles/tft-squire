// Picker modals for the Guide and Conditions cards (meta comps, dev mode) and the Item priority /
// Exodia cards (every comp): champions, items and augments. Each stays open so several can be picked in a row: clicking a pick adds it, clicking
// a chosen one (marked) takes it out again, Done (or Escape / the backdrop) closes.

import { useState } from 'react'
import { AugmentTile, ChampionArt, ItemIcon } from '../../../components/game'
import { Search } from '../../../components/icons'
import { Modal } from '../../../components/Modal'
import { SegPill } from '../../../components/SegPill'
import { useTooltip } from '../../../components/tooltip'
import type { AugmentTier, Item, ItemKind } from '../../../types'
import { usePlanner } from './context'

function SearchField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="search">
      <Search />
      <input className="field" type="search" autoFocus placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

const byName = <T extends { name: string }>(a: T, b: T): number => a.name.localeCompare(b.name)
const matches = (name: string, q: string): boolean => !q.trim() || name.toLowerCase().includes(q.trim().toLowerCase())

function DoneFooter({ count, max, onClose }: { count: number; max?: number; onClose: () => void }) {
  return (
    <>
      <span className="picker__count mono">
        {count}
        {max !== undefined ? ` / ${max}` : ''} chosen
      </span>
      <button className="btn btn--primary" onClick={onClose}>
        Done
      </button>
    </>
  )
}

// ---------- items ----------

/** Every kind of item, the most used first (components, completed items, artifacts), then the rest. */
const ITEM_GROUPS: { kind: ItemKind; label: string }[] = [
  { kind: 'component', label: 'Components' },
  { kind: 'completed', label: 'Completed items' },
  { kind: 'artifact', label: 'Artifacts' },
  { kind: 'emblem', label: 'Emblems' },
  { kind: 'radiant', label: 'Radiants' },
  { kind: 'support', label: 'Support items' }
]

/** `max`: no more picks once that many are chosen (a chosen one can still be taken out). */
export function ItemPicker({ title, selected, onToggle, onClose, max }: { title: string; selected: string[]; onToggle: (id: string) => void; onClose: () => void; max?: number }) {
  const { set } = usePlanner()
  const [q, setQ] = useState('')
  const full = max !== undefined && selected.length >= max
  const known = new Set(ITEM_GROUPS.map((g) => g.kind))
  // Any kind the game data adds later still shows, last. Consumables never: they can't be held.
  const groups: { label: string; items: Item[] }[] = [
    ...ITEM_GROUPS.map((g) => ({ label: g.label, items: set.items.filter((i) => i.kind === g.kind) })),
    { label: 'Other items', items: set.items.filter((i) => !known.has(i.kind) && i.kind !== 'consumable') }
  ]
    .map((g) => ({ ...g, items: g.items.filter((i) => matches(i.name, q)).sort(byName) }))
    .filter((g) => g.items.length)
  return (
    <Modal title={title} onClose={onClose} size="lg" footer={<DoneFooter count={selected.length} max={max} onClose={onClose} />}>
      <SearchField value={q} onChange={setQ} placeholder="Search items" />
      <div className="picker__groups scroll-area">
        {groups.length === 0 && <p className="empty-note">No items match.</p>}
        {groups.map((g) => (
          <section key={g.label} className="picker__group" aria-label={g.label}>
            <h3 className="picker__heading">{g.label}</h3>
            <div className="picker__grid picker__grid--items">
              {g.items.map((i) => {
                const on = selected.includes(i.id)
                return (
                  <button key={i.id} className="item-tile picker__pick" aria-pressed={on} aria-label={`${on ? 'Remove' : 'Add'} ${i.name}`} disabled={!on && full} onClick={() => onToggle(i.id)}>
                    <ItemIcon item={i} />
                  </button>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </Modal>
  )
}

// ---------- augments ----------

const TIERS: { key: AugmentTier | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'silver', label: 'Silver' },
  { key: 'gold', label: 'Gold' },
  { key: 'prismatic', label: 'Prismatic' }
]

export function AugmentPicker({ title, selected, onToggle, onClose }: { title: string; selected: string[]; onToggle: (id: string) => void; onClose: () => void }) {
  const { set } = usePlanner()
  const tip = useTooltip()
  const [q, setQ] = useState('')
  const [tier, setTier] = useState<AugmentTier | 'all'>('all')
  const list = set.augments.filter((a) => (tier === 'all' || a.tier === tier) && matches(a.name, q)).sort(byName)
  return (
    <Modal title={title} onClose={onClose} size="lg" footer={<DoneFooter count={selected.length} onClose={onClose} />}>
      <SearchField value={q} onChange={setQ} placeholder="Search augments" />
      <div className="seg" role="radiogroup" aria-label="Augment tier">
        <SegPill />
        {TIERS.map((t) => (
          <button key={t.key} className="seg__opt" role="radio" aria-checked={tier === t.key} onClick={() => setTier(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="picker__grid picker__grid--augments scroll-area">
        {list.length === 0 && <p className="empty-note">No augments match.</p>}
        {list.map((a) => (
          <AugmentTile
            key={a.id}
            augment={a}
            size="sm"
            selected={selected.includes(a.id)}
            label={`${selected.includes(a.id) ? 'Remove' : 'Add'} ${a.name}`}
            tip={tip({ kind: 'augment', id: a.id })}
            onClick={() => onToggle(a.id)}
          />
        ))}
      </div>
    </Modal>
  )
}

// ---------- champions ----------

/** Every champion in the set, by cost then name. `max`: no more picks once that many are chosen. */
export function ChampionPicker({
  title,
  selected,
  onToggle,
  onClose,
  max
}: {
  title: string
  selected: string[]
  onToggle: (id: string) => void
  onClose: () => void
  max?: number
}) {
  const { set } = usePlanner()
  const [q, setQ] = useState('')
  const full = max !== undefined && selected.length >= max
  const list = set.champions.filter((c) => matches(c.name, q)).sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name))
  return (
    <Modal title={title} onClose={onClose} size="lg" footer={<DoneFooter count={selected.length} max={max} onClose={onClose} />}>
      <SearchField value={q} onChange={setQ} placeholder="Search champions" />
      <div className="picker__grid picker__grid--champions scroll-area">
        {list.length === 0 && <p className="empty-note">No champions match.</p>}
        {list.map((c) => {
          const on = selected.includes(c.id)
          return (
            <button
              key={c.id}
              className="picker__champion"
              data-cost={c.cost}
              aria-pressed={on}
              aria-label={`${on ? 'Remove' : 'Add'} ${c.name}`}
              disabled={!on && full}
              onClick={() => onToggle(c.id)}
            >
              <span className="picker__champion-art">
                <ChampionArt champion={c} variant="portrait" />
              </span>
              <span className="truncate">{c.name}</span>
            </button>
          )
        })}
      </div>
    </Modal>
  )
}
