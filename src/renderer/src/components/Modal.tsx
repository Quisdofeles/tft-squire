// Glass modal dialog in a top-level layer. Escape or a click on the dimmed backdrop closes it.
// Focus moves into the dialog when it opens and back to where it was when it closes.

import { type ReactNode, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from './icons'

export function Modal({
  title,
  onClose,
  children,
  footer,
  size = 'md',
  headerExtra
}: {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  headerExtra?: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const first = panel.current?.querySelector<HTMLElement>('[autofocus], input, textarea, button:not([data-modal-close])')
    ;(first ?? panel.current)?.focus()
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCloseRef.current()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      previous?.focus?.()
    }
  }, [])

  return createPortal(
    <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} className="modal__panel" data-size={size} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <header className="modal__header">
          <h2 className="modal__title">{title}</h2>
          {headerExtra}
          <button className="icon-btn" data-modal-close onClick={onClose} aria-label="Close">
            <X />
          </button>
        </header>
        <div className="modal__body">{children}</div>
        {footer && <footer className="modal__footer">{footer}</footer>}
      </div>
    </div>,
    document.body
  )
}
