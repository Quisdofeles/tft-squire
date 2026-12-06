// Team comp model. One comp = one JSON file in data/comps/ (shipped) or %APPDATA%\TFT Squire\comps
// (saved on this PC). All references (championId, itemIds, augment ids...) point at ids from the
// set's game data.
//
// The Team builder edits every field here, and the Comp overview and Tier list only show what's
// here: the builder is the comp's edit mode.
//
// Format 3 added the Comp overview extras (trend, hit tier, level 9 adds, early / flex units,
// alt builds, augment path, stage notes); older files get empty defaults.
// Format 4 added `order`: the comp's place inside its tier on the Tier list (drag and drop);
// older files get null (sorted after ordered comps, by average placement).
// Format 5: one carry per comp (the unit with `carry: true`, the crown in the Team builder), and
// `itemPriority` became a plain list of item ids worked out from the units' items (carry first).
// Older files: the champion that headed the old item priority rows becomes the carry.
//
// `format` is the file format version. Older files are upgraded on load by normalizeComp()
// (src/renderer/src/lib/comp-format.ts), and saved in the current format next time.

export const COMP_FORMAT = 5

export type CompTier = 'S' | 'A' | 'B' | 'C' | 'X'
export const COMP_TIERS: readonly CompTier[] = ['S', 'A', 'B', 'C', 'X']

/** How the comp is played: how fast you level, or which cost you reroll. */
export type PlaystyleSpeed = 'fast8' | 'fast9' | 'standard' | 'reroll1' | 'reroll2' | 'reroll3'
export type Difficulty = 'easy' | 'medium' | 'hard'

export interface Playstyle {
  speed: PlaystyleSpeed | null
  difficulty: Difficulty | null
}

/** Tier list status badge: moving up, moving down, or new this patch. */
export type CompTrend = 'rising' | 'falling' | 'new'
export const COMP_TRENDS: readonly CompTrend[] = ['rising', 'falling', 'new']

/** The tier an X (situational) comp plays at when it hits. */
export type HitTier = Exclude<CompTier, 'X'>
export const HIT_TIERS: readonly HitTier[] = ['S', 'A', 'B', 'C']

/** Which kinds of augments to take, in order (e.g. Combat › Econ › Emblem). */
export type AugmentPathStep = 'combat' | 'econ' | 'items' | 'emblem' | 'flex'

/** How to play one stage. The Comp overview shows three: Stage 2, 3 and 4. */
export interface StageNote {
  /** Levels during this stage, e.g. "4–6". */
  levels: string
  text: string
}

/** How many other players usually go for this comp. */
export type PlayRate = 'uncontested' | 'average' | 'contested'

/** Position on the hex board: 4 rows x 7 columns, row 0 is the front row. */
export interface HexPosition {
  row: number
  col: number
}

/** One unit on the final board. */
export interface BoardUnit {
  championId: string
  /**
   * The comp's carry (main damage dealer / item holder). At most one unit per comp has it; it
   * picks the comp's icon and splash background, and its items lead Item priority.
   */
  carry: boolean
  /** Essential to the comp, but not a carry (e.g. main tank, trait enabler). */
  core: boolean
  star: 1 | 2 | 3
  /** Items on this unit (up to 3 item slots), item ids. */
  itemIds: string[]
  /** Team builder "Slots" view position, 0–9 (two rows of 5). */
  slot: number
  /** Positioning: the hex board position (Team builder "Board" view, Comp overview). */
  hex: HexPosition
}

/** A champion and the items to build for it, best first (alt builds). */
export interface ItemPriorityRow {
  championId: string
  itemIds: string[]
}

/**
 * "Play when": something that makes this comp a good pick.
 * opener = a trait id; augment = an augment id; emblem / artifact = an item id.
 */
export type ConditionType = 'opener' | 'augment' | 'emblem' | 'artifact'

export interface CompCondition {
  type: ConditionType
  id: string
}

/** Stats, typed in by hand for now. Percent fields are 0–100. */
export interface CompStats {
  /** Average placement, 1.00–8.00. */
  avgPlace: number | null
  /** Top 4 rate in percent. */
  top4: number | null
  /** Win rate in percent. */
  win: number | null
  playRate: PlayRate | null
}

/** One of the owner's own games with this comp. Placeholder: nothing records these yet. */
export interface PersonalResult {
  /** ISO date (YYYY-MM-DD). */
  date: string
  /** 1–8. */
  placement: number
  notes?: string
}

export interface Comp {
  format: typeof COMP_FORMAT
  id: string
  name: string
  /** Which set this comp belongs to, matches a folder in data/sets/. */
  setId: string
  /** Patch the comp was last saved on, e.g. "19.1". */
  patch: string | null
  tier: CompTier
  /** Place inside its tier on the Tier list, 0 = first. Null = not placed by hand yet. */
  order: number | null
  playstyle: Playstyle
  board: BoardUnit[]
  /**
   * Item ids to build, in order: the carry's items as equipped, then the other units' items in
   * board (slot) order, each item once. Always worked out from `board` (deriveItemPriority in
   * lib/comp-format.ts); saved so the file reads on its own.
   */
  itemPriority: string[]
  /** Strong augment ids. */
  augments: string[]
  conditions: CompCondition[]
  /** How to play, free text. */
  notes: string
  /** When the notes last changed, ISO date-time. */
  notesEditedAt: string | null
  stats: CompStats
  /** Tier list badge, or null for none. */
  trend: CompTrend | null
  /** X tier only: the tier it plays at when it hits (shown on the Tier list badge). */
  hitTier: HitTier | null
  /** Champion ids added at level 9, shown after the final board. */
  level9: string[]
  /** Champion ids to play early (stage 2–3). */
  earlyUnits: string[]
  /** Champion ids that can swap in. */
  flexUnits: string[]
  /** Other item builds: a champion and its items, best first. */
  altBuilds: ItemPriorityRow[]
  augmentPath: AugmentPathStep[]
  /** Always three: Stage 2, Stage 3, Stage 4. */
  stages: StageNote[]
  personalResults: PersonalResult[]
  /** When the comp was last saved, ISO date-time. */
  updatedAt: string | null
}

/** Where a comp file lives. 'shipped' = data/comps/ (ships with the app); 'user' = saved on this PC. */
export type CompSource = 'shipped' | 'user'

export interface CompEntry {
  comp: Comp
  source: CompSource
  /** Shipped comps can't be changed in the installed app (updates replace them). */
  readOnly: boolean
}

/** One comp's tier list placement (Tier list drag and drop). */
export interface CompTierPatch {
  id: string
  tier: CompTier
  hitTier: HitTier | null
  order: number | null
}

/**
 * The Team builder's open comp, kept on disk while it has unsaved changes so a crash or
 * force-quit doesn't lose it (%APPDATA%TFT Squiredraftsuilder.json). `state` is the
 * builder's own data (board + details), restored as-is.
 */
export interface CompDraft {
  savedAt: string
  /** Comp file it was loaded from, or null for a comp never saved. */
  compId: string | null
  name: string
  state: unknown
}

export interface CompList {
  entries: CompEntry[]
  /** Where Save writes in this build: 'shipped' in dev (the repo), 'user' in the installed app. */
  saveTo: CompSource
}
