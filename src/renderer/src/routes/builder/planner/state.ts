// Team builder state: the comp being edited, plus undo history.
//
// The undoable part (PlannerDoc) is the board (with its one carry) and every structured choice:
// name, tier, playstyle, play rate, trend, Flex units, Item priority, Exodia items, the
// Conditions and the Guide's champions. Every edit goes
// through `plannerReducer`, which pushes the previous doc onto `past`, so the Undo button and
// Ctrl+Z can step back (up to HISTORY_LIMIT steps, back to the last load).
// Typed text (Guide text, stat numbers) is kept outside the undo history; text fields have their own
// Ctrl+Z (see BuilderPage's `details`).

import { emptyConditions, emptyPlaystyle, MAX_FLEX } from '../../../lib/comp-format'
import { type CompConditions, type CompTier, type CompTrend, GUIDE_SECTIONS, type GuideSectionKey, type HexPosition, type Playstyle, type PlayRate } from '../../../types'

export const SLOT_COUNT = 10 // Slots view: two rows of 5
export const HEX_ROWS = 4 // Board view: row 0 is the front row
export const HEX_COLS = 7
export const MAX_UNITS = SLOT_COUNT
export const MAX_TEAM_SLOTS = 10
export const HISTORY_LIMIT = 100

export type Star = 1 | 2 | 3

export interface PlannerUnit {
  /** Unique per placed unit (the same champion can be placed twice). */
  uid: string
  championId: string
  star: Star
  itemIds: string[]
  slot: number
  hex: HexPosition
  /** The comp's carry (the crown). At most one unit has it. */
  carry: boolean
}

/** Everything undo covers. */
export interface PlannerDoc {
  name: string
  tier: CompTier
  playstyle: Playstyle
  playRate: PlayRate | null
  units: PlannerUnit[]
  /** Flex units (the Flex view): champion ids by slot, at most MAX_FLEX, no stars or items. */
  flexUnits: string[]
  /** Item priority, in the order picked (any kind of item). */
  itemPriority: string[]
  /** Exodia items, in the order picked. */
  exodia: string[]
  /** Meta comps only (the Conditions card). */
  conditions: CompConditions
  /** Meta comps only: the champions of each Guide section (its text is in Details). */
  guideUnits: Record<GuideSectionKey, string[]>
  trend: CompTrend | null
}

export interface PlannerState {
  past: PlannerDoc[]
  present: PlannerDoc
}

export type DropTarget = { kind: 'slot'; slot: number } | { kind: 'hex'; hex: HexPosition }
/** A Flex view slot (0 to MAX_FLEX - 1). */
export type FlexTarget = { kind: 'flex'; index: number }

export type PlannerAction =
  | { type: 'add'; championId: string; target?: DropTarget }
  | { type: 'move'; uid: string; target: DropTarget }
  | { type: 'remove'; uid: string }
  | { type: 'cycleStar'; uid: string }
  | { type: 'setStar'; uid: string; star: Star }
  | { type: 'toggleFlag'; uid: string; flag: 'carry' }
  | { type: 'addItem'; uid: string; itemId: string }
  | { type: 'removeItem'; uid: string; index: number }
  | { type: 'clear' }
  | { type: 'setName'; name: string }
  | { type: 'setTier'; tier: CompTier }
  | { type: 'setPlaystyle'; playstyle: Playstyle }
  | { type: 'setPlayRate'; playRate: PlayRate | null }
  | { type: 'setTrend'; trend: CompTrend | null }
  | { type: 'addFlex'; championId: string; index?: number }
  | { type: 'moveFlex'; from: number; to: number }
  | { type: 'removeFlex'; index: number }
  | { type: 'clearFlex' }
  | { type: 'setItemPriority'; itemIds: string[] }
  | { type: 'setExodia'; itemIds: string[] }
  | { type: 'setConditions'; conditions: CompConditions }
  | { type: 'setGuideUnits'; section: GuideSectionKey; championIds: string[] }
  | { type: 'undo' }
  | { type: 'load'; doc: PlannerDoc }

