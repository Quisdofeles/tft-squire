// Comp overview: a read view of one comp. One grid, three columns on shared rows (placeRows), so
// the cards line up:
//   row 1: the hero card (carry, name, playstyle, active traits) | Characters (up to 10 units) | Flex units
//   row 2: (the hero continues)                                  | Item priority               | Exodia
//   row 3: Stats                                                 | Positioning                 | Conditions
//   row 4: the Guide, the full width.
// The middle column is as wide as 10 units (--ov-mid-w); the right one takes the rest. A card
// with nothing to show is left out and its neighbour in the row takes its place (Characters
// without Flex units, Item priority without Exodia, Positioning without Conditions); a row with
// nothing in it is skipped. Conditions doesn't size its row: it's as tall as Positioning and
// scrolls inside. The page never scrolls: the Guide's row takes the rest of the window (its text
// scrolls inside a section only when it's long).
// Everything here is edited in the Team builder ("Edit in team builder").
// Meta comps show every card. The user's own comps show the hero, Characters, Flex units, Item
// priority, Exodia and Positioning: no Stats, Conditions or Guide (nor any meta-only card added
// later); their Positioning takes the full width of its row and the rest of the window, and
// the hero runs down beside it. Meta comps get "Copy to my comps" (an editable user comp with
// Item priority, Flex units and Exodia, without the Guide or Conditions; the meta comp never changes). "Edit in team builder" shows
// only for comps this PC can change (the user's own; meta comps in dev mode). Only traits and augments have hover tooltips.
// #/comp-overview/<id> shows that comp; #/comp-overview shows the last opened one. Not in the
// sidebar: it opens from a comp on the Team compositions page (or a Best in slot comp link); the
// back button beside the title returns there.

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { usePageBackground } from '../../components/Background'
import { ConditionRows, GuideSections } from '../../components/CompGuide'
import { ChampionArt, HexBoard, ItemIcon, StarPill, StatusHex, TierTile, TraitChip, UnitHex, useHoverStars } from '../../components/game'
import { Floating } from '../../components/Floating'
import { ArrowLeft, Duplicate, Link as LinkIcon } from '../../components/icons'
import { PageHeader } from '../../components/PageHeader'
import { AugmentTip, TraitTip } from '../../components/tips'
import { useToast } from '../../components/Toast'
import { TooltipProvider, type TipDesc, useTextTip, useTooltip } from '../../components/tooltip'
import { carryUnit, compIconChampion, isConditionsEmpty, isGuideEmpty, PLAY_RATE_LABEL, playstyleLabel, SPEED_LABEL, TREND_LABEL } from '../../lib/comp-format'
import { computeTraits, type TraitStatus } from '../../lib/game/traits'
import { getLastCompId, setLastCompId } from '../../lib/last-comp'
import { useSetData, useSetState } from '../../lib/set-data'
import { timeAgo } from '../../lib/time'
import { useComps } from '../../lib/use-comps'
import type { Champion, Comp } from '../../types'
import { HEX_COLS, HEX_ROWS } from '../builder/planner/state'
import { ItemArrow } from '../builder/planner/DetailCards'
import { newCompId } from '../builder/planner/comp'
import { encodeGameCode } from '../builder/planner/share'
import './overview.css'

function Shell({ children, chips, actions }: { children: ReactNode; chips?: ReactNode[]; actions?: ReactNode }) {
  return (
    <div className="page page--fill page--overview">
      <PageHeader first="Comp" second="Overview" chips={chips} actions={actions} lead={<BackButton />} />
      {children}
    </div>
  )
}

/** Back to where the overview was opened from (a Team compositions tab), else Team compositions. */
function BackButton() {
  const navigate = useNavigate()
  const location = useLocation()
  const textTip = useTextTip()
  const from = (location.state as { from?: unknown } | null)?.from
  return (
    <button
      className="icon-btn icon-btn--glass ov-head__back"
      aria-label="Back"
      {...textTip('Back')}
      onClick={() => (typeof from === 'string' ? navigate(from) : location.key !== 'default' ? navigate(-1) : navigate('/tier-list'))}
    >
      <ArrowLeft />
    </button>
  )
}

export default function CompOverviewPage() {
  const { compId } = useParams()
  // Keyed by the comp: opening another comp's overview (only the URL changes) reloads the comp
  // list, so a comp saved since this page opened (e.g. Copy to my comps) is found.
  return <CompOverviewFor key={compId ?? ''} compId={compId} />
}

