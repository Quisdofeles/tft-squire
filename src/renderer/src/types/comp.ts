// Team comp model. One comp = one JSON file in data/comps/.
// All references (championId, itemIds, augmentIds...) point at ids from the set's game data.

export type CompTier = 'S' | 'A' | 'B' | 'C' | 'X'

/** One unit on the final (level 8–9) board. */
export interface BoardUnit {
  championId: string
  /** Main damage dealer / item holder. */
  carry: boolean
  /** Essential to the comp, but not a carry (e.g. main tank, trait enabler). */
  core: boolean
}

/** Best-in-slot items for one carry, in priority order. */
export interface CarryItems {
  championId: string
  itemIds: string[]
}

export type CompConditionKind = 'augment' | 'opener' | 'artifact' | 'emblem'

/** Something that makes this comp a good pick, e.g. "you offered X augment" or "you have a Y emblem". */
export interface CompCondition {
  kind: CompConditionKind
  /** Id of the augment / item / emblem this refers to, when there is one. */
  refId?: string
  description: string
}

/** Aggregate stats from an external source (e.g. a stats site), copied in by hand or by a script. */
export interface CompStats {
  /** Fraction of games, 0–1. */
  playRate: number
  /** 1–8. */
  avgPlacement: number
  /** Fraction of games finishing top 4, 0–1. */
  top4Rate: number
  /** Where the numbers came from. */
  source: string
  /** When they were collected, ISO date (YYYY-MM-DD). */
  date: string
}

/** One of the owner's own games with this comp. */
export interface PersonalResult {
  /** ISO date (YYYY-MM-DD). */
  date: string
  /** 1–8. */
  placement: number
  notes?: string
}

export interface Comp {
  id: string
  name: string
  /** Which set this comp belongs to, matches a folder in data/sets/. */
  setId: string
  tier: CompTier
  finalBoard: BoardUnit[]
  /** Augment ids, best first. */
  recommendedAugments: string[]
  priorityItems: CarryItems[]
  conditions: CompCondition[]
  stats: CompStats | null
  personalResults: PersonalResult[]
  notes: string
}
