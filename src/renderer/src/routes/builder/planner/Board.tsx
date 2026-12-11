// Board card (middle of the Team builder's first row): comp name, tier, New comp / My comps / Copy / Paste / Delete,
// the board (Slots, Board or Flex view), and the footer strip. No Save button: everything autosaves.
// Fixed size: the cards and hexes scale to the space the card has (container query units on
// .board__body), never the other way round.
//
// Unit controls (both views):
//   left-click = remove · right-click = cycle stars 1 → 2 → 3 → 1 · click a star = set that level
//   crown = the comp's carry: always shown (dimmed until chosen), one per comp; choosing another
//     unit moves it. The carry picks the background and the comp's icon.
//   stars on the board: a 3-star unit always shows them; 1- and 2-star units only while the unit
//     (or its star pill) is hovered, with a short grace period so moving to the pill never flickers
//   drag = move or swap (drop outside the board = remove)
//   items: click an item to remove it; click an empty item slot to pick items for this unit.
// Buttons inside a card stop the press from reaching the card, so they never remove the unit.
//
// Flex view: the Flex units (champions that can swap in once the core is found), one row of
// MAX_FLEX larger cards with no stars, items or crown. Filled from the champions menu like the
// board (click adds to the first free slot, drag onto a slot); click a card to remove it, drag to
// swap, drop outside the board to remove. Flex units never count for traits, units or gold.
// In the Flex view the footer counts flex units and Clear empties them (not the board).

import { useEffect, useRef, useState } from 'react'
import { ChampionArt, HexBoard, ItemIcon, TierTile, TraitIcon, useHoverStars } from '../../../components/game'
import { ChevronDown, Copy, Crown, Folder, Paste, Plus, Star, Trash, Undo } from '../../../components/icons'
import { Floating } from '../../../components/Floating'
import { SegPill } from '../../../components/SegPill'
import { useTextTip } from '../../../components/tooltip'
import { MAX_ITEMS, slotsUsed } from '../../../lib/game/items'
import { activeNonUniqueCount, boardGold, teamSlotsUsed, type TraitStatus, unitTraits } from '../../../lib/game/traits'
import type { Champion } from '../../../types'
import { usePlanner } from './context'
import { useDnd } from './dnd'
import { MAX_FLEX } from '../../../lib/comp-format'
import { HEX_COLS, HEX_ROWS, MAX_TEAM_SLOTS, type PlannerUnit, SLOT_COUNT, type Star as StarLevel, unitAtHex, unitAtSlot } from './state'

export type BoardView = 'slots' | 'hex' | 'flex'

export interface BoardActions {
  /** Start a new empty comp (the open one is saved first). */
  onNew: () => void
  onOpenComps: () => void
  onCopy: (kind: 'game' | 'squire') => void
  /** Resolves to an error message when there was nothing valid to paste, else null. */
  onPaste: () => Promise<string | null>
  /** Delete the open comp (asks first); null while it has never been saved. */
  onDelete: (() => void) | null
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
          <button className="icon-btn board__new" aria-label="New comp" {...textTip('New comp')} onClick={actions.onNew}>
            <Plus />
          </button>
          <button className="icon-btn" aria-label="My comps" {...textTip('My comps')} onClick={actions.onOpenComps}>
            <Folder />
          </button>
          <CopyButton onCopy={actions.onCopy} />
          <PasteButton onPaste={actions.onPaste} />
          {/* aria-disabled, not disabled: a disabled button gets no hover, so its tooltip couldn't show. */}
          <button className="icon-btn" aria-label="Delete comp" {...textTip('Delete comp')} onClick={actions.onDelete ?? undefined} aria-disabled={!actions.onDelete || undefined}>
            <Trash />
          </button>
        </div>
      </header>

      <div className="board__body" data-board>
        {view === 'slots' ? <SlotsView units={doc.units} /> : view === 'hex' ? <HexView units={doc.units} /> : <FlexView ids={doc.flexUnits} />}
      </div>

