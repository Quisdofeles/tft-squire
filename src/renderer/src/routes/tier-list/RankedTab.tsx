// Tier list > Items and > Augments: hand-ranked S–C rows, one category at a time (TFT Academy's
// layout: items by Craftables / Radiants / Artifacts / Emblems, augments by Silver / Gold /
// Prismatic). Rankings are saved per set (types/tier-list.ts).
//
// Edit tiers: an Unranked row appears at the bottom. Click an entry to pick it up, then click a
// tier row to move it there (or drag it onto a row). Click it again to put it down.

import { type ReactNode, useEffect, useState } from 'react'
import { ItemIcon } from '../../components/game'
import { useTooltip } from '../../components/tooltip'
import { RANK_TIERS, type RankTier } from '../../types'
import { TierRow, type View } from './TierRows'

export interface RankedEntry {
  id: string
  name: string
  /** The icon, already rendered (item square or augment tile). */
  icon: ReactNode
  /** Augments get a tooltip; items don't. */
  tipId?: string
}

export function RankedTab({
  entries,
  ranks,
  editing,
  view,
  noun,
  onRank
}: {
  entries: RankedEntry[]
  ranks: Record<string, RankTier>
  editing: boolean
  view: View
  /** "items" / "augments", for the empty notes. */
  noun: string
  onRank: (id: string, tier: RankTier | null) => void
}) {
  const [held, setHeld] = useState<string | null>(null)
  useEffect(() => {
    if (!editing) setHeld(null)
  }, [editing])
  useEffect(() => {
    if (!held) return
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setHeld(null)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [held])

  const place = (tier: RankTier | null) => (held ? () => (onRank(held, tier), setHeld(null)) : undefined)
  const drop = (tier: RankTier | null) => (id: string) => {
    onRank(id, tier)
    setHeld(null)
  }
  const tile = (e: RankedEntry) => (
    <Entry
      key={e.id}
      entry={e}
      view={view}
      editing={editing}
      held={held === e.id}
      onPick={() => setHeld((h) => (h === e.id ? null : e.id))}
    />
  )
  const unranked = entries.filter((e) => !ranks[e.id])
  const emptyNote = editing ? (held ? 'Click to move it here.' : `Drag ${noun} here, or pick one up and click this row.`) : `No ${noun} ranked here yet.`

  return (
    <div className="tl-rows" data-editing={editing || undefined}>
      {RANK_TIERS.map((tier) => (
        <TierRow
          key={tier}
          tier={tier}
          name={`${tier} tier`}
          view={view}
          empty={emptyNote}
          onPlace={editing ? place(tier) : undefined}
          onDropId={editing ? drop(tier) : undefined}
        >
          {entries.filter((e) => ranks[e.id] === tier).map(tile)}
        </TierRow>
      ))}
      {editing && (
        <TierRow tier="X" name="Unranked" label="Unranked" view={view} empty={`Every one of these ${noun} is ranked.`} onPlace={place(null)} onDropId={drop(null)}>
          {unranked.map(tile)}
        </TierRow>
      )}
    </div>
  )
}

function Entry({ entry, view, editing, held, onPick }: { entry: RankedEntry; view: View; editing: boolean; held: boolean; onPick: () => void }) {
  const tip = useTooltip()
  const tipProps = entry.tipId ? tip({ kind: 'augment', id: entry.tipId }) : {}
  const body = (
    <>
      <span className="tl-entry__icon">{entry.icon}</span>
      {view === 'list' && <span className="tl-entry__name truncate">{entry.name}</span>}
    </>
  )
  if (!editing) {
    return (
      <span className="tl-entry" data-view={view} role="img" aria-label={entry.name} {...tipProps}>
        {body}
      </span>
    )
  }
  return (
    <button
      className="tl-entry tl-entry--edit"
      data-view={view}
      data-held={held || undefined}
      aria-label={held ? `${entry.name}, picked up. Click a tier to move it.` : `Pick up ${entry.name}`}
      aria-pressed={held}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', entry.id)
        e.dataTransfer.effectAllowed = 'move'
      }}
      onClick={onPick}
      {...tipProps}
    >
      {body}
    </button>
  )
}

/** Square item icon for the ranked rows. */
export function ItemSquare({ item }: { item: Parameters<typeof ItemIcon>[0]['item'] }) {
  return (
    <span className="tl-item">
      <ItemIcon item={item} />
    </span>
  )
}

