// The Team builder's detail cards: Item priority (under the board) and Comp stats (under the
// pool). Both have fixed sizes from the layout; their content adapts to them.
//
// Strong augments, How to play (conditions + notes) and the Overview details dialog were taken
// out of the builder in Layout round 2; their data stays in the comp files and on the Comp
// overview until a new editor for them is added (OverviewDetails.tsx and Pickers.tsx are kept
// for that, but aren't shown anywhere right now).

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ItemIcon, StatusHex } from '../../../components/game'
import { useTextTip } from '../../../components/tooltip'
import { deriveItemPriority, pickItemPriority, PLAY_RATE_LABEL, PLAY_RATES, SPEED_LABEL, SPEEDS, TREND_LABEL } from '../../../lib/comp-format'
import { COMP_TIERS, COMP_TRENDS } from '../../../types'
import { type Details, parseStat, STAT_FIELDS } from './comp'
import { usePlanner } from './context'

// ---------- Item priority ----------

/**
 * The items already equipped on the board, as one row of icons with small arrows between them
 * (like TFT Academy). At most 9 (pickItemPriority: the carry's items first, then at least 3 tank
 * and 3 damage items when the comp has them, then board order); more show as a "+N" button that
 * opens the full ordered list. Fixed size: the icons scale with the card, never the other way.
 * Nothing to edit here; it follows the board live.
 */
export function ItemPriorityCard() {
  const { doc, lk } = usePlanner()
  const all = deriveItemPriority(doc.units)
  const shown = pickItemPriority(doc.units, all, (id) => lk.items.get(id)?.tag)
  const hidden = all.length - shown.length
  const [open, setOpen] = useState(false)
  const more = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!hidden) setOpen(false)
  }, [hidden])
  return (
    <section className="card prio" aria-label="Item priority">
      <h2 className="card__title">Item priority</h2>
      {shown.length === 0 ? (
        <p className="empty-note prio__empty truncate">Items on your units show here, the carry's first.</p>
      ) : (
        <ol className="item-path prio__items" aria-label="Items in priority order">
          {shown.map((id, i) => {
            const item = lk.items.get(id)
            return (
              <li key={id} className="item-path__step" data-tag={item?.tag ?? 'utility'}>
                {i > 0 && <ItemArrow />}
                <span className="item-path__item">
                  <ItemIcon item={item} />
                </span>
              </li>
            )
          })}
          {hidden > 0 && (
            <li className="item-path__step prio__more-step">
              <button
                ref={more}
                className="chip prio__more mono"
                aria-label={`Show all ${all.length} items`}
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
              >
                +{hidden}
              </button>
            </li>
          )}
        </ol>
      )}
      {open && more.current && <PriorityPopover anchor={more.current} ids={all} onClose={() => setOpen(false)} />}
    </section>
  )
}

/** The full ordered list, in a small glass popover above the "+N" button (portal on <body>). */
function PriorityPopover({ anchor, ids, onClose }: { anchor: HTMLElement; ids: string[]; onClose: () => void }) {
  const { lk } = usePlanner()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null)
  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect()
    const w = ref.current?.offsetWidth ?? 0
    const gap = parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.5
    setPos({ left: Math.max(gap, Math.min(window.innerWidth - w - gap, r.right - w)), bottom: window.innerHeight - r.top + gap })
  }, [anchor])
  useEffect(() => {
    const away = (e: PointerEvent): void => {
      if (!ref.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', key)
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', key)
      window.removeEventListener('resize', onClose)
    }
  }, [anchor, onClose])
  return createPortal(
    <div ref={ref} className="popover prio-pop" role="dialog" aria-label="All items in priority order" style={pos ? { left: pos.left, bottom: pos.bottom } : { visibility: 'hidden' }}>
      <ol className="prio-pop__list">
        {ids.map((id, i) => {
          const item = lk.items.get(id)
          return (
            <li key={id} className="prio-pop__row">
              <span className="prio-pop__rank mono">{i + 1}</span>
              <span className="item-path__item">
                <ItemIcon item={item} />
              </span>
              <span className="prio-pop__name truncate">{item?.name ?? id}</span>
            </li>
          )
        })}
      </ol>
    </div>,
    document.body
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
        <span className="stats__picks" role="radiogroup" aria-label="Playstyle">
          {SPEEDS.map((sp) => (
            <button
              key={sp}
              className="pick"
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
        <span className="stats__picks" role="radiogroup" aria-label="Trend">
          {COMP_TRENDS.map((t) => (
            <button
              key={t}
              className="pick trend-pick"
              role="radio"
              aria-checked={doc.trend === t}
              data-trend={t}
              onClick={() => dispatch({ type: 'setExtras', patch: { trend: doc.trend === t ? null : t } })}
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
    </section>
  )
}
