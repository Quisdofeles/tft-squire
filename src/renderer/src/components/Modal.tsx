// Glass modal dialog in a top-level layer, over a dimmed backdrop. Escape or a click on the
// backdrop cancels it. Focus moves into the dialog when it opens, stays inside it (Tab and
// Shift+Tab wrap around), and goes back to where it was when it closes. Modals can stack (a
// confirm over My comps); only the top one reacts to keys.

import { type ReactNode, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from './icons'

/** Open modals, bottom to top. */
const stack: HTMLElement[] = []

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), select, [tabindex]:not([tabindex="-1"])'

export function Modal({
  title,
  onClose,
  children,
  footer,
  size = 'md',
  headerExtra,
  className,
  hideClose = false
}: {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  headerExtra?: ReactNode
  className?: string
  /** Small confirm dialogs have no × (Cancel / Escape / backdrop close them). */
  hideClose?: boolean
}) {
  const panel = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const el = panel.current!
    stack.push(el)
    const previous = document.activeElement as HTMLElement | null
    const first = el.querySelector<HTMLElement>('[autofocus], [data-autofocus], input, textarea, button:not([data-modal-close])')
    ;(first ?? el).focus()
    const key = (e: KeyboardEvent): void => {
      if (stack[stack.length - 1] !== el) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        onCloseRef.current()
        return
      }
      if (e.key === 'Tab') {
        const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null)
        if (!items.length) {
          e.preventDefault()
          return
        }
        const i = items.indexOf(document.activeElement as HTMLElement)
        const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1
        e.preventDefault()
        items[next].focus()
      }
    }
    // Focus that escapes (a click on the backdrop of a lower modal...) comes back in.
    const focusIn = (e: FocusEvent): void => {
      if (stack[stack.length - 1] === el && !el.contains(e.target as Node)) el.focus()
    }
    window.addEventListener('keydown', key, true)
    document.addEventListener('focusin', focusIn)
    return () => {
      stack.splice(stack.indexOf(el), 1)
      window.removeEventListener('keydown', key, true)
      document.removeEventListener('focusin', focusIn)
      previous?.focus?.()
    }
  }, [])

  return createPortal(
    <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} className={`modal__panel${className ? ` ${className}` : ''}`} data-size={size} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <header className="modal__header">
          <h2 className="modal__title">{title}</h2>
          {headerExtra}
          {!hideClose && (
            <button className="icon-btn" data-modal-close onClick={onClose} aria-label="Close">
              <X />
            </button>
          )}
        </header>
        <div className="modal__body">{children}</div>
        {footer && <footer className="modal__footer">{footer}</footer>}
      </div>
    </div>,
    document.body
  )
}
