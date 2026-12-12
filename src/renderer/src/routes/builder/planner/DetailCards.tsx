// The Team builder's detail cards: Item priority and Exodia (side by side under the board) and
// Comp stats (under the pool). All have fixed sizes from the layout; their content adapts.
//
// Item priority and Exodia are hand-picked item lists (comp format 10), for every comp: the
// title with a + on the right (it opens the item picker: every kind of item, components,
// completed items and artifacts first), the items in one row below. Drag an item to reorder it
// (Alt+Left / Alt+Right on the keyboard), click it (or its small × on hover) to remove it: the
// same as every editable chip list (components/edit-chips.tsx: the Guide, Conditions).
// Item priority holds MAX_ITEM_PRIORITY items with small arrows between them; Exodia holds
// MAX_EXODIA. The icons shrink to fit the row, the card never grows. Items equipped on the board
// have nothing to do with either list. The Guide and Conditions cards (meta comps) are in
// MetaCards.tsx.

import { useState } from 'react'
import { ItemIcon, StatusHex } from '../../../components/game'
import { EditChip, useReorder } from '../../../components/edit-chips'
import { Plus } from '../../../components/icons'
import { SegPill } from '../../../components/SegPill'
import { useTextTip } from '../../../components/tooltip'
import { MAX_EXODIA, MAX_ITEM_PRIORITY, PLAY_RATE_LABEL, PLAY_RATES, SPEED_LABEL, SPEEDS, TREND_LABEL } from '../../../lib/comp-format'
import { COMP_TIERS, COMP_TRENDS } from '../../../types'
import { type Details, parseStat, STAT_FIELDS } from './comp'
import { usePlanner } from './context'
import { ItemPicker } from './Pickers'

// ---------- Item priority / Exodia ----------

function ItemListCard({
  title,
  className,
  ids,
  max,
  arrows,
  empty,
  onChange
}: {
  title: string
  className: string
  ids: string[]
  max: number
  /** Small arrows between the items (an order to build them in). */
  arrows?: boolean
  empty: string
  onChange: (next: string[]) => void
}) {
  const { lk } = usePlanner()
  const textTip = useTextTip()
  const [picking, setPicking] = useState(false)
  const list = useReorder<HTMLOListElement>(ids, onChange)
  const remove = (id: string): void => onChange(ids.filter((x) => x !== id))
  const full = ids.length >= max
  return (
    <section className={`card item-list-card ${className}`} aria-label={title}>
      <div className="card__head item-list-card__head">
        <h2 className="card__title">{title}</h2>
        <span className="item-list-card__count mono">
          {ids.length} / {max}
        </span>
        {!full && (
          <button type="button" className="icon-btn icon-btn--sm meta-add" aria-label={`Add items to ${title}`} {...textTip(`Add items to ${title}`)} onClick={() => setPicking(true)}>
            <Plus />
          </button>
        )}
      </div>
      {ids.length === 0 ? (
        <p className="empty-note item-list-card__empty truncate">{empty}</p>
      ) : (
        <ol ref={list.ref} className="item-path item-list" data-arrows={arrows || undefined} data-max={max} aria-label={`${title}, in order`}>
          {list.shown.map((id, i) => {
            const item = lk.items.get(id)
            return (
              <li key={id} className="item-path__step item-list__step">
                {arrows && i > 0 && <ItemArrow />}
                <EditChip id={id} label={item?.name ?? id} className="item-list__chip" list={list} onRemove={() => remove(id)}>
                  <span className="item-path__item">
                    <ItemIcon item={item} />
                  </span>
                </EditChip>
              </li>
            )
          })}
        </ol>
      )}
      {picking && (
        <ItemPicker
          title={`${title}: items`}
          selected={ids}
          max={max}
          onToggle={(id) => onChange(ids.includes(id) ? ids.filter((x) => x !== id) : ids.length < max ? [...ids, id] : ids)}
          onClose={() => setPicking(false)}
        />
      )}
    </section>
  )
}

