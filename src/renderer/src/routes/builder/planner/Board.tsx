// Right panel: comp name, Slots/Hex view toggle, the board, and Clear / level / Undo controls.

import { useEffect, useRef, useState } from 'react'
import { assetUrl } from '../../../lib/assets'
import type { Champion } from '../../../types'
import { usePlanner } from './context'
import { useDnd } from './dnd'
import {
  BroomIcon,
  CrownIcon,
  HelmetIcon,
  HexGridIcon,
  LockIcon,
  MinusIcon,
  PencilIcon,
  PlusIcon,
  ShieldIcon,
  SlotsIcon,
  StarIcon,
  UndoIcon
} from './icons'
import { ChampionArt } from './Pool'
import { HEX_COLS, HEX_ROWS, type PlannerDoc, type PlannerUnit, SLOT_COUNT, unitAtHex, unitAtSlot } from './state'
import { useTooltip } from './tooltip'
import { ChampionTooltip, ItemTooltip, TraitIcon } from './tooltips'
import { unitTraits } from './traits'

export type BoardView = 'slots' | 'hex'

export function BoardPanel({
  doc,
  view,
  setView,
  canUndo,
  slotsUsed,
  dirty
}: {
  doc: PlannerDoc
  view: BoardView
  setView: (v: BoardView) => void
  canUndo: boolean
  slotsUsed: number
  dirty: boolean
}) {
  const { dispatch } = usePlanner()
  const over = slotsUsed > doc.level

  return (
    <section className="board panel">
      <header className="board__header">
        <CompName name={doc.name} dirty={dirty} onChange={(name) => dispatch({ type: 'setName', name })} />
        <div className="view-toggle" role="radiogroup" aria-label="Board view">
          <button role="radio" aria-checked={view === 'slots'} onClick={() => setView('slots')} title="Slots view">
            <SlotsIcon className="icon" />
          </button>
          <button role="radio" aria-checked={view === 'hex'} onClick={() => setView('hex')} title="Hex view (positioning)">
            <HexGridIcon className="icon" />
          </button>
        </div>
      </header>

      <div className="board__body" data-board>
        {view === 'slots' ? <SlotsView units={doc.units} /> : <HexView units={doc.units} />}
      </div>

      <footer className="board__footer">
        <button className="btn-outline" onClick={() => dispatch({ type: 'clear' })} disabled={!doc.units.length}>
          <BroomIcon className="icon" />
          Clear
        </button>
        <div className="level" aria-label="Team size">
          <span className="level__label">Level</span>
          <button className="icon-btn" onClick={() => dispatch({ type: 'setLevel', level: doc.level - 1 })} disabled={doc.level <= 1} title="Lower level">
            <MinusIcon className="icon icon--sm" />
          </button>
          <span className="level__value">{doc.level}</span>
          <button className="icon-btn" onClick={() => dispatch({ type: 'setLevel', level: doc.level + 1 })} disabled={doc.level >= 10} title="Raise level">
            <PlusIcon className="icon icon--sm" />
          </button>
          <span className="level__units" data-over={over || undefined} title="Team slots used / level cap">
            {slotsUsed}/{doc.level}
          </span>
        </div>
        <button className="btn-outline" onClick={() => dispatch({ type: 'undo' })} disabled={!canUndo} title="Undo (Ctrl+Z)">
          <UndoIcon className="icon" />
          Undo
        </button>
      </footer>
    </section>
  )
}

function CompName({ name, dirty, onChange }: { name: string; dirty: boolean; onChange: (n: string) => void }) {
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
      <button className="round-btn" onClick={() => setEditing(true)} title="Rename comp">
        <PencilIcon className="icon icon--sm" />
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
      {dirty && <span className="unsaved-dot" title="Unsaved changes" />}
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
            {unit ? <UnitCard unit={unit} /> : <EmptySlot />}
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

/** Shared pointer/keyboard behaviour for a placed unit, in either view. */
function useUnitHandlers(unit: PlannerUnit, preview: React.ReactNode) {
  const { dispatch, tab, selectedUid, setSelectedUid } = usePlanner()
  const { begin } = useDnd()
  return {
    onPointerDown: (e: React.PointerEvent) =>
      begin(e, { kind: 'unit', uid: unit.uid }, preview, (ev) => {
        if (ev.shiftKey) dispatch({ type: 'toggleFlag', uid: unit.uid, flag: 'carry' })
        else if (ev.altKey) dispatch({ type: 'toggleFlag', uid: unit.uid, flag: 'core' })
        else if (tab === 'items') setSelectedUid(selectedUid === unit.uid ? null : unit.uid)
        else dispatch({ type: 'cycleStar', uid: unit.uid })
      }),
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault()
      if (selectedUid === unit.uid) setSelectedUid(null)
      dispatch({ type: 'remove', uid: unit.uid })
    }
  }
}

