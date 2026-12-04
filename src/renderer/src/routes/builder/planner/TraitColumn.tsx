// Middle column: active and partial traits as hexagon badges, sorted like TFT, then empty hex
// slots so the column always shows the same number of rows (like the in-game planner).
// Hover: tooltip + highlight that trait's units. Click: toggle the trait in the pool filter.

import { usePlanner } from './context'
import { useTooltip } from './tooltip'
import { TraitIcon } from './tooltips'
import type { TraitStatus } from './traits'

/** Rows shown in the column, filled or empty (more traits than this scroll). */
const ROWS = 9

export function TraitColumn({ statuses }: { statuses: TraitStatus[] }) {
  const { setHighlightTrait, filters, toggleTraitFilter } = usePlanner()
  const tip = useTooltip()
  const empty = Math.max(0, ROWS - statuses.length)

  return (
    <aside className="traits pl-scroll pl-scroll--thin" aria-label="Traits">
      {statuses.map((s) => {
        const t = tip({ kind: 'trait', id: s.trait.id })
        return (
          <button
            key={s.trait.id}
            className="trait-row"
            data-tier={s.tier}
            aria-pressed={filters.traitIds.includes(s.trait.id)}
            {...t}
            onMouseEnter={(e) => {
              t.onMouseEnter(e)
              setHighlightTrait(s.trait.id)
            }}
            onMouseLeave={(e) => {
              t.onMouseLeave(e)
              setHighlightTrait(null)
            }}
            onClick={() => toggleTraitFilter(s.trait.id)}
          >
            <span className="hex-badge" data-tier={s.tier}>
              <span className="hex-badge__inner">
                <TraitIcon trait={s.trait} className="hex-badge__icon" />
              </span>
            </span>
            <span className="trait-row__count">
              {s.count}/{s.tier === 'unique' ? 1 : (s.target ?? s.count)}
            </span>
          </button>
        )
      })}
      {Array.from({ length: empty }, (_, i) => (
        <span key={i} className="trait-row trait-row--empty" aria-hidden>
          <span className="hex-badge hex-badge--empty">
            <span className="hex-badge__inner" />
          </span>
        </span>
      ))}
    </aside>
  )
}
