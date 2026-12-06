import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, ipcMain } from 'electron'
import { dataDir } from '../paths'
import { log } from '../log'
import { IpcChannels } from '../../renderer/src/types/api'
import { emptyTierLists, normalizeTierLists, type TierLists } from '../../renderer/src/types/tier-list'

// Item and augment tier lists, one JSON file per set. Same two places as comps (see comps.ts):
// - shipped: data/tier-lists/<set-id>.json, ships with each release. Dev saves here.
// - user: <userData>/tier-lists/<set-id>.json. The installed app saves here, and a user file
//   wins over the shipped one when both exist.

const shippedDir = join(dataDir, 'tier-lists')
const userDir = (): string => join(app.getPath('userData'), 'tier-lists')
const saveDir = (): string => (app.isPackaged ? userDir() : shippedDir)

// Set ids become file names: only a safe pattern (e.g. "set-19").
const SET_ID = /^[a-z0-9][a-z0-9-]{0,40}$/

async function readList(dir: string, setId: string): Promise<TierLists | null> {
  try {
    const raw: unknown = JSON.parse(await readFile(join(dir, `${setId}.json`), 'utf-8'))
    return normalizeTierLists(raw, setId)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log.warn(`Unreadable tier list ${setId}:`, err)
    return null
  }
}

async function getTierLists(setId: string): Promise<TierLists> {
  if (!SET_ID.test(setId)) throw new Error(`Invalid set id: ${setId}`)
  const user = app.isPackaged ? await readList(userDir(), setId) : null
  return user ?? (await readList(shippedDir, setId)) ?? emptyTierLists(setId)
}

/** Saves the rankings; each tab's own time (items / augments) moves only when its rankings changed. */
async function saveTierLists(lists: TierLists): Promise<TierLists> {
  if (!SET_ID.test(lists.setId)) throw new Error(`Invalid set id: ${lists.setId}`)
  const before = await getTierLists(lists.setId)
  const next = normalizeTierLists(lists, lists.setId)
  const now = new Date().toISOString()
  const same = (a: object, b: object): boolean => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort())
  const clean: TierLists = {
    ...next,
    updatedAt: now,
    itemsUpdatedAt: same(before.items, next.items) ? before.itemsUpdatedAt : now,
    augmentsUpdatedAt: same(before.augments, next.augments) ? before.augmentsUpdatedAt : now
  }
  await mkdir(saveDir(), { recursive: true })
  await writeFile(join(saveDir(), `${clean.setId}.json`), JSON.stringify(clean, null, 2) + '\n', 'utf-8')
  return clean
}

export function registerTierListsIpc(): void {
  ipcMain.handle(IpcChannels.tierListsGet, (_event, setId: string) => getTierLists(setId))
  ipcMain.handle(IpcChannels.tierListsSave, (_event, lists: TierLists) => saveTierLists(lists))
}
