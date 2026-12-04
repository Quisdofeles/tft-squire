// Traits card (middle of the Team builder's first row).
// Order: unique traits first (orange), then active traits by tier and count, then inactive ones,
// which hide behind a hex "N+" button (like TFT's planner) until expanded.
// Hover: tooltip + highlight that trait's units on the board. Click: toggle it in the pool filter.

import { useState } from 'react'
import { TraitHex } from '../../../components/game'
import { useTooltip } from '../../../components/tooltip'
import type { TraitStatus } from '../../../lib/game/traits'
import { usePlanner } from './context'

export function TraitList({ statuses }: { statuses: TraitStatus[] }) {
  const [showInactive, setShowInactive] = useState(false)
  const active = statuses.filter((s) => s.tier !== 'none')
  const inactive = statuses.filter((s) => s.tier === 'none')
  const counted = active.filter((s) => s.tier !== 'unique').length

  return (
    <section className="card traits" aria-label="Traits">
      <div className="card__head">
        <h2 className="card__title">Traits</h2>
        <span className="card__meta mono">{counted} active</span>
      </div>
      <div className="traits__list scroll-area">
        {statuses.length === 0 && <p className="empty-note traits__empty">Add champions to see their traits.</p>}
        {active.map((s) => (
          <TraitRow key={s.trait.id} status={s} />
        ))}
        {showInactive && inactive.map((s) => <TraitRow key={s.trait.id} status={s} />)}
        {inactive.length > 0 && (
          <button className="trait-row traits__more" onClick={() => setShowInactive((v) => !v)} aria-expanded={showInactive}>
            <span className="trait-hex traits__more-hex mono" data-level="none">
              {showInactive ? '−' : `${inactive.length}+`}
            </span>
            <span className="trait-row__name">{showInactive ? 'Hide inactive' : `Show ${inactive.length} inactive`}</span>
          </button>
        )}
      </div>
    </section>
  )
}

function TraitRow({ status: s }: { status: TraitStatus }) {
  const { lk, setHighlightTrait, filters, toggleTraitFilter } = usePlanner()
  const tip = useTooltip()
  const t = tip({ kind: 'trait', id: s.trait.id })
  const unique = s.tier === 'unique'
  const reached = (count: number): boolean => s.count >= count
  return (
    <button
      className="trait-row"
      data-level={s.tier}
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
      <TraitHex trait={s.trait} level={s.tier} />
      <span className="trait-row__text">
        <span className="trait-row__name truncate">{s.trait.name}</span>
        <span className="trait-row__sub mono truncate">
          {unique
            ? [...s.championIds].map((id) => lk.champions.get(id)?.name ?? id).join(' & ')
            : s.trait.breakpoints.map((bp, i) => (
                <span key={i} data-reached={reached(bp.count) || undefined}>
                  {i > 0 && ' · '}
                  {bp.count}
                </span>
              ))}
        </span>
      </span>
      <span className="trait-row__count mono" data-unique={unique || undefined}>
        {s.tier === 'none' && s.target !== null ? `${s.count} / ${s.target}` : s.count}
      </span>
    </button>
  )
}