function CompOverviewFor({ compId }: { compId: string | undefined }) {
  const s = useSetState()
  const { entries, error } = useComps()
  if (s.status === 'error') return <Shell><div className="card page-state text-danger">Failed to load set data: {s.message}</div></Shell>
  if (error) return <Shell><div className="card page-state text-danger">{error}</div></Shell>
  if (s.status === 'loading' || !entries) return <Shell><div className="card page-state">Loading…</div></Shell>

  const id = compId ?? getLastCompId()
  const entry = id ? entries.find((e) => e.comp.id === id) : undefined
  if (!entry) {
    return (
      <Shell>
        <div className="card page-state">
          <h2 className="page-state__title">{compId ? 'That comp could not be found' : 'No comp selected'}</h2>
          <p className="page-state__text">Pick a comp on Team compositions, or build one in the Team builder.</p>
          <div className="page-state__actions">
            <Link className="btn btn--primary" to="/tier-list">
              Open Team compositions
            </Link>
            <Link className="btn" to="/builder">
              Team builder
            </Link>
          </div>
        </div>
      </Shell>
    )
  }
  return <Overview comp={entry.comp} editable={entry.editable} />
}

function Overview({ comp, editable }: { comp: Comp; editable: boolean }) {
  const meta = comp.origin === 'meta'
  const { lk, augments, set } = useSetData()
  const statuses = computeTraits(comp.board, lk)
  const iconId = compIconChampion(comp)
  const carry = iconId ? lk.champions.get(iconId) : undefined
  usePageBackground(carry)
  // Remember it, so the overview (and the Team builder) reopen it next time.
  useEffect(() => setLastCompId(comp.id), [comp.id])

  const render = (desc: TipDesc): ReactNode | null => {
    switch (desc.kind) {
      case 'trait': {
        const t = lk.traits.get(desc.id)
        return t ? <TraitTip trait={t} status={statuses.find((s) => s.trait.id === desc.id)} lk={lk} /> : null
      }
      case 'augment': {
        const a = augments.get(desc.id)
        return a ? <AugmentTip augment={a} /> : null
      }
      default:
        return null
    }
  }
  const updated = timeAgo(comp.updatedAt)
  const rows = placeRows({
    flex: comp.flexUnits.some((id) => lk.champions.has(id)),
    prio: comp.itemPriority.some((id) => lk.items.has(id)),
    exodia: comp.exodia.some((id) => lk.items.has(id)),
    stats: meta,
    guide: meta && !isGuideEmpty(comp.guide),
    conds: meta && !isConditionsEmpty(comp.conditions)
  })
  return (
    <TooltipProvider render={render}>
      <Shell chips={[`Patch ${comp.patch ?? set.manifest.patch}`, updated && `Updated ${updated}`]} actions={<HeaderActions comp={comp} editable={editable} />}>
        <div className="overview" data-origin={comp.origin} style={{ gridTemplateRows: rows.template }}>
          {rows.cells.map((c) => (
            <Cell key={c.key} place={c}>
              {c.key === 'hero' ? (
                <Hero comp={comp} carry={carry} statuses={statuses} />
              ) : c.key === 'chars' ? (
                <BoardStrip comp={comp} />
              ) : c.key === 'flex' ? (
                <FlexUnits comp={comp} />
              ) : c.key === 'prio' ? (
                <ItemRow title="Item priority" className="ov-prio" ids={comp.itemPriority} arrows />
              ) : c.key === 'exodia' ? (
                <ItemRow title="Exodia" className="ov-exodia" ids={comp.exodia} />
              ) : c.key === 'stats' ? (
                <Stats comp={comp} />
              ) : c.key === 'pos' ? (
                <Positioning comp={comp} />
              ) : c.key === 'conds' ? (
                <Conditions comp={comp} />
              ) : (
                <Guide comp={comp} />
              )}
            </Cell>
          ))}
        </div>
      </Shell>
    </TooltipProvider>
  )
}

type CardKey = 'hero' | 'chars' | 'flex' | 'prio' | 'exodia' | 'stats' | 'pos' | 'conds' | 'guide'

/** One card's grid area: columns and rows, first to last (1-based, inclusive). */
interface Place {
  key: CardKey
  cols: [number, number]
  rows: [number, number]
  /** Doesn't size its row (Conditions beside Positioning): the row's other cards decide its height. */
  contain?: boolean
}

