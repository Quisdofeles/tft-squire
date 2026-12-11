// Comp overview: a read view of one comp. Reference: docs/reference/redesign/3-comp-overview.png
// (+ mockups/CompOverview). Two columns on shared rows, so the cards line up like a grid:
//   right: Characters (the final board) with the level 9 add; early units, item priority, flex
//          units; positioning with alt builds beside it; the Guide.
//   left:  the carry hero card (name, playstyle, every active trait incl. unique ones, in a fixed
//          two-row area with "+N" for the rest) beside Characters + the early / priority / flex
//          row; Stats (the Team builder's Comp stats fields) beside Positioning; Conditions
//          beside the Guide. Each left card spans the right rows beside it (placeRows).
// Everything here is edited in the Team builder ("Edit in team builder"); sections with nothing
// to show are left out.
// Meta comps show every card. The user's own comps show only the hero card, Characters and
// Positioning: every other card, including any added later, is meta-only. Meta comps get "Copy to
// my comps" (an editable user comp; the meta comp never changes). "Edit in team builder" shows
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
import { ArrowLeft, Duplicate, Link as LinkIcon, Plus } from '../../components/icons'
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
    trio: meta && (comp.earlyUnits.some((id) => lk.champions.has(id)) || comp.flexUnits.some((id) => lk.champions.has(id)) || comp.itemPriority.some((id) => lk.items.has(id))),
    stats: meta,
    guide: meta && !isGuideEmpty(comp.guide),
    conds: meta && !isConditionsEmpty(comp.conditions)
  })
  return (
    <TooltipProvider render={render}>
      <Shell chips={[`Patch ${comp.patch ?? set.manifest.patch}`, updated && `Updated ${updated}`]} actions={<HeaderActions comp={comp} editable={editable} />}>
        <div className="overview" data-origin={comp.origin} style={{ gridTemplateRows: rows.template }}>
          <Cell rows={rows.hero} side>
            <Hero comp={comp} carry={carry} statuses={statuses} />
          </Cell>
          {/* Meta-only cards: user comps don't get these (nor any card added later). */}
          {rows.stats && (
            <Cell rows={rows.stats} side>
              <Stats comp={comp} />
            </Cell>
          )}
          {rows.conds && (
            <Cell rows={rows.conds} side contain={rows.condsContained}>
              <Conditions comp={comp} />
            </Cell>
          )}
          <Cell rows={rows.strip}>
            <BoardStrip comp={comp} />
          </Cell>
          {rows.trio && (
            <Cell rows={rows.trio}>
              <Trio comp={comp} />
            </Cell>
          )}
          <Cell rows={rows.pair}>
            <div className="overview__pair">
              <Positioning comp={comp} />
              {meta && <AltBuilds comp={comp} />}
            </div>
          </Cell>
          {rows.guide && (
            <Cell rows={rows.guide}>
              <Guide comp={comp} />
            </Cell>
          )}
        </div>
      </Shell>
    </TooltipProvider>
  )
}

type Rows = [number, number] // first and last grid row (1-based)

/**
 * Which grid rows each card takes. The right column stacks Characters, the early / priority /
 * flex row, Positioning (+ Alt builds) and the Guide, one row each (rows without content are
 * skipped). The left cards line up with them: the hero beside everything above Positioning,
 * Stats beside Positioning, Conditions beside the Guide (or in a row of its own when there's no
 * Guide). The last left card reaches down to the last right row. Conditions beside the Guide
 * doesn't size its row (contain): the Guide's height wins and the chips scroll inside.
 * `template` is the grid's rows: the Guide's row takes what's left of the window.
 */
function placeRows(has: { trio: boolean; stats: boolean; guide: boolean; conds: boolean }) {
  let r = 1
  const strip: Rows = [r, r]
  const trio: Rows | null = has.trio ? [++r, r] : null
  const pair: Rows = [++r, r]
  const guide: Rows | null = has.guide ? [++r, r] : null
  const lastRight = r
  const starts: { key: 'hero' | 'stats' | 'conds'; at: number }[] = [{ key: 'hero', at: 1 }]
  if (has.stats) starts.push({ key: 'stats', at: pair[0] })
  if (has.conds) starts.push({ key: 'conds', at: guide ? guide[0] : pair[0] + 1 })
  const left: Partial<Record<'hero' | 'stats' | 'conds', Rows>> = {}
  starts.forEach((s, i) => {
    const next = starts[i + 1]
    left[s.key] = [s.at, next ? next.at - 1 : Math.max(s.at, lastRight)]
  })
  // The page fits the window: every row takes its content's height, except the Guide's, which
  // takes the rest (its text scrolls inside the card).
  const template = Array.from({ length: lastRight }, (_, i) => (guide && i + 1 === guide[0] ? 'minmax(var(--ov-guide-min-h), 1fr)' : 'auto')).join(' ')
  return { strip, trio, pair, guide, hero: left.hero as Rows, stats: left.stats ?? null, conds: left.conds ?? null, condsContained: !!guide, template }
}

