// Small dropdown in the glass style (native <select> menus can't be styled on Windows).
// The menu opens below the button; Escape or a click outside closes it.

import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from './icons'

export function Select<T extends string>({
  value,
  options,
  placeholder,
  label,
  onChange,
  variant,
  clearable = true
}: {
  value: T | null
  options: { value: T; label: string }[]
  placeholder: string
  label: string
  onChange: (v: T | null) => void
  /** 'toolbar' = the taller glass pill used in page toolbars (Tier list). */
  variant?: 'toolbar'
  /** Offer "Not set" to clear the choice. */
  clearable?: boolean
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', key)
    }
  }, [open])
  const current = options.find((o) => o.value === value)
  const pick = (v: T | null): void => {
    onChange(v)
    setOpen(false)
  }
  return (
    <div ref={ref} className="select" data-variant={variant}>
      <button className="select__btn" aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={() => setOpen((o) => !o)}>
        <span className={`truncate${current ? '' : ' select__placeholder'}`}>{current?.label ?? placeholder}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className="menu menu--select" role="listbox" aria-label={label}>
          {options.map((o) => (
            <button key={o.value} className="menu__item" role="option" aria-selected={o.value === value} onClick={() => pick(o.value)}>
              {o.label}
            </button>
          ))}
          {clearable && value !== null && (
            <button className="menu__item menu__item--quiet" role="option" aria-selected={false} onClick={() => pick(null)}>
              Not set
            </button>
          )}
        </div>
      )}
    </div>
  )
}