/** The items to build, in order (picked by hand). */
export function ItemPriorityCard() {
  const { doc, dispatch } = usePlanner()
  return (
    <ItemListCard
      title="Item priority"
      className="prio"
      ids={doc.itemPriority}
      max={MAX_ITEM_PRIORITY}
      arrows
      empty="Add the items to build, in order."
      onChange={(itemIds) => dispatch({ type: 'setItemPriority', itemIds })}
    />
  )
}

/** Items that are extremely strong in this comp (artifacts, radiants...). */
export function ExodiaCard() {
  const { doc, dispatch } = usePlanner()
  return (
    <ItemListCard
      title="Exodia"
      className="exodia"
      ids={doc.exodia}
      max={MAX_EXODIA}
      empty="Items that are extremely strong here."
      onChange={(itemIds) => dispatch({ type: 'setExodia', itemIds })}
    />
  )
}

/** The small filled triangle between Item priority steps. */
export function ItemArrow() {
  return (
    <svg className="item-path__arrow" viewBox="0 0 24 24" aria-hidden>
      <path d="M8 5l10 7-10 7z" />
    </svg>
  )
}

// ---------- Comp stats ----------

export function CompStatsCard({ details, setDetails }: { details: Details; setDetails: (d: Details) => void }) {
  const textTip = useTextTip()
  const { doc, dispatch } = usePlanner()
  return (
    <section className="card stats" aria-label="Comp stats">
      <div className="card__head">
        <h2 className="card__title">Comp stats</h2>
      </div>
      <div className="stats__line">
        <span className="stats__label">Tier</span>
        <span className="stats__tiers" role="radiogroup" aria-label="Tier">
          {COMP_TIERS.map((t) => (
            <button key={t} className="tier-pick" role="radio" aria-checked={doc.tier === t} data-tier-letter={t} onClick={() => dispatch({ type: 'setTier', tier: t })}>
              {t}
            </button>
          ))}
        </span>
      </div>
      <div className="stats__group">
        <span className="stats__label">Playstyle</span>
        {/* Two rows of three, one control: only one can be on. Click the active one to clear it. */}
        <span className="seg seg--block seg--grid stats__seg" role="radiogroup" aria-label="Playstyle">
          <SegPill />
          {SPEEDS.map((sp) => (
            <button
              key={sp}
              className="seg__opt"
              role="radio"
              aria-checked={doc.playstyle.speed === sp}
              onClick={() => dispatch({ type: 'setPlaystyle', playstyle: { ...doc.playstyle, speed: doc.playstyle.speed === sp ? null : sp } })}
            >
              <span className="truncate">{SPEED_LABEL[sp]}</span>
            </button>
          ))}
        </span>
      </div>
      <div className="stats__group" data-inline>
        <span className="stats__label">Trend</span>
        <span className="seg seg--block stats__seg" role="radiogroup" aria-label="Trend">
          <SegPill />
          {COMP_TRENDS.map((t) => (
            <button
              key={t}
              className="seg__opt trend-opt"
              role="radio"
              aria-checked={doc.trend === t}
              data-trend={t}
              onClick={() => dispatch({ type: 'setTrend', trend: doc.trend === t ? null : t })}
            >
              <StatusHex trend={t} bare />
              {TREND_LABEL[t]}
            </button>
          ))}
        </span>
      </div>
      <div className="stats__fields">
        {STAT_FIELDS.map((f) => {
          const invalid = parseStat(details[f.key], f) === undefined
          return (
            <label key={f.key} className="stats__field">
              <span className="stats__label">{f.label}</span>
              <input
                className="field field--mono"
                inputMode="decimal"
                placeholder={f.key === 'avgPlace' ? '4.50' : '50'}
                value={details[f.key]}
                aria-invalid={invalid || undefined}
                {...(invalid ? textTip(`Between ${f.min} and ${f.max}`) : {})}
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
      <div className="stats__group" data-inline>
        <span className="stats__label">Play rate</span>
        <span className="seg seg--block stats__seg" role="radiogroup" aria-label="Play rate">
          <SegPill />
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
    </section>
  )
}
