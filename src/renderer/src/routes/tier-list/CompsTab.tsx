// Team compositions > Comps: every meta comp, plus the user's own comps they put on the tier list
// (marked with a person badge), by tier, in two views:
// - Tiled (default): one block per tier; each comp is its carry's hex portrait (the crowned
//   unit) with a cost-color ring, its key trait in a hex on the bottom point, and a status badge
//   top-left: rising / falling / new.
// - Rows (like TFT Academy, docs/reference/round-2/6-tft-academy-rows.png): one full-width row
//   per comp with a border in its tier color: tier badge, carry hex, name, active trait chips (as
//   many as fit on one line, then "+N"),
//   then every unit with its items, and "+" the level 9 adds. Grouped by tier, in tier order.
// Click opens the Comp overview.
//
// Drag and drop (pointer events, no library), both views: press a comp and move more than a few
// pixels to pick it up. A ghost follows the pointer, the tier under it lights up in its color
// and a gap opens where it will land. Release to move it there (saved right away by the page,
// see TierListPage's moveComp); Escape cancels. A press without moving is a click.
// Keyboard: with a comp focused, Alt+Up / Alt+Down move it a tier up / down, Alt+Left /
// Alt+Right move it one place left / right in its row.
// Who may move what comes from the page (canMoveTo, comp-moves.ts): in user mode a meta comp only
// moves inside its own tier (other tiers don't light up), the user's own comps go anywhere.

import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router'
import { ChampionArt, StatusHex, TraitChip, TraitIcon, UnitHex } from '../../components/game'
import { Plus, Star, User } from '../../components/icons'
import { compIconChampion, inBoardOrder, playstyleLabel, TREND_LABEL } from '../../lib/comp-format'
import { computeTraits, type TraitStatus } from '../../lib/game/traits'
import { useSetData } from '../../lib/set-data'
import { type Champion, type Comp, COMP_TIERS, type CompTier } from '../../types'
import { stepTier } from './comp-moves'
import { TierRow, type View } from './TierRows'

const TIER_NAME = { S: 'S tier', A: 'A tier', B: 'B tier', C: 'C tier', X: 'X tier, situational' } as const
const DRAG_THRESHOLD = 5

interface Drag {
  id: string
  x: number
  y: number
  /** Row under the pointer, and where in it the comp would land. */
  tier: CompTier | null
  index: number
  preview: ReactNode
}