export const emptyDoc = (): PlannerDoc => ({
  name: 'New comp',
  tier: 'X',
  playstyle: emptyPlaystyle(),
  playRate: null,
  units: [],
  flexUnits: [],
  itemPriority: [],
  exodia: [],
  conditions: emptyConditions(),
  guideUnits: emptyGuideUnits(),
  trend: null
})
export function emptyGuideUnits(): Record<GuideSectionKey, string[]> {
  return Object.fromEntries(GUIDE_SECTIONS.map((k) => [k, []])) as unknown as Record<GuideSectionKey, string[]>
}
export const initialState = (doc: PlannerDoc = emptyDoc()): PlannerState => ({ past: [], present: doc })

let uidCounter = 0
export const newUid = (): string => `u${Date.now().toString(36)}${(uidCounter++).toString(36)}`

const sameHex = (a: HexPosition, b: HexPosition): boolean => a.row === b.row && a.col === b.col

export function firstFreeSlot(units: PlannerUnit[]): number {
  for (let s = 0; s < SLOT_COUNT; s++) if (!units.some((u) => u.slot === s)) return s
  return -1
}

export function firstFreeHex(units: PlannerUnit[]): HexPosition | null {
  for (let row = 0; row < HEX_ROWS; row++)
    for (let col = 0; col < HEX_COLS; col++) if (!units.some((u) => sameHex(u.hex, { row, col }))) return { row, col }
  return null
}

export const unitAtSlot = (units: PlannerUnit[], slot: number): PlannerUnit | undefined => units.find((u) => u.slot === slot)
export const unitAtHex = (units: PlannerUnit[], hex: HexPosition): PlannerUnit | undefined =>
  units.find((u) => sameHex(u.hex, hex))

