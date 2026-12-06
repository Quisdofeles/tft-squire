import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, net } from 'electron'
import { log } from './log'
import { devMode } from './mode'
import { bundledMetaFile, dataDir } from './paths'
import { META_FORMAT, type MetaBundle, type MetaSet } from '../renderer/src/types/meta'

// Meta data: what the dev makes and every user sees read-only (meta comps, item / augment tier
// lists, Best in slot, item champions). See types/meta.ts for the file and CLAUDE.md for the flow.
//
// Dev mode: read straight from the repo's data/ files on every request, so edits show at once.
// User mode (the installed app), in this order of preference:
//   1. meta.json fetched from the `meta` branch on GitHub at launch (waits up to FETCH_WAIT_MS;
//      a slower answer is cached and used from the next launch),
//   2. the cached copy from an earlier launch (%APPDATA%\TFT Squire\meta\meta.json),
//   3. the copy bundled with this version of the app.
// Between the cache and the bundle, the newer publishedAt wins (a new app version may ship newer
// meta than an old cache). A file with another META_FORMAT, or that doesn't parse, is ignored
// without a word to the user (only logged).

export const META_URL = 'https://raw.githubusercontent.com/Quisdofeles/tft-squire/meta/meta.json'
const FETCH_WAIT_MS = 3500
const FETCH_TIMEOUT_MS = 15000

const cacheFile = (): string => join(app.getPath('userData'), 'meta', 'meta.json')

/** Where the fetch goes. Dev builds fetch nothing unless SQUIRE_META_URL is set (test harness). */
function metaUrl(): string | null {
  if (__SQUIRE_DEV__ && !app.isPackaged) return process.env['SQUIRE_META_URL'] || null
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

const newer = (a: MetaBundle | null, b: MetaBundle | null): MetaBundle | null =>
  !a ? b : !b ? a : a.publishedAt >= b.publishedAt ? a : b

const EMPTY: MetaBundle = { metaFormat: META_FORMAT, publishedAt: '', comps: [], sets: {} }

let current: Promise<MetaBundle> | null = null

/** Fetches the published meta.json; a valid one is written to the cache. */
async function fetchPublished(url: string): Promise<MetaBundle | null> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), FETCH_TIMEOUT_MS)
  try {
    // The query string skips GitHub's few-minutes cache, so a fresh publish shows on next launch.
    const res = await net.fetch(`${url}?t=${Date.now()}`, { signal: abort.signal, cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const text = await res.text()
    const bundle = parseBundle(text)
    if (!bundle) return null
    await mkdir(join(app.getPath('userData'), 'meta'), { recursive: true })
    const tmp = `${cacheFile()}.${process.pid}.tmp`
    await writeFile(tmp, text, 'utf-8')
    await rename(tmp, cacheFile())
    return bundle
  } catch (err) {
    log.info('Meta data fetch failed (using the cached or bundled copy):', err instanceof Error ? err.message : err)
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function loadUserMeta(): Promise<MetaBundle> {
  const local = newer(await readBundle(cacheFile()), await readBundle(bundledMetaFile()))
  const url = metaUrl()
  if (!url) return local ?? EMPTY
  const fetched = fetchPublished(url)
  const waited = await Promise.race([fetched, new Promise<'late'>((r) => setTimeout(() => r('late'), FETCH_WAIT_MS))])
  return (waited !== 'late' && waited) || local || EMPTY
}

/** Starts loading user-mode meta data (call once at launch, before the window asks for it). */
export function initMeta(): void {
  if (!devMode) current ??= loadUserMeta()
}

/** Dev-only test harness: forget the loaded meta data, so the next request loads it again. */
export function resetMeta(): void {
  current = null
}

/** The user-mode meta bundle (fetched, cached or bundled). */
function userMeta(): Promise<MetaBundle> {
  return (current ??= loadUserMeta())
}

// ---------- what the IPC handlers read ----------

async function readJsonFile(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf-8')) as unknown
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log.warn(`Unreadable meta file ${path}:`, err)
    return null
  }
}

/** Dev: data/comps/ (the test harness points this at a temporary copy). */
export const metaCompsDir = (): string => (__SQUIRE_DEV__ && process.env['SQUIRE_SHIPPED_COMPS']) || join(dataDir, 'comps')

/** Raw meta comp files, with the file name (comp id) each came from. */
export async function metaCompFiles(): Promise<{ id: string; raw: unknown }[]> {
  if (!devMode) {
    return (await userMeta()).comps.map((raw) => ({
      id: raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string' ? (raw as { id: string }).id : '',
      raw
    }))
  }
  let files: string[]
  try {
    files = (await readdir(metaCompsDir())).filter((f) => f.endsWith('.json'))
  } catch {
    return []
  }
  const out: { id: string; raw: unknown }[] = []
  for (const file of files) {
    const raw = await readJsonFile(join(metaCompsDir(), file))
    if (raw) out.push({ id: file.replace(/\.json$/, ''), raw })
  }
  return out
}

/** Dev: the repo file holding one part of a set's meta data. */
export function metaSetFile(setId: string, part: keyof MetaSet): string {
  if (part === 'tierLists') return join(dataDir, 'tier-lists', `${setId}.json`)
  return join(dataDir, 'sets', setId, part === 'bestInSlot' ? 'best-in-slot.json' : 'item-champions.json')
}

/** One part of a set's meta data, raw (null when there is none). */
export async function metaSetPart(setId: string, part: keyof MetaSet): Promise<unknown> {
  if (devMode) return readJsonFile(metaSetFile(setId, part))
  return (await userMeta()).sets[setId]?.[part] ?? null
}
