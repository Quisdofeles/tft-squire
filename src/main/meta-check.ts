// Meta data: reading a meta folder, checking a bundle before it's published or bundled, and
// describing what changed between two bundles in plain words.
//
// Used by the main process (dev mode's draft and Publish, src/main/meta.ts) and by the build step
// (scripts/meta/build-meta.mjs, which Node runs directly). So this file stays plain: only node:
// imports and `import type`, no enums or other TypeScript that Node can't simply strip, and the
// app's constants (formats, augment categories) come in as `rules` instead of imports.
//
// A meta folder has the repo's layout (the dev's draft folder and, until the first publish, the
// repo's data/ folder):
//   comps/<id>.json                       meta comps
//   tier-lists/<set-id>.json              item / augment tiers
//   sets/<set-id>/best-in-slot.json       Best in slot builds
//   sets/<set-id>/item-champions.json     champions each item is good on
//   sets/<set-id>/augment-categories.json augment categories (Combat / Econ / Item)
// User data (the user's own comps, their order inside tiers) is never part of meta data.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { MetaBundle, MetaSet } from '../renderer/src/types/meta'

export interface MetaRules {
  metaFormat: number
  compFormat: number
  augmentCategories: readonly string[]
}

/** One set's game data: id -> name, per kind. */
export interface GameNames {
  champions: Map<string, string>
  items: Map<string, string>
  augments: Map<string, string>
  traits: Map<string, string>
  /** Item id -> kind (component, completed, emblem, radiant, artifact, support). */
  itemKinds: Map<string, string>
}

/** Item kinds the Items tier list shows (Craftables, Radiants, Artifacts, Emblems). */
const RANKED_ITEM_KINDS = ['completed', 'radiant', 'artifact', 'emblem', 'consumable']

export type MetaPart = keyof MetaSet

export const META_PARTS: readonly MetaPart[] = ['tierLists', 'bestInSlot', 'itemChampions', 'augmentCategories']

const COMP_TIERS = ['S', 'A', 'B', 'C', 'X']
const RANK_TIERS = ['S', 'A', 'B', 'C']
const MAX_BIS_BUILDS = 8
/** Comp format 10's lists. Kept in step with MAX_FLEX / MAX_ITEM_PRIORITY / MAX_EXODIA in lib/comp-format.ts. */
const MAX_FLEX = 4
const MAX_ITEM_PRIORITY = 10
const MAX_EXODIA = 6
/** The Guide's sections (comp format 9), in order, with their titles. Kept in step with GUIDE_LABEL in lib/comp-format.ts. */
const GUIDE_SECTIONS: readonly [string, string][] = [
  ['whenToPlay', 'When to play'],
  ['phase1', 'Phase 1'],
  ['phase2', 'Phase 2'],
  ['phase3', 'Phase 3']
]
export const COMP_ID = /^[a-z0-9][a-z0-9-]{0,80}$/
export const SET_ID = /^set-\d+$/

