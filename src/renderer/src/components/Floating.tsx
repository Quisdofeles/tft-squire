import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

// A layer anchored to a button: dropdown menus (Select, the builder's Copy menu) and small
// popovers (Item priority's "+N", the overview's "+N" traits). It renders in a portal on <body>
// with position: fixed, so it is never inside a page's cards or toolbar (their glass and hover
// repaints can't touch it, and no card clips it). It closes on a click outside it and its anchor,
// Escape, resizing the window, or scrolling the page.
//
// side 'below' opens under the anchor, 'above' over it. align 'start' lines up the left edges,
// 'end' the right edges. Kept inside the window either way.

export function Floating({
  anchor,
  onClose,
  side = 'below',
  align = 'start',
  matchWidth = false,
  className,
  children,
  ...aria
}: {
  anchor: HTMLElement
  onClose: () => void
  side?: 'below' | 'above'
  align?: 'start' | 'end'
  /** At least as wide as the anchor (dropdown menus). */
  matchWidth?: boolean
  className: string
  children: ReactNode
  role?: string
  'aria-label'?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<CSSProperties | null>(null)
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect()
    const el = ref.current
    const gap = parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.5
    // Apply the minimum width before measuring, so the measured width is the final one.
    if (el && matchWidth) el.style.minWidth = `${r.width}px`
    const w = el?.offsetWidth ?? 0
    const wanted = align === 'start' ? r.left : r.right - w
    const left = Math.max(gap, Math.min(window.innerWidth - w - gap, wanted))
    setPos({
      left,
      ...(matchWidth ? { minWidth: r.width } : {}),
      ...(side === 'below' ? { top: r.bottom + gap } : { bottom: window.innerHeight - r.top + gap })
    })
  }, [anchor, side, align, matchWidth])

  useEffect(() => {
    const away = (e: PointerEvent): void => {
      const t = e.target as Node
      if (!ref.current?.contains(t) && !anchor.contains(t)) close.current()
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close.current()
    }
    // Scrolling inside the layer itself (a long list) is fine.
    const scroll = (e: Event): void => {
      if (!ref.current?.contains(e.target as Node)) close.current()
    }
    const resize = (): void => close.current()
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', key)
    window.addEventListener('resize', resize)
    window.addEventListener('scroll', scroll, true)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', key)
      window.removeEventListener('resize', resize)
      window.removeEventListener('scroll', scroll, true)
    }
  }, [anchor])

  return createPortal(
    <div ref={ref} className={`floating ${className}`} style={pos ?? { visibility: 'hidden', left: 0, top: 0 }} {...aria}>
      {children}
    </div>,
    document.body
  )
}
