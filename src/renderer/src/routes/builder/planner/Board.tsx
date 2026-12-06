// Board card (right of the Team builder's first row): comp name, tier, My comps / Copy / Paste /
// Save, the board (Slots or Board view), and the footer strip.
//
// Unit controls (both views):
//   left-click = remove · right-click = cycle stars 1 → 2 → 3 → 1 · click a star = set that level
//   crown = the comp's carry: always shown (dimmed until chosen), one per comp; choosing another
//     unit moves it. The carry picks the background and the comp's icon, and leads Item priority.
//   shield = core (shows on hover, stays visible when on)
//   drag = move or swap (drop outside the board = remove)
//   items: click an item to remove it; click an empty item slot to pick items for this unit.
// Buttons inside a card stop the press from reaching the card, so they never remove the unit.

import { useEffect, useRef, useState } from 'react'
import { ChampionArt, HexBoard, ItemIcon, TierTile, TraitIcon } from '../../../components/game'
import { ChevronDown, Copy, Crown, Folder, Paste, Plus, Shield, Star, Undo } from '../../../components/icons'
import { useTextTip } from '../../../components/tooltip'
import { MAX_ITEMS, slotsUsed } from '../../../lib/game/items'
import { activeNonUniqueCount, boardGold, teamSlotsUsed, type TraitStatus, unitTraits } from '../../../lib/game/traits'
import type { Champion } from '../../../types'
import { usePlanner } from './context'
import { useDnd } from './dnd'
import { HEX_COLS, HEX_ROWS, MAX_TEAM_SLOTS, type PlannerUnit, SLOT_COUNT, type Star as StarLevel, unitAtHex, unitAtSlot } from './state'

export type BoardView = 'slots' | 'hex'

/** Autosave status next to Save comp: pending (saves in a moment), saving, saved, or not saved. */
export type SaveState = 'pending' | 'saving' | 'saved' | 'error' | 'invalid' | null

const SAVE_LABEL: Record<Exclude<SaveState, null>, string> = {
  pending: 'Saving…',
  saving: 'Saving…',
  saved: 'Saved',
  error: 'Not saved',
  invalid: 'Not saved'
}

export interface BoardActions {
  onOpenComps: () => void
  onCopy: (kind: 'game' | 'squire') => void
  /** Resolves to an error message when there was nothing valid to paste, else null. */
  onPaste: () => Promise<string | null>
  onSave: () => void
  saveLabel: string
  saveDisabled: boolean
  /** Only for comps that autosave. */
  saveState: SaveState
}

export function BoardCard({
  view,
  setView,
  canUndo,
  statuses,
  actions
}: {
  view: BoardView
  setView: (v: BoardView) => void
  canUndo: boolean
  statuses: TraitStatus[]
  actions: BoardActions
}) {
  const { doc, dispatch, lk } = usePlanner()
  const textTip = useTextTip()
  const used = teamSlotsUsed(doc.units, lk)
  const jazz = statuses.find((s) => s.trait.name === 'Jazz' && s.tier !== 'none')

  return (
    <section className="card board" aria-label="Board">
      <header className="card__head board__head">
        <CompName name={doc.name} onChange={(name) => dispatch({ type: 'setName', name })} />
        <TierTile tier={doc.tier} />
        <div className="board__actions">
          <button className="icon-btn" aria-label="My comps" {...textTip('My comps')} onClick={actions.onOpenComps}>
            <Folder />
          </button>
          <CopyButton onCopy={actions.onCopy} />
          <PasteButton onPaste={actions.onPaste} />
          {actions.saveState && (
            <span className="save-status" data-state={actions.saveState} role="status" aria-live="polite">
              {SAVE_LABEL[actions.saveState]}
            </span>
          )}
          <button className="btn btn--primary" onClick={actions.onSave} disabled={actions.saveDisabled}>
            {actions.saveLabel}
          </button>
        </div>
      </header>

      <div className="board__body" data-board>
        {view === 'slots' ? <SlotsView units={doc.units} /> : <HexView units={doc.units} />}
      </div>

      <footer className="board__foot">
        <span className="board__stat">
          <span className="mono" data-over={used > MAX_TEAM_SLOTS || undefined}>
            {used}
          </span>{' '}
          / <span className="mono">{MAX_TEAM_SLOTS}</span> units
        </span>
        <span className="board__stat">
          <span className="mono">{boardGold(doc.units, lk)}</span> gold
        </span>
        {jazz && (
          <span className="board__stat" {...textTip('Jazz: bonus for each active non-unique trait')}>
            Jazz bonus <span className="mono">+{activeNonUniqueCount(statuses)}</span>
          </span>
        )}
        <span className="board__foot-end">
          <button className="icon-btn" aria-label="Undo" {...textTip('Undo (Ctrl+Z)')} onClick={() => dispatch({ type: 'undo' })} disabled={!canUndo}>
            <Undo />
          </button>
          <button className="btn btn--ghost" onClick={() => dispatch({ type: 'clear' })} disabled={!doc.units.length}>
            Clear
          </button>
          <span className="seg" role="radiogroup" aria-label="Board view">
            <button className="seg__opt" role="radio" aria-checked={view === 'slots'} onClick={() => setView('slots')}>
              Slots
            </button>
            <button className="seg__opt" role="radio" aria-checked={view === 'hex'} onClick={() => setView('hex')}>
              Board
            </button>
          </span>
        </span>
      </footer>
    </section>
  )
}

