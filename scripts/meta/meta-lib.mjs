// Meta data: reading, validating and bundling the repo's meta files into one meta.json
// (the layout is MetaBundle in src/renderer/src/types/meta.ts). Used by:
//   build-meta.mjs    the clean-data step of `npm run package` (bundled with the installer)
//   publish-meta.mjs  `npm run publish-meta` (published to the `meta` branch the app fetches)
//
// Meta files (all hand-made by the dev, edited in the app in dev mode):
//   data/comps/*.json                        meta comps
//   data/tier-lists/<set-id>.json            item / augment tiers
//   data/sets/<set-id>/best-in-slot.json     Best in slot builds
//   data/sets/<set-id>/item-champions.json   champions each item is good on
// User data (the user's own comps, their ordering) is never in the repo and never here.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const ROOT = resolve(import.meta.dirname, '../..')
const DATA = join(ROOT, 'data')

/** META_FORMAT, read from the app's own source so the two can't drift apart. */
export const META_FORMAT = Number(/export const META_FORMAT = (\d+)/.exec(readFileSync(join(ROOT, 'src/renderer/src/types/meta.ts'), 'utf-8'))[1])
const COMP_FORMAT = Number(/export const COMP_FORMAT = (\d+)/.exec(readFileSync(join(ROOT, 'src/renderer/src/types/comp.ts'), 'utf-8'))[1])

const TIERS = ['S', 'A', 'B', 'C', 'X']
const RANK_TIERS = ['S', 'A', 'B', 'C']
const MAX_BIS_BUILDS = 8
const COMP_ID = /^[a-z0-9][a-z0-9-]{0,80}$/

/**
 * Junk: comps that must never ship as meta data (test fixtures, autosaved scratch work, copies).
 * Matched on the comp's id and name; the reason is shown to the dev.
 */
