// Right panel: comp name, Slots/Hex view toggle, the board, and Clear / Undo.
//
// Unit controls (both views):
//   left-click = remove · right-click = cycle stars 1 → 2 → 3 → 1 · click a star = set that level
//   crown / shield buttons = carry / core · drag = move or swap (drop outside the board = remove)
//   item slots: click an item to remove it; click an empty slot to pick items for this unit.
// Buttons inside a card stop the press from reaching the card, so they never remove the unit.

import { useEffect, useRef, useState } from 'react'
import { assetUrl } from '../../../lib/assets'
import type { Champion } from '../../../types'
import { usePlanner } from './context'
import { useDnd } from './dnd'
import { BroomIcon, CrownIcon, HelmetIcon, HexGridIcon, PencilIcon, ShieldIcon, SlotsIcon, StarIcon, UndoIcon } from './icons'
import { slotsUsed } from './items'
import { ChampionArt } from './Pool'
import { HEX_COLS, HEX_ROWS, MAX_ITEMS, type PlannerDoc, type PlannerUnit, SLOT_COUNT, type Star, unitAtHex, unitAtSlot } from './state'
import { useTooltip } from './tooltip'
import { TraitIcon } from './tooltips'
import { unitTraits } from './traits'

export type BoardView = 'slots' | 'hex'

export function BoardPanel({
  doc,
  view,
  setView,
  canUndo
}: {
  doc: PlannerDoc
  view: BoardView
  setView: (v: BoardView) => void
  canUndo: boolean
}) {
  const { dispatch } = usePlanner()

  return (
    <section className="board">
      <header className="board__header">
        <CompName name={doc.name} onChange={(name) => dispatch({ type: 'setName', name })} />
        <div className="view-toggle" role="radiogroup" aria-label="Board view">
          <button role="radio" aria-checked={view === 'slots'} onClick={() => setView('slots')} title="Slots view">
            <SlotsIcon className="pl-icon" />
          </button>
          <button role="radio" aria-checked={view === 'hex'} onClick={() => setView('hex')} title="Hex view (positioning)">
            <HexGridIcon className="pl-icon" />
          </button>
        </div>
      </header>

      <div className="board__body" data-board>
        {view === 'slots' ? <SlotsView units={doc.units} /> : <HexView units={doc.units} />}
      </div>

      <footer className="board__footer">
        <button className="pl-btn pl-btn--wide" onClick={() => dispatch({ type: 'clear' })} disabled={!doc.units.length}>
          <BroomIcon className="pl-icon" />
          Clear
        </button>
        <button className="pl-btn pl-btn--wide" onClick={() => dispatch({ type: 'undo' })} disabled={!canUndo} title="Undo (Ctrl+Z)">
          <UndoIcon className="pl-icon" />
          Undo
        </button>
      </footer>
    </section>
  )
}

function CompName({ name, onChange }: { name: string; onChange: (n: string) => void }) {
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
  return (
    <div className="comp-name">
      <button className="pl-round-btn" onClick={() => setEditing(true)} title="Rename comp">
        <PencilIcon className="pl-icon" />
      </button>
      {editing ? (
        <input
          ref={input}
          className="comp-name__input"
          value={draft}
          maxLength={60}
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
        <h2 className="comp-name__text" onDoubleClick={() => setEditing(true)}>
          {name}
        </h2>
      )}
    </div>
  )
}

function SlotsView({ units }: { units: PlannerUnit[] }) {
  const { hoverKey } = useDnd()
  return (
    <div className="slots">
      {Array.from({ length: SLOT_COUNT }, (_, slot) => {
        const unit = unitAtSlot(units, slot)
        return (
          <div key={slot} className="slot" data-drop="slot" data-slot={slot} data-hover={hoverKey === `slot:${slot}` || undefined}>
            {unit ? <UnitCard key={unit.uid} unit={unit} /> : <EmptySlot />}
          </div>
        )
      })}
    </div>
  )
}

function EmptySlot() {
  return (
    <div className="unit-card unit-card--empty">
      <HelmetIcon className="unit-card__helmet" />
    </div>
  )
}

/** Stops a press inside a card from starting a drag or removing the unit. */
const stop = (e: React.PointerEvent | React.MouseEvent): void => e.stopPropagation()

/** Shared pointer behaviour for a placed unit, in either view. */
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
function Stars({ unit, size }: { unit: PlannerUnit; size: 'card' | 'hex' }) {
  const { dispatch } = usePlanner()
  return (
    <span className={`stars stars--${size}`} data-star={unit.star} role="group" aria-label={`${unit.star} star`}>
      {([1, 2, 3] as Star[]).map((n) => (
        <button
          key={n}
          className="stars__btn"
          data-filled={n <= unit.star || undefined}
          title={`${n}-star`}
          onPointerDown={stop}
          onClick={(e) => {
            e.stopPropagation()
            dispatch({ type: 'setStar', uid: unit.uid, star: n })
          }}
        >
          <StarIcon className="stars__icon" />
        </button>
      ))}
    </span>
  )
}