/** Where one part of a set's meta data lives inside a meta folder. */
export function partPath(root: string, setId: string, part: MetaPart): string {
  if (part === 'tierLists') return join(root, 'tier-lists', `${setId}.json`)
  const file = part === 'bestInSlot' ? 'best-in-slot.json' : part === 'itemChampions' ? 'item-champions.json' : 'augment-categories.json'
  return join(root, 'sets', setId, file)
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf-8')) as unknown

/** Every set with game data in dataDir/sets/: names by id. */
export function loadGameNames(dataDir: string): Record<string, GameNames> {
  const out: Record<string, GameNames> = {}
  const setsDir = join(dataDir, 'sets')
  if (!existsSync(setsDir)) return out
  for (const id of readdirSync(setsDir)) {
    const dir = join(setsDir, id)
    if (!SET_ID.test(id) || !existsSync(join(dir, 'manifest.json'))) continue
    const names = (file: string): Map<string, string> => new Map((readJson(join(dir, file)) as { id: string; name: string }[]).map((x) => [x.id, x.name]))
    const itemKinds = new Map((readJson(join(dir, 'items.json')) as { id: string; kind: string }[]).map((x) => [x.id, x.kind]))
    out[id] = { champions: names('champions.json'), items: names('items.json'), augments: names('augments.json'), traits: names('traits.json'), itemKinds }
  }
  return out
}

/**
 * Reads a meta folder into a bundle (without publishedAt). Files that don't parse are listed in
 * `errors` and left out. Only the given sets are read.
 */
export function readMetaFolder(root: string, setIds: string[]): { bundle: Omit<MetaBundle, 'publishedAt' | 'metaFormat'>; errors: string[] } {
  const errors: string[] = []
  const comps: unknown[] = []
  const compDir = join(root, 'comps')
  const files = existsSync(compDir) ? readdirSync(compDir).filter((f) => f.endsWith('.json')).sort() : []
  for (const file of files) {
    try {
      const raw = readJson(join(compDir, file))
      const id = file.replace(/\.json$/, '')
      // The file name is the comp's id.
      comps.push(isObj(raw) ? { ...raw, id } : raw)
    } catch (err) {
      errors.push(`comps/${file}: not valid JSON (${err instanceof Error ? err.message : String(err)})`)
    }
  }
  const sets: Record<string, MetaSet> = {}
  for (const setId of setIds) {
    const set = { tierLists: null, bestInSlot: null, itemChampions: null, augmentCategories: null } as MetaSet
    for (const part of META_PARTS) {
      const path = partPath(root, setId, part)
      if (!existsSync(path)) continue
      try {
        set[part] = readJson(path)
      } catch (err) {
        errors.push(`${path.slice(root.length + 1).replaceAll('\\', '/')}: not valid JSON (${err instanceof Error ? err.message : String(err)})`)
      }
    }
    sets[setId] = set
  }
  return { bundle: { comps, sets }, errors }
}

/**
 * Junk: comps that must never be published or bundled as meta data (test fixtures, scratch
 * work, unrenamed copies). The reason is shown to the dev.
 */
export function junkReason(id: string, comp: unknown): string | null {
  const c = isObj(comp) ? comp : {}
  const name = typeof c['name'] === 'string' ? c['name'].trim() : ''
  if (/(^|-)test(-|$)|stress/i.test(id)) return 'its id looks like a test comp'
  if (/\b(test|testing|stress|junk|lorem|temp|tmp|asdf|scratch)\b/i.test(name)) return `its name "${name}" looks like a test comp`
  if (/^(untitled comp|new comp|imported team|comp)$/i.test(name) || !name) return `it still has a default name ("${name || 'none'}")`
  if (/\(copy\)/i.test(name)) return `its name "${name}" is an unrenamed copy`
  if (!Array.isArray(c['board']) || c['board'].length === 0) return 'its board is empty'
  return null
}

const compId = (raw: unknown): string => (isObj(raw) && typeof raw['id'] === 'string' ? raw['id'] : '')
const compName = (raw: unknown): string => (isObj(raw) && typeof raw['name'] === 'string' && raw['name'].trim() ? raw['name'].trim() : compId(raw) || 'unnamed comp')

export interface CheckResult {
  /** Broken data: nothing may be published. */
  errors: string[]
  /** Worth a look, not blocking. */
  warnings: string[]
  /** Comps that look like test / scratch work. */
  junk: { id: string; name: string; reason: string }[]
}

/** Checks a whole bundle: format, schema, unknown ids, junk comps. */
export function checkBundle(bundle: Omit<MetaBundle, 'publishedAt'>, game: Record<string, GameNames>, rules: MetaRules): CheckResult {
  const errors: string[] = []
  const warnings: string[] = []
  const junk: CheckResult['junk'] = []
  if (bundle.metaFormat !== rules.metaFormat) errors.push(`Meta format ${String(bundle.metaFormat)}: this app writes format ${rules.metaFormat}.`)
  if (!Object.keys(game).length) errors.push('No sets with game data.')
  if (!Array.isArray(bundle.comps)) errors.push('The comps list is missing.')
  if (!isObj(bundle.sets)) errors.push('The per-set meta data is missing.')

  // ---- comps ----
  const seenIds = new Set<string>()
  const names = new Map<string, string>()
  for (const raw of Array.isArray(bundle.comps) ? bundle.comps : []) {
    const id = compId(raw)
    const where = `Comp "${compName(raw)}"`
    const bad = (msg: string): void => {
      errors.push(`${where}: ${msg}`)
    }
    if (!isObj(raw)) {
      errors.push('A comp is not a comp object.')
      continue
    }
    const why = junkReason(id, raw)
    if (why) {
      junk.push({ id, name: compName(raw), reason: why })
      continue
    }
    if (!COMP_ID.test(id)) bad('its id must be lowercase letters, digits and dashes')
    if (seenIds.has(id)) bad(`two comps have the id "${id}"`)
    seenIds.add(id)
    const format = raw['format']
    if (typeof format !== 'number' || format > rules.compFormat) bad(`"format" must be a number up to ${rules.compFormat}`)
    if ('origin' in raw && raw['origin'] !== 'meta') bad(`it's a ${String(raw['origin'])} comp: only meta comps belong in meta data`)
    if (!COMP_TIERS.includes(raw['tier'] as string)) bad(`its tier must be one of ${COMP_TIERS.join(', ')}`)
    const set = game[raw['setId'] as string]
    if (!set) {
      bad(`unknown set "${String(raw['setId'])}"`)
      continue
    }
    const champ = (cid: unknown, what: string): void => {
      if (!set.champions.has(cid as string)) bad(`unknown champion "${String(cid)}" (${what})`)
    }
    const item = (iid: unknown, what: string): void => {
      if (!set.items.has(iid as string)) bad(`unknown item "${String(iid)}" (${what})`)
    }
    const board = raw['board']
    if (!Array.isArray(board) || board.length > 10) bad('the board must be a list of up to 10 units')
    else {
      if (board.filter((u) => isObj(u) && u['carry']).length > 1) bad('more than one carry')
      board.forEach((u: unknown, i) => {
        if (!isObj(u)) return bad(`board unit ${i + 1} is not a unit`)
        champ(u['championId'], `board unit ${i + 1}`)
        if (![1, 2, 3].includes(u['star'] as number)) bad(`board unit ${i + 1}: star must be 1, 2 or 3`)
        const ids = u['itemIds']
        if (!Array.isArray(ids) || ids.length > 3) bad(`board unit ${i + 1}: up to 3 items`)
        else ids.forEach((iid) => item(iid, `board unit ${i + 1}`))
      })
      if (board.every((u) => !(isObj(u) && Array.isArray(u['itemIds']) && u['itemIds'].length))) warnings.push(`${where} has no items on any unit yet.`)
    }
    // Flex units, Item priority, Exodia (format 10): lists of known ids, each once, within their
    // limits. An older file's Item priority (worked out from the board, in older shapes) is
    // dropped on read, so it isn't checked.
    for (const [key, what, max, check] of [
      ['flexUnits', 'flex units', MAX_FLEX, champ],
      ['itemPriority', 'item priority', MAX_ITEM_PRIORITY, item],
      ['exodia', 'Exodia items', MAX_EXODIA, item]
    ] as const) {
      const v = raw[key]
      if (v === undefined || (key === 'itemPriority' && (typeof format !== 'number' || format < 10))) continue
      if (!Array.isArray(v)) {
        bad(`"${key}" must be a list`)
        continue
      }
      if (v.length > max) bad(`${what}: at most ${max}`)
      if (new Set(v).size !== v.length) bad(`${what}: the same entry twice`)
      for (const id of v) check(id, what)
    }
    // Guide (format 9): text and champions per section. Older files have none (they're upgraded on read).
    const guide = raw['guide']
    if (guide !== undefined) {
      if (!isObj(guide)) bad('"guide" must be an object')
      else
        for (const [key, title] of GUIDE_SECTIONS) {
          const sec = guide[key]
          if (sec === undefined) continue
          if (!isObj(sec) || typeof sec['text'] !== 'string' || !Array.isArray(sec['championIds'])) {
            bad(`guide "${title}" must have a text and a champion list`)
            continue
          }
          for (const cid of sec['championIds']) champ(cid, `guide, ${title}`)
        }
    }
    // Conditions (format 9): items, units with a star level, augments. An older list is upgraded on read.
    const cond = raw['conditions']
    if (isObj(cond)) {
      const ids = (key: string): unknown[] => (Array.isArray(cond[key]) ? (cond[key] as unknown[]) : [])
      for (const key of ['itemIds', 'units', 'augmentIds']) if (cond[key] !== undefined && !Array.isArray(cond[key])) bad(`conditions "${key}" must be a list`)
      for (const iid of ids('itemIds')) item(iid, 'conditions')
      for (const u of ids('units')) {
        if (!isObj(u)) {
          bad('a condition unit is not a unit')
          continue
        }
        champ(u['championId'], 'conditions')
        if (![1, 2, 3].includes(u['star'] as number)) bad(`condition unit "${String(u['championId'])}": star must be 1, 2 or 3`)
      }
      for (const a of ids('augmentIds')) if (!set.augments.has(a as string)) bad(`unknown augment "${String(a)}" (conditions)`)
    } else if (cond !== undefined && !Array.isArray(cond)) bad('"conditions" must be an object')
    const name = compName(raw)
    if (names.has(name)) warnings.push(`Two meta comps are both named "${name}".`)
    names.set(name, id)
  }

  // ---- per set ----
  for (const [setId, meta] of Object.entries(isObj(bundle.sets) ? bundle.sets : {})) {
    const set = game[setId]
    if (!set) {
      errors.push(`Meta data for unknown set "${setId}".`)
      continue
    }
    const t = meta.tierLists
    if (t !== null && t !== undefined) {
      const where = `Tier lists (${setId})`
      if (!isObj(t) || t['format'] !== 2) errors.push(`${where}: "format" must be 2`)
      else {
        for (const kind of ['items', 'augments'] as const) {
          const pool = kind === 'items' ? set.items : set.augments
          const tiers = t[kind]
          if (!isObj(tiers)) {
            errors.push(`${where}: "${kind}" must be a list per tier`)
            continue
          }
          const seen = new Set<string>()
          for (const [tier, ids] of Object.entries(tiers)) {
            if (!RANK_TIERS.includes(tier) || !Array.isArray(ids)) {
              errors.push(`${where}: ${kind}.${tier} is not a tier (S, A, B, C)`)
              continue
            }
            for (const id of ids as string[]) {
              if (!pool.has(id)) errors.push(`${where}: unknown ${kind.slice(0, -1)} "${id}" in ${tier}`)
              if (seen.has(id)) errors.push(`${where}: "${id}" is in more than one tier`)
              seen.add(id)
            }
          }
          // Not ranked = users never see it (they only get the ranked tiers). Not a blocker: a
          // note, so a new or missed entry (Pyramid Scheme, a new emblem) gets noticed.
          const shown = [...pool.keys()].filter((id) => kind === 'augments' || RANKED_ITEM_KINDS.includes(set.itemKinds.get(id) ?? ''))
          const missing = shown.filter((id) => !seen.has(id)).map((id) => pool.get(id) ?? id)
          if (missing.length)
            warnings.push(
              `Not on the ${kind === 'items' ? 'Items' : 'Augments'} tier list, so users don't see ${missing.length === 1 ? 'it' : 'them'} (${missing.length}): ${missing.sort((a, b) => a.localeCompare(b)).join(', ')}. Rank ${missing.length === 1 ? 'it' : 'them'} with Edit tiers (Unranked row, Show All).`
            )
        }
      }
    }
    const bis = meta.bestInSlot
    if (bis !== null && bis !== undefined) {
      const champions = isObj(bis) && isObj(bis['champions']) ? bis['champions'] : null
      if (!champions) errors.push(`Best in slot (${setId}): "champions" is missing`)
      for (const [cid, v] of Object.entries(champions ?? {})) {
        const who = set.champions.get(cid) ?? cid
        if (!set.champions.has(cid)) errors.push(`Best in slot: unknown champion "${cid}"`)
        const builds = isObj(v) ? v['builds'] : null
        if (!Array.isArray(builds) || builds.length > MAX_BIS_BUILDS) {
          errors.push(`Best in slot: ${who} must have a list of at most ${MAX_BIS_BUILDS} builds`)
          continue
        }
        for (const b of builds) {
          if (!Array.isArray(b) || b.length !== 3) errors.push(`Best in slot: ${who} has a build that isn't 3 items`)
          else for (const iid of b) if (!set.items.has(iid as string)) errors.push(`Best in slot: ${who}: unknown item "${String(iid)}"`)
        }
      }
    }
    const ic = meta.itemChampions
    if (ic !== null && ic !== undefined) {
      const items = isObj(ic) && isObj(ic['items']) ? ic['items'] : null
      if (!items) errors.push(`Item champions (${setId}): "items" is missing`)
      for (const [iid, v] of Object.entries(items ?? {})) {
        if (!set.items.has(iid)) errors.push(`Item champions: unknown item "${iid}"`)
        const list = isObj(v) ? v['champions'] : null
        if (!Array.isArray(list)) errors.push(`Item champions: ${set.items.get(iid) ?? iid} has no champion list`)
        else for (const cid of list) if (!set.champions.has(cid as string)) errors.push(`Item champions: ${set.items.get(iid) ?? iid}: unknown champion "${String(cid)}"`)
      }
    }
    const ac = meta.augmentCategories
    if (ac !== null && ac !== undefined) {
      const augs = isObj(ac) && isObj(ac['augments']) ? ac['augments'] : null
      if (!augs) errors.push(`Augment categories (${setId}): "augments" is missing`)
      for (const [aid, v] of Object.entries(augs ?? {})) {
        if (!set.augments.has(aid)) errors.push(`Augment categories: unknown augment "${aid}"`)
        const cats = isObj(v) ? v['categories'] : null
        if (!Array.isArray(cats)) errors.push(`Augment categories: ${set.augments.get(aid) ?? aid} has no category list`)
        else for (const c of cats) if (!rules.augmentCategories.includes(c as string)) errors.push(`Augment categories: ${set.augments.get(aid) ?? aid}: unknown category "${String(c)}"`)
      }
    }
  }
  return { errors, warnings, junk }
}

// ---------- what changed ----------

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
const listNames = (names: string[]): string => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/**
 * Comp fields that are only bookkeeping: a change in them alone isn't an edit. The Guide,
 * Conditions, Flex units, Item priority and Exodia are described on their own (guideChanges,
 * conditionChanges, idListChanges), not as "Edited comp".
 */
const BOOKKEEPING = new Set(['tier', 'order', 'updatedAt', 'createdAt', 'format', 'origin', 'onTierList', 'guide', 'conditions', 'flexUnits', 'itemPriority', 'exodia'])

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** "Added 2-star Ziggs to Zeri Fast 9 conditions", one line per change. */
function conditionChanges(name: string, was: unknown, now: unknown, names: GameNames | undefined): string[] {
  const w = isObj(was) ? was : {}
  const n = isObj(now) ? now : {}
  const out: string[] = []
  const where = `${name} conditions`
  const label = (map: Map<string, string> | undefined, id: string): string => map?.get(id) ?? id
  for (const [key, map] of [['itemIds', names?.items], ['augmentIds', names?.augments]] as const) {
    const b = strs(w[key])
    const a = strs(n[key])
    for (const id of a) if (!b.includes(id)) out.push(`Added ${label(map, id)} to ${where}`)
    for (const id of b) if (!a.includes(id)) out.push(`Removed ${label(map, id)} from ${where}`)
  }
  const units = (v: unknown): Map<string, number> =>
    new Map((Array.isArray(v) ? v.filter(isObj) : []).map((u) => [String(u['championId']), Number(u['star'])]))
  const bu = units(w['units'])
  const au = units(n['units'])
  for (const [id, star] of au) {
    const champ = label(names?.champions, id)
    const before = bu.get(id)
    if (before === undefined) out.push(`Added ${star}-star ${champ} to ${where}`)
    else if (before !== star) out.push(`Changed ${champ} from ${before}-star to ${star}-star in ${where}`)
  }
  for (const [id, star] of bu) if (!au.has(id)) out.push(`Removed ${star}-star ${label(names?.champions, id)} from ${where}`)
  return out
}

/**
 * An ordered id list (Flex units, Item priority, Exodia): "Added Neeko to Ahri AP flex units",
 * "Removed Bloodthirster from Ahri AP item priority", "Reordered Ahri AP Exodia items".
 */
function idListChanges(where: string, was: unknown, now: unknown, map: Map<string, string> | undefined): string[] {
  const b = strs(was)
  const a = strs(now)
  const label = (id: string): string => map?.get(id) ?? id
  const added = a.filter((id) => !b.includes(id)).map(label)
  const removed = b.filter((id) => !a.includes(id)).map(label)
  const out: string[] = []
  if (added.length) out.push(`Added ${listNames(added)} to ${where}`)
  if (removed.length) out.push(`Removed ${listNames(removed)} from ${where}`)
  // Same entries in another order (the kept ones, compared without the added / removed).
  const kept = (list: string[], other: string[]): string => list.filter((id) => other.includes(id)).join()
  if (kept(b, a) !== kept(a, b)) out.push(`Reordered ${where}`)
  return out
}

/** "Edited When to play in Zeri Fast 9 guide", "Added Ziggs to Zeri Fast 9 guide (Phase 1)". */
function guideChanges(name: string, was: unknown, now: unknown, names: GameNames | undefined): string[] {
  const w = isObj(was) ? was : {}
  const n = isObj(now) ? now : {}
  const out: string[] = []
  for (const [key, title] of GUIDE_SECTIONS) {
    const b = isObj(w[key]) ? (w[key] as Obj) : {}
    const a = isObj(n[key]) ? (n[key] as Obj) : {}
    const bt = typeof b['text'] === 'string' ? b['text'].trim() : ''
    const at = typeof a['text'] === 'string' ? a['text'].trim() : ''
    if (bt !== at) out.push(`${!bt ? 'Wrote' : !at ? 'Cleared' : 'Edited'} ${title} in ${name} guide`)
    const bc = strs(b['championIds'])
    const ac = strs(a['championIds'])
    const champ = (id: string): string => names?.champions.get(id) ?? id
    const added = ac.filter((id) => !bc.includes(id)).map(champ)
    const removed = bc.filter((id) => !ac.includes(id)).map(champ)
    if (added.length) out.push(`Added ${listNames(added)} to ${name} guide (${title})`)
    if (removed.length) out.push(`Removed ${listNames(removed)} from ${name} guide (${title})`)
    if (!added.length && !removed.length && bc.join() !== ac.join()) out.push(`Reordered champions in ${name} guide (${title})`)
  }
  return out
}
const content = (raw: unknown): string =>
  JSON.stringify(Object.fromEntries(Object.entries(isObj(raw) ? raw : {}).filter(([k]) => !BOOKKEEPING.has(k)).sort(([a], [b]) => a.localeCompare(b))))

function rankChanges(kind: 'items' | 'augments', before: unknown, after: unknown, names: Map<string, string>): string[] {
  const tiersOf = (t: unknown): Record<string, string[]> => {
    const m = isObj(t) && isObj(t[kind]) ? (t[kind] as Obj) : {}
    return Object.fromEntries(RANK_TIERS.map((tier) => [tier, Array.isArray(m[tier]) ? (m[tier] as string[]) : []]))
  }
  const b = tiersOf(before)
  const a = tiersOf(after)
  const tierIn = (m: Record<string, string[]>): Map<string, string> => new Map(RANK_TIERS.flatMap((tier) => m[tier].map((id) => [id, tier] as [string, string])))
  const bt = tierIn(b)
  const at = tierIn(a)
  const out: string[] = []
  const noun = kind === 'items' ? 'item' : 'augment'
  for (const id of new Set([...bt.keys(), ...at.keys()])) {
    const name = names.get(id) ?? id
    const from = bt.get(id)
    const to = at.get(id)
    if (from === to) continue
    if (!from) out.push(`Ranked ${noun} ${name} in ${to}`)
    else if (!to) out.push(`Unranked ${noun} ${name} (was ${from})`)
    else out.push(`Moved ${noun} ${name} from ${from} to ${to}`)
  }
  for (const tier of RANK_TIERS) {
    // Same entries in the tier before and after, in another order (moves are listed above).
    const kept = (m: Record<string, string[]>): string[] => m[tier].filter((id) => bt.get(id) === tier && at.get(id) === tier)
    if (kept(b).join() !== kept(a).join()) out.push(`Reordered ${tier} tier ${kind}`)
  }
  return out
}

function listChanges(
  before: unknown,
  after: unknown,
  root: string,
  field: string,
  describe: (id: string, added: string[], removed: string[], reordered: boolean) => string[]
): string[] {
  const entries = (raw: unknown): Map<string, string[]> => {
    const m = isObj(raw) && isObj(raw[root]) ? (raw[root] as Obj) : {}
    return new Map(Object.entries(m).map(([id, v]) => [id, isObj(v) && Array.isArray(v[field]) ? (v[field] as unknown[]).map((x) => JSON.stringify(x)) : []]))
  }
  const b = entries(before)
  const a = entries(after)
  const out: string[] = []
  for (const id of new Set([...b.keys(), ...a.keys()])) {
    const was = b.get(id) ?? []
    const now = a.get(id) ?? []
    if (was.join('|') === now.join('|')) continue
    const added = now.filter((x) => !was.includes(x))
    const removed = was.filter((x) => !now.includes(x))
    out.push(...describe(id, added, removed, !added.length && !removed.length))
  }
  return out
}

/**
 * What changed from `before` (the published copy; null = nothing published yet) to `after`, as
 * short sentences such as "Moved comp Ahri AP from A to S" or "Added 2 BIS builds to Jinx".
 * `normalize` brings both sides' comps to the current comp format first (the app passes its own
 * normalizeComp), so a file only upgraded on save doesn't count as edited.
 */
export function describeChanges(
  before: Omit<MetaBundle, 'publishedAt' | 'metaFormat'> | null,
  after: Omit<MetaBundle, 'publishedAt' | 'metaFormat'>,
  game: Record<string, GameNames>,
  normalize: (raw: Obj) => unknown = (raw) => raw
): string[] {
  const out: string[] = []
  const byId = (list: unknown[] | undefined): Map<string, Obj> =>
    new Map(
      (list ?? []).filter(isObj).map((c) => {
        const n = normalize(c)
        return [compId(c), isObj(n) ? n : c]
      })
    )
  const b = byId(before?.comps)
  const a = byId(after.comps)
  const reordered = new Set<string>()
  for (const [id, comp] of a) {
    const was = b.get(id)
    const name = compName(comp)
    if (!was) {
      out.push(`Added comp ${name} (${String(comp['tier'])} tier)`)
      continue
    }
    if (compName(was) !== name) out.push(`Renamed comp ${compName(was)} to ${name}`)
    if (was['tier'] !== comp['tier']) out.push(`Moved comp ${name} from ${String(was['tier'])} to ${String(comp['tier'])}`)
    else if ((was['order'] ?? null) !== (comp['order'] ?? null)) reordered.add(String(comp['tier']))
    if (content(was) !== content(comp)) out.push(`Edited comp ${name}`)
    out.push(...guideChanges(name, was['guide'], comp['guide'], game[String(comp['setId'])]))
    out.push(...conditionChanges(name, was['conditions'], comp['conditions'], game[String(comp['setId'])]))
    const names = game[String(comp['setId'])]
    out.push(...idListChanges(`${name} flex units`, was['flexUnits'], comp['flexUnits'], names?.champions))
    out.push(...idListChanges(`${name} item priority`, was['itemPriority'], comp['itemPriority'], names?.items))
    out.push(...idListChanges(`${name} Exodia items`, was['exodia'], comp['exodia'], names?.items))
  }
  for (const [id, comp] of b) if (!a.has(id)) out.push(`Removed comp ${compName(comp)}`)
  for (const tier of COMP_TIERS) if (reordered.has(tier)) out.push(`Reordered ${tier} tier comps`)

  const setIds = new Set([...Object.keys(before?.sets ?? {}), ...Object.keys(after.sets ?? {})])
  for (const setId of setIds) {
    const was = before?.sets?.[setId]
    const now = after.sets?.[setId]
    const names = game[setId]
    if (!names) continue
    out.push(...rankChanges('items', was?.tierLists, now?.tierLists, names.items))
    out.push(...rankChanges('augments', was?.tierLists, now?.tierLists, names.augments))
    out.push(
      ...listChanges(was?.bestInSlot, now?.bestInSlot, 'champions', 'builds', (id, added, removed, reordered) => {
        const who = names.champions.get(id) ?? id
        if (reordered) return [`Reordered BIS builds of ${who}`]
        const lines: string[] = []
        if (added.length) lines.push(`Added ${plural(added.length, 'BIS build')} to ${who}`)
        if (removed.length) lines.push(`Removed ${plural(removed.length, 'BIS build')} from ${who}`)
        return lines
      })
    )
    out.push(
      ...listChanges(was?.itemChampions, now?.itemChampions, 'items', 'champions', (id, added, removed, reordered) => {
        const item = names.items.get(id) ?? id
        const champs = (list: string[]): string => listNames(list.map((x) => names.champions.get(JSON.parse(x) as string) ?? (JSON.parse(x) as string)))
        if (reordered) return [`Reordered the champions of ${item}`]
        const lines: string[] = []
        if (added.length) lines.push(`Added ${champs(added)} to the champions of ${item}`)
        if (removed.length) lines.push(`Removed ${champs(removed)} from the champions of ${item}`)
        return lines
      })
    )
    out.push(
      ...listChanges(was?.augmentCategories, now?.augmentCategories, 'augments', 'categories', (id, _added, _removed, reordered) => {
        if (reordered) return []
        const aug = names.augments.get(id) ?? id
        const cats = (now?.augmentCategories as { augments?: Record<string, { categories?: string[] }> } | null)?.augments?.[id]?.categories ?? []
        return [cats.length ? `Set the categories of ${aug} to ${listNames(cats.map(cap))}` : `Cleared the categories of ${aug}`]
      })
    )
  }
  return out
}
