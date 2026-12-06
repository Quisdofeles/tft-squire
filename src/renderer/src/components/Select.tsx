// Small dropdown in the glass style (native <select> menus can't be styled on Windows).
// The menu opens below the button, in a layer on <body> (components/Floating.tsx); Escape, a
// click outside or scrolling closes it. align 'end' lines its right edge up with the button's
// (a dropdown at the right end of a toolbar).

import { useRef, useState } from 'react'
import { Floating } from './Floating'
import { ChevronDown } from './icons'

export function Select<T extends string>({
  value,
  options,
  placeholder,
  label,
  onChange,
  variant,
  clearable = true,
  align = 'start'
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
  align?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const current = options.find((o) => o.value === value)
  const pick = (v: T | null): void => {
    onChange(v)
    setOpen(false)
  }
  return (
    <div className="select" data-variant={variant}>
      <button ref={btn} className="select__btn" aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={() => setOpen((o) => !o)}>
        <span className={`truncate${current ? '' : ' select__placeholder'}`}>{current?.label ?? placeholder}</span>
        <ChevronDown />
      </button>
      {open && btn.current && (
        <Floating anchor={btn.current} onClose={() => setOpen(false)} align={align} matchWidth className="menu menu--select" role="listbox" aria-label={label}>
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
        </Floating>
      )}
    </div>
  )
}
