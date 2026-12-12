import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { cpus } from 'node:os'
import { app, webContents } from 'electron'
import type { LiveProcessUsage, LiveStats } from '../../renderer/src/types/live'
import { log } from '../log'

// Dev mode's live stats (Live game page, Capture card): how fast capture and reading really go,
// and what TFT Squire's OWN processes cost. Nothing here looks at the game's process.
//
// - Reads a second, read time, copy time and dropped frames: counted where frames flow
//   (src/main/live/index.ts calls frame() / read() / drop()), over the last WINDOW_MS.
// - CPU and memory: Electron's app.getAppMetrics() for every process of the app (main, pages,
//   the hidden capture page, the GPU process, utilities), and the engine's own numbers, which it
//   sends with every answer (engine/squire_engine/__main__.py own_usage).
// - GPU: Windows' per-process GPU counters (what Task Manager's GPU column uses), asked only for
//   our own process ids through Windows' built-in typeperf, and only while the stats are watched.
//
// Sampling runs only while the dev panel shows the stats (watch(true)); it costs a little itself.

const WINDOW_MS = 10000
const SAMPLE_MS = 2000

interface Usage {
  cpu: number
  memory: number
}

/** The busiest GPU engine type across our processes, from a long-running typeperf. */
class GpuSampler {
  private proc: ChildProcessWithoutNullStreams | null = null
  private pids = ''
  private columns: { pid: number; engine: string }[] = []
  private buffer = ''
  /** Latest sample: per pid, per engine type, the summed utilisation. */
  latest: Map<number, Map<string, number>> | null = null
  note: string | null = 'Starting…'

  update(pids: number[]): void {
    const key = [...pids].sort((a, b) => a - b).join(',')
    if (key === this.pids && this.proc) return
    this.stop()
    this.pids = key
    if (process.platform !== 'win32') {
      this.note = 'GPU counters need Windows.'
      return
    }
    // One counter path per own process: only instances named after our pids are ever read.
    const paths = pids.map((pid) => `\\GPU Engine(pid_${pid}_*)\\Utilization Percentage`)
    const proc = spawn('typeperf', [...paths, '-si', String(SAMPLE_MS / 1000)], { windowsHide: true })
    this.proc = proc
    this.note = null
    proc.stdout.setEncoding('utf8')
    proc.stdout.on('data', (chunk: string) => this.onData(chunk))
    proc.on('error', () => {
      this.note = "Windows' GPU counters aren't available."
    })
    proc.on('exit', () => {
      if (this.proc === proc) {
        this.proc = null
        // typeperf stops when a process it watches goes away, or has no GPU counters yet: try
        // again with the next sample's process list.
        this.pids = ''
        this.note ??= 'GPU counters restarting…'
      }
    })
  }

  private onData(chunk: string): void {
    this.buffer += chunk
    let nl: number
    while ((nl = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, nl).trim()
      this.buffer = this.buffer.slice(nl + 1)
      if (!line.startsWith('"')) continue
      const cells = line.split('","').map((c) => c.replace(/^"|"$/g, ''))
      if (cells[0]?.startsWith('(PDH-CSV')) {
        // Header: which pid and engine type each column is.
        this.columns = cells.slice(1).map((c) => {
          const m = /pid_(\d+)_.*engtype_([^)]+)\)/.exec(c)
          return { pid: m ? Number(m[1]) : 0, engine: m ? m[2]! : '?' }
        })
        continue
      }
      const sample = new Map<number, Map<string, number>>()
      cells.slice(1).forEach((v, i) => {
        const col = this.columns[i]
        const value = Number(v)
        if (!col || !Number.isFinite(value)) return
        const per = sample.get(col.pid) ?? new Map<string, number>()
        per.set(col.engine, (per.get(col.engine) ?? 0) + value)
        sample.set(col.pid, per)
      })
      this.latest = sample
    }
  }

  stop(): void {
    this.proc?.kill()
    this.proc = null
    this.latest = null
    this.columns = []
    this.buffer = ''
  }
}

export class LiveStatsCollector {
  private reads: { at: number; engineMs: number; copyMs: number }[] = []
  private drops: number[] = []
  private droppedTotal = 0
  private pageDropped = 0
  private engineUsage: { at: number; usage: Usage } | null = null
  private engineCpu: { cpu: number; at: number } | null = null
  private processes: LiveProcessUsage[] = []
  private sampledAt: number | null = null
  private timer: NodeJS.Timeout | null = null
  private gpu = new GpuSampler()
  private cores = Math.max(1, cpus().length)

  constructor(
    private readonly enginePid: () => number | null,
    private readonly captureContentsId: () => number | null,
    private readonly onChange: () => void
  ) {}

  get watching(): boolean {
    return this.timer !== null
  }

