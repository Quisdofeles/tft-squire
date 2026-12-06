// Tier list > Items and > Augments: S–C rows, one category at a time (TFT Academy's layout: items
// by Craftables / Radiants / Artifacts / Emblems, augments by Silver / Gold / Prismatic). The
// tiers are meta data (types/tier-list.ts), set by the dev.
//
// Everyone: drag an entry to another place in the same tier (or Alt+Left / Alt+Right) to reorder
// it. Users get their own order (saved separately, "Reset order" undoes it); in dev mode it's the
// meta order. Items open a popup of the champions they're good on (page: onOpen).
// Dev mode, Edit tiers: an Unranked row appears at the bottom. Click an entry to pick it up, then
// click a tier row to move it there, or drag it onto a row (or before another entry).

import { type ReactNode, useEffect, useRef, useState } from 'react'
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

type Side = 'before' | 'after'

export function RankedTab({
  tiers,
  unranked,
  editing,
  view,
  noun,
  onRank,
  onReorder,
  onOpen,
  openLabel = 'open it',
  filtered = false
}: {
  /** Each tier's entries in the order shown. */
  tiers: Record<RankTier, RankedEntry[]>
  /** Entries in no tier (shown only while editing). */
  unranked: RankedEntry[]
  /** Dev mode's Edit tiers. */
  editing: boolean
  view: View
  /** "items" / "augments", for the empty notes. */
  noun: string
  /** Edit tiers: move an entry to a tier (null = unranked), before `beforeId` or at the end. */
  onRank: (id: string, tier: RankTier | null, beforeId?: string) => void
  /** Reorder inside one tier: the tier's shown ids in their new order. */
  onReorder: (tier: RankTier, ids: string[]) => void
  /** Items: open the item's popup. Dev mode's augments: open the category editor. */
  onOpen?: (id: string) => void
  /** What a click does, for screen readers ("champions it's good on"). */
  openLabel?: string
  /** A filter hides some entries (the empty note says so). */
  filtered?: boolean
}) {
  const [held, setHeld] = useState<string | null>(null)
  const dragging = useRef<{ id: string; tier: RankTier | null } | null>(null)
  const [over, setOver] = useState<{ id: string; side: Side } | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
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
  useEffect(() => {
    if (focusId) document.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(focusId)}"]`)?.focus()
  }, [focusId, tiers])

  const tierOfId = (id: string): RankTier | null => RANK_TIERS.find((t) => tiers[t].some((e) => e.id === id)) ?? null

  /** Reorder `id` inside `tier` to sit before / after `targetId` (or at the end). */
  const reorder = (tier: RankTier, id: string, targetId?: string, side: Side = 'before'): void => {
    const ids = tiers[tier].map((e) => e.id).filter((x) => x !== id)
    let at = targetId ? ids.indexOf(targetId) : ids.length
    if (at < 0) at = ids.length
    if (targetId && side === 'after') at++
    ids.splice(at, 0, id)
    if (ids.join() !== tiers[tier].map((e) => e.id).join()) onReorder(tier, ids)
  }

  const place = (tier: RankTier | null) => (held ? () => (onRank(held, tier), setHeld(null)) : undefined)
  /** A drop on a row's empty space: editing = move there (end); else reorder to the end of its own tier. */
  const dropOnRow = (tier: RankTier | null) => (id: string) => {
    setOver(null)
    if (editing) {
      onRank(id, tier)
      setHeld(null)
    } else if (tier && tierOfId(id) === tier) reorder(tier, id)
  }
  const dropOnEntry = (target: RankedEntry, tier: RankTier | null, side: Side): void => {
    const d = dragging.current
    setOver(null)
    if (!d || d.id === target.id) return
    if (tier && d.tier === tier) return reorder(tier, d.id, target.id, side)
    if (!editing) return
    // Into another tier, before the entry (or after it: before the next one).
    const list = tier ? tiers[tier] : unranked
    const next = side === 'after' ? list[list.findIndex((e) => e.id === target.id) + 1]?.id : target.id
    onRank(d.id, tier, next)
    setHeld(null)
  }

  const tile = (e: RankedEntry, tier: RankTier | null) => (
    <Entry
      key={e.id}
      entry={e}
      view={view}
      editing={editing}
      held={held === e.id}
      side={over?.id === e.id ? over.side : null}
      onPick={() => setHeld((h) => (h === e.id ? null : e.id))}
      onOpen={onOpen && !editing ? () => onOpen(e.id) : undefined}
      openLabel={openLabel}
      onDragStart={() => (dragging.current = { id: e.id, tier })}
      onDragEnd={() => {
        dragging.current = null
        setOver(null)
      }}
      onDragOver={(ev) => {
        const d = dragging.current
        if (!d || d.id === e.id || (!editing && d.tier !== tier)) return
        ev.preventDefault()
        ev.stopPropagation()
        const r = (ev.currentTarget as HTMLElement).getBoundingClientRect()
        const side: Side = view === 'list' && r.width > r.height * 3 ? (ev.clientY < r.top + r.height / 2 ? 'before' : 'after') : ev.clientX < r.left + r.width / 2 ? 'before' : 'after'
        if (over?.id !== e.id || over.side !== side) setOver({ id: e.id, side })
      }}
      onDrop={(ev, side) => {
        ev.preventDefault()
        ev.stopPropagation()
        dropOnEntry(e, tier, side)
      }}
      onKey={(ev) => {
        if (!ev.altKey || !tier || (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight')) return
        ev.preventDefault()
        const ids = tiers[tier].map((x) => x.id)
        const at = ids.indexOf(e.id)
        const to = at + (ev.key === 'ArrowLeft' ? -1 : 1)
        if (to < 0 || to >= ids.length) return
        setFocusId(e.id)
        reorder(tier, e.id, ids[to], ev.key === 'ArrowLeft' ? 'before' : 'after')
      }}
    />
  )
  const emptyNote = editing ? (held ? 'Click to move it here.' : `Drag ${noun} here, or pick one up and click this row.`) : filtered ? `No ${noun} match here.` : `No ${noun} ranked here yet.`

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
          onDropId={dropOnRow(tier)}
          acceptDrop={() => !!dragging.current && (editing || dragging.current.tier === tier)}
        >
          {tiers[tier].map((e) => tile(e, tier))}
        </TierRow>
      ))}
      {editing && (
        <TierRow
          tier="X"
          name="Unranked"
          label="Unranked"
          view={view}
          empty={`Every one of these ${noun} is ranked.`}
          onPlace={place(null)}
          onDropId={dropOnRow(null)}
          acceptDrop={() => !!dragging.current}
        >
          {unranked.map((e) => tile(e, null))}
        </TierRow>
      )}
    </div>
  )
}

