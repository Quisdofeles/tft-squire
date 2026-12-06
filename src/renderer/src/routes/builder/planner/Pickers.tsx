// Picker modals for the Team builder's second row: items (Item priority), augments (Strong
// augments), "play when" conditions (How to play), and champions (a new Item priority row).

import { useMemo, useState } from 'react'
import { SegPill } from '../../../components/SegPill'
import { ConditionIcon } from '../../../components/ConditionChip'
import { AugmentTile, ChampionArt, ItemIcon } from '../../../components/game'
import { Search } from '../../../components/icons'
import { Modal } from '../../../components/Modal'
import { useTooltip } from '../../../components/tooltip'
import { CONDITION_LABEL, CONDITION_TYPES } from '../../../lib/comp-format'
import type { AugmentTier, Champion, CompCondition, ConditionType, Item } from '../../../types'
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

// ---------- items ----------

const ITEM_PICK_KINDS: { key: Item['kind'] | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'completed', label: 'Craftable' },
  { key: 'radiant', label: 'Radiant' },
  { key: 'artifact', label: 'Artifact' },
  { key: 'emblem', label: 'Emblem' },
  { key: 'support', label: 'Support' }
]

export function ItemPicker({ title, onPick, onClose }: { title: string; onPick: (itemId: string) => void; onClose: () => void }) {
  const { set } = usePlanner()
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<Item['kind'] | 'all'>('completed')
  const items = set.items
    .filter((i) => i.kind !== 'component')
    .filter((i) => (q ? i.name.toLowerCase().includes(q.trim().toLowerCase()) : kind === 'all' || i.kind === kind))
    .sort(byName)
  return (
    <Modal title={title} onClose={onClose} size="lg">
      <SearchField value={q} onChange={setQ} placeholder="Search items" />
      <div className="picker__chips">
        {ITEM_PICK_KINDS.map((k) => (
          <button key={k.key} className="chip" aria-pressed={!q && kind === k.key} onClick={() => {
              setQ('')
              setKind(k.key)
            }}>
            {k.label}
          </button>
        ))}
      </div>
      <div className="picker__grid picker__grid--items scroll-area">
        {items.length === 0 && <p className="empty-note">No items match.</p>}
        {items.map((i) => (
          <button key={i.id} className="item-tile" aria-label={i.name} onClick={() => onPick(i.id)}>
            <ItemIcon item={i} />
          </button>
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

export function AugmentPicker({ selected, onToggle, onClose }: { selected: string[]; onToggle: (id: string) => void; onClose: () => void }) {
  const { set } = usePlanner()
  const tip = useTooltip()
  const [q, setQ] = useState('')
  const [tier, setTier] = useState<AugmentTier | 'all'>('all')
  const query = q.trim().toLowerCase()
  const list = set.augments
    .filter((a) => (tier === 'all' || a.tier === tier) && (!query || a.name.toLowerCase().includes(query)))
    .sort(byName)
  return (
    <Modal
      title="Strong augments"
      onClose={onClose}
      size="lg"
      footer={
        <>
          <span className="picker__count mono">{selected.length} chosen</span>
          <button className="btn btn--primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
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

// ---------- conditions ----------

export function ConditionPicker({ existing, onAdd, onClose }: { existing: CompCondition[]; onAdd: (c: CompCondition) => void; onClose: () => void }) {
  const { set, augments } = usePlanner()
  const tip = useTooltip()
  const [type, setType] = useState<ConditionType>('opener')
  const [q, setQ] = useState('')
  const query = q.trim().toLowerCase()
  const match = (name: string): boolean => !query || name.toLowerCase().includes(query)
  const taken = (id: string): boolean => existing.some((c) => c.type === type && c.id === id)

  const options = useMemo(() => {
    switch (type) {
      case 'opener':
        // Openers are traits shared by at least two champions.
        return set.traits.filter((t) => set.champions.filter((c) => c.traits.includes(t.id)).length > 1).sort(byName)
      case 'augment':
        return [...augments.values()].sort(byName)
      case 'emblem':
        return set.items.filter((i) => i.kind === 'emblem').sort(byName)
      case 'artifact':
        return set.items.filter((i) => i.kind === 'artifact').sort(byName)
    }
  }, [type, set, augments])

  return (
    <Modal title="Add condition" onClose={onClose} size="lg">
      <div className="seg" role="radiogroup" aria-label="Condition type">
        <SegPill />
        {CONDITION_TYPES.map((t) => (
          <button key={t} className="seg__opt" role="radio" aria-checked={type === t} onClick={() => setType(t)}>
            {CONDITION_LABEL[t]}
          </button>
        ))}
      </div>
      <SearchField value={q} onChange={setQ} placeholder={`Search ${CONDITION_LABEL[type].toLowerCase()}s`} />
      <div className="picker__list scroll-area">
        {options
          .filter((o) => match(o.name))
          .map((o) => {
            const tipDesc =
              type === 'opener'
                ? tip({ kind: 'trait', id: o.id })
                : type === 'augment'
                  ? tip({ kind: 'augment', id: o.id })
                  : {}
            return (
              <button
                key={o.id}
                className="picker__option"
                disabled={taken(o.id)}
                {...tipDesc}
                onClick={() => {
                  onAdd({ type, id: o.id })
                  onClose()
                }}
              >
                <ConditionIcon condition={{ type, id: o.id }} />
                <span className="truncate">{o.name}</span>
              </button>
            )
          })}
      </div>
    </Modal>
  )
}

// ---------- champions ----------

export function ChampionPicker({
  champions,
  onPick,
  onClose,
  title = 'Add a champion row',
  empty = 'Every champion on the board already has a row. Add champions to the board first.'
}: {
  champions: Champion[]
  onPick: (id: string) => void
  onClose: () => void
  title?: string
  empty?: string
}) {
  return (
    <Modal title={title} onClose={onClose} size={champions.length > 12 ? 'lg' : 'sm'}>
      {champions.length === 0 ? (
        <p className="empty-note">{empty}</p>
      ) : (
        <div className="picker__grid picker__grid--champions scroll-area">
          {champions.map((c) => (
            <button key={c.id} className="picker__champion" data-cost={c.cost} aria-label={c.name} onClick={() => onPick(c.id)}>
              <span className="picker__champion-art">
                <ChampionArt champion={c} variant="portrait" />
              </span>
              <span className="truncate">{c.name}</span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  )
}
