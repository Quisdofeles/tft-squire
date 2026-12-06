// One block per tier: the big letter on a tier-colored block, next to a glass row with a border
// in the tier color. Shared by every Tier list tab. Tiers are the loudest thing on the page.

import type { ReactNode } from 'react'
import type { CompTier } from '../../types'

export type View = 'grid' | 'list'

export interface TierRowProps {
  tier: CompTier
  /** Screen-reader name, e.g. "S tier" or "X tier, situational". */
  name: string
  children: ReactNode
  empty?: string
  view: View
  /** Edit mode (Items / Augments): the row takes a click or a drop to move the selected entry. */
  onPlace?: () => void
  onDropId?: (id: string) => void
  /** Whether a drag now over the row may drop here (default: any). */
  acceptDrop?: () => boolean
  /** Rows with no tier letter (Unranked) use a muted block. */
  label?: string
  /** Comps tab: a dragged comp is over this row (lights up in the tier color). */
  dropTarget?: boolean
}

export function TierRow({ tier, name, children, empty, view, onPlace, onDropId, acceptDrop, label, dropTarget }: TierRowProps) {
  const hasItems = Array.isArray(children) ? children.some(Boolean) : !!children
  return (
    <section
      className="tl-row"
      data-tier-letter={label ? undefined : tier}
      data-drop-tier={dropTarget !== undefined && !label ? tier : undefined}
      data-muted={label ? true : undefined}
      data-drop-target={dropTarget || undefined}
      aria-label={name}
    >
      <div className="tl-row__block" aria-hidden>
        <span className="tl-row__letter" data-small={label ? true : undefined}>
          {label ?? tier}
        </span>
      </div>
      <div
        className="tl-row__items glass"
        data-view={view}
        data-placing={onPlace ? true : undefined}
        onClick={onPlace ? (e) => e.target === e.currentTarget && onPlace() : undefined}
        onDragOver={onDropId ? (e) => (!acceptDrop || acceptDrop()) && e.preventDefault() : undefined}
        onDrop={
          onDropId
            ? (e) => {
                e.preventDefault()
                const id = e.dataTransfer.getData('text/plain')
                if (id) onDropId(id)
              }
            : undefined
        }
      >
        {hasItems ? children : <p className="tl-row__empty empty-note">{empty ?? 'Nothing here yet.'}</p>}
      </div>
    </section>
  )
}
