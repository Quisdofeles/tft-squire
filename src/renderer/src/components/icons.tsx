// Line icons: lucide-react (2px stroke), sized 1em so they follow the surrounding font size.
// Import icons from here, not from lucide-react directly, so every icon gets the same defaults.

import type { LucideIcon, LucideProps } from 'lucide-react'
import * as L from 'lucide-react'

const wrap = (Icon: LucideIcon) => {
  const Wrapped = (props: LucideProps) => <Icon size="1em" strokeWidth={2} aria-hidden focusable={false} {...props} />
  Wrapped.displayName = Icon.displayName
  return Wrapped
}

export const Link = wrap(L.Link)
export const Copy = wrap(L.Copy)
export const Paste = wrap(L.ClipboardPaste)
export const Folder = wrap(L.Folder)
export const Undo = wrap(L.Undo2)
export const Plus = wrap(L.Plus)
export const X = wrap(L.X)
export const Search = wrap(L.Search)
export const ChevronDown = wrap(L.ChevronDown)
export const ChevronRight = wrap(L.ChevronRight)
export const Grip = wrap(L.GripVertical)
export const Lock = wrap(L.Lock)
export const Crown = wrap(L.Crown)
export const Shield = wrap(L.Shield)
export const Trash = wrap(L.Trash2)
export const Pencil = wrap(L.Pencil)
export const Duplicate = wrap(L.CopyPlus)
export const FilePlus = wrap(L.FilePlus)
export const Sliders = wrap(L.SlidersHorizontal)
export const Rows = wrap(L.Rows2)
export const Grid = wrap(L.LayoutGrid)
export const ExternalLink = wrap(L.ExternalLink)
export const ArrowLeft = wrap(L.ArrowLeft)
export const Check = wrap(L.Check)
export const User = wrap(L.User)
export const Reset = wrap(L.RotateCcw)
export const ArrowUp = wrap(L.ArrowUp)
export const ArrowDown = wrap(L.ArrowDown)

/** Star, outline or filled (filled stars use currentColor as the fill). */
export function Star({ filled, ...props }: LucideProps & { filled?: boolean }) {
  return <L.Star size="1em" strokeWidth={2} aria-hidden focusable={false} fill={filled ? 'currentColor' : 'none'} {...props} />
}
