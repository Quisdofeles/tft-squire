import type { LiveHeld, LiveRead, LiveReads } from '../../renderer/src/types/live'

// The last sure value of every read that has a fixed place on screen: gold, level, XP, health,
// round, each item bench slot, each shop card and each augment slot. When a read comes back unsure (the number
// covered by a tooltip, an item dragged over the bench...), it carries the last sure value as
// `held`, with when it was read, and the page shows that, tagged as unverified, instead of
// nothing. Units' items aren't held: units move, so a spot on the board isn't the same unit.
//
// Cleared when a match ends or starts, so nothing carries over from another game.

type Key = string

export class ReadMemory {
  private sure = new Map<Key, LiveHeld>()

  clear(): void {
    this.sure.clear()
  }

  /** Remembers this read if it's sure; if it isn't, attaches the last sure one. */
  private one<T>(key: Key, read: LiveRead<T> & { name?: string | null; empty?: boolean }, now: number): void {
    if (read.certain || (read.empty && read.value === null)) {
      // A sure read (a sure empty bench slot included) replaces what was remembered.
      if (read.empty) this.sure.delete(key)
      else this.sure.set(key, { value: read.value, name: read.name ?? null, at: now })
      read.held = null
      return
    }
    read.held = this.sure.get(key) ?? null
  }

  /** The reads, with `held` filled in where they're unsure. Changes them in place and returns them. */
  apply(reads: LiveReads, now: number): LiveReads {
    // Nothing read at all (no match HUD, black frame): keep the memory, attach nothing new.
    if (reads.hud?.value === false) return reads
    for (const key of ['gold', 'level', 'xp', 'health', 'round'] as const) {
      const r = reads[key] as LiveRead<unknown> | undefined
      if (r) this.one(key, r, now)
    }
    for (const slot of reads.bench ?? []) this.one(`bench:${slot.slot}`, slot, now)
    for (const card of reads.shop?.slots ?? []) this.one(`shop:${card.slot}`, card, now)
    const augs = reads.augments?.augments ?? []
    for (const a of augs) this.one(`augment:${a.slot}`, a, now)
    // Augments are only ever added: slots past the ones seen now, once sure, are shown as held.
    const extra: LiveReads['augments']['augments'] = []
    for (let slot = augs.length; this.sure.has(`augment:${slot}`); slot++) {
      const held = this.sure.get(`augment:${slot}`)!
      extra.push({ value: null, confidence: 0, certain: false, name: null, alternative: null, slot, held, reason: 'not seen in this frame' })
    }
    if (extra.length && reads.augments) reads.augments.augments = [...augs, ...extra]
    return reads
  }
}
