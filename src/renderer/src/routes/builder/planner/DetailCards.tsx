// The Team builder's second row: Item priority, Strong augments, How to play, Comp stats.
// Everything here is saved with the comp and shown on the Comp overview.

import { useState } from 'react'
import { ConditionChip } from '../../../components/ConditionChip'
import { AugmentTile, ChampionArt, ItemIcon, TierTile } from '../../../components/game'
import { ChevronRight, Grip, Plus, X } from '../../../components/icons'
import { Select } from '../../../components/Select'
import { useTextTip, useTooltip } from '../../../components/tooltip'
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  MAX_PRIORITY_ITEMS,
  PLAY_RATE_LABEL,
  PLAY_RATES,
  SPEED_LABEL,
  SPEEDS
} from '../../../lib/comp-format'
import { timeAgo, useMinuteTick } from '../../../lib/time'
import { COMP_TIERS, type Champion, type ItemPriorityRow } from '../../../types'
import { type Details, parseStat, STAT_FIELDS } from './comp'
import { usePlanner } from './context'
import { useDnd } from './dnd'
import { AugmentPicker, ChampionPicker, ConditionPicker, ItemPicker } from './Pickers'

// ---------- Item priority ----------

export function ItemPriorityCard() {
  const { doc, dispatch, lk, addRowItem } = usePlanner()
  const [picker, setPicker] = useState<{ kind: 'champion' } | { kind: 'item'; row: number } | null>(null)

  // Champions on the board without a row yet (each champion once).
  const candidates = [...new Set(doc.units.map((u) => u.championId))]
    .filter((id) => !doc.itemPriority.some((r) => r.championId === id))
    .map((id) => lk.champions.get(id))
    .filter((c): c is Champion => !!c)
    .sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name))

  return (
    <section className="card prio" aria-label="Item priority">
      <div className="card__head">
        <h2 className="card__title">Item priority</h2>
        <span className="card__meta">Best first</span>
      </div>
      <div className="prio__rows scroll-area">
        {doc.itemPriority.map((row, i) => (
          <PriorityRow key={row.championId} row={row} index={i} onPickItem={() => setPicker({ kind: 'item', row: i })} />
        ))}
        <button className="btn btn--dashed btn--block prio__add" onClick={() => setPicker({ kind: 'champion' })}>
          <Plus />
          Add a champion row
        </button>
      </div>
      {picker?.kind === 'champion' && (
        <ChampionPicker
          champions={candidates}
          onPick={(id) => {
            dispatch({ type: 'addRow', championId: id })
            setPicker(null)
          }}
          onClose={() => setPicker(null)}
        />
      )}
      {picker?.kind === 'item' && (
        <ItemPicker
          title={`Item for ${lk.champions.get(doc.itemPriority[picker.row]?.championId ?? '')?.name ?? 'this champion'}`}
          onPick={(id) => {
            addRowItem(picker.row, id)
            setPicker(null)
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </section>
  )
}

function PriorityRow({ row, index, onPickItem }: { row: ItemPriorityRow; index: number; onPickItem: () => void }) {
  const { lk, doc, dispatch } = usePlanner()
  const { begin, hoverKey, dragging } = useDnd()
  const tip = useTooltip()
  const textTip = useTextTip()
  const champion = lk.champions.get(row.championId)
  if (!champion) return null
  const units = doc.units.filter((u) => u.championId === row.championId)
  const onBoard = units.length > 0
  const carry = units.some((u) => u.carry)
  const role = !onBoard ? 'Not on board' : carry ? 'Carry' : units.some((u) => u.core) ? 'Core' : (champion.role ?? 'Flex')
  const accepting = dragging && (dragging.payload.kind === 'item' || dragging.payload.kind === 'row')

  return (
    <div
      className="prow"
      data-drop="row"
      data-row={index}
      data-off={!onBoard || undefined}
      data-hover={(accepting && hoverKey === `row:${index}`) || undefined}
    >
      <button
        className="prow__grip"
        aria-label={`Reorder ${champion.name}'s row`}
        {...textTip('Drag to reorder')}
        onPointerDown={(e) =>
          begin(
            e,
            { kind: 'row', row: index },
            <span className="prow prow--ghost">
              <span className="prow__portrait" data-cost={champion.cost}>
                <ChampionArt champion={champion} variant="portrait" />
              </span>
              <span className="prow__name">{champion.name}</span>
            </span>
          )
        }
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') dispatch({ type: 'moveRow', from: index, to: index - 1 })
          if (e.key === 'ArrowDown') dispatch({ type: 'moveRow', from: index, to: index + 1 })
        }}
      >
        <Grip />
      </button>
      <span className="prow__portrait" data-cost={champion.cost} {...tip({ kind: 'champion', id: champion.id })}>
        <ChampionArt champion={champion} variant="portrait" />
      </span>
      <span className="prow__who">
        <span className="prow__name truncate">{champion.name}</span>
        <span className="prow__role truncate" data-carry={(index === 0 && carry) || undefined}>
          {role}
        </span>
      </span>
      <span className="prow__items">
        {row.itemIds.map((id, i) => {
          const item = lk.items.get(id)
          return (
            <span key={`${id}-${i}`} className="prow__step">
              {i > 0 && <ChevronRight className="prow__arrow" />}
              <button
                className="prow__item"
                aria-label={`Remove ${item?.name ?? id}`}
                {...tip({ kind: 'item', id })}
                onClick={() => dispatch({ type: 'removeRowItem', row: index, index: i })}
              >
                <ItemIcon item={item} />
              </button>
            </span>
          )
        })}
        {row.itemIds.length < MAX_PRIORITY_ITEMS && (
          <span className="prow__step">
            {row.itemIds.length > 0 && <ChevronRight className="prow__arrow" />}
            <button className="prow__empty" aria-label="Add an item" {...textTip('Add an item, or drag one here')} onClick={onPickItem}>
              <Plus />
            </button>
          </span>
        )}
      </span>
      <button className="prow__remove icon-btn icon-btn--sm icon-btn--bare" aria-label={`Remove ${champion.name}'s row`} onClick={() => dispatch({ type: 'removeRow', row: index })}>
        <X />
      </button>
    </div>
  )
}

// ---------- Strong augments ----------

export function AugmentsCard() {
  const { doc, dispatch, augments } = usePlanner()
  const [open, setOpen] = useState(false)
  const tip = useTooltip()
  const textTip = useTextTip()
  const chosen = doc.augments.map((id) => augments.get(id)).filter((a) => !!a)
  return (
    <section className="card augs" aria-label="Strong augments">
      <div className="card__head">
        <h2 className="card__title">Strong augments</h2>
        <button className="icon-btn icon-btn--sm augs__add" aria-label="Add augments" {...textTip('Add augments')} onClick={() => setOpen(true)}>
          <Plus />
        </button>
      </div>
      <div className="augs__grid scroll-area">
        {chosen.length === 0 && (
          <button className="btn btn--dashed augs__empty" onClick={() => setOpen(true)}>
            <Plus /> Add augments that suit this comp
          </button>
        )}
        {chosen.map((a) => (
          <AugmentTile
            key={a.id}
            augment={a}
            label={`Remove ${a.name}`}
            tip={tip({ kind: 'augment', id: a.id })}
            onClick={() => dispatch({ type: 'toggleAugment', id: a.id })}
          />
        ))}
      </div>
      <div className="legend augs__legend">
        {(['prismatic', 'gold', 'silver'] as const).map((l) => (
          <span key={l} className="legend__item">
            <span className="legend__swatch" data-level={l} />
            {l[0].toUpperCase() + l.slice(1)}
          </span>
        ))}
      </div>
      {open && <AugmentPicker selected={doc.augments} onToggle={(id) => dispatch({ type: 'toggleAugment', id })} onClose={() => setOpen(false)} />}
    </section>
  )
}

// ---------- How to play ----------

export function HowToPlayCard({ details, setDetails }: { details: Details; setDetails: (d: Details) => void }) {
  const { doc, dispatch } = usePlanner()
  const [picking, setPicking] = useState(false)
  const now = useMinuteTick()
  const edited = timeAgo(details.notesEditedAt, now)
  return (
    <section className="card howto" aria-label="How to play">
      <div className="card__head">
        <h2 className="card__title">How to play</h2>
        {edited && <span className="card__meta">Edited {edited}</span>}
      </div>
      <div className="howto__when">
        <span className="label">Play when</span>
        {doc.conditions.map((c, i) => (
          <ConditionChip key={`${c.type}:${c.id}`} condition={c} onRemove={() => dispatch({ type: 'removeCondition', index: i })} />
        ))}
        <button className="chip howto__add" onClick={() => setPicking(true)}>
          <Plus /> Add condition
        </button>
      </div>
      <textarea
        className="field howto__notes"
        placeholder="How to play this comp: what to open, when to level and roll, what to hold."
        value={details.notes}
        aria-label="How to play notes"
        onChange={(e) => setDetails({ ...details, notes: e.target.value, notesEditedAt: new Date().toISOString() })}
      />
      {picking && <ConditionPicker existing={doc.conditions} onAdd={(c) => dispatch({ type: 'addCondition', condition: c })} onClose={() => setPicking(false)} />}
    </section>
  )
}

// ---------- Comp stats ----------

export function CompStatsCard({ details, setDetails }: { details: Details; setDetails: (d: Details) => void }) {
  const { doc, dispatch } = usePlanner()
  return (
    <section className="card stats" aria-label="Comp stats">
      <div className="card__head">
        <h2 className="card__title">Comp stats</h2>
      </div>
      <div className="stats__line">
        <span className="label">Tier</span>
        <span className="stats__tiers" role="radiogroup" aria-label="Tier">
          {COMP_TIERS.map((t) => (
            <button key={t} className="tier-pick" role="radio" aria-checked={doc.tier === t} data-tier-letter={t} onClick={() => dispatch({ type: 'setTier', tier: t })}>
              <TierTile tier={t} />
            </button>
          ))}
        </span>
      </div>
      <div className="stats__line">
        <span className="label">Playstyle</span>
        <span className="stats__selects">
          <Select
            label="Speed"
            placeholder="Speed"
            value={doc.playstyle.speed}
            options={SPEEDS.map((s) => ({ value: s, label: SPEED_LABEL[s] }))}
            onChange={(speed) => dispatch({ type: 'setPlaystyle', playstyle: { ...doc.playstyle, speed } })}
          />
          <Select
            label="Difficulty"
            placeholder="Difficulty"
            value={doc.playstyle.difficulty}
            options={DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_LABEL[d] }))}
            onChange={(difficulty) => dispatch({ type: 'setPlaystyle', playstyle: { ...doc.playstyle, difficulty } })}
          />
        </span>
      </div>
      <div className="stats__fields">
        {STAT_FIELDS.map((f) => {
          const invalid = parseStat(details[f.key], f) === undefined
          return (
            <label key={f.key} className="stats__field">
              <span className="label">{f.label}</span>
              <input
                className="field field--mono"
                inputMode="decimal"
                placeholder={f.key === 'avgPlace' ? '4.50' : '50'}
                value={details[f.key]}
                aria-invalid={invalid || undefined}
                title={invalid ? `${f.min}–${f.max}` : undefined}
                onChange={(e) => setDetails({ ...details, [f.key]: e.target.value })}
                onBlur={() => {
                  const v = parseStat(details[f.key], f)
                  // Tidy valid numbers ("4.5" -> "4.50"); leave invalid text for the user to fix.
                  if (v !== undefined && v !== null && f.key === 'avgPlace') setDetails({ ...details, avgPlace: v.toFixed(2) })
                }}
              />
              {f.key !== 'avgPlace' && <span className="stats__unit mono">%</span>}
            </label>
          )
        })}
      </div>
      <div className="stats__rate">
        <span className="label">Play rate</span>
        <span className="seg seg--block" role="radiogroup" aria-label="Play rate">
          {PLAY_RATES.map((r) => (
            <button
              key={r}
              className="seg__opt"
              role="radio"
              aria-checked={doc.playRate === r}
              onClick={() => dispatch({ type: 'setPlayRate', playRate: doc.playRate === r ? null : r })}
            >
              {PLAY_RATE_LABEL[r]}
            </button>
          ))}
        </span>
      </div>
      <p className="card__foot-note">Starts from MetaTFT numbers. Your edits win.</p>
    </section>
  )
}
