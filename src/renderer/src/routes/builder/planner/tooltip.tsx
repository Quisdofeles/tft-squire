// Hover tooltips: one floating panel for the whole planner, placed beside the hovered element
// and kept inside the window. Hidden while dragging.

import { createContext, type ReactNode, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'

interface TooltipState {
  content: ReactNode
  anchor: DOMRect
}

interface TooltipContextValue {
  show: (content: ReactNode, el: Element) => void
  hide: () => void
}

const TooltipContext = createContext<TooltipContextValue | null>(null)
const GAP = 10

export function TooltipProvider({ children, suppressed }: { children: ReactNode; suppressed: boolean }) {
  const [state, setState] = useState<TooltipState | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  const show = useCallback((content: ReactNode, el: Element) => setState({ content, anchor: el.getBoundingClientRect() }), [])
  const hide = useCallback(() => setState(null), [])

  useLayoutEffect(() => {
    if (!state || !ref.current) {
      setPos(null)
      return
    }
    const box = ref.current.getBoundingClientRect()
    const a = state.anchor
    // Prefer the right side of the anchor; flip left if it would leave the window.
    let left = a.right + GAP
    if (left + box.width > window.innerWidth - GAP) left = a.left - box.width - GAP
    let top = a.top + a.height / 2 - box.height / 2
    top = Math.max(GAP, Math.min(top, window.innerHeight - box.height - GAP))
    setPos({ left: Math.max(GAP, left), top })
  }, [state])

  return (
    <TooltipContext.Provider value={{ show, hide }}>
      {children}
      {state && !suppressed && (
        <div
          ref={ref}
          className="planner-tooltip"
          role="tooltip"
          style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden', left: 0, top: 0 }}
        >
          {state.content}
        </div>
      )}
    </TooltipContext.Provider>
  )
}

/** Props to spread on an element so hovering it shows `content`. */
export function useTooltip(): (content: () => ReactNode) => {
  onMouseEnter: (e: React.MouseEvent) => void
  onMouseLeave: () => void
} {
  const ctx = useContext(TooltipContext)
  if (!ctx) throw new Error('useTooltip must be used inside <TooltipProvider>')
  return (content) => ({
    onMouseEnter: (e) => ctx.show(content(), e.currentTarget),
    onMouseLeave: ctx.hide
  })
}
