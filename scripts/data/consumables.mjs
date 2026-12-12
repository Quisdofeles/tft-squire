// Consumables check: does the set's items.json have every consumable in the game, with its icon?
//
//   node scripts/data/consumables.mjs [--set set-19]           report only (exit 1 if one is missing)
//   node scripts/data/consumables.mjs [--set set-19] --write   also add the missing ones
//
// Consumables (Champion Duplicators, Item Removers, Reforger, Salvager, Lucky Item Chests,
// Masterwork Upgrade, Ionic Spark's snacks...) sit on the item bench but can't be equipped. The
// harvest skipped them, so the app had none and the live reader only knew a few, named from file
// names. Sources, both public, never the local TFT install:
// - Data Dragon's tft-item.json (the version in manifest.json): the set's item ids (the same
//   DA_... scheme as every other item), the in-game names and an icon for each. A Data Dragon
//   item is a consumable when its id matches CONSUMABLE below (what the harvest left out as "not
//   an item", minus emblems).
// - CommunityDragon's Unreal export (the version in manifest.json): the game's own textures,
//   used as the icon where one exists (ICONS below; bigger than Data Dragon's). Its consumable
//   folders (WATCH) are listed too: a texture there that ICONS and EXTRAS don't account for is
//   reported, since it may be a consumable Data Dragon doesn't list.
// - EXTRAS: consumables only CommunityDragon has (no Data Dragon entry, so no linked in-game
//   name): added with a provisional name from the file name and "unconfirmed": true.
//
// Run it after every harvest (the harvest is removed for now: see CLAUDE.md), next to
// emblems.mjs. It only adds what is missing and never changes or removes an existing item; an
// items.json consumable neither source has any more is reported as STALE.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values: args } = parseArgs({
  options: { set: { type: 'string', default: 'set-19' }, write: { type: 'boolean', default: false } }
})

const root = resolve(import.meta.dirname, '../..')
const dataDir = join(root, 'data/sets', args.set)
const readJson = (f) => JSON.parse(readFileSync(join(dataDir, f), 'utf-8'))
/** Writes JSON with 2-space indents, keeping the file's own line endings (CRLF or LF). */
const writeJson = (f, value) => {
  const crlf = readFileSync(join(dataDir, f), 'utf-8').includes('\r\n')
  const text = JSON.stringify(value, null, 2) + '\n'
  writeFileSync(join(dataDir, f), crlf ? text.replace(/\n/g, '\r\n') : text)
}

const manifest = readJson('manifest.json')
const items = readJson('items.json')
const ddVersion = manifest.sources.find((s) => s.name === 'Data Dragon')?.version
const cdVersion = manifest.sources.find((s) => s.name === 'CommunityDragon (Unreal export)')?.version
if (!ddVersion || !cdVersion) throw new Error('manifest.json needs "Data Dragon" and "CommunityDragon (Unreal export)" sources with versions.')

const DD = `https://ddragon.leagueoflegends.com/cdn/${ddVersion}`
const CD = `https://explore.communitydragon.org/tft/${cdVersion}/tft/plugins/gamefeatures`
const setNo = manifest.setNumber

/** Data Dragon ids that are consumables (emblems never are, even DA_IonicSpark19_Emblem). Champions' unique
 * items (Bard's Horn of the Traveler, from his passive) count too: they sit on the bench and only
 * their champion can hold them, so they stay out of the Team builder's item pickers. */
const CONSUMABLE = /Consumable|Reforger|Salvager|LuckyItemChest|MasterworkUpgrade|_UniqueItem$/
const isEmblem = (id, name) => /_Emblem/.test(id) || / Emblem$/.test(name)