function Stars({ star }: { star: number }) {
  return (
    <span className="stars" data-star={star} aria-label={`${star} star`}>
      {Array.from({ length: star }, (_, i) => (
        <StarIcon key={i} className="stars__icon" />
      ))}
    </span>
  )
}

function UnitItems({ unit, size }: { unit: PlannerUnit; size: 'card' | 'hex' }) {
  const { lk, dispatch } = usePlanner()
  const tip = useTooltip()
  if (!unit.itemIds.length) return null
  return (
    <span className={`unit-items unit-items--${size}`}>
      {unit.itemIds.map((id, i) => {
        const item = lk.items.get(id)
        if (!item) return null
        const t = tip(() => (
          <>
            <ItemTooltip item={item} lk={lk} />
            <p className="tt__hint">Click to remove</p>
          </>
        ))
        return (
          <button
            key={`${id}-${i}`}
            className="unit-items__item"
            {...t}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              t.onMouseLeave()
              dispatch({ type: 'removeItem', uid: unit.uid, index: i })
            }}
          >
            {item.iconPath && <img src={assetUrl(item.iconPath)} alt={item.name} draggable={false} />}
          </button>
        )
      })}
    </span>
  )
}

function Flags({ unit }: { unit: PlannerUnit }) {
  if (!unit.carry && !unit.core) return null
  return (
    <span className="unit-flags">
      {unit.carry && (
        <span className="unit-flags__flag unit-flags__flag--carry" title="Carry">
          <CrownIcon className="icon" />
        </span>
      )}
      {unit.core && (
        <span className="unit-flags__flag unit-flags__flag--core" title="Core">
          <ShieldIcon className="icon" />
        </span>
      )}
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
      <ChampionArt champion={champion} variant="splash" />
    </div>
  )
  return (
    <div
      className="unit-card"
      data-cost={champion.cost}
      data-dim={dim || undefined}
      data-glow={glow || undefined}
      data-selected={selected || undefined}
      {...tip(() => (
        <>
          <ChampionTooltip champion={champion} lk={lk} star={unit.star} />
          <p className="tt__hint">Click: star · Shift+click: carry · Alt+click: core · Right-click: remove</p>
        </>
      ))}
      {...handlers}
    >
      <div className="unit-card__art">
        <ChampionArt champion={champion} variant="splash" />
        <span className="unit-card__traits">
          {traits.map((t) => (
            <span key={t} className="mini-hex">
              <TraitIcon trait={lk.traits.get(t)} className="mini-hex__icon" />
            </span>
          ))}
        </span>
        {champion.unlockable && (
          <span className="lock-badge">
            <LockIcon className="icon" />
          </span>
        )}
        <Flags unit={unit} />
        <span className="unit-card__bottom">
          <Stars star={unit.star} />
          <UnitItems unit={unit} size="card" />
        </span>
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
                {unit && <HexUnit unit={unit} />}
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
        <ChampionArt champion={champion} variant="icon" />
      </span>
    </div>
  )
  return (
    <div
      className="hex-unit"
      data-cost={champion.cost}
      data-dim={dim || undefined}
      data-glow={glow || undefined}
      data-selected={selected || undefined}
      {...tip(() => <ChampionTooltip champion={champion} lk={lk} star={unit.star} />)}
      {...handlers}
    >
      <span className="hex-unit__clip">
        <ChampionArt champion={champion} variant="icon" />
      </span>
      <Stars star={unit.star} />
      <Flags unit={unit} />
      <UnitItems unit={unit} size="hex" />
    </div>
  )
}
