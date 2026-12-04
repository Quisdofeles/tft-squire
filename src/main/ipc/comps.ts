import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, ipcMain } from 'electron'
import { dataDir } from '../paths'
import { log } from '../log'
import { IpcChannels } from '../../renderer/src/types/api'
import type { Comp, CompEntry, CompList, CompSource } from '../../renderer/src/types/comp'
import { normalizeComp } from '../../renderer/src/lib/comp-format'

// Comps live in two places:
// - shipped: data/comps/ (in the repo in dev, resources/data/comps in the installed app).
//   The owner curates these; they ship with each release.
// - user: <userData>/comps/ (%APPDATA%\TFT Squire\comps). Comps saved in the installed app.
//   Never inside the install folder, because updates replace that folder.
// In dev, Save writes to the repo (shipped) so the comp gets committed. In the installed app,
// Save writes to the user folder and shipped comps are read-only.

const shippedDir = join(dataDir, 'comps')
const userDir = (): string => join(app.getPath('userData'), 'comps')
const saveTo = (): CompSource => (app.isPackaged ? 'user' : 'shipped')
const dirFor = (source: CompSource): string => (source === 'shipped' ? shippedDir : userDir())

// Comp ids become file names, so only allow a safe pattern (no paths, no dots).
const COMP_ID = /^[a-z0-9][a-z0-9-]{0,80}$/

async function readDir(source: CompSource): Promise<CompEntry[]> {
  let files: string[]
  try {
    files = (await readdir(dirFor(source))).filter((f) => f.endsWith('.json'))
  } catch {
    return [] // folder doesn't exist yet
  }
  const entries: CompEntry[] = []
  for (const file of files) {
    try {
      // normalizeComp upgrades older formats and fills defaults; ids are checked against the set
      // data by the pages that show the comp.
      const raw: unknown = JSON.parse(await readFile(join(dirFor(source), file), 'utf-8'))
      const comp = normalizeComp(raw, file.replace(/\.json$/, ''))
      entries.push({ comp, source, readOnly: source === 'shipped' && app.isPackaged })
    } catch (err) {
      log.warn(`Skipping unreadable comp file ${file}:`, err)
    }
  }
  return entries
}

async function listComps(): Promise<CompList> {
  const entries = [...(await readDir('shipped')), ...(await readDir('user'))]
  entries.sort((a, b) => a.comp.name.localeCompare(b.comp.name))
  return { entries, saveTo: saveTo() }
}

async function saveComp(comp: Comp): Promise<CompEntry> {
  if (!COMP_ID.test(comp.id)) throw new Error(`Invalid comp id: ${comp.id}`)
  comp = normalizeComp(comp, comp.id)
  const source = saveTo()
  const dir = dirFor(source)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, `${comp.id}.json`), JSON.stringify(comp, null, 2) + '\n', 'utf-8')
  return { comp, source, readOnly: false }
}

async function deleteComp(id: string): Promise<void> {
  if (!COMP_ID.test(id)) throw new Error(`Invalid comp id: ${id}`)
  // Only the folder this build saves to is writable.
  await unlink(join(dirFor(saveTo()), `${id}.json`))
}

export function registerCompsIpc(): void {
  ipcMain.handle(IpcChannels.compsList, () => listComps())
  ipcMain.handle(IpcChannels.compsSave, (_event, comp: Comp) => saveComp(comp))
  ipcMain.handle(IpcChannels.compsDelete, (_event, id: string) => deleteComp(id))
}
