// Riot's Data Dragon: static JSON + images on Riot's CDN (ddragon.leagueoflegends.com).
// No API key, no account, nothing touches the game. It only carries the CURRENT live set.
//
// What it has (checked on 16.23.1 / Set 19):
// - tft-champion.json: id, name, cost, image. `image.icon` = square icon (128x128),
//   `image.full` = "<id>_Splash.png", which despite the name is the shop tile art (256x152).
// - tft-trait.json: id, name, image. Some ids are internal codenames (DemonVision19 = Rock).
// - tft-item.json: id, name, image. No recipes, no kinds.
// - tft-augments.json: id, name, description, image. No tiers.
// Missing pieces (champion traits, breakpoints, recipes, tiers) come from CommunityDragon when it
// has them, and from data/sets/<set-id>/overrides.json.
import type { Augment, Champion, ChampionCost, Item, ItemKind, Trait } from '../../src/renderer/src/types/game.ts'
import type { DraftSet, WithSrc } from './model.ts'
import { cachedText, fetchJson, log } from './util.ts'

const BASE = 'https://ddragon.leagueoflegends.com'

interface DDFile<T> {
  type: string
  version: string
  data: Record<string, T>
}
interface DDImage {
  /** For champions this is the shop TILE art ("<id>_Splash.png"); for everything else, the icon. */
  full: string
  /** Champions only: the square icon. */
  icon?: string
  group: string
}
interface DDChampion {
  id: string
  name: string
  cost: number
  image: DDImage
}
interface DDNamed {
  id: string
  name: string
  description?: string
  image: DDImage
}

export interface DDragon {
  version: string
  patch: string
  setNumber: number
  champions: DDChampion[]
  traits: DDNamed[]
  items: DDNamed[]
  augments: DDNamed[]
}

async function file<T>(version: string, name: string, force: boolean): Promise<T[]> {
  const url = `${BASE}/cdn/${version}/data/en_US/${name}.json`
  const parsed = JSON.parse(await cachedText(`ddragon-${version}-${name}.json`, url, force)) as DDFile<T>
  return Object.values(parsed.data)
}

/** The set number Data Dragon's ids point at: the most common 2-digit number in champion ids. */
function detectSetNumber(champions: DDChampion[]): number {
  const counts = new Map<number, number>()
  for (const c of champions) {
    const m = c.id.match(/(\d{2})/)
    if (m) counts.set(Number(m[1]), (counts.get(Number(m[1])) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
}

export async function loadDDragon(force: boolean): Promise<DDragon> {
  const versions = await fetchJson<string[]>(`${BASE}/api/versions.json`)
  const version = versions[0]
  const champions = await file<DDChampion>(version, 'tft-champion', force)
  return {
    version,
    patch: version.split('.').slice(0, 2).join('.'),
    setNumber: detectSetNumber(champions),
    champions,
    traits: await file<DDNamed>(version, 'tft-trait', force),
    items: await file<DDNamed>(version, 'tft-item', force),
    augments: await file<DDNamed>(version, 'tft-augments', force)
  }
}

const img = (dd: DDragon, group: string, full: string): string =>
  `${BASE}/cdn/${dd.version}/img/${group}/${encodeURIComponent(full)}`

// Items that are set mechanics, consumables or quest tokens rather than equippable items.
const NOT_AN_ITEM =
  /Consumable|PrismaticQuestItem|_UniqueItem$|LuckyItemChest|MasterworkUpgrade|Reforger|Salvager|^DA_IonicSpark19_|^DA_Heavenscale19_/

const isEmblem = (i: DDNamed): boolean => /_Emblem/.test(i.id) || / Emblem$/.test(i.name)

/** Kind guessed from the id. 'completed' is the fallback and may be corrected later. */
function itemKind(i: DDNamed): ItemKind | null {
  // Emblems are always real items, even when their id looks like a trait mechanic
  // (DA_IonicSpark19_Emblem shares its prefix with Ionic Spark's snack consumables).
  if (isEmblem(i)) return 'emblem'
  if (NOT_AN_ITEM.test(i.id)) return null
  if (/_Component_/.test(i.id)) return 'component'
  if (/_?Radiant$/.test(i.id)) return 'radiant'
  if (/Artifact_/.test(i.id)) return 'artifact'
  return 'completed'
}

export function convertDDragon(dd: DDragon): DraftSet {
  const notes: string[] = []

  const champions: WithSrc<Champion>[] = dd.champions.map((c) => {
    if (![1, 2, 3, 4, 5, 7].includes(c.cost)) notes.push(`Champion ${c.id} has unexpected cost ${c.cost}.`)
    return {
      id: c.id,
      name: c.name,
      cost: c.cost as ChampionCost,
      traits: [],
      role: null,
      stats: null,
      ability: null,
      iconPath: null,
      tilePath: null,
      splashPath: null,
      src: {
        icon: img(dd, c.image.group, c.image.icon ?? c.image.full),
        tile: img(dd, c.image.group, c.image.full)
      }
    }
  })

  const traits: WithSrc<Trait>[] = dd.traits.map((t) => ({
    id: t.id,
    name: t.name,
    description: '',
    breakpoints: [],
    iconPath: null,
    src: { icon: img(dd, t.image.group, t.image.full) }
  }))

  const items: WithSrc<Item>[] = []
  for (const i of dd.items) {
    const kind = itemKind(i)
    if (!kind) continue
    items.push({
      id: i.id,
      name: i.name,
      kind,
      description: i.description ?? '',
      components: [],
      iconPath: null,
      src: { icon: img(dd, i.image.group, i.image.full) }
    })
  }
  const skipped = dd.items.length - items.length
  if (skipped) notes.push(`Data Dragon: skipped ${skipped} non-equippable items (consumables, quest tokens, trait mechanics).`)

  const augments: WithSrc<Augment>[] = dd.augments.map((a) => ({
    id: a.id,
    name: a.name,
    tier: null,
    description: a.description ?? '',
    iconPath: null,
    src: { icon: img(dd, a.image.group, a.image.full) }
  }))

  log(`  Data Dragon ${dd.version} (set ${dd.setNumber}): ${champions.length} champions, ${traits.length} traits, ${items.length} items, ${augments.length} augments`)
  return {
    setNumber: dd.setNumber,
    setName: `Set ${dd.setNumber}`,
    patch: dd.patch,
    sources: [
      {
        name: 'Data Dragon',
        url: `${BASE}/cdn/${dd.version}/data/en_US/`,
        version: dd.version,
        used: 'champion names, costs, icons and tile art; trait, item and augment lists and icons; augment text'
      }
    ],
    champions,
    traits,
    items,
    augments,
    notes
  }
}