export function junkReason(id, comp) {
  const name = typeof comp?.name === 'string' ? comp.name.trim() : ''
  if (/(^|-)test(-|$)|stress/i.test(id)) return 'its id looks like a test comp'
  if (/\b(test|testing|stress|junk|lorem|temp|tmp|asdf|scratch)\b/i.test(name)) return `its name "${name}" looks like a test comp`
  if (/^(untitled comp|new comp|imported team|comp)$/i.test(name) || !name) return `it still has a default name ("${name || 'none'}")`
  if (/\(copy\)/i.test(name)) return `its name "${name}" is an unrenamed copy`
  if (!Array.isArray(comp?.board) || comp.board.length === 0) return 'its board is empty'
  return null
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf-8'))
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Every set with game data: ids of its champions, items, augments and traits. */
function loadSets() {
  const sets = {}
  for (const id of readdirSync(join(DATA, 'sets'))) {
    const dir = join(DATA, 'sets', id)
    if (!/^set-\d+$/.test(id) || !existsSync(join(dir, 'manifest.json'))) continue
    const ids = (file) => new Set(readJson(join(dir, file)).map((x) => x.id))
    sets[id] = { champions: ids('champions.json'), items: ids('items.json'), augments: ids('augments.json'), traits: ids('traits.json') }
  }
  return sets
}

/**
 * Reads and checks all meta data. Returns { bundle, errors, warnings, junk }:
 *   errors   = broken data (bad JSON, missing fields, unknown ids): nothing may be published
 *   junk     = comps that look like test / scratch work ({ file, reason }); left out of `bundle`
 *   warnings = worth a look, not blocking
 * `bundle` is the MetaBundle (without publishedAt) holding only the clean comps.
 */
export function collectMeta() {
  const errors = []
  const warnings = []
  const junk = []
  const sets = loadSets()
  if (!Object.keys(sets).length) errors.push('No sets with game data in data/sets/.')

  // ---- comps ----
  const comps = []
  const compDir = join(DATA, 'comps')
  const files = existsSync(compDir) ? readdirSync(compDir).filter((f) => f.endsWith('.json')).sort() : []
  for (const file of files) {
    const where = `data/comps/${file}`
    const id = file.replace(/\.json$/, '')
    let comp
    try {
      comp = readJson(join(compDir, file))
    } catch (err) {
      errors.push(`${where}: not valid JSON (${err.message})`)
      continue
    }
    const junkWhy = junkReason(id, comp)
    if (junkWhy) {
      junk.push({ file: where, reason: junkWhy })
      continue
    }
    const bad = (msg) => errors.push(`${where}: ${msg}`)
    if (!isObj(comp)) {
      bad('not a comp object')
      continue
    }
    if (!COMP_ID.test(id)) bad('file name must be lowercase letters, digits and dashes')
    if (comp.id !== id) bad(`"id" must match the file name (${id})`)
    if (typeof comp.format !== 'number' || comp.format > COMP_FORMAT) bad(`"format" must be a number up to ${COMP_FORMAT}`)
    else if (comp.format < COMP_FORMAT) warnings.push(`${where}: format ${comp.format} (current is ${COMP_FORMAT}); the app upgrades it when it reads it. Open and save it in dev mode to update the file.`)
    if ('origin' in comp && comp.origin !== 'meta') bad(`"origin" is "${comp.origin}": only meta comps belong in data/comps/`)
    if (!TIERS.includes(comp.tier)) bad(`"tier" must be one of ${TIERS.join(', ')}`)
    const set = sets[comp.setId]
    if (!set) {
      bad(`unknown set "${comp.setId}"`)
      continue
    }
    const champ = (cid, what) => set.champions.has(cid) || bad(`unknown champion "${cid}" (${what})`)
    const item = (iid, what) => set.items.has(iid) || bad(`unknown item "${iid}" (${what})`)
    if (!Array.isArray(comp.board) || comp.board.length > 10) bad('"board" must be a list of up to 10 units')
    else {
      if (comp.board.filter((u) => u?.carry).length > 1) bad('more than one carry')
      comp.board.forEach((u, i) => {
        if (!isObj(u)) return bad(`board unit ${i + 1} is not an object`)
        champ(u.championId, `board unit ${i + 1}`)
        if (![1, 2, 3].includes(u.star)) bad(`board unit ${i + 1}: star must be 1, 2 or 3`)
        if (!Array.isArray(u.itemIds) || u.itemIds.length > 3) bad(`board unit ${i + 1}: up to 3 items`)
        else u.itemIds.forEach((iid) => item(iid, `board unit ${i + 1}`))
      })
      if (comp.board.every((u) => !u?.itemIds?.length)) warnings.push(`${where}: "${comp.name}" has no items on any unit yet.`)
    }
    for (const a of comp.augments ?? []) set.augments.has(a) || bad(`unknown augment "${a}"`)
    for (const key of ['level9', 'earlyUnits', 'flexUnits']) for (const cid of comp[key] ?? []) champ(cid, key)
    for (const row of comp.altBuilds ?? []) {
      champ(row?.championId, 'alt builds')
      for (const iid of row?.itemIds ?? []) item(iid, 'alt builds')
    }
    for (const c of comp.conditions ?? []) {
      const pool = c?.type === 'opener' ? set.traits : c?.type === 'augment' ? set.augments : set.items
      if (!pool.has(c?.id)) bad(`unknown ${c?.type} "${c?.id}" (conditions)`)
    }
    comps.push(comp)
  }
  const names = new Map()
  for (const c of comps) {
    if (names.has(c.name)) warnings.push(`Two meta comps are both named "${c.name}" (${names.get(c.name)}, ${c.id}).`)
    names.set(c.name, c.id)
  }

  // ---- per set: tier lists, Best in slot, item champions ----
  const metaSets = {}
  for (const [setId, set] of Object.entries(sets)) {
    const opt = (path) => (existsSync(path) ? readJson(path) : null)
    const files = {
      tierLists: join(DATA, 'tier-lists', `${setId}.json`),
      bestInSlot: join(DATA, 'sets', setId, 'best-in-slot.json'),
      itemChampions: join(DATA, 'sets', setId, 'item-champions.json')
    }
    const out = {}
    for (const [part, path] of Object.entries(files)) {
      try {
        out[part] = opt(path)
      } catch (err) {
        errors.push(`${path.slice(ROOT.length + 1)}: not valid JSON (${err.message})`)
        out[part] = null
      }
    }
    const rel = (p) => p.slice(ROOT.length + 1).replaceAll('\\', '/')

    if (out.tierLists) {
      const t = out.tierLists
      const where = rel(files.tierLists)
      if (t.format !== 2) errors.push(`${where}: "format" must be 2 (open the Items tab in dev mode and save to upgrade)`)
      for (const [kind, pool] of [
        ['items', set.items],
        ['augments', set.augments]
      ]) {
        const seen = new Set()
        if (!isObj(t[kind])) {
          errors.push(`${where}: "${kind}" must be an object of tiers`)
          continue
        }
        for (const [tier, ids] of Object.entries(t[kind])) {
          if (!RANK_TIERS.includes(tier) || !Array.isArray(ids)) {
            errors.push(`${where}: ${kind}.${tier} is not a tier list (S, A, B, C)`)
            continue
          }
          for (const id of ids) {
            if (!pool.has(id)) errors.push(`${where}: unknown ${kind.slice(0, -1)} "${id}" in ${tier}`)
            if (seen.has(id)) errors.push(`${where}: "${id}" is in more than one tier`)
            seen.add(id)
          }
        }
      }
    }
    if (out.bestInSlot) {
      const where = rel(files.bestInSlot)
      for (const [cid, v] of Object.entries(out.bestInSlot.champions ?? {})) {
        if (!set.champions.has(cid)) errors.push(`${where}: unknown champion "${cid}"`)
        const builds = v?.builds ?? []
        if (!Array.isArray(builds) || builds.length > MAX_BIS_BUILDS) errors.push(`${where}: ${cid} must have at most ${MAX_BIS_BUILDS} builds`)
        for (const b of Array.isArray(builds) ? builds : []) {
          if (!Array.isArray(b) || b.length !== 3) errors.push(`${where}: ${cid} has a build that isn't 3 items`)
          else for (const iid of b) set.items.has(iid) || errors.push(`${where}: ${cid}: unknown item "${iid}"`)
        }
      }
    }
    if (out.itemChampions) {
      const where = rel(files.itemChampions)
      for (const [iid, v] of Object.entries(out.itemChampions.items ?? {})) {
        if (!set.items.has(iid)) errors.push(`${where}: unknown item "${iid}"`)
        for (const cid of v?.champions ?? []) set.champions.has(cid) || errors.push(`${where}: ${iid}: unknown champion "${cid}"`)
      }
    }
    metaSets[setId] = out
  }

  return { bundle: { metaFormat: META_FORMAT, comps, sets: metaSets }, errors, warnings, junk }
}

/** Prints the problems; returns false when there are errors. */
export function report({ errors, warnings, junk }, { junkIsError }) {
  for (const w of warnings) console.log(`  note: ${w}`)
  for (const j of junk) console.log(`  ${junkIsError ? 'ERROR' : 'left out'}: ${j.file}: ${j.reason}`)
  for (const e of errors) console.log(`  ERROR: ${e}`)
  return errors.length === 0 && !(junkIsError && junk.length)
}