/** Data Dragon id -> the game's texture in CommunityDragon's export (path under CD). */
const ICONS = {
  DA_Consumable_ChampionDuplicator: 'item_shared/content/item/consumable_championduplicator/t_consumable_championduplicator.png',
  DA_Consumable_LesserChampionDuplicator:
    'item_shared/content/item/consumable_championduplicator/lesserchampionduplicator/t_consumable_lesserchampionduplicator.png',
  TFT_Consumable_ChampionDuplicator_I: 'item_shared/content/item/consumable_championduplicator/tinychampionduplicator/t_consumable_tinychampionduplicator.png',
  DA_Consumable_ItemRemover: 'item_shared/content/item/consumable_itemremover/t_consumable_itemremover.png',
  DA_Consumable_GoldenItemRemover: 'item_shared/content/item/consumable_itemremover/goldenitemremover/t_consumable_goldenitemremover.png',
  DA_Reforger: 'item_shared/content/item/reforger/t_reforger.png',
  DA_ScissorSalvager: 'item_shared/content/item/salvageritem/t_scissorsalvager.png',
  DA_LuckyItemChest: 'item_shared/content/item/luckyitemchest/t_luckyitemchest.png',
  DA_MasterworkUpgrade: 'item_shared/content/item/masterworkupgrade/t_masterworkupgrade.png',
  DA_IonicSpark19_LargeAPConsumable: `set_${setNo}/content/traits/ionicspark/trait/consumables/apitems/t_ionicspark19_apitem_large.png`,
  DA_IonicSpark19_LargeASConsumable: `set_${setNo}/content/traits/ionicspark/trait/consumables/asitems/t_ionicspark19_asitem_large.png`,
  DA_IonicSpark19_LargeCritConsumable: `set_${setNo}/content/traits/ionicspark/trait/consumables/crititems/t_ionicspark19_critem_large.png`,
  DA_Bard19_UniqueItem: `set_${setNo}/content/champions/bard/bard19_uniqueitem/t_bard19_uniqueitemicon.png`,
  DA_IonicSpark19_LargeHPConsumable: `set_${setNo}/content/traits/ionicspark/trait/consumables/hpitems/t_ionicspark19_hpitemicon_large.png`
}

/** Consumables only CommunityDragon has: provisional names from the file names, unconfirmed. */
const EXTRAS = [
  { id: 'CD_IonicSpark19_LesserEncore', name: 'Lesser Encore', path: `set_${setNo}/content/traits/ionicspark/trait/consumables/encores/t_ionicspark19_lesserencore.png` },
  { id: 'CD_IonicSpark19_GreaterEncore', name: 'Greater Encore', path: `set_${setNo}/content/traits/ionicspark/trait/consumables/encores/t_ionicspark19_greaterencore.png` },
  { id: 'CD_IonicSpark19_SonaConsumable', name: 'Sona Consumable', path: `set_${setNo}/content/traits/ionicspark/trait/consumables/sonaitems/t_ionicspark19_sonaconsumable.png` }
]

/** CommunityDragon folders holding consumable textures (listed recursively). */
const WATCH = [
  'item_shared/content/item/consumable_championduplicator/',
  'item_shared/content/item/consumable_itemremover/',
  'item_shared/content/item/reforger/',
  'item_shared/content/item/salvageritem/',
  'item_shared/content/item/luckyitemchest/',
  'item_shared/content/item/masterworkupgrade/',
  `set_${setNo}/content/traits/ionicspark/trait/consumables/`,
  `set_${setNo}/content/champions/bard/bard19_uniqueitem/`
]

