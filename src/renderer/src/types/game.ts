// Core game entities for one TFT set. These mirror the JSON files in data/sets/<set-id>/,
// which are written by the harvest script (scripts/harvest/). Don't edit those JSON files by hand:
// put corrections in data/sets/<set-id>/overrides.json instead, which the harvest merges in.
//
// Ids are Riot's internal ids (e.g. "DA_Leona19"); comps reference these ids.
// Image paths are relative to the assets/ folder, e.g. "set-19/champions/icons/DA_Leona19.png",
// and are null when no image was available.
//
// Text fields (`description`) are kept as the game ships them and may contain markup or
// @Variable@ placeholders. Rendering them nicely is a UI job for later.

/** Unit cost. Most units cost 1 to 5 gold; some sets add special 7-cost units. */
export type ChampionCost = 1 | 2 | 3 | 4 | 5 | 7

/** Base combat stats at 1 star. */
export interface ChampionStats {
  hp: number
  mana: number
  initialMana: number
  damage: number
  attackSpeed: number
  armor: number
  magicResist: number
  critChance: number
  critMultiplier: number
  /** In hexes. */
  range: number
}

export interface ChampionAbility {
  name: string
  description: string
  /** Placeholder values, one array per variable. Index 1 = 1 star, 2 = 2 stars, 3 = 3 stars. */
  variables: Record<string, number[]>
}

export interface Champion {
  id: string
  name: string
  cost: ChampionCost
  /** Trait ids (see Trait.id). */
  traits: string[]
  /** Role as the game's tooltip shows it, e.g. "Attack Assassin". Null when unknown. */
  role: string | null
  /** Null when the data source doesn't provide stats. */
  stats: ChampionStats | null
  /** Null when the data source doesn't provide ability info. */
  ability: ChampionAbility | null
  /** Small square icon (PNG). */
  iconPath: string | null
  /**
   * Full-size splash for backgrounds (WebP, ~1006x596): the set's own art from the League Wiki
   * (scripts/harvest/tft-wiki-splash.ts), else the League of Legends splash (lol-splash.ts).
   * Absent: backgrounds use the set-wide splash.
   */
  splashFullPath?: string | null
  /** Where the face is in splashFullPath, in % of the image (absent = x 50, y 30). */
  splashFocus?: { x: number; y: number }
  /** Show splashFullPath mirrored (its face is far left in the art). */
  splashFlip?: boolean
  /** In-game Team Planner portrait, 128px square (WebP). Pool cards use it. */
  plannerPortraitPath?: string | null
  /** In-game Team Planner card art, 256px square (WebP). Board cards use it. */
  plannerSplashPath?: string | null
  /**
   * The champion's number in TFT's in-game Team Planner codes (see SetManifest.teamPlannerSet).
   * Absent when no source has it.
   */
  teamPlannerCode?: number
  /** True when the champion only appears in shops after an in-game unlock condition is met. */
  unlockable?: boolean
  /** What unlocks it, when known. */
  unlockCondition?: string
  /** Team slots the unit uses toward the level cap. Absent = 1 (e.g. Baron Nashor uses 2). */
  teamSlots?: number
}

/**
 * Visual style a trait shows when a breakpoint is active.
 * 'unique' is the style of one-unit traits (e.g. a 5-cost's personal trait).
 */
export type TraitStyle = 'bronze' | 'silver' | 'gold' | 'prismatic' | 'unique'

export interface TraitBreakpoint {
  /** Number of unique units needed to activate this breakpoint. */
  count: number
  style: TraitStyle
  /** Values for this breakpoint's @Variable@ placeholders, when the source provides them. */
  variables?: Record<string, number>
  /** What this breakpoint does, as plain text (may contain line breaks). */
  effect?: string
}

/** Origins are a champion's group or band; classes are its fighting style. Both have emblems. */
export type TraitType = 'origin' | 'class'

export interface Trait {
  id: string
  name: string
  /** Empty when the data source doesn't provide it. */
  description: string
  /** Empty when unknown. */
  breakpoints: TraitBreakpoint[]
  /**
   * What the breakpoint counts. Absent/'units' = unique champions with the trait;
   * 'stars' = summed star levels of unique champions (e.g. K/DA).
   */
  countBy?: 'units' | 'stars'
  /** Origin or class, when known. */
  type?: TraitType
  iconPath: string | null
}

/**
 * - component: the basic pieces (B.F. Sword, Recurve Bow...)
 * - completed: built from two components
 * - emblem: grants a trait
 * - radiant: upgraded version of a completed item
 * - artifact: Ornn / artifact items
 * - support: support items (Zeke's Herald, Chalice of Power...)
 * - consumable: used from the item bench, never equipped (Champion Duplicators, Item Removers,
 *   Reforger...; scripts/data/consumables.mjs). Kept out of every Team builder item list.
 */
