// Comp overview: a read view of one comp, laid out like the TFT Academy comp page.
// Reference: docs/reference/redesign/comp-overview.png. Everything here is edited in the Team
// builder ("Edit in team builder"); sections the builder can't fill aren't shown.
// #/comp-overview/<id> shows that comp; #/comp-overview shows the last opened one.

import { type ReactNode, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ConditionChip } from '../../components/ConditionChip'
import { AugmentTile, ChampionArt, HexBoard, ItemIcon, TraitChip, UnitHex } from '../../components/game'
import { ChevronRight, Copy } from '../../components/icons'
import { AugmentTip, ChampionTip, ItemTip, TraitTip } from '../../components/tips'
import { useToast } from '../../components/Toast'
import { TooltipProvider, type TipDesc, useTextTip, useTooltip } from '../../components/tooltip'
import { compIconChampion, PLAY_RATE_LABEL, playstyleLabel } from '../../lib/comp-format'
import { computeTraits, type TraitStatus } from '../../lib/game/traits'
import { getLastCompId, setLastCompId } from '../../lib/last-comp'
import { useSetData, useSetState } from '../../lib/set-data'
import { timeAgo } from '../../lib/time'
import { useComps } from '../../lib/use-comps'
import type { Comp } from '../../types'
import { HEX_COLS, HEX_ROWS } from '../builder/planner/state'
import { encodeGameCode } from '../builder/planner/share'
import './overview.css'

export default function CompOverviewPage() {
  const s = useSetState()
  const { compId } = useParams()
  const { entries, error } = useComps()
  if (s.status === 'error') return <div className="card page-state text-danger">Failed to load set data: {s.message}</div>
  if (error) return <div className="card page-state text-danger">{error}</div>
  if (s.status === 'loading' || !entries) return <div className="card page-state">Loading…</div>

  const id = compId ?? getLastCompId()
  const entry = id ? entries.find((e) => e.comp.id === id) : undefined
  if (!entry) {
    return (
      <div className="card page-state">
        <h1 className="page-state__title">{compId ? 'That comp could not be found' : 'No comp selected'}</h1>
        <p className="page-state__text">Pick a comp on the Tier list, or build one in the Team builder.</p>
        <div className="page-state__actions">
          <Link className="btn btn--primary" to="/tier-list">
            Open the Tier list
          </Link>
          <Link className="btn" to="/builder">
            Team builder
          </Link>
        </div>
      </div>
    )
  }
  return <Overview comp={entry.comp} />
}