/**
 * Where each card goes. Rows: 1 Characters | Flex units, 2 Item priority | Exodia (skipped when
 * both are empty), 3 Positioning | Conditions, 4 the Guide (meta comps, when it has something).
 * Column 1: the hero beside rows 1-2, Stats beside row 3 (meta comps); a user comp's hero runs
 * down to the last row. A missing card's neighbour spreads into its column. `template` is the
 * grid's rows: content height, except the Guide's, which takes the rest of the window. With no
 * Guide (user comps) Positioning keeps its meta height and the space below stays open.
 */
function placeRows(has: { flex: boolean; prio: boolean; exodia: boolean; stats: boolean; guide: boolean; conds: boolean }) {
  const cells: Place[] = []
  let r = 1
  const pair = (left: CardKey, right: CardKey, hasLeft: boolean, hasRight: boolean, row: number, contain = false): void => {
    if (hasLeft) cells.push({ key: left, cols: [2, hasRight ? 2 : 3], rows: [row, row] })
    if (hasRight) cells.push({ key: right, cols: [hasLeft ? 3 : 2, 3], rows: [row, row], contain: contain && hasLeft })
  }
  pair('chars', 'flex', true, has.flex, r)
  if (has.prio || has.exodia) pair('prio', 'exodia', has.prio, has.exodia, ++r)
  const pos = ++r
  pair('pos', 'conds', true, has.conds, pos, true)
  if (has.stats) {
    cells.push({ key: 'hero', cols: [1, 1], rows: [1, pos - 1] })
    cells.push({ key: 'stats', cols: [1, 1], rows: [pos, pos] })
  } else cells.push({ key: 'hero', cols: [1, 1], rows: [1, pos] })
  if (has.guide) cells.push({ key: 'guide', cols: [1, 3], rows: [++r, r] })
  const template = Array.from({ length: r }, (_, i) =>
    i + 1 < r || !has.guide ? 'auto' : 'minmax(var(--ov-guide-min-h), 1fr)'
  ).join(' ')
  return { cells, template }
}

/** One grid cell: its card fills it. */
function Cell({ place, children }: { place: Place; children: ReactNode }) {
  return (
    <div
      className="ov-cell"
      data-card={place.key}
      data-contain={place.contain || undefined}
      style={{ gridColumn: `${place.cols[0]} / ${place.cols[1] + 1}`, gridRow: `${place.rows[0]} / ${place.rows[1] + 1}` }}
    >
      {children}
    </div>
  )
}

function HeaderActions({ comp, editable }: { comp: Comp; editable: boolean }) {
  const { lk, set } = useSetData()
  const toast = useToast()
  const navigate = useNavigate()
  const textTip = useTextTip()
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
  /** Meta comps: save an editable copy as the user's own comp (the meta comp never changes). */
  const copyToMine = async (): Promise<void> => {
    const name = `${comp.name} (copy)`
    const id = newCompId(name)
    try {
      await window.squire.comps.save({ ...comp, id, name, origin: 'user', onTierList: false, order: null, updatedAt: new Date().toISOString() })
    } catch (err) {
      console.error('Copy to my comps failed', err)
      return toast('Copying failed. Please try again.', 'danger')
    }
    toast(`Copied to My comps as “${name}”`, 'default', {
      action: { label: 'Open in Team builder', onClick: () => navigate(`/builder?comp=${encodeURIComponent(id)}`) },
      duration: 6000
    })
  }
  return (
    <>
      <button className="icon-btn icon-btn--glass ov-head__copy" aria-label="Copy team code" {...textTip('Copy team code')} onClick={copy}>
        <LinkIcon />
      </button>
      {comp.origin === 'meta' && (
        <button className="icon-btn icon-btn--glass ov-head__copy ov-head__mine" aria-label="Copy to my comps" {...textTip('Copy to my comps')} onClick={copyToMine}>
          <Duplicate />
        </button>
      )}
      {editable && (
        <button className="btn btn--primary ov-head__edit" onClick={() => navigate(`/builder?comp=${encodeURIComponent(comp.id)}`)}>
          Edit in team builder
        </button>
      )}
    </>
  )
}

/** Champion portrait hex in a cost ring (no tooltip; the label is for screen readers). */
function Unit({ champion, size, items }: { champion: Champion; size: 'xs' | 'sm' | 'md' | 'lg'; items?: string[] }) {
  const { lk } = useSetData()
  return (
    <span className="ov-unit" role="img" aria-label={champion.name}>
      <UnitHex champion={champion} size={size} items={items?.map((id) => lk.items.get(id))} />
    </span>
  )
}

// ---------- left column ----------

