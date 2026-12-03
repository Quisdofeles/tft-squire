// Team comp model. One comp = one JSON file in data/comps/.
// All references (championId, itemIds, augmentIds...) point at ids from the set's game data.

export type CompTier = 'S' | 'A' | 'B' | 'C' | 'X'

/** Position on the hex board: 4 rows x 7 columns, row 0 is the front row. */
export interface HexPosition {
  row: number
  col: number
}

/** One unit on the final (level 8–9) board. */
export interface BoardUnit {
  championId: string
  /** Main damage dealer / item holder. */
  carry: boolean
  /** Essential to the comp, but not a carry (e.g. main tank, trait enabler). */
  core: boolean
  /** Star level, 1–3. Absent = 1. */
  star?: 1 | 2 | 3
  /** Items on this unit (max 3), item ids. */
  itemIds?: string[]
  /** Team Builder "Slots" view position, 0–9 (two rows of 5). */
  slot?: number
  /** Team Builder "Hex" view position. */
  hex?: HexPosition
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
  /** Player level the board is planned for (1–10). */
  level?: number
}

/** Where a comp file lives. 'shipped' = data/comps/ (ships with the app); 'user' = saved on this PC. */
export type CompSource = 'shipped' | 'user'

export interface CompEntry {
  comp: Comp
  source: CompSource
  /** Shipped comps can't be changed in the installed app (updates replace them). */
  readOnly: boolean
}

export interface CompList {
  entries: CompEntry[]
  /** Where Save writes in this build: 'shipped' in dev (the repo), 'user' in the installed app. */
  saveTo: CompSource
}
