import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { app, net } from 'electron'
import { devToken, isUnlocked, setOnUnlock } from './dev-access'
import { GitHubError, publishFiles, readPublished } from './github'
import { log } from './log'
import { checkBundle, COMP_ID, describeChanges, type GameNames, loadGameNames, META_PARTS, type MetaRules, partPath, readMetaFolder } from './meta-check'
import { bundledMetaFile, dataDir } from './paths'
import { normalizeComp } from '../renderer/src/lib/comp-format'
import { COMP_FORMAT } from '../renderer/src/types/comp'
import { AUGMENT_CATEGORIES } from '../renderer/src/types/game'
import { type DraftStatus, META_FORMAT, type MetaBundle, type MetaSet, type PublishResult } from '../renderer/src/types/meta'

// Meta data: what the dev makes and every user sees read-only (meta comps, item / augment tier
// lists, augment categories, Best in slot, item champions). See types/meta.ts and CLAUDE.md.
//
// THE PUBLISHED COPY is the one source of truth: meta.json on the repo's `meta` branch. Every
// copy of the app (installed or `npm run dev`) uses, in this order of preference, the NEWEST of:
//   1. meta.json fetched from GitHub at launch (waits up to FETCH_WAIT_MS; a slower answer is
//      cached and counts from the next launch),
//   2. the cached copy from an earlier launch (%APPDATA%\TFT Squire\meta\meta.json),
//   3. the copy bundled with this build (resources/meta/meta.json).
// "Newest" = the later publishedAt, so a stale answer from GitHub's cache right after a publish
// never replaces the newer copy the publish itself cached. A file with another META_FORMAT, or
// that doesn't parse, is ignored without a word to the user (only logged). `npm run dev` with
// nothing published, cached or built yet falls back to the repo's data/ folder.
//
// THE DRAFT: while dev mode is unlocked, meta data is read from and saved to the dev's draft, a
// folder with the repo's layout (meta-check.ts) in %APPDATA%\TFT Squire\dev\draft\, started as a
// copy of the published meta data (dev\draft-base.json keeps that copy, to show what changed).
// Users never see the draft. Publish checks it and commits it to the `meta` branch; Discard throws
// it away. Locked (user mode), the app shows the published copy, even on the dev's PC.

export const META_URL = 'https://raw.githubusercontent.com/Quisdofeles/tft-squire/meta/meta.json'
const FETCH_WAIT_MS = 3500
const FETCH_TIMEOUT_MS = 15000

const RULES: MetaRules = { metaFormat: META_FORMAT, compFormat: COMP_FORMAT, augmentCategories: AUGMENT_CATEGORIES }

/** The change list, with both sides' comps in the current format (an upgrade alone isn't an edit). */
const changesBetween = (before: Parameters<typeof describeChanges>[0], after: Parameters<typeof describeChanges>[1]): string[] =>
  describeChanges(before, after, game(), (raw) => {
    try {
      return normalizeComp(raw, typeof raw['id'] === 'string' ? raw['id'] : '', 'meta')
    } catch {
      return raw
    }
  })

const cacheFile = (): string => join(app.getPath('userData'), 'meta', 'meta.json')
const devDir = (): string => join(app.getPath('userData'), 'dev')
const draftRoot = (): string => join(devDir(), 'draft')
const baseFile = (): string => join(devDir(), 'draft-base.json')

/** The dev-only test harness supplies its own meta sources (dev builds only). */
const harnessRun = (): boolean => __SQUIRE_DEV__ && !app.isPackaged && !!process.env['SQUIRE_HARNESS']

/** Where the fetch goes (the harness: its local server, or nowhere). */
function metaUrl(): string | null {
  if (__SQUIRE_DEV__ && harnessRun()) return process.env['SQUIRE_META_URL'] || null
  return META_URL
}

/** A meta.json text -> the bundle, or null when it isn't one this app can read. */
export function parseBundle(text: string): MetaBundle | null {
  try {
    const raw = JSON.parse(text) as Partial<MetaBundle> | null
    if (!raw || typeof raw !== 'object') return null
    if (raw.metaFormat !== META_FORMAT) {
      log.info(`Ignoring meta data with format ${String(raw.metaFormat)} (this app reads ${META_FORMAT}).`)
      return null
    }
    if (typeof raw.publishedAt !== 'string' || !Array.isArray(raw.comps) || !raw.sets || typeof raw.sets !== 'object') return null
    return raw as MetaBundle
  } catch {
    return null
  }
}

async function readBundle(path: string): Promise<MetaBundle | null> {
  try {
    return parseBundle(await readFile(path, 'utf-8'))
  } catch {
    return null
  }
}

const newest = (list: (MetaBundle | null)[]): MetaBundle | null =>
  list.reduce<MetaBundle | null>((best, b) => (!b ? best : !best || b.publishedAt > best.publishedAt ? b : best), null)

const EMPTY: MetaBundle = { metaFormat: META_FORMAT, publishedAt: '', comps: [], sets: {} }

async function writeAtomic(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  await writeFile(tmp, text, 'utf-8')
  await rename(tmp, path)
}

