// Branded range slider: a thin paper-filled track and a paper knob, with its label and value.
// Arrow keys step it; Page Up / Down and Home / End work too (native range input underneath).

import type { CSSProperties } from 'react'

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  onChange: (v: number) => void
}) {
  const pct = ((value - min) / (max - min)) * 100
  return (
    <label className="setting">
      <span className="setting__label">{label}</span>
      <input
        className="slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={`${value}${unit}`}
        style={{ '--pct': `${pct}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="setting__value mono">
        {value}
        {unit}
      </span>
    </label>
  )
}
