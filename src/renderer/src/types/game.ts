// Core game entities for one TFT set. These mirror the JSON files in data/sets/<set-id>/.
// Icon and splash paths are relative to the assets/ folder, e.g. "set-XX/champions/foo.png".

/** Unit cost tier. TFT units cost 1 to 5 gold. */
export type ChampionCost = 1 | 2 | 3 | 4 | 5

export interface Champion {
  id: string
  name: string
  cost: ChampionCost
  /** Trait ids (see Trait.id). */
  traits: string[]
  iconPath: string
  splashPath: string
}

/** Visual style a trait shows when a breakpoint is active. */
export type TraitStyle = 'bronze' | 'silver' | 'gold' | 'prismatic'

export interface TraitBreakpoint {
  /** Number of unique units needed to activate this breakpoint. */
  count: number
  style: TraitStyle
}

export interface Trait {
  id: string
  name: string
  breakpoints: TraitBreakpoint[]
  iconPath: string
}

export interface Item {
  id: string
  name: string
  /** Ids of the two component items this is built from. Empty for components themselves. */
  components: string[]
  iconPath: string
}

export type AugmentTier = 'silver' | 'gold' | 'prismatic'

export interface Augment {
  id: string
  name: string
  tier: AugmentTier
  iconPath: string
}