async function getJson(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Could not read ${url}: HTTP ${res.status}`)
  return res.json()
}

/** Every .png under a CommunityDragon folder (the export's directory listing), as paths under CD. */
async function listPngs(dir) {
  const res = await fetch(`${CD}/${dir}`)
  if (!res.ok) throw new Error(`Could not list ${CD}/${dir}: HTTP ${res.status}`)
  const html = await res.text()
  const out = []
  for (const [, href] of html.matchAll(/href="([a-z0-9_]+(?:\.png|\/))"/g)) {
    if (href.endsWith('/')) {
      if (href !== 'audio/') out.push(...(await listPngs(dir + href)))
    } else out.push(dir + href)
  }
  return out
}

const dd = (await getJson(`${DD}/data/en_US/tft-item.json`)).data
const ddConsumables = Object.values(dd)
  .filter((i) => CONSUMABLE.test(i.id) && !isEmblem(i.id, i.name))
  .sort((a, b) => a.name.localeCompare(b.name))
const textures = new Set((await Promise.all(WATCH.map(listPngs))).flat())

const have = new Map(items.map((i) => [i.id, i]))
const wanted = [
  ...ddConsumables.map((i) => ({ id: i.id, name: i.name, path: ICONS[i.id] ?? null, ddImage: i.image.full, unconfirmed: false })),
  ...EXTRAS.map((e) => ({ ...e, ddImage: null, unconfirmed: true }))
]
const missing = wanted.filter((w) => !have.has(w.id))
/** Textures in WATCH that are another look of a listed icon, not an item of their own. */
const ALTERNATES = new Set([`set_${setNo}/content/champions/bard/bard19_uniqueitem/t_bard19_uniqueitemicon_disabled.png`])
const known = new Set([...Object.values(ICONS), ...EXTRAS.map((e) => e.path)])
const unknownTextures = [...textures].filter((t) => !known.has(t) && !ALTERNATES.has(t))
const missingTextures = [...known].filter((t) => !textures.has(t))
const stale = items.filter((i) => i.kind === 'consumable' && !wanted.some((w) => w.id === i.id))

console.log(`${ddConsumables.length} consumables in Data Dragon ${ddVersion}, ${EXTRAS.length} only in CommunityDragon ${cdVersion}; ${items.filter((i) => i.kind === 'consumable').length} in items.json.`)
for (const w of wanted) {
  const icon = w.path ? 'CommunityDragon icon' : 'Data Dragon icon'
  console.log(`${have.has(w.id) ? 'OK      ' : 'MISSING '} ${w.name} (${w.id}, ${icon}${w.unconfirmed ? ', name unconfirmed' : ''})`)
}
for (const t of unknownTextures) console.log(`UNKNOWN  ${t}: a consumable texture no entry accounts for (add it to ICONS or EXTRAS)`)
for (const t of missingTextures) console.log(`GONE     ${t}: listed in ICONS / EXTRAS but not in the export any more`)
for (const i of stale) console.log(`STALE    ${i.name} (${i.id}) is in items.json but neither source lists it`)

if (missing.length && args.write) {
  for (const w of missing) {
    const iconPath = `${args.set}/items/${w.id}.png`
    const url = w.path ? `${CD}/${w.path}` : `${DD}/img/tft-item/${encodeURIComponent(w.ddImage)}`
    const png = await fetch(url)
    if (!png.ok) throw new Error(`Could not download ${url}: HTTP ${png.status}`)
    writeFileSync(join(root, 'assets', iconPath), Buffer.from(await png.arrayBuffer()))
    items.push({ id: w.id, name: w.name, kind: 'consumable', description: '', components: [], iconPath, ...(w.unconfirmed ? { unconfirmed: true } : {}) })
    console.log(`ADDED    ${w.id} (${w.name}) + ${iconPath}`)
  }
  const kindOrder = ['component', 'completed', 'emblem', 'radiant', 'artifact', 'support', 'consumable']
  items.sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || a.name.localeCompare(b.name))
  writeJson('items.json', items)

  const used = `consumables (${items.filter((i) => i.kind === 'consumable').length}): ids and names from Data Dragon ${ddVersion}, icons from CommunityDragon ${cdVersion} where it has them, else Data Dragon; scripts/data/consumables.mjs`
  const src = { name: 'Consumables (Data Dragon + CommunityDragon)', url: `${DD}/data/en_US/tft-item.json`, used, version: ddVersion }
  manifest.sources = manifest.sources.filter((s) => s.name !== src.name).concat(src)
  writeJson('manifest.json', manifest)
} else if (missing.length) {
  console.log('Run with --write to add them.')
}

process.exitCode = (missing.length && !args.write) || unknownTextures.length || missingTextures.length ? 1 : 0
