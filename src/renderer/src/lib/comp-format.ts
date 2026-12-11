// Reading comp files safely, and upgrading older formats.
//
// normalizeComp() takes whatever JSON a comp file holds and returns a valid current-format Comp:
// missing or malformed fields get defaults, bad entries are dropped. It does NOT check ids against
// the set data (the main process doesn't load game data); the pages do that when they show a comp.
// Used by the main process on every read (src/main/ipc/comps.ts), so the UI only ever sees
// current-format comps.
//
// Format 1 (the first Team Planner build) had: finalBoard, recommendedAugments, priorityItems,
// conditions as { kind, refId, description }, stats as fractions with a source, and level.
// Formats 2–4 had item priority rows ({ championId, itemIds }[]) picked by hand and any number of
// carries; format 5 keeps one carry (the champion of the first old row, if it's on the board)
// and works item priority out from the units' items.
// Format 7 drops `core` (only the carry is marked) and uses the six playstyles: "standard" (gone)
// becomes not set; fast8 / fast9 / reroll1-3 keep their ids.
// Format 9 adds the Guide and structured Conditions (meta comps only) and drops `notes`,
// `notesEditedAt`, `stages` and the old "play when" conditions list.

import {
  type AugmentPathStep,
  type BoardUnit,
  COMP_TRENDS,
  type CompTrend,
  type Comp,
  type CompConditions,
  type CompGuide,
  type ConditionUnit,
  type CompOrigin,
  COMP_FORMAT,
  COMP_TIERS,
  type CompStats,
  type CompTier,
  GUIDE_SECTIONS,
  type GuideSectionKey,
  type Difficulty,
  type ItemPriorityRow,
  type PersonalResult,
  type Playstyle,
  type PlaystyleSpeed,
  type PlayRate
} from '../types/comp'

export const MAX_BOARD_UNITS = 10

/** The six playstyles, in TFT Academy's order (the builder shows them as two rows of three). */
export const SPEED_LABEL: Record<PlaystyleSpeed, string> = {
  reroll1: '1-Cost Reroll',
  reroll2: '2-Cost Reroll',
  reroll3: '3-Cost Reroll',
  fast8: '4-Cost Fast 8',
  fast9: 'Fast 9',
  loseStreak: 'Lose Streak'
}
export const SPEEDS = Object.keys(SPEED_LABEL) as PlaystyleSpeed[]

export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' }
export const DIFFICULTIES = Object.keys(DIFFICULTY_LABEL) as Difficulty[]

export const PLAY_RATE_LABEL: Record<PlayRate, string> = {
  uncontested: 'Uncontested',
  average: 'Average',
  contested: 'Contested'
}
export const PLAY_RATES = Object.keys(PLAY_RATE_LABEL) as PlayRate[]

/** The Guide's section titles. */
export const GUIDE_LABEL: Record<GuideSectionKey, string> = {
  whenToPlay: 'When to play',
  phase1: 'Phase 1',
  phase2: 'Phase 2',
  phase3: 'Phase 3'
}
/** Champions per Guide section: two rows of --guide-row-units (tokens.css), so never a third row. */
export const MAX_GUIDE_UNITS = 12

export const emptyGuide = (): CompGuide =>
  Object.fromEntries(GUIDE_SECTIONS.map((k) => [k, { text: '', championIds: [] }])) as unknown as CompGuide
export const emptyConditions = (): CompConditions => ({ itemIds: [], units: [], augmentIds: [] })
export const isGuideEmpty = (g: CompGuide): boolean => GUIDE_SECTIONS.every((k) => !g[k].text.trim() && !g[k].championIds.length)
export const isConditionsEmpty = (c: CompConditions): boolean => !c.itemIds.length && !c.units.length && !c.augmentIds.length

export const TREND_LABEL: Record<CompTrend, string> = { rising: 'Rising', falling: 'Falling', new: 'New' }

