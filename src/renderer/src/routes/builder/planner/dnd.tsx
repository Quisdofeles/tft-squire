// Minimal drag and drop built on pointer events (no library).
//
// How it works: pressing on a draggable records the start point. Moving more than a few pixels
// turns it into a drag: a ghost image follows the pointer. On release we look at the element
// under the pointer; the nearest ancestor with `data-drop` is the drop target. A press that never
// moved counts as a click instead.
//
// Drop targets mark themselves with attributes:
//   data-drop="slot" data-slot="3"           a board slot (Slots view)
//   data-drop="hex"  data-row="0" data-col="4"  a board hex (Board view)
//   data-drop="flex" data-flex="2"           a Flex view slot
//   data-board                               anything inside the board; a unit dropped outside it is removed

import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { DropTarget, FlexTarget } from './state'

export type DragPayload =
  | { kind: 'champion'; championId: string }
  | { kind: 'unit'; uid: string }
  | { kind: 'item'; itemId: string }
  /** A flex unit, by its slot in the Flex view. */
  | { kind: 'flex'; index: number }

export type DropSpot = DropTarget | FlexTarget

export interface DropInfo {
  target: DropSpot | null
  insideBoard: boolean
}

interface DragState {
  payload: DragPayload
  preview: ReactNode
  x: number
  y: number
}

interface DndContextValue {
  dragging: DragState | null
  /** Key of the drop target under the pointer, e.g. "slot:3" or "hex:0:4". */
  hoverKey: string | null
  begin: (e: React.PointerEvent, payload: DragPayload, preview: ReactNode, onClick?: (e: PointerEvent) => void) => void
}

const DndContext = createContext<DndContextValue | null>(null)

const DRAG_THRESHOLD = 5

function readTarget(x: number, y: number): DropInfo & { key: string | null } {
  const el = document.elementFromPoint(x, y)
  const insideBoard = !!el?.closest('[data-board]')
  const drop = el?.closest<HTMLElement>('[data-drop]')
  if (!drop) return { target: null, insideBoard, key: null }
  if (drop.dataset.drop === 'slot') {
    const slot = Number(drop.dataset.slot)
    return { target: { kind: 'slot', slot }, insideBoard, key: `slot:${slot}` }
  }
  if (drop.dataset.drop === 'flex') {
    const index = Number(drop.dataset.flex)
    return { target: { kind: 'flex', index }, insideBoard, key: `flex:${index}` }
  }
  const row = Number(drop.dataset.row)
  const col = Number(drop.dataset.col)
  return { target: { kind: 'hex', hex: { row, col } }, insideBoard, key: `hex:${row}:${col}` }
}

export function DndProvider({ children, onDrop }: { children: ReactNode; onDrop: (payload: DragPayload, info: DropInfo) => void }) {
  const [dragging, setDragging] = useState<DragState | null>(null)
  const [hoverKey, setHoverKey] = useState<string | null>(null)
  const onDropRef = useRef(onDrop)
  onDropRef.current = onDrop

  const begin = useCallback<DndContextValue['begin']>((e, payload, preview, onClick) => {
    if (e.button !== 0) return
    e.preventDefault()
    const startX = e.clientX
    const startY = e.clientY
    let started = false

    const stop = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', stop)
      setDragging(null)
      setHoverKey(null)
    }
    const move = (ev: PointerEvent): void => {
      if (!started && Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return
      started = true
      setDragging({ payload, preview, x: ev.clientX, y: ev.clientY })
      setHoverKey(readTarget(ev.clientX, ev.clientY).key)
    }
    const up = (ev: PointerEvent): void => {
      stop()
      if (started) {
        const { target, insideBoard } = readTarget(ev.clientX, ev.clientY)
        onDropRef.current(payload, { target, insideBoard })
      } else {
        onClick?.(ev)
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', stop)
  }, [])

  return (
    <DndContext.Provider value={{ dragging, hoverKey, begin }}>
      {children}
      {dragging &&
        createPortal(
          <div className="drag-ghost" style={{ left: dragging.x, top: dragging.y }}>
            {dragging.preview}
          </div>,
          document.body
        )}
    </DndContext.Provider>
  )
}

export function useDnd(): DndContextValue {
  const ctx = useContext(DndContext)
  if (!ctx) throw new Error('useDnd must be used inside <DndProvider>')
  return ctx
}
