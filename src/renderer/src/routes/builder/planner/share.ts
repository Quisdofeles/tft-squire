// Share codes. Two kinds:
//
// 1. TFT's in-game Team Planner code (what Share copies by default), e.g.
//      02 3ea 41a 000 000 000 000 000 000 000 000 TFTSet19   (written without spaces)
//    "02" = format version, then ten 3-hex-digit champion numbers in planner order ("000" = empty
//    slot), then the set ("TFTSet19"). Each champion's number is Champion.teamPlannerCode and the
//    set suffix is SetManifest.teamPlannerSet (both from the harvest). The game only stores which
//    champions are in the planner: no stars, items, positions or duplicates. Baron Nashor takes
//    one entry even though he uses two team slots. PBE exports end in "None" instead of the set.
//
// 2. The full TFT Squire code, e.g. "TSQ2.eyJzIjoic2V0LTE5Ii...": keeps stars, items, slots,
//    hexes and the carry, plus Flex units, Item priority and Exodia items. The payload uses
//    champion and item IDS (never list positions), so codes survive data changes, and carries
//    the set id. "TSQ2." is the format version (TSQ1 = the board only, still accepted); bump it
//    if the shape changes.

import type { BoardUnit } from '../../../types'
import type { PlannerDoc } from './state'
import type { Lookups } from '../../../lib/game/traits'

// ---------- In-game Team Planner codes ----------

const GAME_VERSION = '02'
const GAME_SLOTS = 10
const GAME_DIGITS = 3

export interface GameExport {
  code: string
  /** Units left out, with the reason, e.g. "Jax (second copy)". */
  skipped: string[]
}

/** Encode the board (in slot order) as an in-game Team Planner code. */
export function encodeGameCode(units: { championId: string; slot: number }[], lk: Lookups, setSuffix: string): GameExport {
  const skipped: string[] = []
  const seen = new Set<string>()
  const codes: number[] = []
  for (const u of [...units].sort((a, b) => a.slot - b.slot)) {
    const c = lk.champions.get(u.championId)
    if (!c) continue
    if (seen.has(c.id)) {
      skipped.push(`${c.name} (extra copy: the game lists each champion once)`)
      continue
    }
    seen.add(c.id)
    if (c.teamPlannerCode === undefined) {
      skipped.push(`${c.name} (no Team Planner code in the data)`)
      continue
    }
    if (codes.length >= GAME_SLOTS) {
      skipped.push(`${c.name} (the game's planner holds ${GAME_SLOTS})`)
      continue
    }
    codes.push(c.teamPlannerCode)
  }
  const body = codes.map((n) => n.toString(16).padStart(GAME_DIGITS, '0')).join('')
  return { code: GAME_VERSION + body.padEnd(GAME_SLOTS * GAME_DIGITS, '0') + setSuffix, skipped }
}

/** Looks like an in-game code (as opposed to a TFT Squire code)? */
export const isGameCode = (text: string): boolean => /^0\d[0-9a-f]{6,}/i.test(text.trim())

export interface GameImport {
  championIds: string[]
  warnings: string[]
}