export const AUGMENT_PATH_LABEL: Record<AugmentPathStep, string> = {
  combat: 'Combat',
  econ: 'Econ',
  items: 'Items',
  emblem: 'Emblem',
  flex: 'Flex'
}
export const AUGMENT_PATH_STEPS = Object.keys(AUGMENT_PATH_LABEL) as AugmentPathStep[]

/** Limits for the Comp overview extras (edited in the Team builder's Overview details). */
export const MAX_LEVEL9 = 2
export const MAX_EARLY = 4
export const MAX_FLEX = 4
export const MAX_ALT_BUILDS = 3
export const MAX_ALT_ITEMS = 3
export const MAX_AUGMENT_PATH = 3

/** "Fast 9 · Medium", or '' when neither is set. */
export function playstyleLabel(p: Playstyle): string {
  return [p.speed && SPEED_LABEL[p.speed], p.difficulty && DIFFICULTY_LABEL[p.difficulty]].filter(Boolean).join(' · ')
}

export const emptyStats = (): CompStats => ({ avgPlace: null, top4: null, win: null, playRate: null })
export const emptyPlaystyle = (): Playstyle => ({ speed: null, difficulty: null })

// ---------- validation helpers ----------

type Raw = Record<string, unknown>
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const oneOf = <T extends string>(v: unknown, options: readonly T[]): T | null =>
  typeof v === 'string' && (options as readonly string[]).includes(v) ? (v as T) : null
const inRange = (v: number | null, min: number, max: number): number | null => (v !== null && v >= min && v <= max ? v : null)
const round = (v: number | null, digits: number): number | null => (v === null ? null : Number(v.toFixed(digits)))

function normalizeUnit(raw: unknown): BoardUnit | null {
  if (!isObj(raw)) return null
  const championId = str(raw.championId)
  if (!championId) return null
  const hex = isObj(raw.hex) ? { row: num(raw.hex.row) ?? -1, col: num(raw.hex.col) ?? -1 } : { row: -1, col: -1 }
  const star = raw.star === 2 || raw.star === 3 ? raw.star : 1
  return {
    championId,
    carry: raw.carry === true,
    star,
    itemIds: strings(raw.itemIds),
    // -1 = no position yet; the Team builder assigns free spots when it loads the comp.
    slot: Number.isInteger(raw.slot) ? (raw.slot as number) : -1,
    hex
  }
}

function normalizeRows(raw: unknown, maxItems: number): ItemPriorityRow[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(isObj)
    .map((r) => ({ championId: str(r.championId) ?? '', itemIds: strings(r.itemIds).slice(0, maxItems) }))
    .filter((r) => r.championId)
}

/**
 * One carry per comp. Format 5+: the first unit marked carry. Older files: the champion that
 * headed the old Item priority rows, if it's on the board; else the first unit marked carry.
 */
function withOneCarry(board: BoardUnit[], format: number, oldPriority: unknown): BoardUnit[] {
  let at = -1
  if (format < 5 && Array.isArray(oldPriority)) {
    const first = oldPriority.find(isObj)
    const champ = first ? str(first.championId) : null
    if (champ) at = board.findIndex((u) => u.championId === champ)
  }
  if (at < 0) at = board.findIndex((u) => u.carry)
  return board.map((u, i) => (u.carry === (i === at) ? u : { ...u, carry: i === at }))
}

const unique = (v: unknown): string[] => [...new Set(strings(v))]

/** Format 9's Guide; anything else (older files) is empty. */
function normalizeGuide(raw: unknown): CompGuide {
  const g = emptyGuide()
  if (!isObj(raw)) return g
  for (const k of GUIDE_SECTIONS) {
    const s = raw[k]
    if (isObj(s)) g[k] = { text: str(s.text) ?? '', championIds: unique(s.championIds).slice(0, MAX_GUIDE_UNITS) }
  }
  return g
}

