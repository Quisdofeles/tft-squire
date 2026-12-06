// The Team builder's detail cards: Item priority (under the board) and Comp stats (under the
// pool). Both are saved with the comp and shown on the Comp overview and the Tier list.
//
// Strong augments, How to play (conditions + notes) and the Overview details dialog were taken
// out of the builder in Layout round 2; their data stays in the comp files and on the Comp
// overview until a new editor for them is added (OverviewDetails.tsx and Pickers.tsx are kept
// for that, but aren't shown anywhere right now).

import { ItemIcon, StatusHex } from '../../../components/game'
import { useTextTip } from '../../../components/tooltip'
import { deriveItemPriority, PLAY_RATE_LABEL, PLAY_RATES, SPEED_LABEL, SPEEDS, TREND_LABEL } from '../../../lib/comp-format'
import { COMP_TIERS, COMP_TRENDS, HIT_TIERS } from '../../../types'
import { type Details, parseStat, STAT_FIELDS } from './comp'
import { usePlanner } from './context'

// ---------- Item priority ----------

/**
 * The items already equipped on the board, as a row of icons with small arrows between them
 * (like TFT Academy): the carry's items in the order they're equipped, then the other units'
 * items in board order, each item once. Nothing to edit here; it follows the board live.
 */
export function ItemPriorityCard() {
  const { doc, lk } = usePlanner()
  const items = deriveItemPriority(doc.units).map((id) => lk.items.get(id)).filter((i) => !!i)
  return (
    <section className="card prio" aria-label="Item priority">
      <h2 className="card__title">Item priority</h2>
      {items.length === 0 ? (
        <p className="empty-note prio__empty">Items on your units show here, the carry's first.</p>
      ) : (
        <ol className="item-path prio__items scroll-area" aria-label="Items in priority order">
          {items.map((item, i) => (
            <li key={item.id} className="item-path__step">
              {i > 0 && <ItemArrow />}
              <span className="item-path__item">
                <ItemIcon item={item} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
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
      {doc.tier === 'X' && (
        <div className="stats__line">
          <span className="stats__label">Hits at</span>
          <span className="stats__tiers" role="radiogroup" aria-label="Tier it plays at when it hits">
            {HIT_TIERS.map((t) => (
              <button
                key={t}
                className="tier-pick"
                role="radio"
                aria-checked={doc.hitTier === t}
                data-tier-letter={t}
                onClick={() => dispatch({ type: 'setExtras', patch: { hitTier: doc.hitTier === t ? null : t } })}
              >
                {t}
              </button>
            ))}
          </span>
        </div>
      )}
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
      <p className="card__foot-note">Starts from MetaTFT numbers. Your edits win.</p>
    </section>
  )
}
