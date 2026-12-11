// Team comp model. One comp = one JSON file: a meta comp in the published meta data (the dev's draft while editing) or
// %APPDATA%\TFT Squire\comps (user comps, made on this PC). All references (championId, itemIds, augment ids...) point at ids from the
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
// Format 6 removed `hitTier` (an X comp's "plays at this tier when it hits" badge); older
// files simply lose it.
// Format 7 removed `core` from board units (only the carry is marked now) and changed the playstyles
// to TFT Academy's six: "standard" becomes not set; the others keep their ids (fast8 is now shown
// as "4-Cost Fast 8") and "loseStreak" is new.
//
// Format 8 added `origin` (meta = made by the dev, published to every user; user = made on this
// PC, never shared, never used for training or comp suggestions) and `onTierList` (a user comp
// shows on that user's own tier list; meta comps always do). Older files: origin comes from the
// folder they're read from, onTierList is true (every comp used to show on the tier list).
//
// Format 9 added the Guide (how to play, for players: "When to play" and Phase 1-3, each a text
// and champions) and turned `conditions` into structured data (items, units with a star level,
// augments) that a future comp suggestion algorithm will read. It replaced the free-text
// `notes`, the three `stages` notes and the old "play when" conditions (opener / augment /
// emblem / artifact), which older files simply lose. Both are meta-only: user comps keep them empty.
// Guide champions are display only and must NEVER feed suggestions: only `conditions` may.
//
// `format` is the file format version. Older files are upgraded on load by normalizeComp()
// (src/renderer/src/lib/comp-format.ts), and saved in the current format next time.

export const COMP_FORMAT = 9

export type CompTier = 'S' | 'A' | 'B' | 'C' | 'X'
export const COMP_TIERS: readonly CompTier[] = ['S', 'A', 'B', 'C', 'X']

/** How the comp is played (TFT Academy's six): which cost you reroll, how fast you level, or lose streak. */
export type PlaystyleSpeed = 'reroll1' | 'reroll2' | 'reroll3' | 'fast8' | 'fast9' | 'loseStreak'
export type Difficulty = 'easy' | 'medium' | 'hard'

export interface Playstyle {
  speed: PlaystyleSpeed | null
  difficulty: Difficulty | null
}

/** Tier list status badge: moving up, moving down, or new this patch. */
export type CompTrend = 'rising' | 'falling' | 'new'
export const COMP_TRENDS: readonly CompTrend[] = ['rising', 'falling', 'new']

/** Which kinds of augments to take, in order (e.g. Combat › Econ › Emblem). */
export type AugmentPathStep = 'combat' | 'econ' | 'items' | 'emblem' | 'flex'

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

/** The Guide's four sections, in the order they're shown. */
export const GUIDE_SECTIONS = ['whenToPlay', 'phase1', 'phase2', 'phase3'] as const
export type GuideSectionKey = (typeof GUIDE_SECTIONS)[number]

/** One Guide section: written advice plus champions to show with it (no star levels). */
export interface GuideSection {
  text: string
  /** Champion ids, display only: never read by comp suggestions. */
  championIds: string[]
}

/** How to play the comp, written for players (meta comps only). */
export type CompGuide = Record<GuideSectionKey, GuideSection>

/** A unit that signals this comp, at a star level: "a 2-star Ziggs means go Fast 9 Zeri". */
export interface ConditionUnit {
  championId: string
  star: 1 | 2 | 3
}

/**
 * What signals you should play this comp (meta comps only). Structured on purpose: the future
 * comp suggestion algorithm reads this, and only this (never the Guide, never user comps).
 */
export interface CompConditions {
  /** Item ids of any kind (components, completed, artifacts, emblems, radiants, ...). */
  itemIds: string[]
  /** One entry per champion. */
  units: ConditionUnit[]
  augmentIds: string[]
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

/**
 * Who made a comp. 'meta' = the dev's comps (edited in dev mode, published from the Dev mode
 * page; read-only for users). 'user' = made by the user on this PC
 * (%APPDATA%\TFT Squire\comps). User comps are personal: NEVER use them for training or for
 * comp suggestions.
 */
export type CompOrigin = 'meta' | 'user'

export interface Comp {
  format: typeof COMP_FORMAT
  id: string
  name: string
  /** Set from the folder the file is read from (a user folder can never hold a meta comp). */
  origin: CompOrigin
  /** User comps: shown on the user's own tier list (toggle in My comps). Meta comps: always true. */
  onTierList: boolean
  /** Which set this comp belongs to, matches a folder in data/sets/. */
  setId: string
  /** Patch the comp was last saved on, e.g. "19.1c". */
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
  /** How to play, for players (display only). Meta comps only; user comps keep it empty. */
  guide: CompGuide
  /** What signals this comp (read by future comp suggestions). Meta comps only; user comps keep it empty. */
  conditions: CompConditions
  stats: CompStats
  /** Tier list badge, or null for none. */
  trend: CompTrend | null
  /** Champion ids added at level 9, shown after the final board. */
  level9: string[]
  /** Champion ids to play early (stage 2–3). */
  earlyUnits: string[]
  /** Champion ids that can swap in. */
  flexUnits: string[]
  /** Other item builds: a champion and its items, best first. */
  altBuilds: ItemPriorityRow[]
  augmentPath: AugmentPathStep[]
  personalResults: PersonalResult[]
  /** When the comp was last saved, ISO date-time. */
  updatedAt: string | null
}

export interface CompEntry {
  comp: Comp
  /** Whether this PC may change it: user comps always, meta comps only in dev mode. */
  editable: boolean
}

/** One comp's tier list placement (Tier list drag and drop). */
export interface CompTierPatch {
  id: string
  origin: CompOrigin
  tier: CompTier
  order: number | null
}

/**
 * The Team builder's open comp, kept on disk while it has unsaved changes so a crash or
 * force-quit doesn't lose it (%APPDATA%\TFT Squire\drafts\builder.json). `state` is the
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
  /** Meta comps, then this PC's user comps, each sorted by name. */
  entries: CompEntry[]
}