function UnitItems({ unit, size }: { unit: PlannerUnit; size: 'card' | 'hex' }) {
  const { lk, dispatch, selectedUid, selectUnitForItems } = usePlanner()
  const tip = useTooltip()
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
            data-wide={(item.slots ?? 1) > 1 || undefined}
            {...tip({ kind: 'unitItem', uid: unit.uid, index: i })}
            onPointerDown={stop}
            onContextMenu={stop}
            onClick={(e) => {
              e.stopPropagation()
              dispatch({ type: 'removeItem', uid: unit.uid, index: i })
            }}
          >
            {item.iconPath && <img src={assetUrl(item.iconPath)} alt={item.name} draggable={false} />}
          </button>
        )
      })}
      {size === 'card' &&
        Array.from({ length: free }, (_, i) => (
          <button
            key={`free-${i}`}
            className="unit-items__slot"
            data-selected={selectedUid === unit.uid || undefined}
            title="Pick items for this unit"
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

/** Carry / core toggles. On cards they're buttons; on hexes they only show when set. */
function Flags({ unit, interactive }: { unit: PlannerUnit; interactive: boolean }) {
  const { dispatch } = usePlanner()
  const flags = [
    { flag: 'carry' as const, on: unit.carry, Icon: CrownIcon, label: 'Carry' },
    { flag: 'core' as const, on: unit.core, Icon: ShieldIcon, label: 'Core' }
  ]
  if (!interactive) {
    if (!unit.carry && !unit.core) return null
    return (
      <span className="unit-flags unit-flags--static">
        {flags
          .filter((f) => f.on)
          .map(({ flag, Icon, label }) => (
            <span key={flag} className={`unit-flags__flag unit-flags__flag--${flag}`} data-on title={label}>
              <Icon className="unit-flags__icon" />
            </span>
          ))}
      </span>
    )
  }
  return (
    <span className="unit-flags">
      {flags.map(({ flag, on, Icon, label }) => (
        <button
          key={flag}
          className={`unit-flags__flag unit-flags__flag--${flag}`}
          data-on={on || undefined}
          aria-pressed={on}
          title={on ? `${label} (click to unmark)` : `Mark as ${label.toLowerCase()}`}
          onPointerDown={stop}
          onContextMenu={stop}
          onClick={(e) => {
            e.stopPropagation()
            dispatch({ type: 'toggleFlag', uid: unit.uid, flag })
          }}
        >
          <Icon className="unit-flags__icon" />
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
  const tip = useTooltip()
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
      data-dim={dim || undefined}
      data-glow={glow || undefined}
      data-selected={selected || undefined}
      {...tip({ kind: 'unit', uid: unit.uid })}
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
          <Stars unit={unit} size="card" />
          <UnitItems unit={unit} size="card" />
        </span>
        <Rejection unit={unit} />
      </div>
      <div className="unit-card__name">{champion.name}</div>
    </div>
  )
}

function HexView({ units }: { units: PlannerUnit[] }) {
  const { hoverKey } = useDnd()
  return (
    <div className="hexboard">
      <div className="hexboard__label">Front</div>
      {Array.from({ length: HEX_ROWS }, (_, row) => (
        <div key={row} className="hexboard__row" data-odd={row % 2 === 1 || undefined}>
          {Array.from({ length: HEX_COLS }, (_, col) => {
            const unit = unitAtHex(units, { row, col })
            return (
              <div
                key={col}
                className="hex-cell"
                data-drop="hex"
                data-row={row}
                data-col={col}
                data-hover={hoverKey === `hex:${row}:${col}` || undefined}
              >
                {unit && <HexUnit key={unit.uid} unit={unit} />}
              </div>
            )
          })}
        </div>
      ))}
      <div className="hexboard__label">Back</div>
    </div>
  )
}

function HexUnit({ unit }: { unit: PlannerUnit }) {
  const { lk } = usePlanner()
  const tip = useTooltip()
  const champion = lk.champions.get(unit.championId) as Champion
  const { dim, glow, selected } = useUnitState(unit)
  const handlers = useUnitHandlers(
    unit,
    <div className="hex-unit hex-unit--ghost" data-cost={champion.cost}>
      <span className="hex-unit__clip">
        <ChampionArt champion={champion} variant="portrait" />
      </span>
    </div>
  )
  return (
    <div className="hex-unit-wrap">
      <div
        className="hex-unit"
        data-cost={champion.cost}
        data-dim={dim || undefined}
        data-glow={glow || undefined}
        data-selected={selected || undefined}
        {...tip({ kind: 'unit', uid: unit.uid })}
        {...handlers}
      >
        <span className="hex-unit__clip">
          <ChampionArt champion={champion} variant="portrait" />
        </span>
      </div>
      <Stars unit={unit} size="hex" />
      <Flags unit={unit} interactive={false} />
      <UnitItems unit={unit} size="hex" />
    </div>
  )
}