export function CompsTab({
  comps,
  view,
  filtered,
  onMove,
  canMoveTo,
  focusId
}: {
  /** Shown comps, already sorted (byTierOrder). */
  comps: Comp[]
  view: View
  filtered: boolean
  /** Move a comp to `tier` at `index` (counted among the shown comps of that tier, without it). */
  onMove: (id: string, tier: CompTier, index: number) => void
  /** Whether a comp may be dropped in a tier. */
  canMoveTo: (comp: Comp, tier: CompTier) => boolean
  /** Comp to keep keyboard focus on after a keyboard move (it may have changed rows). */
  focusId: string | null
}) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const suppressClick = useRef(false)
  const onMoveRef = useRef(onMove)
  onMoveRef.current = onMove
  const viewRef = useRef(view)
  viewRef.current = view
  const canRef = useRef(canMoveTo)
  canRef.current = canMoveTo

  useLayoutEffect(() => {
    if (focusId) document.querySelector<HTMLElement>(`[data-comp-id="${CSS.escape(focusId)}"]`)?.focus()
  }, [focusId, comps])

  const begin = useCallback((e: React.PointerEvent, comp: Comp, preview: ReactNode) => {
    if (e.button !== 0) return
    const startX = e.clientX
    const startY = e.clientY
    let started = false
    let last: Drag | null = null

    const stop = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key, true)
      setDrag(null)
      document.documentElement.removeAttribute('data-dragging')
    }
    const cancel = (): void => {
      if (started) {
        suppressClick.current = true
        window.setTimeout(() => (suppressClick.current = false), 0)
      }
      stop()
    }
    const move = (ev: PointerEvent): void => {
      if (!started && Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return
      if (!started) document.documentElement.setAttribute('data-dragging', '')
      started = true
      const target = readTarget(ev.clientX, ev.clientY, comp.id, viewRef.current)
      const { tier, index } = target.tier && canRef.current(comp, target.tier) ? target : { tier: null, index: 0 }
      last = { id: comp.id, x: ev.clientX, y: ev.clientY, tier, index, preview }
      setDrag(last)
    }
    const up = (): void => {
      const d = last
      cancel()
      if (started && d?.tier) onMoveRef.current(d.id, d.tier, d.index)
    }
    const key = (ev: KeyboardEvent): void => {
      if (ev.key !== 'Escape' || !started) return
      ev.preventDefault()
      ev.stopPropagation()
      cancel()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key, true)
  }, [])

  const onKey = (e: React.KeyboardEvent, comp: Comp): void => {
    if (!e.altKey) return
    const row = comps.filter((c) => c.tier === comp.tier)
    const at = row.findIndex((c) => c.id === comp.id)
    let tier: CompTier | null = comp.tier
    let index = at
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      tier = stepTier(comp.tier, e.key === 'ArrowUp' ? -1 : 1)
      index = Math.min(at, comps.filter((c) => c.tier === tier).length)
    } else if (e.key === 'ArrowLeft') index = at - 1
    else if (e.key === 'ArrowRight') index = at + 1
    else return
    e.preventDefault()
    if (!tier || !canMoveTo(comp, tier) || index < 0 || (tier === comp.tier && index > row.length - 1)) return
    onMove(comp.id, tier, index)
  }

  const ghost =
    drag &&
    createPortal(
      <div className="tl-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden>
        {drag.preview}
      </div>,
      document.body
    )

  if (view === 'list') {
    const none = comps.length === 0
    return (
      <div className="tl-crows" data-drag-active={drag ? true : undefined}>
        {none && <p className="card page-state empty-note">{filtered ? 'No comps match.' : 'No comps yet'}</p>}
        {COMP_TIERS.map((tier) => {
          const inTier = comps.filter((c) => c.tier === tier && c.id !== drag?.id)
          const over = drag?.tier === tier
          // Empty tiers only show while dragging, as a place to drop.
          if (!inTier.length && !drag) return null
          const items: ReactNode[] = inTier.map((c) => <CompRow key={c.id} comp={c} begin={begin} suppressClick={suppressClick} onKey={onKey} />)
          if (over) items.splice(Math.min(drag.index, items.length), 0, <span key="gap" className="tl-gap" data-view="list" data-tier-letter={tier} aria-hidden />)
          return (
            <section key={tier} className="tl-group" data-tier-letter={tier} data-drop-tier={tier} data-drop-target={over || undefined} aria-label={TIER_NAME[tier]}>
              {items.length ? items : <p className="tl-group__empty">Drop here: {TIER_NAME[tier]}</p>}
            </section>
          )
        })}
        {ghost}
      </div>
    )
  }

  return (
    <div className="tl-rows" data-drag-active={drag ? true : undefined}>
      {COMP_TIERS.map((tier) => {
        const inRow = comps.filter((c) => c.tier === tier && c.id !== drag?.id)
        const items: ReactNode[] = inRow.map((c) => <CarryToken key={c.id} comp={c} begin={begin} suppressClick={suppressClick} onKey={onKey} />)
        const over = drag?.tier === tier
        if (over) items.splice(Math.min(drag.index, items.length), 0, <span key="gap" className="tl-gap" data-view={view} aria-hidden />)
        return (
          <TierRow
            key={tier}
            tier={tier}
            name={TIER_NAME[tier]}
            view={view}
            dropTarget={over}
            empty={drag ? 'Drop here' : filtered ? 'No comps match.' : 'No comps yet'}
          >
            {items}
          </TierRow>
        )
      })}
      {ghost}
    </div>
  )
}

