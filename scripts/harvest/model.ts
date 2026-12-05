// The in-progress ("draft") shape of a harvested set. Each source produces one of these; they are
// merged, then images are downloaded and the `src` URLs become local paths in the final JSON.
import type {
  Augment,
  Champion,
  Item,
  SetManifest,
  Trait
} from '../../src/renderer/src/types/game.ts'

/**
 * Remote image URLs for an entity, by slot. Champions use all of them (portrait/planner are the
 * in-game Team Planner's own art); others only `icon`.
 */
export type Src = Partial<Record<'icon' | 'tile' | 'splash' | 'splashFull' | 'splashFullFallback' | 'portrait' | 'planner', string>>
export type WithSrc<T> = T & { src: Src }

export interface DraftSet {
  setNumber: number
  setName: string
  patch: string
  sources: SetManifest['sources']
  /** In-game Team Planner code suffix, e.g. "TFTSet19". */
  teamPlannerSet?: string
  champions: WithSrc<Champion>[]
  traits: WithSrc<Trait>[]
  items: WithSrc<Item>[]
  augments: WithSrc<Augment>[]
  /** Warnings collected along the way, printed in the final report. */
  notes: string[]
}

function isEmpty(v: unknown): boolean {
  return (
    v === null ||
    v === undefined ||
    v === '' ||
    (Array.isArray(v) && v.length === 0) ||
    (typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0)
  )
}

/**
 * Fill empty fields of `base` from `extra` (same id), without overwriting anything `base` has.
 * Returns how many fields were filled.
 */
export function fillGaps<T extends { src: Src }>(base: T, extra: T): number {
  let filled = 0
  for (const key of Object.keys(extra) as (keyof T)[]) {
    if (key === 'src') continue
    if (isEmpty(base[key]) && !isEmpty(extra[key])) {
      base[key] = extra[key]
      filled++
    }
  }
  for (const slot of Object.keys(extra.src) as (keyof Src)[]) {
    if (!base.src[slot] && extra.src[slot]) base.src[slot] = extra.src[slot]
  }
  return filled
}
