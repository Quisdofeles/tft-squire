// Tier list > Comps: every comp (shipped + saved on this PC) by its tier. Each comp shows as its
// carry's hex portrait (the first Item priority row) with a cost-color ring, its key trait in a
// hex on the bottom point, and a status badge top-left: rising / falling / new, or for X
// (situational) comps the tier it plays at when it hits. Click opens the Comp overview.
//
// Drag and drop (pointer events, no library): press a comp and move more than a few pixels to
// pick it up. A ghost of the hex follows the pointer, the row under it lights up in its tier
// color and a gap opens where it will land. Release to move it there (saved right away by the
// page, see TierListPage's moveComp); Escape cancels. A press without moving is a click.
// Keyboard: with a comp focused, Alt+Up / Alt+Down move it a tier up / down, Alt+Left /
// Alt+Right move it one place left / right in its row.

import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router'
import { ChampionArt, StatusHex, TraitIcon, UnitHex } from '../../components/game'
import { compIconChampion, playstyleLabel, TREND_LABEL } from '../../lib/comp-format'
import { computeTraits } from '../../lib/game/traits'
import { useSetData } from '../../lib/set-data'
import { type Comp, COMP_TIERS, type CompTier } from '../../types'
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
  focusId
}: {
  /** Shown comps, already sorted (byTierOrder). */
  comps: Comp[]
  view: View
  filtered: boolean
  /** Move a comp to `tier` at `index` (counted among the shown comps of that tier, without it). */
  onMove: (id: string, tier: CompTier, index: number) => void
  /** Comp to keep keyboard focus on after a keyboard move (it may have changed rows). */
  focusId: string | null
}) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const suppressClick = useRef(false)
  const onMoveRef = useRef(onMove)
  onMoveRef.current = onMove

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
      const { tier, index } = readTarget(ev.clientX, ev.clientY, comp.id)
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
    if (!tier || index < 0 || (tier === comp.tier && index > row.length - 1)) return
    onMove(comp.id, tier, index)
  }

  return (
    <div className="tl-rows" data-drag-active={drag ? true : undefined}>
      {COMP_TIERS.map((tier) => {
        const inRow = comps.filter((c) => c.tier === tier && c.id !== drag?.id)
        const items: ReactNode[] = inRow.map((c) =>
          view === 'grid' ? (
            <CarryToken key={c.id} comp={c} begin={begin} suppressClick={suppressClick} onKey={onKey} />
          ) : (
            <CompLine key={c.id} comp={c} begin={begin} suppressClick={suppressClick} onKey={onKey} />
          )
        )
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
      {drag &&
        createPortal(
          <div className="tl-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden>
            {drag.preview}
          </div>,
          document.body
        )}
    </div>
  )
}

/** Which row is under the pointer, and the index the comp would take in it. */
function readTarget(x: number, y: number, id: string): { tier: CompTier | null; index: number } {
  const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('.tl-row[data-tier-letter]')
  const tier = (row?.dataset.tierLetter as CompTier | undefined) ?? null
  if (!row || !tier) return { tier: null, index: 0 }
  // Reading order: the first comp that starts after the pointer (row by row, then left to right).
  const items = [...row.querySelectorAll<HTMLElement>('[data-comp-id]')].filter((el) => el.dataset.compId !== id)
  let index = items.length
  for (let i = 0; i < items.length; i++) {
    const r = items[i].getBoundingClientRect()
    if (y < r.top || (y <= r.bottom && x < r.left + r.width / 2)) {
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
  const badge = comp.tier === 'X' && comp.hitTier ? `plays at ${comp.hitTier} tier when it hits` : comp.trend ? TREND_LABEL[comp.trend] : null
  const label = [comp.name, carry?.name, key?.name, badge].filter(Boolean).join(' · ')
  return { carry, key, label }
}

function useItemHandlers({ comp, begin, suppressClick, onKey }: ItemProps, preview: ReactNode) {
  const navigate = useNavigate()
  return {
    'data-comp-id': comp.id,
    onPointerDown: (e: React.PointerEvent) => begin(e, comp, preview),
    onClick: () => {
      if (!suppressClick.current) navigate(`/comp-overview/${encodeURIComponent(comp.id)}`)
    },
    onKeyDown: (e: React.KeyboardEvent) => onKey(e, comp),
    onDragStart: (e: React.DragEvent) => e.preventDefault()
  }
}

function Badge({ comp }: { comp: Comp }) {
  if (comp.tier === 'X' && comp.hitTier) return <StatusHex tier={comp.hitTier} className="tl-carry__badge" />
  if (comp.trend) return <StatusHex trend={comp.trend} className="tl-carry__badge" />
  return null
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

function CompLine(props: ItemProps) {
  const { comp } = props
  const { carry, label } = useCompFace(comp)
  const style = playstyleLabel(comp.playstyle)
  const body = (
    <>
      <span className="tl-line__hex" data-cost={carry?.cost}>
        {carry && <ChampionArt champion={carry} variant="portrait" />}
      </span>
      <span className="tl-line__text">
        <span className="tl-line__name truncate">{comp.name}</span>
        {style && <span className="tl-line__sub truncate">{style}</span>}
      </span>
      <Badge comp={comp} />
    </>
  )
  const preview = <span className="tl-line tl-line--ghost">{body}</span>
  return (
    <button className="tl-line" aria-label={`Open ${label}. Alt+arrow keys move it.`} {...useItemHandlers(props, preview)}>
      {body}
    </button>
  )
}
