import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, safeStorage } from 'electron'
import { log } from './log'
import { GitHubError, verifyToken } from './github'
import type { DevResult } from '../renderer/src/types/meta'

// Dev mode access. Every launch starts in user mode; dev mode is unlocked with the dev password
// (Ctrl+Shift+D in the app) and stays unlocked until Lock or the app closes (the flag below lives
// only in memory).
//
// Dev setup (first time on a PC, and "Forgot password"): the dev picks a password and pastes a
// GitHub token; the token must be able to push to the tft-squire repo (github.ts verifyToken), so
// someone who finds the shortcut can't set up dev mode. The password hash and the token are kept
// in one file, encrypted with Electron's safeStorage (Windows DPAPI: only this Windows user on
// this PC can decrypt it): %APPDATA%\TFT Squire\dev\setup.bin. They are never in the repo, the
// build, the logs or any message.
//
// The main process is the only gatekeeper: every meta write checks isUnlocked() (comps.ts,
// ipc/dev.ts), whatever the page asks.

let unlocked = false
/** Wrong passwords in a row, and when the next try is allowed. */
let failures = 0
let waitUntil = 0

export const isUnlocked = (): boolean => unlocked

const setupFile = (): string => join(app.getPath('userData'), 'dev', 'setup.bin')

interface Secrets {
  v: 1
  salt: string
  hash: string
  token: string
}

const MIN_PASSWORD = 8

function hashPassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(password, salt, 32, (err, key) => (err ? reject(err) : resolve(key))))
}

async function readSecrets(): Promise<Secrets | null> {
  try {
    const data = await readFile(setupFile())
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(data)
    const s = JSON.parse(result) as Secrets
    if (!s || s.v !== 1 || typeof s.token !== 'string') return null
    // Windows rotated the key: store it again with the new one.
    if (shouldReEncrypt) await writeSecrets(s)
    return s
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log.warn('Dev setup file unreadable (set up dev mode again).')
    return null
  }
}

async function writeSecrets(s: Secrets): Promise<void> {
  await mkdir(join(app.getPath('userData'), 'dev'), { recursive: true })
  const tmp = `${setupFile()}.${process.pid}.tmp`
  await writeFile(tmp, await safeStorage.encryptStringAsync(JSON.stringify(s)))
  await rename(tmp, setupFile())
}

/** Runs once dev mode unlocks (meta.ts: make sure there's a draft to edit). */
let onUnlock: () => Promise<void> = async () => {}
export function setOnUnlock(fn: () => Promise<void>): void {
  onUnlock = fn
}

async function becomeUnlocked(): Promise<void> {
  unlocked = true
  failures = 0
  waitUntil = 0
  log.info('Dev mode unlocked.')
  await onUnlock()
}

export function status(): { setUp: boolean; unlocked: boolean } {
  return { setUp: existsSync(setupFile()), unlocked }
}

const tokenProblem = (err: unknown): DevResult => {
  if (err instanceof GitHubError) return { ok: false, message: err.message }
  log.warn('Checking the GitHub token failed:', err instanceof Error ? err.message : 'unknown error')
  return { ok: false, message: 'Checking the token failed. Please try again.' }
}

/** First-time setup (or "Forgot password"): verify the token, store password + token, unlock. */
export async function setup(password: unknown, token: unknown): Promise<DevResult> {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) return { ok: false, message: `Pick a password of at least ${MIN_PASSWORD} characters.` }
  if (typeof token !== 'string' || !token.trim()) return { ok: false, message: 'Paste your GitHub token.' }
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return { ok: false, message: "Windows can't encrypt the token on this PC, so dev mode can't be set up here." }
  const clean = token.trim()
  try {
    await verifyToken(clean)
  } catch (err) {
    return tokenProblem(err)
  }
  const salt = randomBytes(16)
  const hash = await hashPassword(password, salt)
  await writeSecrets({ v: 1, salt: salt.toString('base64'), hash: hash.toString('base64'), token: clean })
  log.info('Dev setup done (token verified).')
  await becomeUnlocked()
  return { ok: true }
}

export async function unlock(password: unknown): Promise<DevResult> {
  const now = Date.now()
  if (now < waitUntil) return { ok: false, message: `Too many wrong passwords. Try again in ${Math.ceil((waitUntil - now) / 1000)} seconds.` }
  const s = await readSecrets()
  if (!s) return { ok: false, message: 'Dev mode is not set up on this PC.' }
  const hash = await hashPassword(typeof password === 'string' ? password : '', Buffer.from(s.salt, 'base64'))
  const want = Buffer.from(s.hash, 'base64')
  if (hash.length !== want.length || !timingSafeEqual(hash, want)) {
    failures++
    // After 5 wrong tries in a row, each further one waits longer (30 s, 60 s, …).
    if (failures >= 5) waitUntil = Date.now() + 30_000 * (failures - 4)
    return { ok: false, message: 'Wrong password.' }
  }
  await becomeUnlocked()
  return { ok: true }
}

export function lock(): void {
  if (unlocked) log.info('Dev mode locked.')
  unlocked = false
}

/** Swap the token (dev mode only), keeping the password. */
export async function replaceToken(token: unknown): Promise<DevResult> {
  if (!unlocked) return { ok: false, message: 'Unlock dev mode first.' }
  if (typeof token !== 'string' || !token.trim()) return { ok: false, message: 'Paste your new GitHub token.' }
  const s = await readSecrets()
  if (!s) return { ok: false, message: 'Dev mode is not set up on this PC.' }
  try {
    await verifyToken(token.trim())
  } catch (err) {
    return tokenProblem(err)
  }
  await writeSecrets({ ...s, token: token.trim() })
  log.info('GitHub token replaced (verified).')
  return { ok: true }
}

/** The stored token, for publishing (dev mode only). */
export async function devToken(): Promise<string | null> {
  if (!unlocked) return null
  return (await readSecrets())?.token ?? null
}

/** Dev-only test harness: unlock without the password (dev builds only). */
export async function harnessUnlock(): Promise<void> {
  if (__SQUIRE_DEV__ && !app.isPackaged) await becomeUnlocked()
}
