import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, ipcMain } from 'electron'
import { log } from '../log'
import { isUnlocked } from '../dev-access'
import { draftCompsDir, metaCompFiles } from '../meta'
import { IpcChannels } from '../../renderer/src/types/api'
import {
  type Comp,
  type CompDraft,
  type CompEntry,
  type CompList,
  type CompOrigin,
  type CompTierPatch,
  COMP_TIERS
} from '../../renderer/src/types/comp'
import { normalizeComp } from '../../renderer/src/lib/comp-format'

// Comps come in two kinds (Comp.origin):
// - meta: the dev's comps, from the published meta data (src/main/meta.ts). Read-only, except in
//   dev mode (unlocked), which reads and writes them in the dev's draft until it's published.
// - user: made on this PC, in <userData>/comps/ (%APPDATA%\TFT Squire\comps), in both modes.
//   Never in the repo, never inside the install folder (updates replace that folder). User comps
//   are personal: never used for training or comp suggestions.
// The kind is decided by where a comp is read from, never by the file's own contents.

const userDir = (): string => join(app.getPath('userData'), 'comps')
const dirFor = (origin: CompOrigin): string => (origin === 'meta' ? draftCompsDir() : userDir())

// Comp ids become file names, so only allow a safe pattern (no paths, no dots).
const COMP_ID = /^[a-z0-9][a-z0-9-]{0,80}$/

/** Meta comps can only be written in dev mode (into the draft). */
function assertWritable(origin: CompOrigin): void {
  if (origin === 'meta' && !isUnlocked()) throw new Error('Meta comps are read-only')
  if (origin !== 'meta' && origin !== 'user') throw new Error('Unknown comp origin')
}

async function readMeta(): Promise<Comp[]> {
  const out: Comp[] = []
  for (const { id, raw } of await metaCompFiles()) {
    try {
      out.push(normalizeComp(raw, id, 'meta'))
    } catch (err) {
      log.warn(`Skipping unreadable meta comp ${id}:`, err)
    }
  }
  return out
}

async function readUser(): Promise<Comp[]> {
  let files: string[]
  try {
    files = (await readdir(userDir())).filter((f) => f.endsWith('.json'))
  } catch {
    return [] // folder doesn't exist yet
  }
  const out: Comp[] = []
  for (const file of files) {
    try {
      // normalizeComp upgrades older formats and fills defaults; ids are checked against the set
      // data by the pages that show the comp.
      const raw: unknown = JSON.parse(await readFile(join(userDir(), file), 'utf-8'))
      out.push(normalizeComp(raw, file.replace(/\.json$/, ''), 'user'))
    } catch (err) {
      log.warn(`Skipping unreadable comp file ${file}:`, err)
    }
  }
  return out
}

async function listComps(): Promise<CompList> {
  const meta = await readMeta()
  const metaIds = new Set(meta.map((c) => c.id))
  // Older installed versions saved a tier move of a shipped comp as a user file with the same
  // id. Meta comps can't be overridden any more: those copies are left on disk, unused.
  const user = (await readUser()).filter((c) => {
    if (!metaIds.has(c.id)) return true
    log.info(`Ignoring user comp ${c.id}: a meta comp has the same id.`)
    return false
  })
  const byName = (a: Comp, b: Comp): number => a.name.localeCompare(b.name)
  return {
    entries: [
      ...meta.sort(byName).map((comp) => ({ comp, editable: isUnlocked() })),
      ...user.sort(byName).map((comp) => ({ comp, editable: true }))
    ]
  }
}

async function saveComp(input: Comp): Promise<CompEntry> {
  if (!COMP_ID.test(input.id)) throw new Error(`Invalid comp id: ${input.id}`)
  const origin = input.origin
  assertWritable(origin)
  if (origin === 'user' && (await readMeta()).some((c) => c.id === input.id)) throw new Error(`Comp id taken by a meta comp: ${input.id}`)
  const comp = normalizeComp(input, input.id, origin)
  await mkdir(dirFor(origin), { recursive: true })
  await writeAtomic(join(dirFor(origin), `${comp.id}.json`), JSON.stringify(comp, null, 2) + '\n')
  return { comp, editable: true }
}

/** Write to a temp file, then rename: a crash mid-write never leaves a half-written file. */
async function writeAtomic(path: string, text: string): Promise<void> {
  const tmp = `${path}.${process.pid}.tmp`
  await writeFile(tmp, text, 'utf-8')
  await rename(tmp, path)
}

/**
 * Tier list moves: apply tier / order to each comp and save it. Only a comp that changed tier
 * gets a new updatedAt (reordering its neighbours isn't an edit). Meta comps: dev mode only.
 */
async function setTiers(patches: CompTierPatch[]): Promise<CompEntry[]> {
  const { entries } = await listComps()
  const saved: CompEntry[] = []
  for (const p of patches) {
    if (!COMP_ID.test(p.id) || !COMP_TIERS.includes(p.tier)) throw new Error(`Invalid tier patch for ${p.id}`)
    assertWritable(p.origin)
    const c = entries.find((e) => e.comp.id === p.id && e.comp.origin === p.origin)?.comp
    if (!c) throw new Error(`Unknown comp: ${p.id}`)
    const order = Number.isInteger(p.order) && (p.order as number) >= 0 ? p.order : null
    if (c.tier === p.tier && c.order === order) continue
    const comp = normalizeComp({ ...c, tier: p.tier, order, updatedAt: c.tier !== p.tier ? new Date().toISOString() : c.updatedAt }, c.id, c.origin)
    await mkdir(dirFor(c.origin), { recursive: true })
    await writeAtomic(join(dirFor(c.origin), `${comp.id}.json`), JSON.stringify(comp, null, 2) + '\n')
    saved.push({ comp, editable: true })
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

async function deleteComp(id: string, origin: CompOrigin): Promise<void> {
  if (!COMP_ID.test(id)) throw new Error(`Invalid comp id: ${id}`)
  assertWritable(origin)
  await unlink(join(dirFor(origin), `${id}.json`))
}

export function registerCompsIpc(): void {
  ipcMain.handle(IpcChannels.compsList, () => listComps())
  ipcMain.handle(IpcChannels.compsSave, (_event, comp: Comp) => saveComp(comp))
  ipcMain.handle(IpcChannels.compsDelete, (_event, id: string, origin: CompOrigin) => deleteComp(id, origin))
  ipcMain.handle(IpcChannels.compsSetTiers, (_event, patches: CompTierPatch[]) => setTiers(patches))
  ipcMain.handle(IpcChannels.draftsGet, () => getDraft())
  ipcMain.handle(IpcChannels.draftsSave, (_event, draft: CompDraft) => saveDraft(draft))
  ipcMain.handle(IpcChannels.draftsClear, () => clearDraft())
}