/** Format 9's Conditions; an older file's list (opener / augment / emblem / artifact) is dropped. */
function normalizeConditions(raw: unknown): CompConditions {
  if (!isObj(raw)) return emptyConditions()
  const units: ConditionUnit[] = []
  for (const u of Array.isArray(raw.units) ? raw.units.filter(isObj) : []) {
    const championId = str(u.championId)
    // One entry per champion.
    if (championId && !units.some((x) => x.championId === championId)) units.push({ championId, star: u.star === 2 || u.star === 3 ? u.star : 1 })
  }
  return { itemIds: unique(raw.itemIds), units, augmentIds: unique(raw.augmentIds) }
}

function normalizeStats(raw: unknown, format: number): CompStats {
  if (!isObj(raw)) return emptyStats()
  if (format < 2) {
    // Format 1 stored fractions (0–1) and a play rate fraction with no fixed meaning.
    const top4 = num(raw.top4Rate)
    return {
      avgPlace: round(inRange(num(raw.avgPlacement), 1, 8), 2),
      top4: round(inRange(top4 === null ? null : top4 * 100, 0, 100), 1),
      win: null,
      playRate: null
    }
  }
  return {
    avgPlace: round(inRange(num(raw.avgPlace), 1, 8), 2),
    top4: round(inRange(num(raw.top4), 0, 100), 1),
    win: round(inRange(num(raw.win), 0, 100), 1),
    playRate: oneOf(raw.playRate, Object.keys(PLAY_RATE_LABEL) as PlayRate[])
  }
}

function normalizeResults(raw: unknown): PersonalResult[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(isObj)
    .map((r) => ({ date: str(r.date) ?? '', placement: num(r.placement) ?? 0, notes: str(r.notes) ?? undefined }))
    .filter((r) => r.date && r.placement >= 1 && r.placement <= 8)
}


/**
 * Any comp JSON (any format) -> a valid current-format Comp. `fallbackId` is the file name.
 * `origin` is where it was read from (the folder decides, never the file: a file in the user
 * folder that claims to be meta is still a user comp).
 */
export function normalizeComp(raw: unknown, fallbackId: string, origin: CompOrigin): Comp {
  const r = isObj(raw) ? raw : {}
  const format = num(r.format) ?? 1
  const boardRaw = Array.isArray(r.board) ? r.board : Array.isArray(r.finalBoard) ? r.finalBoard : []
  const board = withOneCarry(
    boardRaw.map((u) => normalizeUnit(u)).filter((u): u is BoardUnit => !!u),
    format,
    r.itemPriority ?? r.priorityItems
  )
  const playstyle = isObj(r.playstyle)
    ? {
        speed: oneOf(r.playstyle.speed, SPEEDS),
        difficulty: oneOf(r.playstyle.difficulty, DIFFICULTIES)
      }
    : emptyPlaystyle()
  return {
    format: COMP_FORMAT,
    id: str(r.id) ?? fallbackId,
    name: str(r.name)?.trim() || 'Untitled comp',
    origin,
    // Meta comps are always on the tier list; user comps from before format 8 were too.
    onTierList: origin === 'meta' || typeof r.onTierList !== 'boolean' || r.onTierList,
    setId: str(r.setId) ?? '',
    patch: str(r.patch),
    tier: oneOf<CompTier>(r.tier, COMP_TIERS) ?? 'X',
    order: Number.isInteger(r.order) && (r.order as number) >= 0 ? (r.order as number) : null,
    playstyle,
    board,
    itemPriority: deriveItemPriority(board),
    augments: [...new Set(strings(r.augments ?? r.recommendedAugments))],
    // Meta-only data: a user comp never has a Guide or Conditions, whatever its file says.
    guide: origin === 'meta' ? normalizeGuide(r.guide) : emptyGuide(),
    conditions: origin === 'meta' ? normalizeConditions(r.conditions) : emptyConditions(),
    stats: normalizeStats(r.stats, format),
    trend: oneOf<CompTrend>(r.trend, COMP_TRENDS),
    level9: [...new Set(strings(r.level9))].slice(0, MAX_LEVEL9),
    earlyUnits: [...new Set(strings(r.earlyUnits))].slice(0, MAX_EARLY),
    flexUnits: [...new Set(strings(r.flexUnits))].slice(0, MAX_FLEX),
    altBuilds: normalizeRows(r.altBuilds, MAX_ALT_ITEMS).slice(0, MAX_ALT_BUILDS),
    augmentPath: (Array.isArray(r.augmentPath) ? r.augmentPath : [])
      .map((s) => oneOf<AugmentPathStep>(s, AUGMENT_PATH_STEPS))
      .filter((s): s is AugmentPathStep => !!s)
      .slice(0, MAX_AUGMENT_PATH),
    personalResults: normalizeResults(r.personalResults),
    updatedAt: str(r.updatedAt)
  }
}