/** Apply one edit. Returns the same object when nothing changed (so no undo step). */
function edit(doc: PlannerDoc, action: PlannerAction): PlannerDoc {
  const units = doc.units
  const update = (uid: string, fn: (u: PlannerUnit) => PlannerUnit): PlannerDoc => ({
    ...doc,
    units: units.map((u) => (u.uid === uid ? fn(u) : u))
  })

  switch (action.type) {
    case 'add': {
      const target = action.target
      // Dropping on an occupied spot replaces that unit (like the in-game planner).
      const replaced = target
        ? target.kind === 'slot'
          ? unitAtSlot(units, target.slot)
          : unitAtHex(units, target.hex)
        : undefined
      const rest = replaced ? units.filter((u) => u !== replaced) : units
      if (rest.length >= MAX_UNITS) return doc
      const slot = target?.kind === 'slot' ? target.slot : (replaced?.slot ?? firstFreeSlot(rest))
      const hex = target?.kind === 'hex' ? target.hex : (replaced?.hex ?? firstFreeHex(rest))
      if (slot < 0 || !hex) return doc
      const unit: PlannerUnit = {
        uid: newUid(),
        championId: action.championId,
        star: 1,
        itemIds: [],
        slot,
        hex,
        // The first unit on an empty comp gets the crown (it's already the background). Never
        // when the comp has units, so a carry the user picked (or removed) is left alone.
        carry: rest.length === 0
      }
      return { ...doc, units: [...rest, unit] }
    }
    case 'move': {
      const moving = units.find((u) => u.uid === action.uid)
      if (!moving) return doc
      const t = action.target
      if (t.kind === 'slot') {
        if (moving.slot === t.slot) return doc
        const other = unitAtSlot(units, t.slot)
        return {
          ...doc,
          units: units.map((u) => (u === moving ? { ...u, slot: t.slot } : u === other ? { ...u, slot: moving.slot } : u))
        }
      }
      if (sameHex(moving.hex, t.hex)) return doc
      const other = unitAtHex(units, t.hex)
      return {
        ...doc,
        units: units.map((u) => (u === moving ? { ...u, hex: t.hex } : u === other ? { ...u, hex: moving.hex } : u))
      }
    }
    case 'remove':
      return units.some((u) => u.uid === action.uid) ? { ...doc, units: units.filter((u) => u.uid !== action.uid) } : doc
    case 'cycleStar':
      return update(action.uid, (u) => ({ ...u, star: ((u.star % 3) + 1) as Star }))
    case 'setStar': {
      const unit = units.find((u) => u.uid === action.uid)
      if (!unit || unit.star === action.star) return doc
      return update(action.uid, (u) => ({ ...u, star: action.star }))
    }
    case 'toggleFlag': {
      const unit = units.find((u) => u.uid === action.uid)
      if (!unit) return doc
      // One carry per comp: crowning a unit uncrowns the old carry.
      const on = !unit.carry
      return { ...doc, units: units.map((u) => (u.uid === action.uid ? { ...u, carry: on } : u.carry && on ? { ...u, carry: false } : u)) }
    }
    case 'addItem':
      // Item rules are checked before dispatching (lib/game/items.ts), where the set data is.
      return update(action.uid, (u) => ({ ...u, itemIds: [...u.itemIds, action.itemId] }))
    case 'removeItem':
      return update(action.uid, (u) => ({ ...u, itemIds: u.itemIds.filter((_, i) => i !== action.index) }))
    case 'clear':
      return units.length ? { ...doc, units: [] } : doc
    case 'setName':
      return action.name === doc.name ? doc : { ...doc, name: action.name }
    case 'setTier':
      return action.tier === doc.tier ? doc : { ...doc, tier: action.tier }
    case 'setPlaystyle':
      return action.playstyle.speed === doc.playstyle.speed ? doc : { ...doc, playstyle: action.playstyle }
    case 'setPlayRate':
      return action.playRate === doc.playRate ? doc : { ...doc, playRate: action.playRate }
    case 'setTrend':
      return action.trend === doc.trend ? doc : { ...doc, trend: action.trend }
    case 'addFlex': {
      // Each champion once. Dropping on a filled slot replaces it; otherwise it goes after the others.
      const flex = doc.flexUnits
      if (flex.includes(action.championId)) return doc
      const at = action.index
      if (at !== undefined && at < flex.length) return { ...doc, flexUnits: flex.map((id, i) => (i === at ? action.championId : id)) }
      return flex.length >= MAX_FLEX ? doc : { ...doc, flexUnits: [...flex, action.championId] }
    }
    case 'moveFlex': {
      const flex = doc.flexUnits
      const to = Math.min(action.to, flex.length - 1)
      if (action.from === to || action.from < 0 || action.from >= flex.length || to < 0) return doc
      // Onto another unit: they swap places (like the board).
      const next = [...flex]
      ;[next[action.from], next[to]] = [next[to], next[action.from]]
      return { ...doc, flexUnits: next }
    }
    case 'removeFlex':
      return action.index >= 0 && action.index < doc.flexUnits.length ? { ...doc, flexUnits: doc.flexUnits.filter((_, i) => i !== action.index) } : doc
    case 'clearFlex':
      return doc.flexUnits.length ? { ...doc, flexUnits: [] } : doc
    case 'setItemPriority':
      return action.itemIds.join() === doc.itemPriority.join() ? doc : { ...doc, itemPriority: action.itemIds }
    case 'setExodia':
      return action.itemIds.join() === doc.exodia.join() ? doc : { ...doc, exodia: action.itemIds }
    case 'setConditions':
      return JSON.stringify(action.conditions) === JSON.stringify(doc.conditions) ? doc : { ...doc, conditions: action.conditions }
    case 'setGuideUnits':
      return action.championIds.join() === doc.guideUnits[action.section].join()
        ? doc
        : { ...doc, guideUnits: { ...doc.guideUnits, [action.section]: action.championIds } }
    default:
      return doc
  }
}

export function plannerReducer(state: PlannerState, action: PlannerAction): PlannerState {
  if (action.type === 'load') return initialState(action.doc)
  if (action.type === 'undo') {
    if (!state.past.length) return state
    return { past: state.past.slice(0, -1), present: state.past[state.past.length - 1] }
  }
  const next = edit(state.present, action)
  if (next === state.present) return state
  return { past: [...state.past, state.present].slice(-HISTORY_LIMIT), present: next }
}