/** One grid cell: its card (or row of cards) fills it. */
function Cell({ rows, side, contain, children }: { rows: Rows; side?: boolean; contain?: boolean; children: ReactNode }) {
  return (
    <div className="ov-cell" data-contain={contain || undefined} style={{ gridColumn: side ? 1 : 2, gridRow: `${rows[0]} / ${rows[1] + 1}` }}>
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

function BoardStrip({ comp }: { comp: Comp }) {
  const { lk } = useSetData()
  const units = [...comp.board].sort(
    (a, b) => (lk.champions.get(a.championId)?.cost ?? 0) - (lk.champions.get(b.championId)?.cost ?? 0) || a.slot - b.slot
  )
  const nine = comp.level9.map((id) => lk.champions.get(id)).filter((c): c is Champion => !!c)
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
      {nine.length > 0 && (
        <>
          <span className="ov-strip__plus" aria-hidden>
            <Plus />
          </span>
          <div className="ov-strip__nine" aria-label="Level 9 add">
            {nine.map((c) => (
              <span key={c.id} className="ov-strip__nine-unit">
                <Unit champion={c} size="md" />
                <span className="ov-strip__lv mono">lv 9</span>
              </span>
            ))}
          </div>
        </>
      )}
      </div>
    </section>
  )
}

/** More items than fit beside Early / Flex units: Item priority gets its own line. */
const LONG_PRIORITY = 9

function Trio({ comp }: { comp: Comp }) {
  const { lk } = useSetData()
  const champs = (ids: string[]): Champion[] => ids.map((id) => lk.champions.get(id)).filter((c): c is Champion => !!c)
  const early = champs(comp.earlyUnits)
  const flex = champs(comp.flexUnits)
  const prio = comp.itemPriority.map((id) => lk.items.get(id)).filter((i) => !!i)
  const cards = [
    early.length > 0 && (
      <section key="early" className="card ov-mini" aria-label="Early units">
        <h2 className="card__title card__title--xs">Early units</h2>
        <div className="ov-mini__row">
          {early.map((c) => (
            <Unit key={c.id} champion={c} size="md" />
          ))}
        </div>
      </section>
    ),
    prio.length > 0 && (
      <section key="prio" className="card ov-mini ov-mini--start" data-long={prio.length > LONG_PRIORITY || undefined} aria-label="Item priority">
        <h2 className="card__title card__title--xs">Item priority</h2>
        <ol className="item-path ov-mini__items" aria-label="Items in priority order">
          {prio.map((item, i) => (
            <li key={item.id} className="item-path__step">
              {i > 0 && <ItemArrow />}
              <span className="item-path__item">
                <ItemIcon item={item} />
              </span>
            </li>
          ))}
        </ol>
      </section>
    ),
    flex.length > 0 && (
      <section key="flex" className="card ov-mini" aria-label="Flex units">
        <h2 className="card__title card__title--xs">Flex units</h2>
        <div className="ov-mini__row">
          {flex.map((c) => (
            <Unit key={c.id} champion={c} size="md" />
          ))}
        </div>
      </section>
    )
  ].filter(Boolean)
  if (!cards.length) return null
  return <div className="ov-trio">{cards}</div>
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

function AltBuilds({ comp }: { comp: Comp }) {
  const { lk } = useSetData()
  const rows = comp.altBuilds.filter((r) => lk.champions.has(r.championId))
  if (!rows.length) return null
  return (
    <section className="card ov-alts" aria-label="Alt builds">
      <h2 className="card__title card__title--sm">Alt builds</h2>
      {rows.map((r, i) => {
        const c = lk.champions.get(r.championId)!
        return (
          <div key={`${r.championId}-${i}`} className="ov-alt">
            <span className="ov-alt__who">
              <span className="ov-alt__hex" aria-hidden>
                <ChampionArt champion={c} variant="portrait" />
              </span>
              <span className="ov-alt__name truncate">{c.name}</span>
            </span>
            {r.itemIds.length > 0 && (
              <span className="ov-alt__items">
                {r.itemIds.map((id, n) => (
                  <span key={`${id}-${n}`} className="ov-alt__item">
                    <ItemIcon item={lk.items.get(id)} />
                  </span>
                ))}
              </span>
            )}
          </div>
        )
      })}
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
