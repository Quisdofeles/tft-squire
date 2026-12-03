import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ipcMain } from 'electron'
import { dataDir } from '../paths'
import { IpcChannels } from '../../renderer/src/types/api'
import type { SetData, SetManifest } from '../../renderer/src/types/game'

// Game data written by the harvest script (scripts/harvest/) into data/sets/<set-id>/.
const setsDir = join(dataDir, 'sets')

// setId comes from the renderer, so only accept the folder pattern we create ("set-19").
// This stops a value like "../../somewhere" from reading files outside data/sets/.
const SET_ID = /^set-\d+$/

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf-8')) as T
}

async function listSets(): Promise<SetManifest[]> {
  const entries = await readdir(setsDir, { withFileTypes: true })
  const manifests: SetManifest[] = []
  for (const e of entries) {
    if (!e.isDirectory() || !SET_ID.test(e.name)) continue
    try {
      manifests.push(await readJson<SetManifest>(join(setsDir, e.name, 'manifest.json')))
    } catch {
      // A folder without a manifest (e.g. only overrides.json) isn't a harvested set yet.
    }
  }
  return manifests.sort((a, b) => b.setNumber - a.setNumber)
}

async function getSet(setId: string): Promise<SetData> {
  if (!SET_ID.test(setId)) throw new Error(`Invalid set id: ${setId}`)
  const dir = join(setsDir, setId)
  const [manifest, champions, traits, items, augments] = await Promise.all([
    readJson<SetData['manifest']>(join(dir, 'manifest.json')),
    readJson<SetData['champions']>(join(dir, 'champions.json')),
    readJson<SetData['traits']>(join(dir, 'traits.json')),
    readJson<SetData['items']>(join(dir, 'items.json')),
    readJson<SetData['augments']>(join(dir, 'augments.json'))
  ])
  return { manifest, champions, traits, items, augments }
}

export function registerSetsIpc(): void {
  ipcMain.handle(IpcChannels.setsList, () => listSets())
  ipcMain.handle(IpcChannels.setsGet, (_event, setId: string) => getSet(setId))
}