/** Fetches the published meta.json; a valid one is written to the cache. */
async function fetchPublished(url: string): Promise<MetaBundle | null> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), FETCH_TIMEOUT_MS)
  try {
    // The query string skips GitHub's few-minutes cache where it can.
    const res = await net.fetch(`${url}?t=${Date.now()}`, { signal: abort.signal, cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const text = await res.text()
    const bundle = parseBundle(text)
    if (!bundle) return null
    const cached = await readBundle(cacheFile())
    if (!cached || bundle.publishedAt >= cached.publishedAt) await writeAtomic(cacheFile(), text)
    return bundle
  } catch (err) {
    log.info('Meta data fetch failed (using the cached or bundled copy):', err instanceof Error ? err.message : err)
    return null
  } finally {
    clearTimeout(timer)
  }
}

// ---------- game data (ids and names, for checks and the change list) ----------

let gameCache: Record<string, GameNames> | null = null
const game = (): Record<string, GameNames> => (gameCache ??= loadGameNames(dataDir))
const setIds = (): string[] => Object.keys(game())

/** `npm run dev` only, when there's no published, cached or built copy: the repo's data/ files. */
function repoBundle(): MetaBundle | null {
  if (app.isPackaged || (__SQUIRE_DEV__ && harnessRun()) || !existsSync(join(dataDir, 'comps'))) return null
  const { bundle } = readMetaFolder(dataDir, setIds())
  const { junk } = checkBundle({ ...bundle, metaFormat: META_FORMAT }, game(), RULES)
  const skip = new Set(junk.map((j) => j.id))
  return { ...bundle, comps: bundle.comps.filter((c) => !skip.has((c as { id?: string }).id ?? '')), metaFormat: META_FORMAT, publishedAt: '' }
}

async function loadPublished(): Promise<MetaBundle> {
  const local = [await readBundle(cacheFile()), await readBundle(bundledMetaFile())]
  const url = metaUrl()
  let fetched: MetaBundle | null = null
  if (url) {
    const waited = await Promise.race([fetchPublished(url), new Promise<'late'>((r) => setTimeout(() => r('late'), FETCH_WAIT_MS))])
    if (waited !== 'late') fetched = waited
  }
  return newest([fetched, ...local]) ?? repoBundle() ?? EMPTY
}

let current: Promise<MetaBundle> | null = null

/** Starts loading the published meta data (call once at launch, before the window asks for it). */
export function initMeta(): void {
  current ??= loadPublished()
}

/** Dev-only test harness: forget the loaded meta data, so the next request loads it again. */
export function resetMeta(): void {
  current = null
}

/** The published meta data (fetched, cached or bundled). */
const published = (): Promise<MetaBundle> => (current ??= loadPublished())

// ---------- the dev's draft ----------

/** Replaces the draft with a copy of `bundle` (the published meta data). */
async function startDraft(bundle: MetaBundle): Promise<void> {
  await rm(draftRoot(), { recursive: true, force: true })
  await mkdir(join(draftRoot(), 'comps'), { recursive: true })
  for (const raw of bundle.comps) {
    const id = raw && typeof raw === 'object' ? (raw as { id?: unknown }).id : null
    if (typeof id === 'string' && COMP_ID.test(id)) await writeAtomic(join(draftRoot(), 'comps', `${id}.json`), JSON.stringify(raw, null, 2) + '\n')
  }
  for (const [setId, set] of Object.entries(bundle.sets)) {
    for (const part of META_PARTS) {
      const value = set?.[part]
      if (value !== null && value !== undefined) await writeAtomic(partPath(draftRoot(), setId, part), JSON.stringify(value, null, 2) + '\n')
    }
  }
  await writeAtomic(baseFile(), JSON.stringify(bundle))
}

const readBase = (): Promise<MetaBundle | null> => readBundle(baseFile())
const readDraft = (): ReturnType<typeof readMetaFolder> => readMetaFolder(draftRoot(), setIds())

/**
 * Makes sure there's a draft (on unlock). A draft with no changes whose published copy has been
 * replaced since (a publish from another PC) starts again from the newer copy.
 */
async function ensureDraft(): Promise<void> {
  const pub = await published()
  const base = existsSync(draftRoot()) ? await readBase() : null
  if (!base) return startDraft(pub)
  if (pub.publishedAt > base.publishedAt && changesBetween(base, readDraft().bundle).length === 0) await startDraft(pub)
}
setOnUnlock(ensureDraft)

/** Dev mode: where meta comps are saved (comps.ts). */
export const draftCompsDir = (): string => join(draftRoot(), 'comps')

/** Dev mode: the draft file holding one part of a set's meta data (ipc/dev.ts). */
export const draftSetFile = (setId: string, part: keyof MetaSet): string => partPath(draftRoot(), setId, part)

// ---------- what the IPC handlers read ----------

async function readJsonFile(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf-8')) as unknown
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log.warn(`Unreadable meta file ${path}:`, err)
    return null
  }
}