/** Which tier is under the pointer, and the index the comp would take in it. */
function readTarget(x: number, y: number, id: string, view: View): { tier: CompTier | null; index: number } {
  const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop-tier]')
  const tier = (row?.dataset.dropTier as CompTier | undefined) ?? null
  if (!row || !tier) return { tier: null, index: 0 }
  const items = [...row.querySelectorAll<HTMLElement>('[data-comp-id]')].filter((el) => el.dataset.compId !== id)
  let index = items.length
  for (let i = 0; i < items.length; i++) {
    const r = items[i].getBoundingClientRect()
    // Rows: above the middle of a row. Tiles: reading order (row by row, then left to right).
    const before = view === 'list' ? y < r.top + r.height / 2 : y < r.top || (y <= r.bottom && x < r.left + r.width / 2)
    if (before) {
      index = i
      break
    }
  }
  return { tier, index }
}

interface ItemProps {
  comp: Comp
  begin: (e: React.PointerEvent, comp: Comp, preview: ReactNode) => void
  suppressClick: React.RefObject<boolean>
  onKey: (e: React.KeyboardEvent, comp: Comp) => void
}

function useCompFace(comp: Comp) {
  const { lk } = useSetData()
  const iconId = compIconChampion(comp)
  const carry = iconId ? lk.champions.get(iconId) : undefined
  // Key trait: the highest active non-unique trait, else the carry's own first shared trait.
  const active = computeTraits(comp.board, lk).find((s) => s.tier !== 'none' && s.tier !== 'unique')?.trait
  const own = carry?.traits.map((id) => lk.traits.get(id)).find((t) => t && t.breakpoints.length > 1)
  const key = active ?? own ?? (carry ? lk.traits.get(carry.traits[0]) : undefined)
  const badge = comp.trend ? TREND_LABEL[comp.trend] : null
  const label = [comp.name, carry?.name, key?.name, badge, comp.origin === 'user' ? 'your comp' : null].filter(Boolean).join(' · ')
  return { carry, key, label }
}

function useItemHandlers({ comp, begin, suppressClick, onKey }: ItemProps, preview: ReactNode) {
  const navigate = useNavigate()
  const location = useLocation()
  return {
    'data-comp-id': comp.id,
    onPointerDown: (e: React.PointerEvent) => begin(e, comp, preview),
    onClick: () => {
      // The overview's back button returns here (same tab and view).
      if (!suppressClick.current) navigate(`/comp-overview/${encodeURIComponent(comp.id)}`, { state: { from: location.pathname + location.search } })
    },
    onKeyDown: (e: React.KeyboardEvent) => onKey(e, comp),
    onDragStart: (e: React.DragEvent) => e.preventDefault()
  }
}

function Badge({ comp }: { comp: Comp }) {
  return (
    <>
      {comp.trend && <StatusHex trend={comp.trend} className="tl-carry__badge" />}
      {/* The user's own comp (user data, not meta): a person badge top-right. */}
      {comp.origin === 'user' && (
        <span className="tl-carry__mine" aria-hidden>
          <User />
        </span>
      )}
    </>
  )
}

function CarryFace({ comp }: { comp: Comp }) {
  const { carry, key } = useCompFace(comp)
  return (
    <>
      {carry ? <UnitHex champion={carry} size="lg" /> : <span className="tl-carry__empty" />}
      {key && (
        <span className="tl-carry__trait" aria-hidden>
          <span className="tl-carry__trait-fill">
            <TraitIcon trait={key} className="tl-carry__trait-icon" />
          </span>
        </span>
      )}
      <Badge comp={comp} />
    </>
  )
}

function CarryToken(props: ItemProps) {
  const { label } = useCompFace(props.comp)
  const preview = (
    <span className="tl-carry">
      <CarryFace comp={props.comp} />
    </span>
  )
  return (
    <button className="tl-carry" aria-label={`Open ${label}. Alt+arrow keys move it.`} {...useItemHandlers(props, preview)}>
      <CarryFace comp={props.comp} />
    </button>
  )
}

/** Small pill (carry hex + name + playstyle): the drag ghost of a row. */
function CompPill({ comp, carry }: { comp: Comp; carry: Champion | undefined }) {
  const style = playstyleLabel(comp.playstyle)
  return (
    <span className="tl-line tl-line--ghost">
      <span className="tl-line__hex" data-cost={carry?.cost}>
        {carry && <ChampionArt champion={carry} variant="portrait" />}
      </span>
      <span className="tl-line__text">
        <span className="tl-line__name truncate">{comp.name}</span>
        {style && <span className="tl-line__sub truncate">{style}</span>}
      </span>
    </span>
  )
}

