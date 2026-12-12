// Drag-to-scroll for the Team compositions areas that scroll inside a filled page (.tl-scroll:
// Best in slot, Items, Augments). They draw no scrollbar; the wheel, trackpad, keyboard and
// dragging scroll them.

import { useEffect, useState } from 'react'

/** A press that moves further than this (px) is a drag-scroll, not a click. */
const DRAG_SLOP = 5

/**
 * Drag to scroll (the area has no scrollbar to grab). A press that moves more than DRAG_SLOP
 * scrolls instead of clicking the tile under it. Presses on elements matching `ignore` are left
 * alone (Items / Augments: tiles you drag to reorder). Returns whether the area is scrolled down
 * (for the top fade). `key`: change it when the area is mounted anew (a tab switch) to re-attach.
 */
export function useDragScroll(ref: React.RefObject<HTMLDivElement | null>, ignore?: string, key?: unknown): boolean {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let start: { y: number; top: number; id: number } | null = null
    let dragged = false
    // Moves and the release are followed on the window, so the drag keeps going when the pointer
    // leaves the grid (above it, onto the header, or out of the window).
    const move = (e: PointerEvent): void => {
      if (!start || e.pointerId !== start.id) return
      const dy = e.clientY - start.y
      if (!dragged && Math.abs(dy) < DRAG_SLOP) return
      if (!dragged) {
        dragged = true
        el.dataset.dragging = 'true'
      }
      el.scrollTop = start.top - dy
    }
    const up = (e: PointerEvent): void => {
      if (!start || e.pointerId !== start.id) return
      start = null
      delete el.dataset.dragging
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    const down = (e: PointerEvent): void => {
      if (e.button !== 0) return
      if (ignore && (e.target as Element | null)?.closest?.(ignore)) return
      start = { y: e.clientY, top: el.scrollTop, id: e.pointerId }
      dragged = false
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', up)
    }
    // A drag ends with a click on whatever is under the pointer: swallow that one.
    const click = (e: MouseEvent): void => {
      if (!dragged) return
      dragged = false
      e.preventDefault()
      e.stopPropagation()
    }
    const onScroll = (): void => setScrolled(el.scrollTop > 0)
    el.addEventListener('pointerdown', down)
    el.addEventListener('click', click, true)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      el.removeEventListener('click', click, true)
      el.removeEventListener('scroll', onScroll)
    }
  }, [ref, ignore, key])
  return scrolled
}
