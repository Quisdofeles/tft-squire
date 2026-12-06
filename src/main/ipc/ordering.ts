import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, ipcMain } from 'electron'
import { log } from '../log'
import { IpcChannels } from '../../renderer/src/types/api'
import { COMP_TIERS } from '../../renderer/src/types/comp'
import { emptyUserOrdering, type OrderPart, type UserOrdering } from '../../renderer/src/types/tier-list'
import { SET_ID } from './tier-lists'

// The user's own order inside tiers (Teams, Items, Augments tabs): USER data, in
// %APPDATA%\TFT Squire\ordering.json, never in the repo. Per set and per list: tier -> ids in
// the user's order. It only orders, never moves anything to another tier (that's meta data).
// The renderer merges it with the meta order (lib/ordering.ts): new or moved entries take their
// default place, removed ones are skipped.
//
// A new app version (a new release) clears it: the file remembers the version it was saved with
// and is dropped when that differs.

interface OrderingFile {
  appVersion: string
  sets: Record<string, UserOrdering>
}

const PARTS: readonly OrderPart[] = ['comps', 'items', 'augments']
const file = (): string => join(app.getPath('userData'), 'ordering.json')

async function readOrdering(): Promise<OrderingFile> {
  const fresh: OrderingFile = { appVersion: app.getVersion(), sets: {} }
  try {
    const raw = JSON.parse(await readFile(file(), 'utf-8')) as Partial<OrderingFile>
    if (raw.appVersion !== app.getVersion()) {
      log.info(`New app version (${String(raw.appVersion)} -> ${app.getVersion()}): clearing the user's tier ordering.`)
      await unlink(file()).catch(() => {})
      return fresh
    }
    return { appVersion: raw.appVersion, sets: raw.sets && typeof raw.sets === 'object' ? raw.sets : {} }
  } catch {
    return fresh
  }
}

async function writeOrdering(data: OrderingFile): Promise<void> {
  await mkdir(app.getPath('userData'), { recursive: true })
  const tmp = `${file()}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf-8')
  await rename(tmp, file())
}

/** Only known tiers, each a list of id strings. */
function cleanTiers(raw: unknown): UserOrdering[OrderPart] {
  const out: UserOrdering[OrderPart] = {}
  if (!raw || typeof raw !== 'object') return out
  for (const tier of COMP_TIERS) {
    const list = (raw as Record<string, unknown>)[tier]
    if (Array.isArray(list)) out[tier] = [...new Set(list.filter((x): x is string => typeof x === 'string'))]
  }
  return out
}

async function getOrdering(setId: string): Promise<UserOrdering> {
  if (!SET_ID.test(setId)) throw new Error(`Invalid set id: ${setId}`)
  const saved = (await readOrdering()).sets[setId]
  const out = emptyUserOrdering()
  for (const part of PARTS) out[part] = cleanTiers(saved?.[part])
  return out
}

async function saveOrdering(setId: string, part: OrderPart, tiers: unknown): Promise<void> {
  if (!SET_ID.test(setId) || !PARTS.includes(part)) throw new Error('Invalid ordering')
  const data = await readOrdering()
  const set = data.sets[setId] ?? emptyUserOrdering()
  set[part] = { ...cleanTiers(set[part]), ...cleanTiers(tiers) }
  data.sets[setId] = set
  await writeOrdering(data)
}

async function resetOrdering(setId: string, part: OrderPart): Promise<void> {
  if (!SET_ID.test(setId) || !PARTS.includes(part)) throw new Error('Invalid ordering')
  const data = await readOrdering()
  if (!data.sets[setId]) return
  data.sets[setId][part] = {}
  await writeOrdering(data)
}

export function registerOrderingIpc(): void {
  ipcMain.handle(IpcChannels.orderingGet, (_event, setId: string) => getOrdering(setId))
  ipcMain.handle(IpcChannels.orderingSave, (_event, setId: string, part: OrderPart, tiers: unknown) => saveOrdering(setId, part, tiers))
  ipcMain.handle(IpcChannels.orderingReset, (_event, setId: string, part: OrderPart) => resetOrdering(setId, part))
}