/**
 * Row view: every active trait (unique ones too) on one line, as many as fit; the rest are
 * counted in a "+N" chip at the end. How many fit is measured: start with all, drop one at a
 * time until the line doesn't overflow; measured again when the traits or the width change.
 */
function RowTraits({ traits }: { traits: TraitStatus[] }) {
  const box = useRef<HTMLSpanElement>(null)
  const [fit, setFit] = useState(traits.length)
  const [width, setWidth] = useState(0)
  const key = traits.map((t) => `${t.trait.id}:${t.count}`).join('|')
  useLayoutEffect(() => setFit(traits.length), [key, width, traits.length])
  useLayoutEffect(() => {
    const el = box.current
    if (el && fit > 0 && el.scrollWidth > el.clientWidth + 1) setFit((n) => n - 1)
  })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const hidden = traits.length - fit
  return (
    <span ref={box} className="tl-crow__traits">
      {traits.slice(0, fit).map((t) => (
        <TraitChip key={t.trait.id} trait={t.trait} level={t.tier} count={t.count} />
      ))}
      {hidden > 0 && (
        <span className="trait-chip tl-crow__more mono" aria-label={`${hidden} more traits`}>
          +{hidden}
        </span>
      )}
    </span>
  )
}

/** Row view: one full-width row per comp, like TFT Academy's. */
function CompRow(props: ItemProps) {
  const { comp } = props
  const { lk } = useSetData()
  const { carry, label } = useCompFace(comp)
  const traits = computeTraits(comp.board, lk).filter((t) => t.tier !== 'none')
  // Units by cost, then board order (like the Comp overview's final board).
  const units = inBoardOrder(comp.board)
    .map((u) => ({ u, c: lk.champions.get(u.championId) }))
    .filter((x): x is { u: (typeof comp.board)[number]; c: Champion } => !!x.c)
    .sort((a, b) => a.c.cost - b.c.cost)
  const nine = comp.level9.map((id) => lk.champions.get(id)).filter((c): c is Champion => !!c)
  const style = playstyleLabel(comp.playstyle)
  return (
    <button
      className="tl-crow"
      data-tier-letter={comp.tier}
      aria-label={`Open ${label}. Alt+arrow keys move it.`}
      {...useItemHandlers(props, <CompPill comp={comp} carry={carry} />)}
    >
      <span className="tl-crow__tier" aria-hidden>
        <span className="tl-crow__tier-fill">{comp.tier}</span>
      </span>
      <span className="tl-crow__carry">
        {carry ? <UnitHex champion={carry} size="md" /> : <span className="tl-carry__empty" />}
        <Badge comp={comp} />
      </span>
      <span className="tl-crow__info">
        <span className="tl-crow__name truncate">{comp.name}</span>
        {traits.length > 0 ? (
          <RowTraits traits={traits} />
        ) : (
          style && <span className="tl-crow__sub truncate">{style}</span>
        )}
      </span>
      <span className="tl-crow__units">
        {units.map(({ u, c }, i) => (
          <span key={`${u.championId}-${i}`} className="tl-crow__unit" data-carry={u.carry || undefined}>
            {u.star > 1 && (
              <span className="tl-crow__stars" aria-hidden>
                {Array.from({ length: u.star }, (_, n) => (
                  <Star key={n} filled />
                ))}
              </span>
            )}
            <UnitHex champion={c} size="sm" items={u.itemIds.map((id) => lk.items.get(id))} />
          </span>
        ))}
        {nine.length > 0 && (
          <>
            <span className="tl-crow__plus" aria-hidden>
              <Plus />
            </span>
            {nine.map((c) => (
              <span key={c.id} className="tl-crow__unit tl-crow__unit--nine">
                <span className="tl-crow__lv mono" aria-hidden>
                  9
                </span>
                <UnitHex champion={c} size="sm" />
              </span>
            ))}
          </>
        )}
      </span>
    </button>
  )
}
