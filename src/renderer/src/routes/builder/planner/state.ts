// Team builder state: the comp being edited, plus undo history.
//
// The undoable part (PlannerDoc) is the board and every structured choice: name, tier,
// playstyle, play rate, item priority, augments, "play when" conditions, and the Comp overview
// extras (trend, hit tier, level 9 adds, early / flex units, alt builds, augment path). Every edit goes
// through `plannerReducer`, which pushes the previous doc onto `past`, so the Undo button and
// Ctrl+Z can step back (up to HISTORY_LIMIT steps, back to the last load).
// Typed text (notes, stat numbers) is kept outside the undo history; text fields have their own
// Ctrl+Z (see BuilderPage's `details`).

import { MAX_PRIORITY_ITEMS } from '../../../lib/comp-format'
import { emptyPlaystyle } from '../../../lib/comp-format'
import type {
  AugmentPathStep,
  CompCondition,
  CompTier,
  CompTrend,
  HexPosition,
  HitTier,
  ItemPriorityRow,
  Playstyle,
  PlayRate
} from '../../../types'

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
  carry: boolean
  core: boolean
}

/** Everything undo covers. */
export interface PlannerDoc {
  name: string
  tier: CompTier
  playstyle: Playstyle
  playRate: PlayRate | null
  units: PlannerUnit[]
  itemPriority: ItemPriorityRow[]
  augments: string[]
  conditions: CompCondition[]
  trend: CompTrend | null
  hitTier: HitTier | null
  level9: string[]
  earlyUnits: string[]
  flexUnits: string[]
  altBuilds: ItemPriorityRow[]
  augmentPath: AugmentPathStep[]
}

/** The Comp overview extras, edited in the Overview details dialog (one undo step per change). */
export type ExtrasKey = 'trend' | 'hitTier' | 'level9' | 'earlyUnits' | 'flexUnits' | 'altBuilds' | 'augmentPath'
export type ExtrasPatch = Partial<Pick<PlannerDoc, ExtrasKey>>

export interface PlannerState {
  past: PlannerDoc[]
  present: PlannerDoc
}

export type DropTarget = { kind: 'slot'; slot: number } | { kind: 'hex'; hex: HexPosition }

export type PlannerAction =
  | { type: 'add'; championId: string; target?: DropTarget }
  | { type: 'move'; uid: string; target: DropTarget }
  | { type: 'remove'; uid: string }
  | { type: 'cycleStar'; uid: string }
  | { type: 'setStar'; uid: string; star: Star }
  | { type: 'toggleFlag'; uid: string; flag: 'carry' | 'core' }
  | { type: 'addItem'; uid: string; itemId: string }
  | { type: 'removeItem'; uid: string; index: number }
  | { type: 'clear' }
  | { type: 'setName'; name: string }
  | { type: 'setTier'; tier: CompTier }
  | { type: 'setPlaystyle'; playstyle: Playstyle }
  | { type: 'setPlayRate'; playRate: PlayRate | null }
  | { type: 'addRow'; championId: string }
  | { type: 'removeRow'; row: number }
  | { type: 'moveRow'; from: number; to: number }
  | { type: 'addRowItem'; row: number; itemId: string }
  | { type: 'removeRowItem'; row: number; index: number }
  | { type: 'toggleAugment'; id: string }
  | { type: 'addCondition'; condition: CompCondition }
  | { type: 'removeCondition'; index: number }
  | { type: 'setExtras'; patch: ExtrasPatch }
  | { type: 'undo' }
  | { type: 'load'; doc: PlannerDoc }

export const emptyDoc = (): PlannerDoc => ({
  name: 'New comp',
  tier: 'X',
  playstyle: emptyPlaystyle(),
  playRate: null,
  units: [],
  itemPriority: [],
  augments: [],
  conditions: [],
  trend: null,
  hitTier: null,
  level9: [],
  earlyUnits: [],
  flexUnits: [],
  altBuilds: [],
  augmentPath: []
})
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
  const updateRow = (row: number, fn: (r: ItemPriorityRow) => ItemPriorityRow): PlannerDoc =>
    doc.itemPriority[row] ? { ...doc, itemPriority: doc.itemPriority.map((r, i) => (i === row ? fn(r) : r)) } : doc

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
        carry: false,
        core: false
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
    case 'toggleFlag':
      return update(action.uid, (u) => ({ ...u, [action.flag]: !u[action.flag] }))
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
      return action.playstyle.speed === doc.playstyle.speed && action.playstyle.difficulty === doc.playstyle.difficulty
        ? doc
        : { ...doc, playstyle: action.playstyle }
    case 'setPlayRate':
      return action.playRate === doc.playRate ? doc : { ...doc, playRate: action.playRate }
    case 'addRow':
      return doc.itemPriority.some((r) => r.championId === action.championId)
        ? doc
        : { ...doc, itemPriority: [...doc.itemPriority, { championId: action.championId, itemIds: [] }] }
    case 'removeRow':
      return doc.itemPriority[action.row] ? { ...doc, itemPriority: doc.itemPriority.filter((_, i) => i !== action.row) } : doc
    case 'moveRow': {
      const { from, to } = action
      const rows = doc.itemPriority
      if (from === to || !rows[from] || to < 0 || to >= rows.length) return doc
      const next = [...rows]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return { ...doc, itemPriority: next }
    }
    case 'addRowItem':
      return updateRow(action.row, (r) =>
        r.itemIds.length >= MAX_PRIORITY_ITEMS ? r : { ...r, itemIds: [...r.itemIds, action.itemId] }
      )
    case 'removeRowItem':
      return updateRow(action.row, (r) => ({ ...r, itemIds: r.itemIds.filter((_, i) => i !== action.index) }))
    case 'toggleAugment':
      return {
        ...doc,
        augments: doc.augments.includes(action.id) ? doc.augments.filter((a) => a !== action.id) : [...doc.augments, action.id]
      }
    case 'addCondition': {
      const c = action.condition
      return doc.conditions.some((x) => x.type === c.type && x.id === c.id) ? doc : { ...doc, conditions: [...doc.conditions, c] }
    }
    case 'removeCondition':
      return doc.conditions[action.index] ? { ...doc, conditions: doc.conditions.filter((_, i) => i !== action.index) } : doc
    case 'setExtras': {
      const keys = Object.keys(action.patch) as ExtrasKey[]
      const changed = keys.some((k) => JSON.stringify(action.patch[k]) !== JSON.stringify(doc[k]))
      return changed ? { ...doc, ...action.patch } : doc
    }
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