export type ItemKind = 'component' | 'completed' | 'emblem' | 'radiant' | 'artifact' | 'support' | 'consumable'

export interface Item {
  id: string
  name: string
  kind: ItemKind
  /** Empty when the data source doesn't provide it. */
  description: string
  /** Ids of the two component items this is built from. Empty when it can't be crafted or is unknown. */
  components: string[]
  /** Emblems only: the trait id it gives its holder. */
  trait?: string
  /** The name is provisional (from a file name: no in-game name linked to it in the data yet). */
  unconfirmed?: boolean
  /** True when a champion can hold only one copy ("Unique - only 1 per champion"). */
  unique?: boolean
  /** Item slots it uses on its holder. Absent = 1 (Thief's Gloves uses all 3). */
  slots?: number
  iconPath: string | null
  /**
   * What the item is for: tank, damage or utility. From the hand-maintained
   * data/sets/<set-id>/item-tags.json (added by src/main/ipc/sets.ts); absent = utility.
   */
  tag?: ItemTag
}

export type ItemTag = 'tank' | 'damage' | 'utility'

export type AugmentTier = 'silver' | 'gold' | 'prismatic'

export interface Augment {
  id: string
  name: string
  /** Null when no source gave a tier. */
  tier: AugmentTier | null
  description: string
  iconPath: string | null
}

/**
 * What an augment is for: META data (augment categories, set by the dev in dev mode on the
 * Augments tab). An augment can be in more than one category; one with none shows only under
 * "Show All". The order here is the order shown.
 */
export const AUGMENT_CATEGORIES = ['combat', 'econ', 'item'] as const
export type AugmentCategory = (typeof AUGMENT_CATEGORIES)[number]
export const AUGMENT_CATEGORY_LABEL: Record<AugmentCategory, string> = { combat: 'Combat', econ: 'Econ', item: 'Item' }

/** data/sets/<set-id>/manifest.json: what was harvested, from where, and when. */
export interface SetManifest {
  /** Folder name and the id comps use in `setId`, e.g. "set-19". */
  setId: string
  setNumber: number
  /** Set name, when known (e.g. "Prismatic Tour"). */
  setName: string
  /**
   * TFT patch, e.g. "19.1c", taken from CommunityDragon's Unreal export build for this set.
   * If that isn't available it falls back to the data source's own version (Data Dragon and
   * CommunityDragon's en_us.json use League client numbering, e.g. "16.23").
   */
  patch: string
  /** Suffix of TFT's in-game Team Planner codes for this set, e.g. "TFTSet19". */
  teamPlannerSet?: string
  /** "latest" (live) or "pbe". */
  channel: 'latest' | 'pbe'
  /** Where each kind of data came from, most important first. */
  sources: { name: string; url: string; used: string; version?: string }[]
  /** ISO date-time the harvest ran. */
  harvestedAt: string
  counts: {
    champions: number
    traits: number
    items: number
    augments: number
  }
  /**
   * The set's logo, relative to assets/ (e.g. "set-19/logo/Prismatic_Tour_Logo.png"). Not in
   * manifest.json: the main process adds it when it finds an image in assets/<set-id>/logo/
   * (src/main/ipc/sets.ts), so a new set shows its own logo by dropping one in that folder.
   */
  logoPath?: string
}

/**
 * One champion's Best in slot: META data (best-in-slot.json in the published meta data), edited in
 * dev mode only (Team compositions > Best in slot) and published from the Dev mode page.
 */
export interface ChampionBis {
  /** Full 3-item builds (item ids), best first; at most MAX_BIS_BUILDS. The grid shows the first. */
  builds: string[][]
}

export const MAX_BIS_BUILDS = 8
export const BIS_BUILD_SIZE = 3

/**
 * Which champions an item is good on: META data (item-champions.json in the published meta data), item
 * id -> champion ids (best first). Shown by the Items tab's item popup, edited in dev mode only.
 * Separate from Best in slot and from item-tags.json: editing one never changes the others.
 */
export type ItemChampions = Record<string, string[]>

/** Everything the app knows about one set, as returned by window.squire.sets.get(). */
export interface SetData {
  manifest: SetManifest
  champions: Champion[]
  traits: Trait[]
  items: Item[]
  augments: Augment[]
  /** Best in slot per champion id (best-in-slot.json); champions without an entry have none. */
  bestInSlot: Record<string, ChampionBis>
  /** Champions each item is good on (item-champions.json); items without an entry have none. */
  itemChampions: ItemChampions
  /** Categories per augment id (augment-categories.json); augments without an entry have none. */
  augmentCategories: Record<string, AugmentCategory[]>
}