function Overview({ comp }: { comp: Comp }) {
  const { lk, augments } = useSetData()
  const statuses = computeTraits(comp.board, lk)
  const render = (desc: TipDesc): ReactNode | null => {
    switch (desc.kind) {
      case 'champion': {
        const c = lk.champions.get(desc.id)
        return c ? <ChampionTip champion={c} lk={lk} /> : null
      }
      case 'unit': {
        const u = comp.board[Number(desc.uid)]
        const c = u && lk.champions.get(u.championId)
        return c ? <ChampionTip champion={c} lk={lk} unit={u} /> : null
      }
      case 'trait': {
        const t = lk.traits.get(desc.id)
        return t ? <TraitTip trait={t} status={statuses.find((s) => s.trait.id === desc.id)} lk={lk} /> : null
      }
      case 'item': {
        const i = lk.items.get(desc.id)
        return i ? <ItemTip item={i} lk={lk} /> : null
      }
      case 'augment': {
        const a = augments.get(desc.id)
        return a ? <AugmentTip augment={a} /> : null
      }
      default:
        return null
    }
  }
  // Remember it, so the overview (and the Team builder) reopen it next time.
  useEffect(() => setLastCompId(comp.id), [comp.id])
  return (
    <TooltipProvider render={render}>
      <div className="overview">
        <aside className="overview__side">
          <Hero comp={comp} statuses={statuses} />
          <Augments comp={comp} />
          <Stats comp={comp} />
        </aside>
        <div className="overview__main">
          <Header comp={comp} />
          <BoardStrip comp={comp} />
          <div className="overview__pair">
            <Positioning comp={comp} />
            <ItemPriority comp={comp} />
          </div>
          <HowToPlay comp={comp} />
        </div>
      </div>
    </TooltipProvider>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="empty-note overview__empty">{children}</p>
}

// ---------- left column ----------

function Hero({ comp, statuses }: { comp: Comp; statuses: TraitStatus[] }) {
  const { lk } = useSetData()
  const tip = useTooltip()
  const iconId = compIconChampion(comp)
  const icon = iconId ? lk.champions.get(iconId) : undefined
  const style = playstyleLabel(comp.playstyle)
  const chips = statuses.filter((s) => s.tier !== 'none' && s.tier !== 'unique')
  return (
    <section className="card hero" data-tier-letter={comp.tier} aria-label="Comp">
      <span className="hero__letter" aria-hidden>
        {comp.tier}
      </span>
      <span className="hero__glow" aria-hidden />
      <div className="hero__hex">
        {icon ? <UnitHex champion={icon} size="hero" tierRing={comp.tier} tip={tip({ kind: 'champion', id: icon.id })} /> : <span className="hero__nohex" />}
      </div>
      <h1 className="hero__name" title={comp.name}>
        {comp.name}
      </h1>
      <p className="hero__style">
        <span className="hero__tier">{comp.tier} tier</span>
        {style && ` · ${style}`}
      </p>
      {chips.length > 0 && (
        <div className="hero__chips">
          {chips.map((s) => (
            <TraitChip key={s.trait.id} trait={s.trait} level={s.tier} count={s.count} tip={tip({ kind: 'trait', id: s.trait.id })} />
          ))}
        </div>
      )}
    </section>
  )
}

function Augments({ comp }: { comp: Comp }) {
  const { augments } = useSetData()
  const tip = useTooltip()
  const list = comp.augments.map((id) => augments.get(id)).filter((a) => !!a)
  return (
    <section className="card" aria-label="Strong augments">
      <div className="card__head">
        <h2 className="card__title">Strong augments</h2>
      </div>
      {list.length === 0 ? (
        <Empty>No augments picked yet.</Empty>
      ) : (
        <div className="ov-augs">
          {list.map((a) => (
            <AugmentTile key={a.id} augment={a} tip={tip({ kind: 'augment', id: a.id })} />
          ))}
        </div>
      )}
    </section>
  )
}

function Stats({ comp }: { comp: Comp }) {
  const { avgPlace, top4, win, playRate } = comp.stats
  const tiles = [
    { label: 'Avg place', value: avgPlace === null ? null : avgPlace.toFixed(2) },
    { label: 'Top 4', value: top4 === null ? null : `${top4}%` },
    { label: 'Win', value: win === null ? null : `${win}%` }
  ]
  return (
    <section className="card" aria-label="Stats">
      <div className="card__head">
        <h2 className="card__title">Stats</h2>
      </div>
      <div className="ov-stats">
        {tiles.map((t) => (
          <div key={t.label} className="ov-stat inset">
            <span className="label">{t.label}</span>
            <span className="ov-stat__value mono" data-empty={t.value === null || undefined}>
              {t.value ?? '–'}
            </span>
          </div>
        ))}
      </div>
      <div className="ov-line">
        <span className="label">Play rate</span>
        {playRate ? <span className="chip chip--selected">{PLAY_RATE_LABEL[playRate]}</span> : <span className="empty-note">Not set</span>}
      </div>
      <div className="ov-line">
        <span className="label">Your games</span>
        <span className="empty-note">No games yet</span>
      </div>
    </section>
  )
}

// ---------- right column ----------

function Header({ comp }: { comp: Comp }) {
  const { lk, set } = useSetData()
  const toast = useToast()
  const navigate = useNavigate()
  const textTip = useTextTip()
  const updated = timeAgo(comp.updatedAt)
  const meta = [updated && `Updated ${updated}`, comp.patch && `patch ${comp.patch}`].filter(Boolean).join(' · ')
  const copy = async (): Promise<void> => {
    if (!comp.board.length) return toast('This comp has no units.')
    const suffix = set.manifest.teamPlannerSet ?? `TFTSet${set.manifest.setNumber}`
    try {
      await window.squire.clipboard.write(encodeGameCode(comp.board, lk, suffix).code)
      toast('Team code copied')
    } catch {
      toast('Copy failed. Please try again.', 'danger')
    }
  }
  return (
    <div className="ov-header">
      <span className="ov-header__meta">{meta}</span>
      <button className="icon-btn" aria-label="Copy team code" {...textTip('Copy team code')} onClick={copy}>
        <Copy />
      </button>
      <button className="btn btn--primary" onClick={() => navigate(`/builder?comp=${encodeURIComponent(comp.id)}`)}>
        Edit in team builder
      </button>
    </div>
  )
}

function BoardStrip({ comp }: { comp: Comp }) {
  const { lk } = useSetData()
  const tip = useTooltip()
  const units = [...comp.board].map((u, i) => ({ u, i })).sort((a, b) => (lk.champions.get(a.u.championId)?.cost ?? 0) - (lk.champions.get(b.u.championId)?.cost ?? 0) || a.u.slot - b.u.slot)
  return (
    <section className="card ov-strip" aria-label="Final board">
      {units.length === 0 ? (
        <Empty>No units on this board yet.</Empty>
      ) : (
        units.map(({ u, i }) => {
          const c = lk.champions.get(u.championId)
          if (!c) return null
          return <UnitHex key={i} champion={c} size="lg" carry={u.carry} items={u.itemIds.map((id) => lk.items.get(id))} tip={tip({ kind: 'unit', uid: String(i) })} />
        })
      )}
    </section>
  )
}

function Positioning({ comp }: { comp: Comp }) {
  const { lk } = useSetData()
  const tip = useTooltip()
  const [names, setNames] = useState(false)
  const at = (row: number, col: number): number => comp.board.findIndex((u) => u.hex.row === row && u.hex.col === col)
  const carry = comp.board.find((u) => u.carry)
  const carryName = carry ? lk.champions.get(carry.championId)?.name : null
  return (
    <section className="card ov-pos" aria-label="Positioning">
      <div className="card__head">
        <h2 className="card__title">Positioning</h2>
        <button className="switch ov-pos__names" role="switch" aria-checked={names} onClick={() => setNames((n) => !n)}>
          <span className="switch__track">
            <span className="switch__knob" />
          </span>
          Show names
        </button>
      </div>
      <div className="ov-pos__board">
        <HexBoard
          rows={HEX_ROWS}
          cols={HEX_COLS}
          className="hex-board--overview"
          cell={({ row, col }) => {
            const i = at(row, col)
            const u = comp.board[i]
            const c = u ? lk.champions.get(u.championId) : undefined
            if (!u || !c) return {}
            const items = u.itemIds.map((id) => lk.items.get(id)).filter((x) => !!x)
            return {
              edge: 'unit',
              cost: c.cost,
              carry: u.carry,
              content: (
                <>
                  <span className="hex-cell__art" {...tip({ kind: 'unit', uid: String(i) })}>
                    <ChampionArt champion={c} variant="portrait" />
                  </span>
                  {items.length > 0 && (
                    <span className="hex-cell__items">
                      {items.map((it, n) => (
                        <ItemIcon key={n} item={it} className="hex-cell__item" />
                      ))}
                    </span>
                  )}
                  {names && <span className="hex-cell__name">{c.name}</span>}
                </>
              )
            }
          }}
        />
      </div>
      <p className="ov-caption">Front row at the top.{carryName ? ` ${carryName} is the carry.` : ''}</p>
    </section>
  )
}

function ItemPriority({ comp }: { comp: Comp }) {
  const { lk } = useSetData()
  const tip = useTooltip()
  const rows = comp.itemPriority.filter((r) => lk.champions.has(r.championId))
  return (
    <section className="card ov-prio" aria-label="Item priority">
      <div className="card__head">
        <h2 className="card__title">Item priority</h2>
      </div>
      {rows.length === 0 ? (
        <Empty>No item priority yet.</Empty>
      ) : (
        <div className="ov-prio__rows">
          {rows.map((r, n) => {
            const c = lk.champions.get(r.championId)!
            const carry = comp.board.some((u) => u.championId === c.id && u.carry)
            return (
              <div key={r.championId} className="ov-prio__row inset">
                <span className="ov-prio__who">
                  <UnitHex champion={c} size="sm" tip={tip({ kind: 'champion', id: c.id })} />
                  <span className="ov-prio__name truncate" data-carry={(n === 0 && carry) || undefined}>
                    {c.name}
                  </span>
                </span>
                <span className="ov-prio__items">
                  {r.itemIds.map((id, i) => (
                    <span key={`${id}-${i}`} className="ov-prio__step">
                      {i > 0 && <ChevronRight className="prow__arrow" />}
                      <span className="ov-prio__item" {...tip({ kind: 'item', id })}>
                        <ItemIcon item={lk.items.get(id)} />
                      </span>
                    </span>
                  ))}
                  {r.itemIds.length === 0 && <span className="empty-note">No items yet</span>}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

function HowToPlay({ comp }: { comp: Comp }) {
  const hasAny = comp.conditions.length > 0 || comp.notes.trim()
  return (
    <section className="card ov-howto" aria-label="How to play">
      <div className="ov-howto__head">
        <h2 className="card__title">How to play</h2>
        {comp.conditions.length > 0 && <span className="label">Play when</span>}
        {comp.conditions.map((c) => (
          <ConditionChip key={`${c.type}:${c.id}`} condition={c} />
        ))}
      </div>
      {comp.notes.trim() ? <p className="ov-howto__notes">{comp.notes}</p> : !hasAny ? <Empty>No notes yet.</Empty> : null}
    </section>
  )
}