      <footer className="board__foot">
        {view === 'flex' ? (
          <span className="board__stat">
            <span className="mono">{doc.flexUnits.length}</span> / <span className="mono">{MAX_FLEX}</span> flex units
          </span>
        ) : (
        <>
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
        </>
        )}
        <span className="board__foot-end">
          <button className="icon-btn" aria-label="Undo" {...textTip('Undo (Ctrl+Z)')} onClick={() => dispatch({ type: 'undo' })} disabled={!canUndo}>
            <Undo />
          </button>
          {view === 'flex' ? (
            <button className="btn btn--ghost" onClick={() => dispatch({ type: 'clearFlex' })} disabled={!doc.flexUnits.length}>
              Clear
            </button>
          ) : (
            <button className="btn btn--ghost" onClick={() => dispatch({ type: 'clear' })} disabled={!doc.units.length}>
              Clear
            </button>
          )}
          <span className="seg" role="radiogroup" aria-label="Board view">
            <SegPill />
            <button className="seg__opt" role="radio" aria-checked={view === 'slots'} onClick={() => setView('slots')}>
              Slots
            </button>
            <button className="seg__opt" role="radio" aria-checked={view === 'hex'} onClick={() => setView('hex')}>
              Board
            </button>
            <button className="seg__opt" role="radio" aria-checked={view === 'flex'} onClick={() => setView('flex')}>
              Flex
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
  const pick = (kind: 'game' | 'squire'): void => {
    setMenu(false)
    onCopy(kind)
  }
  return (
    <span ref={ref} className="copy-btn">
      <button
        className="icon-btn"
        aria-label="Copy team code"
        {...textTip('Copy team code (right-click for more)')}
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
      {menu && ref.current && (
        <Floating anchor={ref.current} onClose={() => setMenu(false)} align="end" className="menu" role="menu">
          <button className="menu__item" role="menuitem" onClick={() => pick('game')}>
            <span>Copy team code</span>
            <span className="menu__hint">For TFT's Team Planner. Champions only.</span>
          </button>
          <button className="menu__item" role="menuitem" onClick={() => pick('squire')}>
            <span>Copy TFT Squire code</span>
            <span className="menu__hint">Keeps stars, items, positions and the carry.</span>
          </button>
        </Floating>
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
        {...(message ? {} : textTip('Paste team code'))}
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

/** The carry crown. Interactive on cards (always shown, dimmed until chosen); on hexes it only shows on the carry. */
function Flags({ unit, interactive }: { unit: PlannerUnit; interactive: boolean }) {
  const { dispatch } = usePlanner()
  const textTip = useTextTip()
  if (!interactive) {
    if (!unit.carry) return null
    return (
      <span className="unit-flags unit-flags--static">
        <span className="unit-flags__flag" data-flag="carry" data-on aria-label="Carry">
          <Crown />
        </span>
      </span>
    )
  }
  const label = unit.carry ? 'Carry (click to unmark)' : 'Make this the carry'
  return (
    <span className="unit-flags">
      <button
        className="unit-flags__flag"
        data-flag="carry"
        data-on={unit.carry || undefined}
        aria-pressed={unit.carry}
        aria-label={label}
        {...textTip(label)}
        onPointerDown={stop}
        onContextMenu={stop}
        onClick={(e) => {
          e.stopPropagation()
          dispatch({ type: 'toggleFlag', uid: unit.uid, flag: 'carry' })
        }}
      >
        <Crown />
      </button>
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
    selected: selectedUid === unit.uid
  }
}

function UnitCard({ unit }: { unit: PlannerUnit }) {
  const { lk } = usePlanner()
  const champion = lk.champions.get(unit.championId) as Champion
  const { traits, dim, selected } = useUnitState(unit)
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
      data-selected={selected || undefined}
      role="group"
      aria-label={`${champion.name}, ${unit.star}-star${unit.carry ? ', carry' : ''}`}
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

// ---------- flex view ----------

/** One row of MAX_FLEX larger cards: champion art, traits and name only. */
function FlexView({ ids }: { ids: string[] }) {
  const { hoverKey } = useDnd()
  return (
    <div className="slots slots--flex" aria-label="Flex units">
      {Array.from({ length: MAX_FLEX }, (_, i) => {
        const id = ids[i]
        return (
          <div key={i} className="slot" data-drop="flex" data-flex={i} data-hover={hoverKey === `flex:${i}` || undefined}>
            {id ? (
              <FlexCard key={id} championId={id} index={i} />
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

function FlexCard({ championId, index }: { championId: string; index: number }) {
  const { lk, dispatch, highlightTrait } = usePlanner()
  const { begin } = useDnd()
  const champion = lk.champions.get(championId)
  if (!champion) return null
  const traits = champion.traits ?? []
  const dim = highlightTrait !== null && !traits.includes(highlightTrait)
  const art = (
    <div className="unit-card__art">
      <ChampionArt champion={champion} variant="card" />
    </div>
  )
  return (
    <div
      className="unit-card unit-card--flex"
      data-cost={champion.cost}
      data-dim={dim || undefined}
      role="group"
      aria-label={`${champion.name}, flex unit`}
      onPointerDown={(e) =>
        begin(
          e,
          { kind: 'flex', index },
          <div className="unit-card unit-card--ghost" data-cost={champion.cost}>
            {art}
            <div className="unit-card__name">{champion.name}</div>
          </div>,
          () => dispatch({ type: 'removeFlex', index })
        )
      }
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
      </div>
      <div className="unit-card__name truncate">{champion.name}</div>
    </div>
  )
}

// ---------- board (hex) view ----------

function HexView({ units }: { units: PlannerUnit[] }) {
  const { lk, highlightTrait } = usePlanner()
  const { hoverKey, dragging } = useDnd()
  const hover = useHoverStars()
  return (
    <div className="board__hex">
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
            content: unit ? <HexUnit key={unit.uid} unit={unit} onEnter={() => hover.enter(unit.uid)} onLeave={hover.leave} /> : null,
            props: {
              'data-drop': 'hex',
              'data-row': hex.row,
              'data-col': hex.col,
              'data-hover': hoverKey === `hex:${hex.row}:${hex.col}` || undefined,
              // Trait hover: the whole cell dims (the cost ring too), not just the portrait.
              'data-dim': (unit && highlightTrait !== null && !unitTraits(unit, lk).includes(highlightTrait)) || undefined
            }
          }
        }}
        overlay={(hex) => {
          const unit = unitAtHex(units, hex)
          if (!unit) return null
          const stars = unit.star === 3 || (!dragging && hover.uid === unit.uid)
          return <HexUnitControls key={unit.uid} unit={unit} stars={stars} onEnter={() => hover.enter(unit.uid)} onLeave={hover.leave} />
        }}
      />
    </div>
  )
}

/** The unit's portrait in its hex: drag it, click to remove, right-click for stars. */
function HexUnit({ unit, onEnter, onLeave }: { unit: PlannerUnit; onEnter: () => void; onLeave: () => void }) {
  const { lk } = usePlanner()
  const champion = lk.champions.get(unit.championId) as Champion
  const { selected } = useUnitState(unit)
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
    <div className="hex-unit" data-selected={selected || undefined}>
      <span className="hex-cell__art" role="img" aria-label={`${champion.name}, ${unit.star}-star`} onPointerEnter={onEnter} onPointerLeave={onLeave} {...handlers}>
        <ChampionArt champion={champion} variant="portrait" />
      </span>
    </div>
  )
}

/**
 * Above the hex (overlay layer): the stars on a small dark glass pill over the top point (always
 * for a 3-star unit, else only while the unit is hovered), the carry crown, and the items in the
 * bottom point. Always on top and clickable; a hidden pill takes no clicks.
 */
function HexUnitControls({ unit, stars, onEnter, onLeave }: { unit: PlannerUnit; stars: boolean; onEnter: () => void; onLeave: () => void }) {
  const { dim } = useUnitState(unit)
  // Enter / leave fire for any of its clickable parts (stars, items), so they all keep the pill.
  return (
    <div className="hex-unit__controls" data-dim={dim || undefined} onPointerEnter={onEnter} onPointerLeave={onLeave}>
      <span className="hex-unit__stars" data-shown={stars || undefined}>
        <Stars unit={unit} />
      </span>
      <Flags unit={unit} interactive={false} />
      <UnitItems unit={unit} size="hex" />
      <Rejection unit={unit} />
    </div>
  )
}