/** What the carry and item priority helpers need from a unit (saved BoardUnit or the builder's). */
interface UnitLike {
  championId: string
  carry: boolean
  itemIds: string[]
  slot: number
}

/** Units in board order: by slot (the Team builder's Slots view), units without one last. */
export function inBoardOrder<U extends UnitLike>(units: readonly U[]): U[] {
  const key = (u: U): number => (u.slot >= 0 ? u.slot : Number.MAX_SAFE_INTEGER)
  return [...units].sort((a, b) => key(a) - key(b))
}

/**
 * The comp's carry: the unit marked carry (the crown); without one, the first unit with items,
 * then the first unit (board order). Null for an empty board.
 */
export function carryUnit<U extends UnitLike>(units: readonly U[]): U | null {
  const ordered = inBoardOrder(units)
  return units.find((u) => u.carry) ?? ordered.find((u) => u.itemIds.length > 0) ?? ordered[0] ?? null
}

/**
 * Item priority: the carry's items in the order they're equipped, then every other unit's
 * items in board order. Each item once.
 */
export function deriveItemPriority(units: readonly UnitLike[]): string[] {
  const carry = carryUnit(units)
  const rest = inBoardOrder(units).filter((u) => u !== carry)
  const out: string[] = []
  for (const u of carry ? [carry, ...rest] : rest) for (const id of u.itemIds) if (!out.includes(id)) out.push(id)
  return out
}

/** How many items Item priority shows on one row (the rest are behind "+N"). */
export const PRIORITY_SHOWN = 9
/** Of those, at least this many tank and this many damage items, when the comp has them. */
export const PRIORITY_MIN_PER_ROLE = 3

/**
 * The items Item priority shows (at most `cap`), in priority order:
 * 1. the carry's items, as equipped;
 * 2. enough tank and damage items to have at least 3 of each (when the comp has that many),
 *    taken in board order;
 * 3. the rest of the slots in board order.
 * Shown in the full list's order (carry first, then board order). `all` is deriveItemPriority().
 */
export function pickItemPriority(
  units: readonly UnitLike[],
  all: readonly string[],
  tagOf: (id: string) => 'tank' | 'damage' | 'utility' | undefined,
  cap = PRIORITY_SHOWN
): string[] {
  const carry = carryUnit(units)
  const chosen = new Set<string>()
  for (const id of carry?.itemIds ?? []) if (chosen.size < cap) chosen.add(id)
  for (const role of ['tank', 'damage'] as const) {
    const want = Math.min(PRIORITY_MIN_PER_ROLE, all.filter((id) => tagOf(id) === role).length)
    let have = [...chosen].filter((id) => tagOf(id) === role).length
    for (const id of all) {
      if (have >= want || chosen.size >= cap) break
      if (!chosen.has(id) && tagOf(id) === role) {
        chosen.add(id)
        have++
      }
    }
  }
  for (const id of all) if (chosen.size < cap) chosen.add(id)
  return all.filter((id) => chosen.has(id))
}

/** The comp's icon champion (Tier list token, overview hero, splash background): its carry. */
export function compIconChampion(comp: Comp): string | null {
  return carryUnit(comp.board)?.championId ?? null
}
