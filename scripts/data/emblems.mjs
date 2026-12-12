// Emblem check: does every trait that has an emblem in the game have an emblem item in the
// set's items.json?
//
//   node scripts/data/emblems.mjs [--set set-19]           report only (exit 1 if one is missing)
//   node scripts/data/emblems.mjs [--set set-19] --write   also add the missing emblems
//
// Why this exists: the harvest takes the set's item list from Data Dragon, and Data Dragon can
// leave an emblem out (Set 19: no Hyperpop Emblem, and Prodigy's only under the placeholder id
// TFT_Emblem_CHANGEME). Nothing compared emblems with traits, so the gap went unnoticed. The
// game files list every emblem icon in one folder (set_<n>/content/traits/_traiticons/iconitem/
// in CommunityDragon's Unreal export, the same export the harvest already uses for splash art),
// so they are the second source: each icon there is matched to a trait by name, and a trait
// whose emblem icon exists but has no emblem item is reported (and added with --write: item
// entry in items.json + its icon in assets/<set>/items/). A trait with no icon there has no
// emblem in the game, which is normal (unique traits, and a few others).
//
// Run it after every harvest (the harvest is removed for now: see CLAUDE.md). It only adds
// what is missing and never changes or removes an existing item.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values: args } = parseArgs({
  options: { set: { type: 'string', default: 'set-19' }, write: { type: 'boolean', default: false } }
})

const root = resolve(import.meta.dirname, '../..')
const dataDir = join(root, 'data/sets', args.set)
const assetsDir = join(root, 'assets', args.set)
const readJson = (f) => JSON.parse(readFileSync(join(dataDir, f), 'utf-8'))
/** Writes JSON with 2-space indents, keeping the file's own line endings (CRLF or LF). */
const writeJson = (f, value) => {
  const crlf = readFileSync(join(dataDir, f), 'utf-8').includes('\r\n')
  const text = JSON.stringify(value, null, 2) + '\n'
  writeFileSync(join(dataDir, f), crlf ? text.replace(/\n/g, '\r\n') : text)
}

const manifest = readJson('manifest.json')
const traits = readJson('traits.json')
const items = readJson('items.json')

const exportVersion = manifest.sources.find((s) => s.name === 'CommunityDragon (Unreal export)')?.version
if (!exportVersion) throw new Error('manifest.json has no "CommunityDragon (Unreal export)" source with a version.')
const iconDir = `https://explore.communitydragon.org/tft/${exportVersion}/tft/plugins/gamefeatures/set_${manifest.setNumber}/content/traits/_traiticons/iconitem/`

/** Letters and digits only, lower case: "K/DA" -> "kda", "DA_GlitterBomb19" -> "daglitterbomb19". */
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const setNo = String(manifest.setNumber)
/** A trait's two keys: its name ("hyperpop") and its id without DA_ and the set ("glitterbomb"). */
const traitKeys = (t) => [norm(t.name), norm(t.id.replace(/^DA_/, '')).replace(new RegExp(`${setNo}$`), '')]

const res = await fetch(iconDir)
if (!res.ok) throw new Error(`Could not list ${iconDir}: HTTP ${res.status}`)
const icons = [...new Set([...(await res.text()).matchAll(/href="(t_[a-z0-9_]+_emblem\.png)"/g)].map((m) => m[1]))]
if (icons.length === 0) throw new Error(`No emblem icons found at ${iconDir}`)

const byKey = new Map()
for (const t of traits) for (const k of traitKeys(t)) byKey.set(k, t)

const emblemByTrait = new Map(items.filter((i) => i.kind === 'emblem' && i.trait).map((i) => [i.trait, i]))
const unmatchedIcons = []
const missing = []
const iconTraits = new Set()
for (const file of icons) {
  // t_hyperpop19_emblem.png -> "hyperpop"; t_bodyguard_emblem.png -> "bodyguard"
  const key = file.replace(/^t_/, '').replace(/_emblem\.png$/, '').replace(new RegExp(`${setNo}$`), '').replace(/_/g, '')
  const trait = byKey.get(key)
  if (!trait) {
    unmatchedIcons.push(file)
    continue
  }
  iconTraits.add(trait.id)
  if (!emblemByTrait.has(trait.id)) missing.push({ trait, file, key })
}

// Unique traits (one champion) and traits with no breakpoints (Seraphine's forms) never have one.
const isUnique = (t) => t.breakpoints.every((b) => b.style === 'unique')
const noEmblem = traits.filter((t) => !iconTraits.has(t.id) && !emblemByTrait.has(t.id) && !isUnique(t))
const orphanItems = items.filter((i) => i.kind === 'emblem' && !i.trait)

console.log(`${icons.length} emblem icons in the game files (${exportVersion}), ${emblemByTrait.size} emblem items in items.json.`)
for (const m of missing) console.log(`MISSING  ${m.trait.name} Emblem (trait ${m.trait.id}, icon ${m.file})`)
for (const f of unmatchedIcons) console.log(`UNKNOWN  ${f} matches no trait name or id`)
for (const i of orphanItems) console.log(`NO TRAIT emblem item ${i.id} (${i.name}) isn't linked to a trait`)
if (noEmblem.length)
  console.log(`No emblem in the game (not unique traits): ${noEmblem.map((t) => t.name).join(', ')}`)

if (missing.length && args.write) {
  const kindOrder = ['component', 'completed', 'emblem', 'radiant', 'artifact', 'support']
  for (const m of missing) {
    // Id in the style of the set's other emblems, from the icon's name (t_hyperpop19_emblem ->
    // DA_Hyperpop19_Emblem). If Data Dragon adds it later under another id, a re-harvest
    // brings both: run this check and drop the one the meta data doesn't use.
    const stem = m.file.replace(/^t_/, '').replace(/_emblem\.png$/, '')
    const id = `DA_${stem.charAt(0).toUpperCase()}${stem.slice(1)}_Emblem`
    const iconPath = `${args.set}/items/${id}.png`
    const png = await fetch(iconDir + m.file)
    if (!png.ok) throw new Error(`Could not download ${m.file}: HTTP ${png.status}`)
    writeFileSync(join(root, 'assets', iconPath), Buffer.from(await png.arrayBuffer()))
    items.push({ id, name: `${m.trait.name} Emblem`, kind: 'emblem', description: '', components: [], iconPath, trait: m.trait.id })
    console.log(`ADDED    ${id} (${m.trait.name} Emblem) + ${iconPath}`)
  }
  items.sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || a.name.localeCompare(b.name))
  writeFileSync(join(dataDir, 'items.json'), JSON.stringify(items, null, 2) + '\n')

  const used = `emblems the item list was missing, from the game's emblem icons (${missing.map((m) => m.trait.name).join(', ')}): scripts/data/emblems.mjs`
  const src = { name: 'CommunityDragon (Unreal export, emblems)', url: iconDir, used, version: exportVersion }
  manifest.sources = manifest.sources.filter((s) => s.name !== src.name).concat(src)
  writeFileSync(join(dataDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
} else if (missing.length) {
  console.log('Run with --write to add them.')
}

if (!existsSync(assetsDir)) throw new Error(`No ${assetsDir}`)
process.exitCode = missing.length && !args.write ? 1 : 0
