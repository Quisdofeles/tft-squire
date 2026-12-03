// Middle column: active and partial traits as hexagon badges, sorted like TFT.

import { useState } from 'react'
import { usePlanner } from './context'
import { useTooltip } from './tooltip'
import { TraitIcon, TraitTooltip } from './tooltips'
import { activeNonUniqueCount, type TraitStatus } from './traits'

/** Rows shown before the "N+" overflow badge. */
const VISIBLE = 9

export function TraitColumn({ statuses }: { statuses: TraitStatus[] }) {
  const { setHighlightTrait, filters, setFilters } = usePlanner()
  const tip = useTooltip()
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? statuses : statuses.slice(0, VISIBLE)
  const hidden = statuses.length - shown.length
  const activeCount = activeNonUniqueCount(statuses)

  return (
    <aside className="traits" aria-label="Traits">
      <div className="traits__list scroll-gold">
        {statuses.length === 0 && <p className="traits__empty">Place units to see traits.</p>}
        {shown.map((s) => {
          const t = tip(() => <TraitTooltip status={s} trait={s.trait} />)
          return (
            <button
              key={s.trait.id}
              className="trait-row"
              data-tier={s.tier}
              aria-pressed={filters.traitId === s.trait.id}
              onMouseEnter={(e) => {
                t.onMouseEnter(e)
                setHighlightTrait(s.trait.id)
              }}
              onMouseLeave={() => {
                t.onMouseLeave()
                setHighlightTrait(null)
              }}
              onClick={() => setFilters({ ...filters, traitId: filters.traitId === s.trait.id ? null : s.trait.id })}
            >
              <span className="hex-badge" data-tier={s.tier}>
                <span className="hex-badge__inner">
                  <TraitIcon trait={s.trait} className="hex-badge__icon" />
                </span>
              </span>
              <span className="trait-row__count">
                {s.count}
                {s.target !== null && s.tier !== 'unique' ? `/${s.target}` : s.tier === 'unique' ? '/1' : ''}
              </span>
            </button>
          )
        })}
        {hidden > 0 && (
          <button className="trait-more hex-badge" data-tier="none" onClick={() => setExpanded(true)} title="Show all traits">
            <span className="hex-badge__inner">{hidden}+</span>
          </button>
        )}
        {expanded && statuses.length > VISIBLE && (
          <button className="btn-ghost traits__less" onClick={() => setExpanded(false)}>
            Less
          </button>
        )}
      </div>
      <div className="traits__summary" title="Active traits that aren't unique (the number Jazz counts)">
        <span className="traits__summary-value">{activeCount}</span>
        <span className="traits__summary-label">active</span>
      </div>
    </aside>
  )
}