/** Raw meta comps, with the id each has (dev mode: the draft's files, named by id). */
export async function metaCompFiles(): Promise<{ id: string; raw: unknown }[]> {
  if (!isUnlocked()) {
    return (await published()).comps.map((raw) => ({
      id: raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string' ? (raw as { id: string }).id : '',
      raw
    }))
  }
  let files: string[]
  try {
    files = (await readdir(draftCompsDir())).filter((f) => f.endsWith('.json'))
  } catch {
    return []
  }
  const out: { id: string; raw: unknown }[] = []
  for (const file of files) {
    const raw = await readJsonFile(join(draftCompsDir(), file))
    if (raw) out.push({ id: file.replace(/\.json$/, ''), raw })
  }
  return out
}

/** One part of a set's meta data, raw (null when there is none). */
export async function metaSetPart(setId: string, part: keyof MetaSet): Promise<unknown> {
  if (isUnlocked()) return readJsonFile(draftSetFile(setId, part))
  return (await published()).sets[setId]?.[part] ?? null
}

// ---------- Dev mode page: changes, Publish, Discard ----------

function problemsOf(readErrors: string[], check: ReturnType<typeof checkBundle>): string[] {
  return [...readErrors, ...check.errors, ...check.junk.map((j) => `Comp "${j.name}": ${j.reason}. Delete or rename it first.`)]
}

export async function draftStatus(): Promise<DraftStatus> {
  if (!isUnlocked()) throw new Error('Dev mode is locked')
  await ensureDraft()
  const base = await readBase()
  const { bundle, errors } = readDraft()
  const check = checkBundle({ ...bundle, metaFormat: META_FORMAT }, game(), RULES)
  return {
    changes: changesBetween(base, bundle),
    problems: problemsOf(errors, check),
    notes: check.warnings,
    basePublishedAt: base?.publishedAt ?? ''
  }
}

const README = `# TFT Squire meta data

This branch holds only the app's published meta data (meta comps, item / augment tiers, augment
categories, Best in slot, item champions): \`meta.json\`. Every copy of TFT Squire fetches it on
launch. It's written by the app's Dev mode page (Publish) and shares no history with \`main\`.
Don't edit it by hand.
`

export async function publishDraft(): Promise<PublishResult> {
  if (!isUnlocked()) return { ok: false, message: 'Unlock dev mode first.' }
  const token = await devToken()
  if (!token) return { ok: false, message: 'No GitHub token is stored on this PC. Use "Forgot password?" in the unlock prompt to set dev mode up again.' }
  const base = await readBase()
  const { bundle: draft, errors } = readDraft()
  const problems = problemsOf(errors, checkBundle({ ...draft, metaFormat: META_FORMAT }, game(), RULES))
  if (problems.length) return { ok: false, message: 'The draft has problems, so nothing was published. Fix these first:', problems }
  const changes = changesBetween(base, draft)
  if (!changes.length) return { ok: false, message: 'Nothing to publish: the draft has no changes.' }

  const bundle: MetaBundle = { metaFormat: META_FORMAT, publishedAt: new Date().toISOString(), comps: draft.comps, sets: draft.sets }
  try {
    // Never overwrite a publish this draft didn't start from (another PC, or a newer app).
    const remoteText = await readPublished(token)
    if (remoteText !== null) {
      const remote = parseBundle(remoteText)
      if (!remote) return { ok: false, message: 'The published meta data was made by a newer version of TFT Squire. Update the app, then publish again. Your draft is kept.' }
      if (remote.publishedAt !== (base?.publishedAt ?? '')) {
        return {
          ok: false,
          message: `The published meta data changed after this draft started (published ${remote.publishedAt.slice(0, 16).replace('T', ' ')}, maybe from another PC). Publishing would overwrite it. Discard the draft to start from the newest copy, then redo your changes.`
        }
      }
    }
    const body = changes.slice(0, 30).map((c) => `- ${c}`).join('\n') + (changes.length > 30 ? `\n- …and ${changes.length - 30} more` : '')
    await publishFiles(
      token,
      [
        { path: 'meta.json', content: JSON.stringify(bundle, null, 2) + '\n' },
        { path: 'README.md', content: README }
      ],
      `Publish meta data (${changes.length} ${changes.length === 1 ? 'change' : 'changes'})\n\n${body}`
    )
  } catch (err) {
    if (err instanceof GitHubError) return { ok: false, message: `${err.message} Your draft is kept.` }
    log.warn('Publishing the meta data failed:', err instanceof Error ? err.message : 'unknown error')
    return { ok: false, message: 'Publishing failed. Your draft is kept; try again.' }
  }
  log.info(`Meta data published (${changes.length} changes).`)
  // The new copy is now the published one here too (cache, this session, a fresh draft).
  await writeAtomic(cacheFile(), JSON.stringify(bundle, null, 2) + '\n')
  current = Promise.resolve(bundle)
  await startDraft(bundle)
  return { ok: true, changes }
}

export async function discardDraft(): Promise<void> {
  if (!isUnlocked()) throw new Error('Dev mode is locked')
  await startDraft(await published())
}
