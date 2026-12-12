// Editable lists of small chips (items, champions, augments): one way to edit them everywhere in
// the Team builder (Item priority, Exodia, the Guide's champions, every Conditions row):
//   click a chip = remove it (or its small × in the corner, shown on hover / keyboard focus)
//   drag a chip  = reorder it (the others make room; rows may wrap)
//   keyboard     = Enter / Space removes, Alt+Left / Alt+Right moves the focused chip
// The + that adds chips (a picker) sits in the list's heading. Pointer events only, like the
// board's drag and drop (routes/builder/planner/dnd.tsx).

import { type ReactNode, useRef, useState } from 'react'
import { X } from './icons'

const DRAG_THRESHOLD = 5

/**
 * Live drag to reorder one list: while dragging, the chip moves to the spot under the pointer
 * (reading order, so wrapped rows work too); releasing keeps the new order. A press that never
 * moved is a click (remove).
 */
export function useReorder<T extends HTMLElement = HTMLElement>(ids: string[], onChange: (next: string[]) => void) {
  const ref = useRef<T>(null)
  const [preview, setPreview] = useState<{ ids: string[]; id: string } | null>(null)
  const press = (e: React.PointerEvent, id: string, onClick: () => void): void => {
    if (e.button !== 0) return
    e.preventDefault()
    const startX = e.clientX
    const startY = e.clientY
    let order: string[] | null = null
    const move = (ev: PointerEvent): void => {
      if (!order && Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return
      // The other chips decide the new spot: count those before the pointer in reading order.
      const els = [...(ref.current?.querySelectorAll<HTMLElement>('[data-reorder-id]') ?? [])].filter((el) => el.dataset.reorderId !== id)
      const at = els.filter((el) => {
        const r = el.getBoundingClientRect()
        return ev.clientY > r.bottom || (ev.clientY >= r.top && ev.clientX > r.left + r.width / 2)
      }).length
      const rest = ids.filter((x) => x !== id)
      order = [...rest.slice(0, at), id, ...rest.slice(at)]
      setPreview({ ids: order, id })
    }
    const stop = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', stop)
      setPreview(null)
    }
    const up = (): void => {
      stop()
      if (!order) onClick()
      else if (order.join() !== ids.join()) onChange(order)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', stop)
  }
  /** Enter / Space removes the focused chip; Alt+Left / Alt+Right moves it one place. */
  const keys = (e: React.KeyboardEvent, id: string): void => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onChange(ids.filter((x) => x !== id))
    } else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault()
      const i = ids.indexOf(id)
      const j = i + (e.key === 'ArrowLeft' ? -1 : 1)
      if (i < 0 || j < 0 || j >= ids.length) return
      const next = [...ids]
      ;[next[i], next[j]] = [next[j], next[i]]
      onChange(next)
    }
  }
  return { ref, shown: preview?.ids ?? ids, dragging: preview?.id ?? null, press, keys }
}

/**
 * One editable chip: the chip itself is a button (click removes, drag reorders), with the small
 * × in its corner. `after` sits below the button inside the chip (a condition unit's stars).
 */
export function EditChip({
  id,
  label,
  className = '',
  list,
  onRemove,
  children,
  after
}: {
  id: string
  /** What the chip is ("Infinity Edge", "2-star Ziggs"). */
  label: string
  className?: string
  list: ReturnType<typeof useReorder>
  onRemove: () => void
  children: ReactNode
  after?: ReactNode
}) {
  return (
    <span className={`edit-chip ${className}`} data-reorder-id={id} data-dragging={list.dragging === id || undefined}>
      <button
        type="button"
        className="edit-chip__body"
        aria-label={`${label}. Click to remove, drag to reorder`}
        onPointerDown={(e) => list.press(e, id, onRemove)}
        onKeyDown={(e) => list.keys(e, id)}
      >
        {children}
      </button>
      {after}
      <button type="button" className="meta-chip__x edit-chip__x" aria-label={`Remove ${label}`} onPointerDown={(e) => e.stopPropagation()} onClick={onRemove}>
        <X />
      </button>
    </span>
  )
}
