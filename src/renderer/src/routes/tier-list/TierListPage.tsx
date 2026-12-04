// Tier list: every comp (shipped + saved on this PC), one row per tier. Each comp shows as its
// icon champion's unit hex (the first Item priority row) with its key trait. Click opens it in
// the Comp overview. Layout inspired by TFT Academy's tier list.

import { type ReactNode, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { TraitHex, UnitHex } from '../../components/game'
import { Search } from '../../components/icons'
import { Select } from '../../components/Select'
import { TooltipProvider, type TipDesc, useTooltip } from '../../components/tooltip'
import { compIconChampion, playstyleLabel, SPEED_LABEL, SPEEDS } from '../../lib/comp-format'
import { computeTraits } from '../../lib/game/traits'
import { useSetData, useSetState } from '../../lib/set-data'
import { useComps } from '../../lib/use-comps'
import { type Comp, COMP_TIERS, type PlaystyleSpeed } from '../../types'
import './tier-list.css'

export default function TierListPage() {
  const s = useSetState()
  const { entries, error } = useComps()
  if (s.status === 'error') return <div className="card page-state text-danger">Failed to load set data: {s.message}</div>
  if (error) return <div className="card page-state text-danger">{error}</div>
  if (s.status === 'loading' || !entries) return <div className="card page-state">Loading…</div>
  return <TierList comps={entries.map((e) => e.comp)} />
}

function TierList({ comps }: { comps: Comp[] }) {
  const { set, lk } = useSetData()
  const [q, setQ] = useState('')
  const [speed, setSpeed] = useState<PlaystyleSpeed | null>(null)
  const byId = useMemo(() => new Map(comps.map((c) => [c.id, c])), [comps])

  const query = q.trim().toLowerCase()
  const shown = comps
    .filter((c) => !speed || c.playstyle.speed === speed)
    .filter(
      (c) =>
        !query ||
        c.name.toLowerCase().includes(query) ||
        c.board.some((u) => lk.champions.get(u.championId)?.name.toLowerCase().includes(query))
    )
    // Best first inside a tier: lowest average placement, then name.
    .sort((a, b) => (a.stats.avgPlace ?? 9) - (b.stats.avgPlace ?? 9) || a.name.localeCompare(b.name))

  const render = (desc: TipDesc): ReactNode | null => {
    if (desc.kind !== 'comp') return null
    const c = byId.get(desc.id)
    if (!c) return null
    const style = playstyleLabel(c.playstyle)
    return (
      <div className="tt">
        <div className="tt__titles">
          <span className="tt__title">{c.name}</span>
          <span className="tt__sub" data-tier-letter={c.tier}>
            <span className="tl-tip__tier">{c.tier} tier</span>
            {style && ` · ${style}`}
          </span>
        </div>
        <p className="tt__body">
          Avg place <span className="mono">{c.stats.avgPlace?.toFixed(2) ?? '–'}</span>
        </p>
      </div>
    )
  }

  return (
    <TooltipProvider render={render}>
      <div className="tier-list">
        <header className="tl-head">
          <h1 className="tl-head__title">Comp tier list</h1>
          <span className="nav__set mono">
            Set {set.manifest.setNumber} · {set.manifest.patch}
          </span>
          <div className="tl-head__filters">
            <label className="search tl-head__search">
              <Search />
              <input className="field" type="search" placeholder="Search comps or champions" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <Select
              label="Playstyle"
              placeholder="All playstyles"
              value={speed}
              options={SPEEDS.map((sp) => ({ value: sp, label: SPEED_LABEL[sp] }))}
              onChange={setSpeed}
            />
          </div>
        </header>

        {comps.length === 0 ? (
          <div className="card page-state">
            <h2 className="page-state__title">No comps yet</h2>
            <p className="page-state__text">Build a comp in the Team builder and save it; it shows up here by tier.</p>
            <Link className="btn btn--primary" to="/builder">
              Open the Team builder
            </Link>
          </div>
        ) : (
          <div className="tl-rows">
            {COMP_TIERS.map((tier) => {
              const row = shown.filter((c) => c.tier === tier)
              return (
                <div key={tier} className="tl-row" data-tier-letter={tier}>
                  <span className="tl-row__tier" aria-label={`${tier} tier`}>
                    {tier}
                  </span>
                  <div className="card tl-row__comps">
                    {row.length === 0 ? (
                      <p className="empty-note">{query || speed ? 'No comps match.' : 'No comps yet'}</p>
                    ) : (
                      row.map((c) => <CompToken key={c.id} comp={c} />)
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </TooltipProvider>
  )
}

function CompToken({ comp }: { comp: Comp }) {
  const { lk } = useSetData()
  const tip = useTooltip()
  const navigate = useNavigate()
  const iconId = compIconChampion(comp)
  const icon = iconId ? lk.champions.get(iconId) : undefined
  // Key trait: the highest active non-unique trait.
  const key = computeTraits(comp.board, lk).find((s) => s.tier !== 'none' && s.tier !== 'unique')
  return (
    <button className="tl-comp" aria-label={`Open ${comp.name}`} {...tip({ kind: 'comp', id: comp.id })} onClick={() => navigate(`/comp-overview/${encodeURIComponent(comp.id)}`)}>
      <span className="tl-comp__hex">
        {icon ? <UnitHex champion={icon} size="lg" /> : <span className="tl-comp__nohex" />}
        {key && (
          <span className="tl-comp__trait">
            <TraitHex trait={key.trait} level={key.tier} size="sm" />
          </span>
        )}
      </span>
      <span className="tl-comp__name truncate">{comp.name}</span>
    </button>
  )
}