  watch(on: boolean): void {
    if (on && !this.timer) {
      this.sample()
      this.timer = setInterval(() => this.sample(), SAMPLE_MS)
    } else if (!on && this.timer) {
      clearInterval(this.timer)
      this.timer = null
      this.gpu.stop()
    }
  }

  /** Capture started: the page's dropped count starts again from 0. */
  captureStarted(): void {
    this.pageDropped = 0
  }

  /** A frame arrived from the capture page (its own dropped count is cumulative). */
  frame(pageDropped: number): void {
    const now = Date.now()
    for (let i = this.pageDropped; i < pageDropped; i++) this.drops.push(now)
    this.droppedTotal += Math.max(0, pageDropped - this.pageDropped)
    this.pageDropped = pageDropped
  }

  /** A frame the main process couldn't pass on (the engine busy with a detect). */
  drop(): void {
    this.drops.push(Date.now())
    this.droppedTotal++
  }

  read(engineMs: number, copyMs: number): void {
    this.reads.push({ at: Date.now(), engineMs, copyMs })
  }

  /** The engine's own CPU time and memory, sent with each of its answers. */
  engine(usage: Usage | undefined): void {
    if (usage) this.engineUsage = { at: Date.now(), usage }
  }

  private sample(): void {
    const now = Date.now()
    const labels = new Map<number, string>()
    const capture = this.captureContentsId()
    for (const wc of webContents.getAllWebContents()) {
      if (wc.isDestroyed()) continue
      labels.set(wc.getOSProcessId(), wc.id === capture ? 'Capture page' : 'Page')
    }
    const list: LiveProcessUsage[] = []
    for (const m of app.getAppMetrics()) {
      const name =
        m.type === 'Browser' ? 'App (main process)' : m.type === 'GPU' ? 'GPU process' : m.type === 'Tab' ? (labels.get(m.pid) ?? 'Page') : m.name ?? m.type
      list.push({ name, pid: m.pid, cpu: m.cpu.percentCPUUsage / this.cores, memoryMb: m.memory.workingSetSize / 1024, gpu: null })
    }
    const pid = this.enginePid()
    if (pid && this.engineUsage) {
      const u = this.engineUsage
      let cpu = 0
      if (this.engineCpu && u.at > this.engineCpu.at) cpu = ((u.usage.cpu - this.engineCpu.cpu) / ((u.at - this.engineCpu.at) / 1000) / this.cores) * 100
      this.engineCpu = { cpu: u.usage.cpu, at: u.at }
      list.push({ name: 'Engine (reader)', pid, cpu: Math.max(0, cpu), memoryMb: u.usage.memory / 1048576, gpu: null })
    }
    this.gpu.update(list.map((p) => p.pid))
    const latest = this.gpu.latest
    if (latest) {
      for (const p of list) {
        const per = latest.get(p.pid)
        p.gpu = per ? Math.max(...per.values()) : null
      }
    }
    this.processes = list
    this.sampledAt = now
    this.onChange()
  }

  /** The stats to show, or null when nobody watches. */
  snapshot(): LiveStats | null {
    if (!this.timer) return null
    const now = Date.now()
    this.reads = this.reads.filter((r) => now - r.at <= WINDOW_MS)
    this.drops = this.drops.filter((t) => now - t <= WINDOW_MS)
    const span = WINDOW_MS / 1000
    const avg = (xs: number[]): number | null => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null)
    // GPU across all our processes: per engine type summed, the busiest type.
    let gpu: number | null = null
    let gpuEngine: string | null = null
    const latest = this.gpu.latest
    if (latest) {
      const byType = new Map<string, number>()
      for (const per of latest.values()) for (const [t, v] of per) byType.set(t, (byType.get(t) ?? 0) + v)
      for (const [t, v] of byType) {
        if (gpu === null || v > gpu) {
          gpu = v
          gpuEngine = t
        }
      }
    }
    return {
      readsPerSecond: Math.round((this.reads.length / span) * 10) / 10,
      readMs: avg(this.reads.map((r) => r.engineMs)),
      copyMs: avg(this.reads.map((r) => r.copyMs).filter((v) => v > 0)),
      droppedPerSecond: Math.round((this.drops.length / span) * 10) / 10,
      droppedTotal: this.droppedTotal,
      processes: this.processes,
      cpu: this.processes.reduce((a, p) => a + p.cpu, 0),
      gpu,
      gpuEngine,
      memoryMb: this.processes.reduce((a, p) => a + p.memoryMb, 0),
      gpuNote: latest ? null : this.gpu.note ?? 'Waiting for the first GPU sample…',
      sampledAt: this.sampledAt
    }
  }

  dispose(): void {
    this.watch(false)
    log.info('Live stats: stopped')
  }
}
