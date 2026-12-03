// Small helpers shared by the harvest script: HTTP with retries, a download cache, logging.
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

export const repoRoot = resolve(import.meta.dirname, '..', '..')
/** Gitignored. Holds big re-downloadable source files (see .gitignore). */
export const cacheDir = join(repoRoot, '.cache', 'harvest')

export class HttpError extends Error {
  status: number
  url: string
  constructor(status: number, url: string) {
    super(`HTTP ${status} for ${url}`)
    this.status = status
    this.url = url
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * GET a URL, retrying network errors and 5xx/429 responses up to `retries` times.
 * 4xx responses (e.g. 404) fail immediately: retrying won't help.
 */
export async function fetchBuffer(url: string, retries = 3): Promise<Buffer> {
  let lastError: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(500 * attempt)
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'tft-squire-harvest' } })
      if (res.ok) return Buffer.from(await res.arrayBuffer())
      const err = new HttpError(res.status, url)
      if (res.status < 500 && res.status !== 429) throw err
      lastError = err
    } catch (e) {
      if (e instanceof HttpError && e.status < 500 && e.status !== 429) throw e
      lastError = e
    }
  }
  throw lastError
}

export async function fetchText(url: string): Promise<string> {
  return (await fetchBuffer(url)).toString('utf-8')
}

export async function fetchJson<T>(url: string): Promise<T> {
  return JSON.parse(await fetchText(url)) as T
}

export async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

export async function writeFileSafe(path: string, data: string | Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, data)
}

/**
 * Download `url` into the cache as `name` and return its text, reusing the cached copy unless
 * `force` is set. Use a `name` that changes when the content version changes (e.g. includes
 * the patch), so a new patch is downloaded automatically.
 */
export async function cachedText(name: string, url: string, force: boolean): Promise<string> {
  const path = join(cacheDir, name)
  if (!force && (await exists(path))) return readFile(path, 'utf-8')
  log(`  downloading ${url}`)
  const text = await fetchText(url)
  await writeFileSafe(path, text)
  return text
}

export function log(msg: string): void {
  console.log(msg)
}

/** Lowercase and strip everything except letters, digits and '+', for fuzzy name matching. */
export function normName(s: string): string {
  return s
    .toLowerCase()
    .replace(/\|/g, '/')
    .replace(/[^a-z0-9+]/g, '')
}
