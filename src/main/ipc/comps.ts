import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, ipcMain } from 'electron'
import { dataDir } from '../paths'
import { log } from '../log'
import { IpcChannels } from '../../renderer/src/types/api'
import {
  type Comp,
  type CompDraft,
  type CompEntry,
  type CompList,
  type CompSource,
  type CompTierPatch,
  COMP_TIERS,
  HIT_TIERS
} from '../../renderer/src/types/comp'
import { normalizeComp } from '../../renderer/src/lib/comp-format'

// Comps live in two places:
// - shipped: data/comps/ (in the repo in dev, resources/data/comps in the installed app).
//   The owner curates these; they ship with each release.
// - user: <userData>/comps/ (%APPDATA%\TFT Squire\comps). Comps saved in the installed app.
//   Never inside the install folder, because updates replace that folder.
// In dev, Save writes to the repo (shipped) so the comp gets committed. In the installed app,
// Save writes to the user folder and shipped comps are read-only.

// Dev test harnesses (scripts/harness/) point this at a temporary copy, so scripted moves and
// saves never touch the real data/comps/. Ignored in the installed app.
const shippedDir = (): string => (!app.isPackaged && process.env['SQUIRE_SHIPPED_COMPS']) || join(dataDir, 'comps')
const userDir = (): string => join(app.getPath('userData'), 'comps')
const saveTo = (): CompSource => (app.isPackaged ? 'user' : 'shipped')
const dirFor = (source: CompSource): string => (source === 'shipped' ? shippedDir() : userDir())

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
  // A comp saved on this PC with the same id as a shipped one (installed app: a tier list move
  // of a shipped comp) replaces the shipped one.
  const user = await readDir('user')
  const userIds = new Set(user.map((e) => e.comp.id))
  const entries = [...(await readDir('shipped')).filter((e) => !userIds.has(e.comp.id)), ...user]
  entries.sort((a, b) => a.comp.name.localeCompare(b.comp.name))
  return { entries, saveTo: saveTo() }
}

async function saveComp(comp: Comp): Promise<CompEntry> {
  if (!COMP_ID.test(comp.id)) throw new Error(`Invalid comp id: ${comp.id}`)
  comp = normalizeComp(comp, comp.id)
  // Dev: a comp that lives in the user folder (test fixtures) is saved back there, so it never
  // ends up in two places. Everything else follows saveTo().
  const inUser = !app.isPackaged && (await readFile(join(userDir(), `${comp.id}.json`)).then(() => true, () => false))
  const source: CompSource = inUser ? 'user' : saveTo()
  const dir = dirFor(source)
  await mkdir(dir, { recursive: true })
  await writeAtomic(join(dir, `${comp.id}.json`), JSON.stringify(comp, null, 2) + '\n')
  return { comp, source, readOnly: false }
}

/** Write to a temp file, then rename: a crash mid-write never leaves a half-written file. */
async function writeAtomic(path: string, text: string): Promise<void> {
  const tmp = `${path}.${process.pid}.tmp`
  await writeFile(tmp, text, 'utf-8')
  await rename(tmp, path)
}

/**
 * Tier list drag and drop: apply tier / hit tier / order to each comp and save it. Only a comp
 * that changed tier gets a new updatedAt (reordering its neighbours isn't an edit).
 */
async function setTiers(patches: CompTierPatch[]): Promise<CompEntry[]> {
  const { entries } = await listComps()
  const saved: CompEntry[] = []
  for (const p of patches) {
    if (!COMP_ID.test(p.id) || !COMP_TIERS.includes(p.tier)) throw new Error(`Invalid tier patch for ${p.id}`)
    const entry = entries.find((e) => e.comp.id === p.id)
    if (!entry) throw new Error(`Unknown comp: ${p.id}`)
    const c = entry.comp
    const hitTier = p.tier === 'X' && p.hitTier && HIT_TIERS.includes(p.hitTier) ? p.hitTier : null
    const order = Number.isInteger(p.order) && (p.order as number) >= 0 ? p.order : null
    if (c.tier === p.tier && c.hitTier === hitTier && c.order === order) continue
    const comp = normalizeComp(
      { ...c, tier: p.tier, hitTier, order, updatedAt: c.tier !== p.tier ? new Date().toISOString() : c.updatedAt },
      c.id
    )
    // Dev: back to the folder it came from. Installed app: always this PC (shipped is read-only).
    const source: CompSource = app.isPackaged ? 'user' : entry.source
    await mkdir(dirFor(source), { recursive: true })
    await writeAtomic(join(dirFor(source), `${comp.id}.json`), JSON.stringify(comp, null, 2) + '\n')
    saved.push({ comp, source, readOnly: false })
  }
  return saved
}

// ---- Draft: the Team builder's unsaved comp, kept for crash recovery. ----

const draftFile = (): string => join(app.getPath('userData'), 'drafts', 'builder.json')

async function getDraft(): Promise<CompDraft | null> {
  try {
    const d = JSON.parse(await readFile(draftFile(), 'utf-8')) as CompDraft
    return d && typeof d === 'object' && typeof d.savedAt === 'string' ? d : null
  } catch {
    return null
  }
}

async function saveDraft(draft: CompDraft): Promise<void> {
  await mkdir(join(app.getPath('userData'), 'drafts'), { recursive: true })
  await writeAtomic(draftFile(), JSON.stringify(draft))
}

async function clearDraft(): Promise<void> {
  await unlink(draftFile()).catch(() => {})
}

async function deleteComp(id: string): Promise<void> {
  if (!COMP_ID.test(id)) throw new Error(`Invalid comp id: ${id}`)
  // Only the folder this build saves to is writable (dev: also the user folder, like saveComp).
  if (!app.isPackaged && (await unlink(join(userDir(), `${id}.json`)).then(() => true, () => false))) return
  await unlink(join(dirFor(saveTo()), `${id}.json`))
}

export function registerCompsIpc(): void {
  ipcMain.handle(IpcChannels.compsList, () => listComps())
  ipcMain.handle(IpcChannels.compsSave, (_event, comp: Comp) => saveComp(comp))
  ipcMain.handle(IpcChannels.compsDelete, (_event, id: string) => deleteComp(id))
  ipcMain.handle(IpcChannels.compsSetTiers, (_event, patches: CompTierPatch[]) => setTiers(patches))
  ipcMain.handle(IpcChannels.draftsGet, () => getDraft())
  ipcMain.handle(IpcChannels.draftsSave, (_event, draft: CompDraft) => saveDraft(draft))
  ipcMain.handle(IpcChannels.draftsClear, () => clearDraft())
}
