import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { log } from '../log'
import { assetsDir, dataDir } from '../paths'

// The screen-reading engine (engine/, Python) as a child process of the main process.
//
// It's a separate program, started once and kept running: the main process writes requests to
// its stdin (one JSON line each, raw pixels right after for frames) and reads one JSON line back
// per request on its stdout. Only one request is in flight at a time; a frame that arrives while
// the engine is busy is dropped (frames are worth nothing once they're old).
//
// Where it runs from:
// - npm run dev: engine/.venv (see engine/README.md for the one-time setup);
// - the installed app: resources/engine/squire-engine.exe (built by PyInstaller when packaging,
//   scripts/engine/build-engine.mjs).

export interface EngineRegion {
  name: string
  width: number
  height: number
  data: Uint8Array
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void }

function command(): { exe: string; args: string[]; cwd: string } | null {
  const common = ['--assets', assetsDir, '--data', dataDir]
  if (app.isPackaged) {
    const dir = join(process.resourcesPath, 'engine')
    const exe = join(dir, 'squire-engine.exe')
    return existsSync(exe) ? { exe, args: common, cwd: dir } : null
  }
  const engineDir = join(app.getAppPath(), 'engine')
  const python = join(engineDir, '.venv', 'Scripts', 'python.exe')
  return existsSync(python) ? { exe: python, args: ['-m', 'squire_engine', ...common], cwd: engineDir } : null
}

export class Engine {
  private proc: ChildProcessWithoutNullStreams | null = null
  private buffer = ''
  private nextId = 1
  private pending = new Map<number, Pending>()
  private busy = false
  /** The engine's own explanation when it fails to start (sent just before it exits). */
  private startupError: string | null = null

  /** The engine's own CPU time (s) and memory (bytes), sent with every answer (dev stats). */
  onUsage: ((usage: { cpu: number; memory: number }) => void) | null = null

  constructor(private readonly onExit: (message: string) => void) {}

  /** The engine's process id (dev stats), or null when it isn't running. */
  get pid(): number | null {
    return this.proc?.pid ?? null
  }

  /** Starts the engine. Throws with a plain message if it can't. */
  start(): void {
    if (this.proc) return
    const cmd = command()
    if (!cmd) {
      throw new Error(
        app.isPackaged ? 'The live reader is missing from this install.' : 'The engine is not set up (see engine/README.md).'
      )
    }
    const proc = spawn(cmd.exe, cmd.args, { cwd: cmd.cwd, windowsHide: true })
    this.proc = proc
    proc.stdout.setEncoding('utf8')
    proc.stdout.on('data', (chunk: string) => this.onData(chunk))
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', (chunk: string) => {
      for (const line of chunk.split(/\r?\n/)) if (line.trim()) log.info(line.trim())
    })
    proc.on('error', (err) => log.error('Engine process error:', err))
    proc.on('exit', (code) => {
      this.proc = null
      this.busy = false
      for (const p of this.pending.values()) p.reject(new Error('The engine stopped.'))
      this.pending.clear()
      log.warn(`Engine exited (code ${code})`)
      const why = this.startupError ?? (code === 0 ? 'The engine stopped.' : `The engine stopped unexpectedly (code ${code}).`)
      this.startupError = null
      this.onExit(why)
    })
    // Writing to a pipe whose reader died throws asynchronously; the exit handler reports it.
    proc.stdin.on('error', (err) => log.warn('Engine stdin:', err.message))
  }

  get running(): boolean {
    return this.proc !== null
  }

  get isBusy(): boolean {
    return this.busy
  }

  stop(): void {
    const proc = this.proc
    if (!proc) return
    try {
      proc.stdin.write('{"cmd": "quit"}\n')
      proc.stdin.end()
    } catch {
      // already gone
    }
    // If it doesn't quit by itself, make sure it doesn't outlive the app.
    setTimeout(() => {
      if (proc.exitCode === null) proc.kill()
    }, 2000).unref()
  }

  /** Sends one request (plus raw region pixels) and waits for its answer. */
  request<T>(cmd: string, extra: Record<string, unknown> = {}, regions: EngineRegion[] = [], timeoutMs = 10000): Promise<T> {
    const proc = this.proc
    if (!proc) return Promise.reject(new Error('The engine is not running.'))
    const id = this.nextId++
    const msg: Record<string, unknown> = { id, cmd, ...extra }
    if (regions.length > 0) {
      msg['regions'] = regions.map((r) => ({ name: r.name, width: r.width, height: r.height }))
      msg['blobs'] = regions.map((r) => r.data.byteLength)
    }
    this.busy = true
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        this.busy = false
        reject(new Error(`The engine didn't answer (${cmd}).`))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer)
          resolve(v as T)
        },
        reject: (e) => {
          clearTimeout(timer)
          reject(e)
        }
      })
      proc.stdin.write(JSON.stringify(msg) + '\n')
      for (const r of regions) proc.stdin.write(r.data)
    })
  }

  private onData(chunk: string): void {
    this.buffer += chunk
    let nl: number
    while ((nl = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, nl).trim()
      this.buffer = this.buffer.slice(nl + 1)
      if (!line) continue
      let reply: { id?: number; result?: unknown; error?: string; usage?: { cpu: number; memory: number } }
      try {
        reply = JSON.parse(line)
      } catch {
        log.warn('Engine: unreadable reply ignored')
        continue
      }
      if (reply.id === 0 && reply.error) {
        // Startup failure: the process exits right after; the exit handler reports it.
        log.error('Engine:', reply.error)
        this.startupError = reply.error
        continue
      }
      if (reply.usage) this.onUsage?.(reply.usage)
      const p = reply.id !== undefined ? this.pending.get(reply.id) : undefined
      if (!p) continue
      this.pending.delete(reply.id!)
      this.busy = this.pending.size > 0
      if (reply.error) p.reject(new Error(reply.error))
      else p.resolve(reply.result)
    }
  }
}
