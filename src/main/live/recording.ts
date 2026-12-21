import { createWriteStream, mkdirSync, readdirSync, statSync, writeFileSync, type WriteStream } from 'node:fs'
import { join } from 'node:path'
import { constants, createGzip, type Gzip } from 'node:zlib'
import { app } from 'electron'
import type { LiveReads, LiveRecording, RecordPart } from '../../renderer/src/types/live'
import { log } from '../log'

// Match recording (Settings > Record matches, every user): one folder per match in %APPDATA%\TFT Squire\sessions\, holding
// what the app saw and what it decided, so a match can be replayed and every mismatch found
// (engine/scripts/session.py).
//
//   session.json      when it started / ended, the app version, the video parts
//   video-1.mp4 ...   the TFT window as captured (10 frames a second); a new part each time
//                     capture restarts (the window changed, or it was minimised and came back)
//   reads.jsonl.gz    one JSON line per read: {"t": when its frame arrived (ms since epoch),
//                     "reads": everything the engine answered, the tracker's game included};
//                     part lines {"part": n, "file", "mimeType", "startedAt"} say where each
//                     video part's time 0 is, so a read's frame is at (t - startedAt) in that part
//
// Only the TFT window is ever in the video (the same capture as the reads). Recordings are for
// finding bugs and testing: a user's recordings are their user data, never used for training; the
// owner's only when the owner says so. Nothing is deleted
// automatically (Show sessions folder, delete by hand).

export const sessionsDir = (): string => join(app.getPath('userData'), 'sessions')

/** Every recorded session's size on disk, bytes. */
export function sessionsBytes(): number {
  let total = 0
  const walk = (dir: string): void => {
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      return
    }
    for (const name of names) {
      const p = join(dir, name)
      try {
        const st = statSync(p)
        if (st.isDirectory()) walk(p)
        else total += st.size
      } catch {
        // removed meanwhile
      }
    }
  }
  walk(sessionsDir())
  return total
}

/** Flush the read log this often, so a crash loses at most this much. */
const FLUSH_MS = 5000
/** A part's last pieces arrive after the stop order; wait this long for them at most. */
const PART_WAIT_MS = 10000

interface Part {
  index: number
  file: string
  mimeType: string
  startedAt: number
  stream: WriteStream
  timer: NodeJS.Timeout | null
}

export class SessionRecorder {
  readonly folder: string
  readonly startedAt = Date.now()
  private endedAt: number | null = null
  private log: Gzip
  private logFile: WriteStream
  private flushTimer: NodeJS.Timeout
  private parts = new Map<number, Part>()
  private partList: { file: string; mimeType: string; startedAt: number }[] = []
  private bytes = 0
  private logBytes = 0
  private reads = 0
  private closed = false

  constructor() {
    const stamp = new Date(this.startedAt).toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19)
    this.folder = join(sessionsDir(), stamp)
    mkdirSync(this.folder, { recursive: true })
    this.logFile = createWriteStream(join(this.folder, 'reads.jsonl.gz'))
    this.log = createGzip()
    this.log.on('data', (chunk: Buffer) => (this.logBytes += chunk.length))
    this.log.pipe(this.logFile)
    this.flushTimer = setInterval(() => this.log.flush(constants.Z_SYNC_FLUSH), FLUSH_MS)
    this.writeMeta()
    log.info(`Live: recording the match to ${this.folder}`)
  }

  /** A video part started (page part number -> our file video-<n>). */
  part(p: RecordPart): void {
    if (this.closed) return
    const index = this.partList.length + 1
    const ext = p.mimeType.startsWith('video/mp4') ? 'mp4' : 'webm'
    const file = `video-${index}.${ext}`
    const stream = createWriteStream(join(this.folder, file))
    stream.on('error', (err) => log.warn('Live recording:', err.message))
    this.parts.set(p.part, { index, file, mimeType: p.mimeType, startedAt: p.startedAt, stream, timer: null })
    this.partList.push({ file, mimeType: p.mimeType, startedAt: p.startedAt })
    this.line({ part: index, file, mimeType: p.mimeType, startedAt: p.startedAt })
    this.writeMeta()
  }

  /** Whether this page part belongs to this session. */
  has(part: number): boolean {
    return this.parts.has(part)
  }

  chunk(part: number, data: Uint8Array): void {
    const p = this.parts.get(part)
    if (!p) return
    p.stream.write(data)
    this.bytes += data.length
  }

  partEnd(part: number): void {
    const p = this.parts.get(part)
    if (!p) return
    if (p.timer) clearTimeout(p.timer)
    p.stream.end()
    this.parts.delete(part)
  }

  /** One read of a frame that arrived at t. */
  read(t: number, reads: LiveReads): void {
    if (this.closed) return
    this.reads++
    this.line({ t, reads })
  }

  info(): LiveRecording {
    return {
      folder: this.folder,
      startedAt: this.startedAt,
      bytes: this.bytes + this.logBytes,
      reads: this.reads,
      parts: this.partList.length
    }
  }

  /** The match ended: close the log now, the video parts once their last pieces arrive. */
  close(): void {
    if (this.closed) return
    this.closed = true
    this.endedAt = Date.now()
    clearInterval(this.flushTimer)
    this.log.end()
    this.writeMeta()
    for (const [part, p] of this.parts) {
      p.timer = setTimeout(() => this.partEnd(part), PART_WAIT_MS)
    }
    log.info(`Live: recording ended (${this.reads} reads, ${this.partList.length} video parts)`)
  }

  /** The app is quitting: close everything now. */
  closeNow(): void {
    this.close()
    for (const part of [...this.parts.keys()]) this.partEnd(part)
  }

  private line(obj: unknown): void {
    this.log.write(JSON.stringify(obj) + '\n')
  }

  private writeMeta(): void {
    try {
      writeFileSync(
        join(this.folder, 'session.json'),
        JSON.stringify(
          { app: app.getVersion(), startedAt: this.startedAt, endedAt: this.endedAt, reads: this.reads, parts: this.partList },
          null,
          2
        )
      )
    } catch (err) {
      log.warn('Live recording:', (err as Error).message)
    }
  }
}
