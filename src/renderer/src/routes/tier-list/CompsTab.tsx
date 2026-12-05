// Tier list > Comps: every comp (shipped + saved on this PC) by its tier. Each comp shows as its
// carry's hex portrait (the first Item priority row) with a cost-color ring, its key trait in a
// hex on the bottom point, and a status badge top-left: rising / falling / new, or for X
// (situational) comps the tier it plays at when it hits. Click opens the Comp overview.

import { useNavigate } from 'react-router'
import { ChampionArt, StatusHex, TraitIcon, UnitHex } from '../../components/game'
import { compIconChampion, playstyleLabel, TREND_LABEL } from '../../lib/comp-format'
import { computeTraits } from '../../lib/game/traits'
import { useSetData } from '../../lib/set-data'
import { type Comp, COMP_TIERS } from '../../types'
import { TierRow, type View } from './TierRows'

const TIER_NAME = { S: 'S tier', A: 'A tier', B: 'B tier', C: 'C tier', X: 'X tier, situational' } as const

export function CompsTab({ comps, view, filtered }: { comps: Comp[]; view: View; filtered: boolean }) {
  return (
    <div className="tl-rows">
      {COMP_TIERS.map((tier) => (
        <TierRow key={tier} tier={tier} name={TIER_NAME[tier]} view={view} empty={filtered ? 'No comps match.' : 'No comps yet'}>
          {comps.filter((c) => c.tier === tier).map((c) => (view === 'grid' ? <CarryToken key={c.id} comp={c} /> : <CompLine key={c.id} comp={c} />))}
        </TierRow>
      ))}
    </div>
  )
}

function useCompFace(comp: Comp) {
  const { lk } = useSetData()
  const iconId = compIconChampion(comp)
  const carry = iconId ? lk.champions.get(iconId) : undefined
  // Key trait: the highest active non-unique trait, else the carry's own first shared trait.
  const active = computeTraits(comp.board, lk).find((s) => s.tier !== 'none' && s.tier !== 'unique')?.trait
  const own = carry?.traits.map((id) => lk.traits.get(id)).find((t) => t && t.breakpoints.length > 1)
  const key = active ?? own ?? (carry ? lk.traits.get(carry.traits[0]) : undefined)
  const badge = comp.tier === 'X' && comp.hitTier ? `plays at ${comp.hitTier} tier when it hits` : comp.trend ? TREND_LABEL[comp.trend] : null
  const label = [comp.name, carry?.name, key?.name, badge].filter(Boolean).join(' · ')
  return { carry, key, label }
}

function Badge({ comp }: { comp: Comp }) {
  if (comp.tier === 'X' && comp.hitTier) return <StatusHex tier={comp.hitTier} className="tl-carry__badge" />
  if (comp.trend) return <StatusHex trend={comp.trend} className="tl-carry__badge" />
  return null
}

function CarryToken({ comp }: { comp: Comp }) {
  const navigate = useNavigate()
  const { carry, key, label } = useCompFace(comp)
  return (
    <button className="tl-carry" aria-label={`Open ${label}`} onClick={() => navigate(`/comp-overview/${encodeURIComponent(comp.id)}`)}>
      {carry ? <UnitHex champion={carry} size="lg" /> : <span className="tl-carry__empty" />}
      {key && (
        <span className="tl-carry__trait" aria-hidden>
          <span className="tl-carry__trait-fill">
            <TraitIcon trait={key} className="tl-carry__trait-icon" />
          </span>
        </span>
      )}
      <Badge comp={comp} />
    </button>
  )
}

function CompLine({ comp }: { comp: Comp }) {
  const navigate = useNavigate()
  const { carry, label } = useCompFace(comp)
  const style = playstyleLabel(comp.playstyle)
  return (
    <button className="tl-line" aria-label={`Open ${label}`} onClick={() => navigate(`/comp-overview/${encodeURIComponent(comp.id)}`)}>
      <span className="tl-line__hex" data-cost={carry?.cost}>
        {carry && <ChampionArt champion={carry} variant="portrait" />}
      </span>
      <span className="tl-line__text">
        <span className="tl-line__name truncate">{comp.name}</span>
        {style && <span className="tl-line__sub truncate">{style}</span>}
      </span>
      <Badge comp={comp} />
    </button>
  )
}