// ---------- header pieces ----------

function CompName({ name, onChange }: { name: string; onChange: (n: string) => void }) {
  const textTip = useTextTip()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => setDraft(name), [name])
  useEffect(() => {
    if (editing) input.current?.select()
  }, [editing])
  const commit = (): void => {
    setEditing(false)
    onChange(draft.trim() || name)
  }
  return editing ? (
    <input
      ref={input}
      className="field board__name-input"
      value={draft}
      maxLength={60}
      aria-label="Comp name"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') {
          setDraft(name)
          setEditing(false)
        }
      }}
    />
  ) : (
    <h2 className="board__name">
      <button className="board__name-btn truncate" {...textTip(`${name} · click to rename`)} onClick={() => setEditing(true)}>
        {name}
      </button>
    </h2>
  )
}

/** Copy = in-game Team Planner code. Right-click (or the small arrow) offers the TFT Squire code. */
function CopyButton({ onCopy }: { onCopy: (kind: 'game' | 'squire') => void }) {
  const [menu, setMenu] = useState(false)
  const textTip = useTextTip()
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!menu) return
    const away = (e: PointerEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setMenu(false)
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setMenu(false)
    }
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', key)
    }
  }, [menu])
  const pick = (kind: 'game' | 'squire'): void => {
    setMenu(false)
    onCopy(kind)
  }
  return (
    <span ref={ref} className="copy-btn">
      <button
        className="icon-btn"
        aria-label="Copy team code"
        {...textTip('Copy team code · right-click for more')}
        onClick={() => onCopy('game')}
        onContextMenu={(e) => {
          e.preventDefault()
          setMenu(true)
        }}
      >
        <Copy />
      </button>
      <button className="copy-btn__more" aria-label="More copy options" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
        <ChevronDown />
      </button>
      {menu && (
        <span className="menu" role="menu">
          <button className="menu__item" role="menuitem" onClick={() => pick('game')}>
            <span>Copy team code</span>
            <span className="menu__hint">For TFT's Team Planner. Champions only.</span>
          </button>
          <button className="menu__item" role="menuitem" onClick={() => pick('squire')}>
            <span>Copy TFT Squire code</span>
            <span className="menu__hint">Keeps stars, items, positions and carry/core.</span>
          </button>
        </span>
      )}
    </span>
  )
}

const FLASH_MS = 650
const FLASH_TIP_MS = 2200

function PasteButton({ onPaste }: { onPaste: () => Promise<string | null> }) {
  const [flash, setFlash] = useState(0)
  /** The message and when it was shown (a repeat of the same message restarts its timer). */
  const [message, setMessage] = useState<{ text: string; at: number } | null>(null)
  const textTip = useTextTip()
  // Two separate timers: ending the outline flash must not cancel the message's own timer (it
  // used to, and the message then stayed on screen, over the board, until the page changed).
  useEffect(() => {
    if (!flash) return
    const t = window.setTimeout(() => setFlash(0), FLASH_MS)
    return () => window.clearTimeout(t)
  }, [flash])
  useEffect(() => {
    if (!message) return
    const t = window.setTimeout(() => setMessage(null), FLASH_TIP_MS)
    return () => window.clearTimeout(t)
  }, [message])
  return (
    <span className="paste-btn">
      <button
        className="icon-btn"
        aria-label="Paste team code"
        data-flash={flash ? true : undefined}
        key={flash}
        {...(message ? {} : textTip('Paste a team code'))}
        onClick={async () => {
          const err = await onPaste()
          if (err) {
            setMessage({ text: err, at: Date.now() })
            setFlash(Date.now())
          }
        }}
      >
        <Paste />
      </button>
      {message && (
        <span className="flash-tip" role="alert">
          {message.text}
        </span>
      )}
    </span>
  )
}

// ---------- slots view ----------

