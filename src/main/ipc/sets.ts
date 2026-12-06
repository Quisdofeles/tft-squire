import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ipcMain } from 'electron'
import { metaSetPart } from '../meta'
import { assetsDir, dataDir } from '../paths'
import { IpcChannels } from '../../renderer/src/types/api'
import { AUGMENT_CATEGORIES, type AugmentCategory, BIS_BUILD_SIZE, type ChampionBis, type ItemChampions, type ItemTag, MAX_BIS_BUILDS, type SetData, type SetManifest } from '../../renderer/src/types/game'

// Game data written by the harvest script (scripts/harvest/) into data/sets/<set-id>/.
const setsDir = join(dataDir, 'sets')

// setId comes from the renderer, so only accept the folder pattern we create ("set-19").
// This stops a value like "../../somewhere" from reading files outside data/sets/.
const SET_ID = /^set-\d+$/

const LOGO_FILE = /\.(png|webp|svg|jpe?g)$/i

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf-8')) as T
}

/**
 * The set's logo: the first image in assets/<set-id>/logo/ (alphabetical), as a path relative to
 * assets/. Hand-placed, not harvested; a set without one shows no logo.
 */
async function findLogo(setId: string): Promise<string | undefined> {
  try {
    const files = (await readdir(join(assetsDir, setId, 'logo'))).filter((f) => LOGO_FILE.test(f)).sort()
    return files[0] ? `${setId}/logo/${files[0]}` : undefined
  } catch {
    return undefined
  }
}

const ITEM_TAGS: readonly ItemTag[] = ['tank', 'damage', 'utility']

/** data/sets/<set-id>/item-tags.json (hand-maintained): item id -> tank / damage / utility. */
async function readItemTags(setId: string): Promise<Record<string, ItemTag>> {
  try {
    const raw = await readJson<{ tags?: Record<string, unknown> }>(join(setsDir, setId, 'item-tags.json'))
    const out: Record<string, ItemTag> = {}
    for (const [id, tag] of Object.entries(raw.tags ?? {})) if (ITEM_TAGS.includes(tag as ItemTag)) out[id] = tag as ItemTag
    return out
  } catch {
    return {}
  }
}

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/**
 * Best in slot (meta data: the published copy, or the dev's draft in dev mode): per
 * champion id, ranked 3-item builds. Missing file or champion = none; bad entries are dropped.
 * (Older files also had "top" and single "items" lists; they're no longer used.)
 */
async function readBestInSlot(setId: string): Promise<Record<string, ChampionBis>> {
  const raw = (await metaSetPart(setId, 'bestInSlot')) as { champions?: Record<string, unknown> } | null
  const out: Record<string, ChampionBis> = {}
  for (const [id, v] of Object.entries(raw?.champions ?? {})) {
    if (typeof v !== 'object' || v === null) continue
    const builds = (Array.isArray((v as { builds?: unknown }).builds) ? (v as { builds: unknown[] }).builds : [])
      .map(ids)
      .filter((b) => b.length === BIS_BUILD_SIZE)
      .slice(0, MAX_BIS_BUILDS)
    out[id] = { builds }
  }
  return out
}

/** Augment categories (meta data, augment-categories.json): augment id -> categories. */
async function readAugmentCategories(setId: string): Promise<Record<string, AugmentCategory[]>> {
  const raw = (await metaSetPart(setId, 'augmentCategories')) as { augments?: Record<string, unknown> } | null
  const out: Record<string, AugmentCategory[]> = {}
  for (const [id, v] of Object.entries(raw?.augments ?? {})) {
    const list = ids(typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as { categories?: unknown }).categories : v)
    const cats = AUGMENT_CATEGORIES.filter((c) => list.includes(c))
    if (cats.length) out[id] = cats
  }
  return out
}

/** Item champions (meta data, item-champions.json): item id -> champion ids, best first. */
async function readItemChampions(setId: string): Promise<ItemChampions> {
  const raw = (await metaSetPart(setId, 'itemChampions')) as { items?: Record<string, unknown> } | null
  const out: ItemChampions = {}
  for (const [id, v] of Object.entries(raw?.items ?? {})) {
    const list = ids(typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as { champions?: unknown }).champions : v)
    if (list.length) out[id] = [...new Set(list)]
  }
  return out
}

async function readManifest(setId: string): Promise<SetManifest> {
  const manifest = await readJson<SetManifest>(join(setsDir, setId, 'manifest.json'))
  const logoPath = await findLogo(setId)
  return logoPath ? { ...manifest, logoPath } : manifest
}

async function listSets(): Promise<SetManifest[]> {
  const entries = await readdir(setsDir, { withFileTypes: true })
  const manifests: SetManifest[] = []
  for (const e of entries) {
    if (!e.isDirectory() || !SET_ID.test(e.name)) continue
    try {
      manifests.push(await readManifest(e.name))
    } catch {
      // A folder without a manifest (e.g. only overrides.json) isn't a harvested set yet.
    }
  }
  return manifests.sort((a, b) => b.setNumber - a.setNumber)
}

async function getSet(setId: string): Promise<SetData> {
  if (!SET_ID.test(setId)) throw new Error(`Invalid set id: ${setId}`)
  const dir = join(setsDir, setId)
  const [manifest, champions, traits, rawItems, augments, tags, bestInSlot, itemChampions, augmentCategories] = await Promise.all([
    readManifest(setId),
    readJson<SetData['champions']>(join(dir, 'champions.json')),
    readJson<SetData['traits']>(join(dir, 'traits.json')),
    readJson<SetData['items']>(join(dir, 'items.json')),
    readJson<SetData['augments']>(join(dir, 'augments.json')),
    readItemTags(setId),
    readBestInSlot(setId),
    readItemChampions(setId),
    readAugmentCategories(setId)
  ])
  const items = rawItems.map((i) => (tags[i.id] ? { ...i, tag: tags[i.id] } : i))
  return { manifest, champions, traits, items, augments, bestInSlot, itemChampions, augmentCategories }
}

export function registerSetsIpc(): void {
  ipcMain.handle(IpcChannels.setsList, () => listSets())
  ipcMain.handle(IpcChannels.setsGet, (_event, setId: string) => getSet(setId))
}
