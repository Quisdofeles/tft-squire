// Hover tooltips: one floating glass panel, rendered in a top-level layer (a React portal into
// <body>) so it always sits above every card, and kept inside the window.
//
// A tooltip is described by WHAT it shows ({ kind: 'unit', uid }), not by a rendered snapshot.
// Each page's provider renders it from current data on every render, so a tooltip updates the
// moment its subject changes. It closes:
// - when its subject is gone (the renderer returns null, e.g. the unit was removed),
// - when the element it points at is gone or now shows something else (moved / swapped units:
//   every anchor carries data-tip-key, checked after each render),
// - on any press outside that element, on scroll or wheel, Escape, and when a drag starts.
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
import { createPortal } from 'react-dom'

export type TipDesc =
  | { kind: 'text'; text: string }
  | { kind: 'champion'; id: string }
  | { kind: 'unit'; uid: string }
  | { kind: 'unitItem'; uid: string; index: number }
  | { kind: 'trait'; id: string }
  | { kind: 'item'; id: string }
  | { kind: 'augment'; id: string }
  | { kind: 'comp'; id: string }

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

/** Space between the anchor and the panel, and between the panel and the window edge. */
const GAP_REM = 0.6

export function TooltipProvider({
  children,
  suppressed = false,
  render
}: {
  children: ReactNode
  /** True while dragging: any open tooltip closes. */
  suppressed?: boolean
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
  // just before a click is applied after the click's (higher-priority) close.
  const show = useCallback((desc: TipDesc, el: HTMLElement) => {
    setActive((prev) => (blocked.current === el ? prev : { desc, key: tipKey(desc), el }))
  }, [])
  const leave = useCallback((el: HTMLElement) => {
    if (blocked.current === el) blocked.current = null
    setActive(null)
  }, [])
  const dismiss = useCallback((el?: Element | null) => {
    if (el instanceof HTMLElement) blocked.current = el
    setActive((a) => {
      if (a && !el && a.el.matches(':hover')) blocked.current = a.el
      return null
    })
  }, [])

  useEffect(() => {
    if (suppressed) dismiss()
  }, [suppressed, dismiss])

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
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') dismiss()
    }
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('wheel', close, true)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('wheel', close, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', key)
    }
  }, [dismiss])

  const content =
    active && !suppressed ? (active.desc.kind === 'text' ? <p className="tip__text">{active.desc.text}</p> : render(active.desc)) : null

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
    const gap = GAP_REM * parseFloat(getComputedStyle(document.documentElement).fontSize)
    const W = window.innerWidth
    const H = window.innerHeight
    let left: number
    let top: number
    if (active.desc.kind === 'text') {
      // Short labels: centered below the anchor, above it if there's no room.
      left = a.left + a.width / 2 - box.width / 2
      top = a.bottom + gap
      if (top + box.height > H - gap) top = a.top - box.height - gap
    } else {
      // Prefer the right side of the anchor; flip left if it would leave the window.
      left = a.right + gap
      if (left + box.width > W - gap) left = a.left - box.width - gap
      top = a.top + a.height / 2 - box.height / 2
    }
    left = Math.max(gap, Math.min(left, W - box.width - gap))
    top = Math.max(gap, Math.min(top, H - box.height - gap))
    setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }))
  })

  return (
    <TooltipContext.Provider value={{ show, leave }}>
      {children}
      {content &&
        createPortal(
          <div
            ref={ref}
            className="tip"
            data-small={active?.desc.kind === 'text' || undefined}
            role="tooltip"
            style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden', left: 0, top: 0 }}
          >
            {content}
          </div>,
          document.body
        )}
    </TooltipContext.Provider>
  )
}

export interface TipProps {
  'data-tip-key': string
  'data-tip-live'?: true
  onMouseEnter: (e: React.MouseEvent<HTMLElement>) => void
  onMouseLeave: (e: React.MouseEvent<HTMLElement>) => void
  onFocus: (e: React.FocusEvent<HTMLElement>) => void
  onBlur: (e: React.FocusEvent<HTMLElement>) => void
}

/** Props to spread on an element so hovering (or keyboard-focusing) it shows the tooltip for `desc`. */
export function useTooltip(): (desc: TipDesc) => TipProps {
  const ctx = useContext(TooltipContext)
  if (!ctx) throw new Error('useTooltip must be used inside <TooltipProvider>')
  return (desc) => ({
    'data-tip-key': tipKey(desc),
    'data-tip-live': desc.kind === 'unit' || undefined,
    onMouseEnter: (e) => ctx.show(desc, e.currentTarget),
    onMouseLeave: (e) => ctx.leave(e.currentTarget),
    onFocus: (e) => {
      if (e.currentTarget.matches(':focus-visible')) ctx.show(desc, e.currentTarget)
    },
    onBlur: (e) => ctx.leave(e.currentTarget)
  })
}

/** A short text tooltip (for icon buttons and truncated names). Works under any TooltipProvider. */
export function useTextTip(): (text: string) => TipProps {
  const tip = useTooltip()
  return (text) => tip({ kind: 'text', text })
}