function Hero({ comp, carry, statuses }: { comp: Comp; carry: Champion | undefined; statuses: TraitStatus[] }) {
  const textTip = useTextTip()
  const style = playstyleLabel(comp.playstyle)
  const chips = statuses.filter((s) => s.tier !== 'none')
  return (
    <section className="card hero" data-tier-letter={comp.tier} aria-label={`${comp.name}, ${comp.tier} tier`}>
      <div className="hero__hex">
        <span className="hero__glow" aria-hidden />
        {carry ? (
          <span role="img" aria-label={carry.name}>
            <UnitHex champion={carry} size="hero" tierRing={comp.tier} />
          </span>
        ) : (
          <span className="hero__nohex" />
        )}
      </div>
      <div className="hero__titles">
        <h2 className="hero__name" {...textTip(comp.name)}>
          {comp.name}
        </h2>
        {style && <p className="hero__style">{style}</p>}
      </div>
      <HeroTraits statuses={chips} />
    </section>
  )
}

/**
 * The comp's active traits (unique ones too), always three rows tall so the card never changes
 * size. When they don't all fit, the last chip is "+N", which opens the rest in a popover. How
 * many fit is measured: start with all, drop one at a time until the area doesn't overflow.
 */
function HeroTraits({ statuses }: { statuses: TraitStatus[] }) {
  const tip = useTooltip()
  const box = useRef<HTMLDivElement>(null)
  const more = useRef<HTMLButtonElement>(null)
  const [fit, setFit] = useState(statuses.length)
  const [open, setOpen] = useState(false)
  const [width, setWidth] = useState(0)
  const key = statuses.map((s) => `${s.trait.id}:${s.count}`).join('|')
  // New traits or a new width: measure again from "all of them".
  useLayoutEffect(() => setFit(statuses.length), [key, width, statuses.length])
  useLayoutEffect(() => {
    const el = box.current
    if (el && fit > 0 && el.scrollHeight > el.clientHeight + 1) setFit((f) => f - 1)
  })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const hidden = statuses.slice(fit)
  const chip = (s: TraitStatus) => <TraitChip key={s.trait.id} trait={s.trait} level={s.tier} count={s.count} tip={tip({ kind: 'trait', id: s.trait.id })} />
  return (
    <div ref={box} className="hero__chips" aria-label="Traits">
      {statuses.slice(0, fit).map(chip)}
      {hidden.length > 0 && (
        <button ref={more} className="trait-chip hero__more mono" aria-label={`Show ${hidden.length} more traits`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          +{hidden.length}
        </button>
      )}
      {open && hidden.length > 0 && more.current && (
        <Floating anchor={more.current} onClose={() => setOpen(false)} className="popover hero__more-pop" role="dialog" aria-label="More traits">
          {hidden.map(chip)}
        </Floating>
      )}
    </div>
  )
}

/** The same fields as the Team builder's Comp stats: tier, playstyle, trend, the stats, play rate. */
function Stats({ comp }: { comp: Comp }) {
  const { avgPlace, top4, win, playRate } = comp.stats
  const speed = comp.playstyle.speed
  const tiles = [
    { label: 'Avg place', value: avgPlace === null ? null : avgPlace.toFixed(2) },
    { label: 'Top 4', value: top4 === null ? null : `${top4}%` },
    { label: 'Win', value: win === null ? null : `${win}%` }
  ]
  return (
    <section className="card ov-stats" aria-label="Stats">
      <h2 className="card__title card__title--sm">Stats</h2>
      <div className="ov-line">
        <span>Tier</span>
        <TierTile tier={comp.tier} />
      </div>
      <div className="ov-line">
        <span>Playstyle</span>
        {speed ? <span className="ov-line__pill">{SPEED_LABEL[speed]}</span> : <span className="ov-line__value">Not set</span>}
      </div>
      <div className="ov-line">
        <span>Trend</span>
        {comp.trend ? (
          <span className="ov-line__trend" data-trend={comp.trend}>
            <StatusHex trend={comp.trend} bare />
            {TREND_LABEL[comp.trend]}
          </span>
        ) : (
          <span className="ov-line__value">Not set</span>
        )}
      </div>
      <div className="ov-stats__tiles">
        {tiles.map((t) => (
          <div key={t.label} className="ov-stat">
            <span className="ov-stat__label">{t.label}</span>
            <span className="ov-stat__value mono" data-empty={t.value === null || undefined}>
              {t.value ?? '–'}
            </span>
          </div>
        ))}
      </div>
      <div className="ov-line">
        <span>Play rate</span>
        {playRate ? <span className="ov-line__pill">{PLAY_RATE_LABEL[playRate]}</span> : <span className="ov-line__value">Not set</span>}
      </div>
    </section>
  )
}

// ---------- right column ----------

/** The final board's units, cheapest first (up to 10, one row). */
function BoardStrip({ comp }: { comp: Comp }) {
  const { lk } = useSetData()
  const units = [...comp.board].sort(
    (a, b) => (lk.champions.get(a.championId)?.cost ?? 0) - (lk.champions.get(b.championId)?.cost ?? 0) || a.slot - b.slot
  )
  return (
    <section className="card ov-strip" aria-label="Characters">
      <h2 className="card__title card__title--sm">Characters</h2>
      <div className="ov-strip__row">
        {units.length === 0 ? (
          <p className="empty-note">No units on this board yet.</p>
        ) : (
          units.map((u, i) => {
            const c = lk.champions.get(u.championId)
            return c ? <Unit key={i} champion={c} size="md" items={u.itemIds} /> : null
          })
        )}
      </div>
    </section>
  )
}

/** Champions that can swap in once the core is found (no items or stars). */
function FlexUnits({ comp }: { comp: Comp }) {
  const { lk } = useSetData()
  const flex = comp.flexUnits.map((id) => lk.champions.get(id)).filter((c): c is Champion => !!c)
  return (
    <section className="card ov-strip ov-flex" aria-label="Flex units">
      <h2 className="card__title card__title--sm">Flex units</h2>
      <div className="ov-strip__row">
        {flex.map((c) => (
          <Unit key={c.id} champion={c} size="md" />
        ))}
      </div>
    </section>
  )
}

/** Item priority (with arrows: the order to build them) or Exodia items, in the order set in the Team builder. */
function ItemRow({ title, className, ids, arrows }: { title: string; className: string; ids: string[]; arrows?: boolean }) {
  const { lk } = useSetData()
  const items = ids.map((id) => lk.items.get(id)).filter((i) => !!i)
  return (
    <section className={`card ov-items ${className}`} aria-label={title}>
      <h2 className="card__title card__title--sm">{title}</h2>
      <ol className="item-path ov-items__row" data-arrows={arrows || undefined} aria-label={`${title}, in order`}>
        {items.map((item, i) => (
          <li key={item.id} className="item-path__step">
            {arrows && i > 0 && <ItemArrow />}
            <span className="item-path__item" role="img" aria-label={item.name}>
              <ItemIcon item={item} />
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Positioning({ comp }: { comp: Comp }) {
  const { lk } = useSetData()
  const [names, setNames] = useState(false)
  const at = (row: number, col: number): number => comp.board.findIndex((u) => u.hex.row === row && u.hex.col === col)
  const carry = carryUnit(comp.board)
  const hover = useHoverStars()
  return (
    <section className="card ov-pos" aria-label="Positioning">
      <div className="card__head">
        <h2 className="card__title card__title--sm">Positioning</h2>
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
            const u = comp.board[at(row, col)]
            const c = u ? lk.champions.get(u.championId) : undefined
            if (!u || !c) return {}
            const items = u.itemIds.map((id) => lk.items.get(id)).filter((x) => !!x)
            return {
              edge: 'unit',
              cost: c.cost,
              carry: u === carry,
              content: (
                <>
                  <span
                    className="hex-cell__art"
                    role="img"
                    aria-label={`${c.name}, ${u.star}-star`}
                    onPointerEnter={() => hover.enter(`${row}:${col}`)}
                    onPointerLeave={hover.leave}
                  >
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
          overlay={({ row, col }) => {
            const u = comp.board[at(row, col)]
            if (!u || !lk.champions.has(u.championId)) return null
            // Same rule as the builder board: 3-stars always, others while hovered.
            return <StarPill star={u.star} shown={u.star === 3 || hover.uid === `${row}:${col}`} />
          }}
        />
      </div>
    </section>
  )
}

/** How to play (meta comps): "When to play" and Phase 1-3, read only. Hidden while empty. */
function Guide({ comp }: { comp: Comp }) {
  if (isGuideEmpty(comp.guide)) return null
  return (
    <section className="card ov-guide" aria-label="Guide">
      <h2 className="card__title card__title--sm">Guide</h2>
      <GuideSections guide={comp.guide} />
    </section>
  )
}

/** What signals this comp (meta comps): items, units with their star level, augments. Hidden while empty. */
function Conditions({ comp }: { comp: Comp }) {
  if (isConditionsEmpty(comp.conditions)) return null
  return (
    <section className="card ov-conds" aria-label="Conditions">
      <h2 className="card__title card__title--sm">Conditions</h2>
      <ConditionRows conditions={comp.conditions} />
    </section>
  )
}