function Entry({
  entry,
  view,
  editing,
  held,
  side,
  onPick,
  onOpen,
  openLabel,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  onKey
}: {
  entry: RankedEntry
  view: View
  editing: boolean
  held: boolean
  /** A dragged entry would land before / after this one. */
  side: Side | null
  onPick: () => void
  onOpen?: () => void
  openLabel?: string
  onDragStart: () => void
  onDragEnd: () => void
  onDragOver: (e: React.DragEvent) => void
  onDrop: (e: React.DragEvent, side: Side) => void
  onKey: (e: React.KeyboardEvent) => void
}) {
  const tip = useTooltip()
  const tipProps = entry.tipId ? tip({ kind: 'augment', id: entry.tipId }) : {}
  const body = (
    <>
      <span className="tl-entry__icon">{entry.icon}</span>
      {view === 'list' && <span className="tl-entry__name truncate">{entry.name}</span>}
    </>
  )
  const common = {
    'data-entry-id': entry.id,
    'data-view': view,
    'data-drop-side': side ?? undefined,
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData('text/plain', entry.id)
      e.dataTransfer.effectAllowed = 'move'
      onDragStart()
    },
    onDragEnd,
    onDragOver,
    onDrop: (e: React.DragEvent) => onDrop(e, side ?? 'before'),
    onKeyDown: onKey,
    ...tipProps
  }
  if (editing) {
    return (
      <button
        className="tl-entry tl-entry--edit"
        data-held={held || undefined}
        aria-label={held ? `${entry.name}, picked up. Click a tier to move it.` : `Pick up ${entry.name}`}
        aria-pressed={held}
        onClick={onPick}
        {...common}
      >
        {body}
      </button>
    )
  }
  if (onOpen) {
    return (
      <button className="tl-entry tl-entry--open" aria-label={`${entry.name}: ${openLabel}. Alt+Left / Alt+Right reorder it.`} onClick={onOpen} {...common}>
        {body}
      </button>
    )
  }
  return (
    <span className="tl-entry" role="img" tabIndex={0} aria-label={`${entry.name}. Alt+Left / Alt+Right reorder it.`} {...common}>
      {body}
    </span>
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
