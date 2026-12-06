import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { ipcMain } from 'electron'
import { metaSetFile } from '../meta'
import { devMode } from '../mode'
import { dataDir } from '../paths'
import { IpcChannels } from '../../renderer/src/types/api'
import { BIS_BUILD_SIZE, MAX_BIS_BUILDS } from '../../renderer/src/types/game'
import { normalizeTierLists, RANK_TIERS, type TierLists } from '../../renderer/src/types/tier-list'
import { getTierLists, SET_ID } from './tier-lists'

// Dev mode only: saving meta data (item / augment tier lists, Best in slot, item champions) into
// the repo's data/ files. Users get it only when the dev runs `npm run publish-meta`.
// Registered only in dev mode (ipc/index.ts), and only imported in a dev build: the installed
// app has none of this code. Meta comps are saved through comps.ts (also dev mode only).

function assertDev(): void {
  if (!devMode) throw new Error('Meta data can only be edited in dev mode')
}

async function readJson(path: string): Promise<Record<string, unknown>> {
  try {
    const raw = JSON.parse(await readFile(path, 'utf-8')) as unknown
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

async function writeJson(path: string, data: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf-8')
  await rename(tmp, path)
}

/** Names by id from one of the set's generated files (for checking ids and readable files). */
async function namesIn(setId: string, file: 'champions.json' | 'items.json'): Promise<Map<string, string>> {
  const list = JSON.parse(await readFile(join(dataDir, 'sets', setId, file), 'utf-8')) as { id: string; name: string }[]
  return new Map(list.map((x) => [x.id, x.name]))
}

/** Saves the rankings; each tab's own time (items / augments) moves only when its rankings changed. */
async function saveTierLists(lists: TierLists): Promise<TierLists> {
  assertDev()
  if (!SET_ID.test(lists.setId)) throw new Error(`Invalid set id: ${lists.setId}`)
  const before = await getTierLists(lists.setId)
  const next = normalizeTierLists(lists, lists.setId)
  const now = new Date().toISOString()
  const same = (a: TierLists['items'], b: TierLists['items']): boolean => RANK_TIERS.every((t) => a[t].join() === b[t].join())
  const clean: TierLists = {
    ...next,
    updatedAt: now,
    itemsUpdatedAt: same(before.items, next.items) ? before.itemsUpdatedAt : now,
    augmentsUpdatedAt: same(before.augments, next.augments) ? before.augmentsUpdatedAt : now
  }
  await writeJson(metaSetFile(clean.setId, 'tierLists'), clean)
  return clean
}

const BIS_ABOUT =
  'Best in slot for this set: meta data, edited in the app in dev mode (Team compositions > Best in slot) and published with npm run publish-meta. One entry per champion id: builds = full 3-item builds, best first (at most 8; the grid shows the first). name is only there to make the file readable.'

async function saveBestInSlot(setId: string, championId: string, builds: unknown): Promise<void> {
  assertDev()
  if (!SET_ID.test(setId)) throw new Error(`Invalid set id: ${setId}`)
  const champions = await namesIn(setId, 'champions.json')
  const items = await namesIn(setId, 'items.json')
  if (!champions.has(championId)) throw new Error(`Unknown champion: ${championId}`)
  if (!Array.isArray(builds) || builds.length > MAX_BIS_BUILDS) throw new Error(`At most ${MAX_BIS_BUILDS} builds`)
  for (const b of builds) {
    if (!Array.isArray(b) || b.length !== BIS_BUILD_SIZE || !b.every((id) => typeof id === 'string' && items.has(id))) {
      throw new Error(`A build is ${BIS_BUILD_SIZE} known item ids`)
    }
  }
  const path = metaSetFile(setId, 'bestInSlot')
  const file = await readJson(path)
  const all = { ...((file.champions as Record<string, unknown> | undefined) ?? {}) }
  if (builds.length) all[championId] = { name: champions.get(championId), builds }
  else delete all[championId]
  await writeJson(path, { _about: BIS_ABOUT, champions: all })
}

const ITEM_CHAMPIONS_ABOUT =
  'Which champions each item is good on: meta data, edited in the app in dev mode (Team compositions > Items, click an item) and published with npm run publish-meta. Separate from best-in-slot.json and item-tags.json. One entry per item id: champions = champion ids, best first. name is only there to make the file readable.'

async function saveItemChampions(setId: string, itemId: string, championIds: unknown): Promise<void> {
  assertDev()
  if (!SET_ID.test(setId)) throw new Error(`Invalid set id: ${setId}`)
  const champions = await namesIn(setId, 'champions.json')
  const items = await namesIn(setId, 'items.json')
  if (!items.has(itemId)) throw new Error(`Unknown item: ${itemId}`)
  if (!Array.isArray(championIds) || !championIds.every((id) => typeof id === 'string' && champions.has(id))) throw new Error('Unknown champion')
  const path = metaSetFile(setId, 'itemChampions')
  const file = await readJson(path)
  const all = { ...((file.items as Record<string, unknown> | undefined) ?? {}) }
  const list = [...new Set(championIds as string[])]
  if (list.length) all[itemId] = { name: items.get(itemId), champions: list }
  else delete all[itemId]
  await writeJson(path, { _about: ITEM_CHAMPIONS_ABOUT, items: all })
}

export function registerDevIpc(): void {
  ipcMain.handle(IpcChannels.devSaveTierLists, (_event, lists: TierLists) => saveTierLists(lists))
  ipcMain.handle(IpcChannels.devSaveBestInSlot, (_event, setId: string, championId: string, builds: unknown) => saveBestInSlot(setId, championId, builds))
  ipcMain.handle(IpcChannels.devSaveItemChampions, (_event, setId: string, itemId: string, championIds: unknown) =>
    saveItemChampions(setId, itemId, championIds)
  )
}
