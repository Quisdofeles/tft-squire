// TEMPORARY design previews (Settings > Preview options). The owner clicks through versions of a
// design to pick one; once picked, the chosen version becomes the only one and this file, the
// Settings card and the unused CSS variants are removed.
//
// Each option is remembered in localStorage and set as a data attribute on <html>
// (data-preview-<key>), so CSS can switch styles anywhere in the app; components that need the
// value in React (the sidebar icon) use usePreviewOption().

import { useEffect, useState } from 'react'

export const PREVIEW_OPTIONS = {
  hex: {
    label: 'Empty board hexes',
    note: 'Team builder board view and the Comp overview’s Positioning. Hover an empty hex in the builder to see its hover state.',
    default: 'engraved',
    choices: [
      { value: 'engraved', label: 'All three', hint: 'Current: glass fill, hairline edge, corner ticks' },
      { value: 'hairline', label: 'Hairline', hint: 'Paper hairline edge, inner glow on hover' },
      { value: 'glass', label: 'Glass', hint: 'Very faint glass fill only, no edge' },
      { value: 'ticks', label: 'Ticks', hint: 'Corner ticks only' },
      { value: 'classic', label: 'Old grey', hint: 'Before round 4, for comparison' }
    ]
  },
  liveIcon: {
    label: 'Live game icon',
    note: 'The sidebar icon for Live game.',
    default: 'pulse',
    choices: [
      { value: 'pulse', label: 'Hex pulse', hint: 'Current: a board hex with a heartbeat' },
      { value: 'swords', label: 'Swords', hint: 'Crossed swords' },
      { value: 'screen', label: 'Screen', hint: 'A screen with broadcast waves' },
      { value: 'old', label: 'Old', hint: 'Before round 4' }
    ]
  }
} as const

export type PreviewKey = keyof typeof PREVIEW_OPTIONS
export type PreviewValue<K extends PreviewKey> = (typeof PREVIEW_OPTIONS)[K]['choices'][number]['value']

const storageKey = (key: PreviewKey): string => `squire.preview.${key}`
const EVENT = 'squire:preview-option'

export function getPreviewOption<K extends PreviewKey>(key: K): PreviewValue<K> {
  const saved = localStorage.getItem(storageKey(key))
  const valid = PREVIEW_OPTIONS[key].choices.some((c) => c.value === saved)
  return (valid ? saved : PREVIEW_OPTIONS[key].default) as PreviewValue<K>
}

export function setPreviewOption<K extends PreviewKey>(key: K, value: PreviewValue<K>): void {
  localStorage.setItem(storageKey(key), value)
  document.documentElement.dataset[`preview${key[0].toUpperCase()}${key.slice(1)}`] = value
  window.dispatchEvent(new CustomEvent(EVENT, { detail: key }))
}

/** Puts every saved option on <html> at launch (main.tsx). */
export function applyPreviewOptions(): void {
  for (const key of Object.keys(PREVIEW_OPTIONS) as PreviewKey[]) {
    document.documentElement.dataset[`preview${key[0].toUpperCase()}${key.slice(1)}`] = getPreviewOption(key)
  }
}

export function usePreviewOption<K extends PreviewKey>(key: K): PreviewValue<K> {
  const [value, setValue] = useState(() => getPreviewOption(key))
  useEffect(() => {
    const on = (e: Event): void => {
      if ((e as CustomEvent).detail === key) setValue(getPreviewOption(key))
    }
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [key])
  return value
}
