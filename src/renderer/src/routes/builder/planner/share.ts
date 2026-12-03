// Share codes: a comp as one line of text, e.g. "TSQ1.eyJzIjoic2V0LTE5Ii...".
// The payload uses champion and item IDS (never list positions), so codes survive data changes,
// and carries the set id. The "TSQ1." prefix is the format version; bump it if the shape changes.

import type { BoardUnit } from '../../../types'
import type { PlannerDoc } from './state'

const PREFIX = 'TSQ1.'

/** [championId, star, itemIds, slot, hexRow, hexCol, flags (1 = carry, 2 = core)] */
type PackedUnit = [string, number, string[], number, number, number, number]
interface Payload {
  s: string
  n: string
  l: number
  u: PackedUnit[]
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
    l: doc.level,
    u: doc.units.map((u) => [u.championId, u.star, u.itemIds, u.slot, u.hex.row, u.hex.col, (u.carry ? 1 : 0) | (u.core ? 2 : 0)])
  }
  return PREFIX + toBase64Url(JSON.stringify(payload))
}

export interface DecodedShare {
  setId: string
  name: string
  level: number
  units: BoardUnit[]
}

/** Throws a readable Error when the code isn't a valid TFT Squire code. */
export function decodeShareCode(code: string): DecodedShare {
  const trimmed = code.trim()
  if (!trimmed.startsWith(PREFIX)) throw new Error('Not a TFT Squire share code (it should start with "TSQ1.").')
  let p: Payload
  try {
    p = JSON.parse(fromBase64Url(trimmed.slice(PREFIX.length))) as Payload
  } catch {
    throw new Error('The share code is damaged or incomplete.')
  }
  if (typeof p?.s !== 'string' || !Array.isArray(p.u)) throw new Error('The share code is missing data.')
  return {
    setId: p.s,
    name: typeof p.n === 'string' ? p.n : 'Imported comp',
    level: typeof p.l === 'number' ? p.l : 8,
    units: p.u
      .filter((u) => Array.isArray(u) && typeof u[0] === 'string')
      .map(([championId, star, itemIds, slot, row, col, flags]) => ({
        championId,
        star: (star === 2 || star === 3 ? star : 1) as 1 | 2 | 3,
        itemIds: Array.isArray(itemIds) ? itemIds.filter((i) => typeof i === 'string') : [],
        slot,
        hex: { row, col },
        carry: !!(flags & 1),
        core: !!(flags & 2)
      }))
  }
}
