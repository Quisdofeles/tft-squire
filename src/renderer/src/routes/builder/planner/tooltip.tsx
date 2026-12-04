// Hover tooltips: one floating panel for the whole planner, placed beside the hovered element and
// kept inside the window.
//
// A tooltip is described by WHAT it shows ({ kind: 'unit', uid }), not by a rendered snapshot.
// The provider renders it from the current planner data on every render, so a tooltip updates
// the moment its unit's stars, items or carry/core change. It closes:
// - when its subject is gone (the renderer returns null, e.g. the unit was removed),
// - when the element it points at is gone or now shows something else (moved / swapped units:
//   every anchor carries data-tip-key, checked after each render),
// - on any press outside that element, on scroll or wheel, and when a drag starts.
// Presses on a placed unit keep its tooltip open (e.g. right-click to change stars) so it can
// update live; those anchors carry data-tip-live. Any other press closes it.

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react'

export type TipDesc =
  | { kind: 'champion'; id: string }
  | { kind: 'unit'; uid: string }
  | { kind: 'unitItem'; uid: string; index: number }
  | { kind: 'trait'; id: string }
  | { kind: 'item'; id: string }
  | { kind: 'help' }

export const tipKey = (d: TipDesc): string => JSON.stringify(d)

interface Active {
  desc: TipDesc
  key: string
  el: HTMLElement
}

interface TooltipContextValue {
  show: (desc: TipDesc, el: HTMLElement) => void
  leave: (el: HTMLElement) => void
}

const TooltipContext = createContext<TooltipContextValue | null>(null)

export function TooltipProvider({
  children,
  suppressed,
  render
}: {
  children: ReactNode
  /** True while dragging: any open tooltip closes. */
  suppressed: boolean
  /** Renders a tooltip body from current data; null = nothing to show (closes the tooltip). */
  render: (desc: TipDesc) => ReactNode | null
}) {
  const [active, setActive] = useState<Active | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  // An element whose tooltip was just closed by a press, scroll or drag. The browser can send a
  // synthetic "mouse entered" right after (layout changed under a still pointer); that must not
  // reopen it. The block lifts when the pointer really leaves that element.
  const blocked = useRef<HTMLElement | null>(null)

  // Checked when React applies the update, not when it's requested: a "mouse entered" queued
  // just before a click is applied after the click's (higher-priority) close, so checking at
  // request time would let it reopen the tooltip.
  const show = useCallback((desc: TipDesc, el: HTMLElement) => {
    setActive((prev) => (blocked.current === el ? prev : { desc, key: tipKey(desc), el }))
  }, [])
  const leave = useCallback((el: HTMLElement) => {
    if (blocked.current === el) blocked.current = null
    setActive(null)
  }, [])
  /**
   * Close, and keep the element under the pointer from reopening it right away: `el` (the anchor
   * that was pressed), else the open tooltip's anchor if the pointer is still on it.
   */
  const dismiss = useCallback((el?: Element | null) => {
    if (el instanceof HTMLElement) blocked.current = el
    setActive((a) => {
      if (a && !el && a.el.matches(':hover')) blocked.current = a.el
      return null
    })
  }, [])

  // Drag start closes it.
  useEffect(() => {
    if (suppressed) dismiss()
  }, [suppressed, dismiss])

  // Always listening (not only while open): a "mouse entered" and a press can arrive together,
  // before the tooltip has opened. Presses close it, except on a placed unit's own tooltip
  // (data-tip-live), which stays open to show the change. Scrolling and the wheel close it.
  const activeRef = useRef(active)
  activeRef.current = active
  useEffect(() => {
    const press = (e: Event): void => {
      const anchor = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tip-key]') : null
      const current = activeRef.current
      if (anchor && anchor.hasAttribute('data-tip-live') && (!current || current.el === anchor)) return
      dismiss(anchor)
    }
    const close = (): void => dismiss()
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('wheel', close, true)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('wheel', close, true)
      window.removeEventListener('blur', close)
    }
  }, [dismiss])

  const content = active && !suppressed ? render(active.desc) : null

  // After every render: is the anchor still there and still showing the same subject?
  // Then place the panel (the anchor may have moved or the content changed size).
  useLayoutEffect(() => {
    if (!active) return
    if (!active.el.isConnected || active.el.dataset.tipKey !== active.key || content === null) {
      setActive(null)
      return
    }
    if (!ref.current) return
    const box = ref.current.getBoundingClientRect()
    const a = active.el.getBoundingClientRect()
    const gap = parseFloat(getComputedStyle(ref.current).getPropertyValue('--pl-gap-tooltip')) || 10
    // Prefer the right side of the anchor; flip left if it would leave the window.
    let left = a.right + gap
    if (left + box.width > window.innerWidth - gap) left = a.left - box.width - gap
    let top = a.top + a.height / 2 - box.height / 2
    top = Math.max(gap, Math.min(top, window.innerHeight - box.height - gap))
    const next = { left: Math.max(gap, left), top }
    setPos((p) => (p && p.left === next.left && p.top === next.top ? p : next))
  })

  return (
    <TooltipContext.Provider value={{ show, leave }}>
      {children}
      {content && (
        <div
          ref={ref}
          className="planner-tooltip"
          role="tooltip"
          style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden', left: 0, top: 0 }}
        >
          {content}
        </div>
      )}
    </TooltipContext.Provider>
  )
}

/** Props to spread on an element so hovering it shows the tooltip for `desc`. */
export function useTooltip(): (desc: TipDesc) => {
  'data-tip-key': string
  'data-tip-live'?: true
  onMouseEnter: (e: React.MouseEvent<HTMLElement>) => void
  onMouseLeave: (e: React.MouseEvent<HTMLElement>) => void
} {
  const ctx = useContext(TooltipContext)
  if (!ctx) throw new Error('useTooltip must be used inside <TooltipProvider>')
  return (desc) => ({
    'data-tip-key': tipKey(desc),
    'data-tip-live': desc.kind === 'unit' || undefined,
    onMouseEnter: (e) => ctx.show(desc, e.currentTarget),
    onMouseLeave: (e) => ctx.leave(e.currentTarget)
  })
}