/** Throws a readable Error when the code can't be read for this set. */
export function decodeGameCode(text: string, lk: Lookups, setSuffix: string): GameImport {
  const code = text.trim()
  const m = code.match(/^(\d\d)([0-9a-f]*)(.*)$/i)
  if (!m) throw new Error('Not a TFT Team Planner code.')
  const [, version, hex, suffix] = m
  if (version !== GAME_VERSION) throw new Error(`This is an older Team Planner code (format ${version}); only format ${GAME_VERSION} (Set 7.5 and later) can be imported.`)
  if (hex.length !== GAME_SLOTS * GAME_DIGITS) throw new Error('The Team Planner code is damaged or incomplete (it should have 10 champion slots).')
  const warnings: string[] = []
  if (suffix !== setSuffix) {
    if (suffix === 'None') warnings.push(`This looks like a PBE export (ends in "None"); it was read with ${setSuffix} champion codes.`)
    else throw new Error(`This code is for ${suffix || 'an unknown set'}; the app has ${setSuffix} data.`)
  }
  const byCode = new Map<number, string>()
  for (const c of lk.champions.values()) if (c.teamPlannerCode !== undefined && !byCode.has(c.teamPlannerCode)) byCode.set(c.teamPlannerCode, c.id)
  const championIds: string[] = []
  const unknown: string[] = []
  for (let i = 0; i < GAME_SLOTS; i++) {
    const part = hex.slice(i * GAME_DIGITS, (i + 1) * GAME_DIGITS)
    const n = parseInt(part, 16)
    if (n === 0) continue
    const id = byCode.get(n)
    if (!id) unknown.push(part)
    else if (!championIds.includes(id)) championIds.push(id)
  }
  if (unknown.length) warnings.push(`Unknown champion codes were skipped: ${unknown.join(', ')}.`)
  return { championIds, warnings }
}

// ---------- TFT Squire codes ----------

const PREFIX = 'TSQ2.'
/** Older codes (the board only) still paste. */
const PREFIXES = ['TSQ2.', 'TSQ1.']

/** [championId, star, itemIds, slot, hexRow, hexCol, flags (1 = carry; 2 was "core", removed in format 7 and ignored)] */
type PackedUnit = [string, number, string[], number, number, number, number]
interface Payload {
  s: string
  n: string
  /** Player level; written by older versions, ignored now. */
  l?: number
  u: PackedUnit[]
  /** TSQ2: Flex units (champion ids), Item priority and Exodia items (item ids). */
  f?: string[]
  p?: string[]
  x?: string[]
}

const toBase64Url = (text: string): string => {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const fromBase64Url = (code: string): string => {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

export function encodeShareCode(doc: PlannerDoc, setId: string): string {
  const payload: Payload = {
    s: setId,
    n: doc.name,
    u: doc.units.map((u) => [u.championId, u.star, u.itemIds, u.slot, u.hex.row, u.hex.col, u.carry ? 1 : 0]),
    f: doc.flexUnits,
    p: doc.itemPriority,
    x: doc.exodia
  }
  return PREFIX + toBase64Url(JSON.stringify(payload))
}

export interface DecodedShare {
  setId: string
  name: string
  units: BoardUnit[]
  flexUnits: string[]
  itemPriority: string[]
  exodia: string[]
}

const idList = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : [])

/** Throws a readable Error when the code isn't a valid TFT Squire code. */
export function decodeShareCode(code: string): DecodedShare {
  const trimmed = code.trim()
  const prefix = PREFIXES.find((x) => trimmed.startsWith(x))
  if (!prefix) throw new Error('Not a TFT Squire share code (it should start with "TSQ2.").')
  let p: Payload
  try {
    p = JSON.parse(fromBase64Url(trimmed.slice(prefix.length))) as Payload
  } catch {
    throw new Error('The share code is damaged or incomplete.')
  }
  if (typeof p?.s !== 'string' || !Array.isArray(p.u)) throw new Error('The share code is missing data.')
  return {
    setId: p.s,
    name: typeof p.n === 'string' ? p.n : 'Imported comp',
    units: p.u
      .filter((u) => Array.isArray(u) && typeof u[0] === 'string')
      .map(([championId, star, itemIds, slot, row, col, flags]) => ({
        championId,
        star: (star === 2 || star === 3 ? star : 1) as 1 | 2 | 3,
        itemIds: Array.isArray(itemIds) ? itemIds.filter((i) => typeof i === 'string') : [],
        slot: typeof slot === 'number' ? slot : -1,
        hex: { row: typeof row === 'number' ? row : -1, col: typeof col === 'number' ? col : -1 },
        carry: !!(flags & 1)
      })),
    flexUnits: idList(p.f),
    itemPriority: idList(p.p),
    exodia: idList(p.x)
  }
}