function SlotsView({ units }: { units: PlannerUnit[] }) {
  const { hoverKey } = useDnd()
  return (
    <div className="slots">
      {Array.from({ length: SLOT_COUNT }, (_, slot) => {
        const unit = unitAtSlot(units, slot)
        return (
          <div key={slot} className="slot" data-drop="slot" data-slot={slot} data-hover={hoverKey === `slot:${slot}` || undefined}>
            {unit ? (
              <UnitCard key={unit.uid} unit={unit} />
            ) : (
              <div className="unit-card unit-card--empty" aria-hidden>
                <Plus />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** Stops a press inside a card from starting a drag or removing the unit. */
const stop = (e: React.PointerEvent | React.MouseEvent): void => e.stopPropagation()

/** Shared pointer behavior for a placed unit, in either view. */
function useUnitHandlers(unit: PlannerUnit, preview: React.ReactNode) {
  const { dispatch, selectedUid, selectUnitForItems } = usePlanner()
  const { begin } = useDnd()
  return {
    onPointerDown: (e: React.PointerEvent) =>
      begin(e, { kind: 'unit', uid: unit.uid }, preview, () => {
        if (selectedUid === unit.uid) selectUnitForItems(null)
        dispatch({ type: 'remove', uid: unit.uid })
      }),
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault()
      dispatch({ type: 'cycleStar', uid: unit.uid })
    }
  }
}

/** Three stars, always shown; filled up to the unit's level. Click one to set that level. */
function Stars({ unit }: { unit: PlannerUnit }) {
  const { dispatch } = usePlanner()
  return (
    <span className="stars" data-star={unit.star} role="group" aria-label={`${unit.star}-star`}>
      {([1, 2, 3] as StarLevel[]).map((n) => (
        <button
          key={n}
          className="stars__btn"
          data-filled={n <= unit.star || undefined}
          aria-label={`${n}-star`}
          onPointerDown={stop}
          onContextMenu={stop}
          onClick={(e) => {
            e.stopPropagation()
            dispatch({ type: 'setStar', uid: unit.uid, star: n })
          }}
        >
          <Star filled={n <= unit.star} />
        </button>
      ))}
    </span>
  )
}

function UnitItems({ unit, size }: { unit: PlannerUnit; size: 'card' | 'hex' }) {
  const { lk, dispatch, selectedUid, selectUnitForItems } = usePlanner()
  const free = Math.max(0, MAX_ITEMS - slotsUsed(unit, lk))
  if (size === 'hex' && !unit.itemIds.length) return null
  return (
    <span className={`unit-items unit-items--${size}`}>
      {unit.itemIds.map((id, i) => {
        const item = lk.items.get(id)
        if (!item) return null
        return (
          <button
            key={`${id}-${i}`}
            className="unit-items__item"
            aria-label={`Remove ${item.name}`}
            onPointerDown={stop}
            onContextMenu={stop}
            onClick={(e) => {
              e.stopPropagation()
              dispatch({ type: 'removeItem', uid: unit.uid, index: i })
            }}
          >
            <ItemIcon item={item} />
          </button>
        )
      })}
      {size === 'card' &&
        Array.from({ length: free }, (_, i) => (
          <button
            key={`free-${i}`}
            className="unit-items__slot"
            data-selected={selectedUid === unit.uid || undefined}
            aria-label="Pick items for this unit"
            onPointerDown={stop}
            onContextMenu={stop}
            onClick={(e) => {
              e.stopPropagation()
              selectUnitForItems(selectedUid === unit.uid ? null : unit.uid)
            }}
          />
        ))}
    </span>
  )
}

/** Carry crown + core toggle. Interactive on cards; on hexes they only show when set. */
function Flags({ unit, interactive }: { unit: PlannerUnit; interactive: boolean }) {
  const { dispatch } = usePlanner()
  const textTip = useTextTip()
  const flags = [
    { flag: 'carry' as const, on: unit.carry, Icon: Crown, label: 'Carry', mark: 'Make this the carry' },
    { flag: 'core' as const, on: unit.core, Icon: Shield, label: 'Core', mark: 'Mark as core' }
  ]
  if (!interactive) {
    if (!unit.carry && !unit.core) return null
    return (
      <span className="unit-flags unit-flags--static">
        {flags
          .filter((f) => f.on)
          .map(({ flag, Icon, label }) => (
            <span key={flag} className="unit-flags__flag" data-flag={flag} data-on aria-label={label}>
              <Icon />
            </span>
          ))}
      </span>
    )
  }
  return (
    <span className="unit-flags">
      {flags.map(({ flag, on, Icon, label, mark }) => (
        <button
          key={flag}
          className="unit-flags__flag"
          data-flag={flag}
          data-on={on || undefined}
          aria-pressed={on}
          aria-label={on ? `${label} (click to unmark)` : mark}
          {...textTip(on ? `${label} (click to unmark)` : mark)}
          onPointerDown={stop}
          onContextMenu={stop}
          onClick={(e) => {
            e.stopPropagation()
            dispatch({ type: 'toggleFlag', uid: unit.uid, flag })
          }}
        >
          <Icon />
        </button>
      ))}
    </span>
  )
}

function Rejection({ unit }: { unit: PlannerUnit }) {
  const { rejection } = usePlanner()
  if (rejection?.uid !== unit.uid) return null
  return (
    <span key={rejection.stamp} className="unit-reject" role="status">
      {rejection.message}
    </span>
  )
}

function useUnitState(unit: PlannerUnit) {
  const { lk, highlightTrait, selectedUid } = usePlanner()
  const traits = unitTraits(unit, lk)
  return {
    traits,
    dim: highlightTrait !== null && !traits.includes(highlightTrait),
    glow: highlightTrait !== null && traits.includes(highlightTrait),
    selected: selectedUid === unit.uid
  }
}

function UnitCard({ unit }: { unit: PlannerUnit }) {
  const { lk } = usePlanner()
  const champion = lk.champions.get(unit.championId) as Champion
  const { traits, dim, glow, selected } = useUnitState(unit)
  const handlers = useUnitHandlers(
    unit,
    <div className="unit-card unit-card--ghost" data-cost={champion.cost}>
      <div className="unit-card__art">
        <ChampionArt champion={champion} variant="card" />
      </div>
      <div className="unit-card__name">{champion.name}</div>
    </div>
  )
  return (
    <div
      className="unit-card"
      data-cost={champion.cost}
      data-carry={unit.carry || undefined}
      data-dim={dim || undefined}
      data-glow={glow || undefined}
      data-selected={selected || undefined}
      role="group"
      aria-label={`${champion.name}, ${unit.star}-star${unit.carry ? ', carry' : ''}${unit.core ? ', core' : ''}`}
      {...handlers}
    >
      <div className="unit-card__art">
        <ChampionArt champion={champion} variant="card" />
        <span className="unit-card__traits">
          {traits.map((t) => (
            <span key={t} className="unit-card__trait">
              <TraitIcon trait={lk.traits.get(t)} className="unit-card__trait-icon" />
            </span>
          ))}
        </span>
        <Flags unit={unit} interactive />
        <span className="unit-card__bottom">
          <Stars unit={unit} />
          <UnitItems unit={unit} size="card" />
        </span>
        <Rejection unit={unit} />
      </div>
      <div className="unit-card__name truncate">{champion.name}</div>
    </div>
  )
}

// ---------- board (hex) view ----------

function HexView({ units }: { units: PlannerUnit[] }) {
  const { lk } = usePlanner()
  const { hoverKey } = useDnd()
  return (
    <div className="board__hex">
      <span className="board__hex-label">Front</span>
      <HexBoard
        rows={HEX_ROWS}
        cols={HEX_COLS}
        className="hex-board--builder"
        cell={(hex) => {
          const unit = unitAtHex(units, hex)
          const champion = unit ? lk.champions.get(unit.championId) : undefined
          return {
            edge: unit ? 'unit' : 'empty',
            cost: champion?.cost,
            carry: unit?.carry,
            content: unit ? <HexUnit key={unit.uid} unit={unit} /> : null,
            props: {
              'data-drop': 'hex',
              'data-row': hex.row,
              'data-col': hex.col,
              'data-hover': hoverKey === `hex:${hex.row}:${hex.col}` || undefined
            }
          }
        }}
      />
      <span className="board__hex-label">Back</span>
    </div>
  )
}

function HexUnit({ unit }: { unit: PlannerUnit }) {
  const { lk } = usePlanner()
  const champion = lk.champions.get(unit.championId) as Champion
  const { dim, glow, selected } = useUnitState(unit)
  const handlers = useUnitHandlers(
    unit,
    <span className="unit-hex" data-cost={champion.cost} data-size="lg">
      <span className="unit-hex__ring">
        <span className="unit-hex__clip">
          <ChampionArt champion={champion} variant="portrait" />
        </span>
      </span>
    </span>
  )
  return (
    <div className="hex-unit" data-dim={dim || undefined} data-glow={glow || undefined} data-selected={selected || undefined}>
      <span className="hex-cell__art" role="img" aria-label={`${champion.name}, ${unit.star}-star`} {...handlers}>
        <ChampionArt champion={champion} variant="portrait" />
      </span>
      <span className="hex-unit__stars">
        <Stars unit={unit} />
      </span>
      <Flags unit={unit} interactive={false} />
      <UnitItems unit={unit} size="hex" />
      <Rejection unit={unit} />
    </div>
  )
}
