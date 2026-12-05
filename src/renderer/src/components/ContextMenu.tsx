// Right-click menus. Text fields get a small branded menu (Cut, Copy, Paste, Select all); the
// rest of the app has no context menu (Electron shows none by default; places with their own
// right-click action, like a board unit's star cycle, handle it themselves and stop this one).

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

interface Open {
  x: number
  y: number
  field: HTMLInputElement | HTMLTextAreaElement
}

export function ContextMenuLayer() {
  const [open, setOpen] = useState<Open | null>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useEffect(() => {
    const onMenu = (e: MouseEvent): void => {
      if (e.defaultPrevented) return
      e.preventDefault()
      const field = (e.target as Element | null)?.closest?.('input, textarea')
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
        if (field instanceof HTMLInputElement && ['range', 'checkbox', 'radio', 'button'].includes(field.type)) return setOpen(null)
        field.focus()
        setPos(null)
        setOpen({ x: e.clientX, y: e.clientY, field })
      } else setOpen(null)
    }
    window.addEventListener('contextmenu', onMenu)
    return () => window.removeEventListener('contextmenu', onMenu)
  }, [])

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent): void => {
      if (!menu.current?.contains(e.target as Node)) setOpen(null)
    }
    const close = (): void => setOpen(null)
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(null)
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', key)
    }
  }, [open])

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    if (!open || !menu.current) return
    const r = menu.current.getBoundingClientRect()
    setPos({ left: Math.min(open.x, window.innerWidth - r.width - 4), top: Math.min(open.y, window.innerHeight - r.height - 4) })
  }, [open])

  if (!open) return null
  const f = open.field
  const hasSelection = (f.selectionEnd ?? 0) > (f.selectionStart ?? 0)
  const run = async (what: 'cut' | 'copy' | 'paste' | 'selectAll'): Promise<void> => {
    setOpen(null)
    f.focus()
    if (what === 'paste') {
      const text = await window.squire.clipboard.read()
      if (text) document.execCommand('insertText', false, text)
    } else if (what === 'selectAll') f.select()
    else document.execCommand(what)
  }
  const item = (label: string, what: Parameters<typeof run>[0], disabled = false, hint?: string) => (
    <button className="menu__item menu__item--row" role="menuitem" disabled={disabled} onClick={() => run(what)}>
      <span>{label}</span>
      {hint && <span className="menu__hint">{hint}</span>}
    </button>
  )
  return createPortal(
    <div
      ref={menu}
      className="menu menu--context"
      role="menu"
      style={pos ? { left: pos.left, top: pos.top } : { left: open.x, top: open.y, visibility: 'hidden' }}
    >
      {item('Cut', 'cut', !hasSelection || f.readOnly, 'Ctrl+X')}
      {item('Copy', 'copy', !hasSelection, 'Ctrl+C')}
      {item('Paste', 'paste', f.readOnly, 'Ctrl+V')}
      {item('Select all', 'selectAll', !f.value, 'Ctrl+A')}
    </div>,
    document.body
  )
}
