import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { app, BrowserWindow, nativeImage, session, shell } from 'electron'
import { IpcChannels } from '../../renderer/src/types/api'
import {
  type CaptureConfig,
  type CaptureFrame,
  DEFAULT_LIVE_RATE,
  LIVE_RATES,
  type LiveFrameSave,
  type LiveGameWindow,
  type LivePhase,
  type LiveReads,
  type LiveState,
  type LiveWindowInfo,
  RECORD_BITS_PER_SECOND,
  RECORD_FPS
} from '../../renderer/src/types/live'
import { isUnlocked } from '../dev-access'
import { log } from '../log'
import { CaptureWindow, type RecordSink } from './capture'
import { Engine, type EngineRegion } from './engine'
import { ReadMemory } from './memory'
import { SessionRecorder, sessionsBytes, sessionsDir } from './recording'
import { LiveStatsCollector } from './stats'
import { WindowLog, windowLogFile } from './window-log'

// Live game: in-game detection, capture and reads, owned by the main process.
//
// - Detection (always, once the engine runs): every DETECT_MS the engine looks at the process
//   list and the window list for the TFT client. Nothing inside the game is touched.
// - Capture (only with Settings > Live capture on, off by default): while TFT's window is open
//   and not minimised, the hidden capture window streams that one window and sends its regions
//   `rate` times a second (2 unless dev mode changed it: settings.json live.rate); one frame at a
//   time: while the engine reads one, newer frames are skipped (counted as dropped) before the
//   page copies anything.
// - Which window: a match opens a NEW window next to the lobby's, so capture never locks onto one.
//   Every detect lists all TFT / Riot / League windows and the engine picks one
//   (engine/squire_engine/detect.py: the newest TFT window); when the pick changes, capture moves
//   to it (a match window on its loading screen included), and back when it closes. The list is
//   written to logs/live-windows.log on every change (window-log.ts) and shown in dev mode.
// - Lobby or match (game.phase): the client process is the same in both, so only pixels can
//   tell. Each read says whether the match HUD is on screen (engine/squire_engine/hud.py). The
//   HUD seen: a match, at once. No HUD: the lobby, but a match only ends after LOBBY_AFTER_MS of
//   no HUD in a row (a carousel, a stray frame or alt-tab art never ends it). Without capture
//   (Live capture off) there are no pixels: the phase is "open" (TFT runs, lobby or match
//   unknown); with capture on but paused (window minimised), the last phase stays.
// - Dev mode's Record matches (settings.json live.record; only while dev mode is unlocked): each
//   match is saved as a video of the TFT window plus every read (recording.ts), from match start
//   to match end. The stream then runs at least RECORD_FPS; the reads keep their own rate.
// - The page gets the whole state pushed on every change (IpcChannels.liveState).
//
// The test harness never captures (it may show a screenshot fixture instead, below).

const DETECT_MS = 2000
const MAX_CAPTURE_HEIGHT = 1440
/** No HUD for this long in a row ends a match. */
const LOBBY_AFTER_MS = 30000

interface EngineWindow {
  hwnd: number
  pid: number
  process: string
  title: string
  className: string
  visible: boolean
  cloaked: boolean
  minimized: boolean
  owned: boolean
  dpi: number
  client: { x: number; y: number; width: number; height: number }
  frame: { x: number; y: number; width: number; height: number }
  fillsMonitor: boolean
}

interface DetectResult {
  running: boolean
  /** The window to capture, or null; crop = the game's place in the captured image (fractions). */
  window: (EngineWindow & { crop: CaptureConfig['client'] }) | null
  reason: string
  windows: EngineWindow[]
  processes: { pid: number; name: string }[]
}

interface Hello {
  version: string
  regions: CaptureConfig['regions']
  threshold: number
  icons: number
}

const harness = __SQUIRE_DEV__ && !app.isPackaged && Boolean(process.env['SQUIRE_HARNESS'])
/** Test harness only: show the engine's reads of this screenshot instead of capturing. */
const fixtureFile = (): string | null => (harness ? (process.env['SQUIRE_LIVE_FIXTURE'] ?? null) : null)

const settingsFile = (): string => join(app.getPath('userData'), 'settings.json')

function loadLiveSettings(): { autoCapture: boolean; rate: number; record: boolean } {
  try {
    const s = JSON.parse(readFileSync(settingsFile(), 'utf8')) as { live?: { autoCapture?: unknown; rate?: unknown; record?: unknown } }
    const rate = (LIVE_RATES as readonly unknown[]).includes(s.live?.rate) ? (s.live!.rate as number) : DEFAULT_LIVE_RATE
    return { autoCapture: s.live?.autoCapture === true, rate, record: s.live?.record === true }
  } catch {
    return { autoCapture: false, rate: DEFAULT_LIVE_RATE, record: false }
  }
}

function saveLiveSetting(patch: { autoCapture?: boolean; rate?: number; record?: boolean }): void {
  let s: Record<string, unknown> = {}
  try {
    s = JSON.parse(readFileSync(settingsFile(), 'utf8')) as Record<string, unknown>
  } catch {
    // no settings yet
  }
  s['live'] = { ...((s['live'] as object) ?? {}), ...patch }
  mkdirSync(dirname(settingsFile()), { recursive: true })
  writeFileSync(settingsFile(), JSON.stringify(s, null, 2))
}

class LiveService {
  private state: LiveState = {
    engine: 'off',
    engineMessage: null,
    autoCapture: false,
    game: {
      running: false,
      window: null,
      since: null,
      phase: 'closed',
      matchSince: null,
      processes: [],
      windows: [],
      pickedHwnd: null,
      pickReason: ''
    },
    capturedHwnd: null,
    windowLog: '',
    capture: 'off',
    captureMessage: null,
    reads: null,
    readAt: null,
    threshold: 0.7,
    fixture: null,
    rate: DEFAULT_LIVE_RATE,
    stats: null,
    record: false,
    recording: null,
    sessionsBytes: 0
  }
  private engine = new Engine((message) => this.onEngineExit(message))
  /** The last sure value of each read, shown (as unverified) while a read is unsure. */
  private memory = new ReadMemory()
  private stats = new LiveStatsCollector(
    () => this.engine.pid,
    () => this.capture?.contentsId ?? null,
    () => this.set({ stats: this.stats.snapshot() })
  )
  constructor() {
    this.engine.onUsage = (usage) => this.stats.engine(usage)
  }

  /** The window being captured, to restart capture at a new rate. */
  private capturedWindow: NonNullable<DetectResult['window']> | null = null
  private capture: CaptureWindow | null = null
  private regions: CaptureConfig['regions'] | null = null
  private timer: NodeJS.Timeout | null = null
  private capturing: { hwnd: number; width: number; height: number } | null = null
  private lastPushed = ''
  /** When the HUD was last missing with no HUD seen since (start of the current no-HUD run). */
  private noHudSince: number | null = null
  /** The captured window closed and capture moved on: the next no-HUD read ends a match at once. */
  private captureWindowClosed = false
  private windowLog = new WindowLog()
  /** The match being recorded (dev mode's Record matches), and the sessions still getting video. */
  private recorder: SessionRecorder | null = null
  private recorders = new Set<SessionRecorder>()
  private recordSink: RecordSink = {
    part: (p) => {
      if (!this.recorder) return
      this.recorder.part(p)
      this.recorders.add(this.recorder)
      this.set({ recording: this.recorder.info() })
    },
    chunk: (part, data) => {
      for (const r of this.recorders) if (r.has(part)) r.chunk(part, data)
    },
    partEnd: (part) => {
      for (const r of this.recorders) if (r.has(part)) r.partEnd(part)
    }
  }

  init(): void {
    const saved = loadLiveSettings()
    this.state.autoCapture = saved.autoCapture
    this.state.rate = saved.rate
    this.state.record = saved.record
    this.state.sessionsBytes = sessionsBytes()
    if (this.state.autoCapture) void this.ensureEngine()
  }

  getState(): LiveState {
    return this.state
  }

  start(): LiveState {
    void this.ensureEngine()
    return this.state
  }

  setAutoCapture(on: boolean): LiveState {
    this.state.autoCapture = on
    saveLiveSetting({ autoCapture: on })
    log.info(`Live capture ${on ? 'on' : 'off'}`)
    if (!on) {
      this.stopRecording()
      this.stopCapture('off')
    }
    void this.ensureEngine().then(() => this.tick())
    this.push()
    return this.state
  }

  /** Dev mode: reads a second (LIVE_RATES). Saved; a running capture restarts at the new rate. */
  setRate(rate: number): LiveState {
    if (!(LIVE_RATES as readonly number[]).includes(rate)) return this.state
    saveLiveSetting({ rate })
    log.info(`Live capture rate: ${rate} a second`)
    this.set({ rate })
    const w = this.capturedWindow
    if (w && this.capturing) void this.startCapture(w)
    return this.state
  }

  /** Dev mode: record every match (saved). Capture restarts so the stream runs fast enough. */
  setRecord(on: boolean): LiveState {
    saveLiveSetting({ record: on })
    log.info(`Live: record matches ${on ? 'on' : 'off'}`)
    this.set({ record: on, sessionsBytes: sessionsBytes() })
    if (!on) this.stopRecording()
    const w = this.capturedWindow
    if (w && this.capturing) void this.startCapture(w).then(() => this.updateRecording())
    else this.updateRecording()
    return this.state
  }

  /** Dev mode: open the sessions folder. */
  showSessions(): void {
    mkdirSync(sessionsDir(), { recursive: true })
    void shell.openPath(sessionsDir())
  }

  /** Records while: Record matches on, dev mode unlocked, a match on screen, capture running. */
  private wantRecording(): boolean {
    return this.state.record && isUnlocked() && this.state.game.phase === 'match' && this.capture !== null && !harness
  }

  private updateRecording(): void {
    if (this.wantRecording()) {
      if (this.recorder) return
      this.recorder = new SessionRecorder()
      this.capture!.recordSink = this.recordSink
      this.capture!.record({ fps: RECORD_FPS, bitsPerSecond: RECORD_BITS_PER_SECOND })
      this.set({ recording: this.recorder.info() })
    } else this.stopRecording()
  }

  private stopRecording(now = false): void {
    this.capture?.stopRecord()
    const r = this.recorder
    if (!r) return
    this.recorder = null
    if (now) r.closeNow()
    else r.close()
    // Its video's last pieces still come in for a few seconds; then it's off the list.
    setTimeout(() => {
      this.recorders.delete(r)
      this.set({ sessionsBytes: sessionsBytes() })
    }, now ? 0 : 12000)
    this.set({ recording: null, sessionsBytes: sessionsBytes() })
  }

  /** Dev mode: sample the live stats while the dev panel shows them. */
  watchStats(on: boolean): LiveState {
    this.stats.watch(on)
    this.set({ stats: this.stats.snapshot() })
    return this.state
  }

  shutdown(): void {
    this.stopRecording(true)
    this.stats.dispose()
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.capture?.destroy()
    this.engine.stop()
  }

  // ---- engine -------------------------------------------------------------------------------
  private starting: Promise<void> | null = null

  private ensureEngine(): Promise<void> {
    if (this.engine.running && this.state.engine === 'ready') return Promise.resolve()
    if (this.starting) return this.starting
    this.starting = this.startEngine().finally(() => {
      this.starting = null
    })
    return this.starting
  }

  private async startEngine(): Promise<void> {
    this.set({ engine: 'starting', engineMessage: null, windowLog: windowLogFile() })
    try {
      this.engine.start()
      // The first answer waits for the engine to load its icons (a second or two).
      const hello = await this.engine.request<Hello>('hello', {}, [], 30000)
      this.regions = hello.regions
      log.info(`Engine ${hello.version} ready (${hello.icons} item icons)`)
      this.set({ engine: 'ready', engineMessage: null, threshold: hello.threshold })
    } catch (err) {
      this.engine.stop()
      this.set({ engine: this.engine.running ? 'error' : 'unavailable', engineMessage: (err as Error).message })
      return
    }
    const fixture = fixtureFile()
    if (fixture) {
      await this.readFixture(fixture)
      return
    }
    if (!this.timer) this.timer = setInterval(() => void this.tick(), DETECT_MS)
    void this.tick()
  }

  private onEngineExit(message: string): void {
    this.stopRecording()
    this.stopCapture('off')
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.set({ engine: 'unavailable', engineMessage: message })
  }

  // ---- detection + capture decisions --------------------------------------------------------
  private async tick(): Promise<void> {
    if (!this.engine.running || this.state.engine !== 'ready') return
    let det: DetectResult
    try {
      det = await this.engine.request<DetectResult>('detect')
    } catch (err) {
      log.warn('Live detect failed:', (err as Error).message)
      return
    }
    const w = det.window
    const window: LiveGameWindow | null = w
      ? { title: w.title, width: w.client.width, height: w.client.height, minimized: w.minimized, fillsMonitor: w.fillsMonitor }
      : null
    const since = det.running ? (this.state.game.since ?? Date.now()) : null
    const g = this.state.game
    let phase: LivePhase = g.phase
    if (!det.running) phase = 'closed'
    else if (!this.state.autoCapture || harness) phase = this.state.fixture ? g.phase : 'open'
    else if (phase === 'closed') phase = 'open' // capture on: lobby / match once frames arrive
    const windows: LiveWindowInfo[] = (det.windows ?? []).map((x) => ({
      hwnd: x.hwnd,
      pid: x.pid,
      process: x.process,
      title: x.title,
      className: x.className,
      width: x.client.width,
      height: x.client.height,
      visible: x.visible,
      minimized: x.minimized,
      dpi: x.dpi,
      cloaked: x.cloaked,
      owned: x.owned
    }))
    this.set({
      game: {
        running: det.running,
        window,
        since,
        phase,
        matchSince: phase === 'match' ? g.matchSince : null,
        processes: det.processes ?? [],
        windows,
        pickedHwnd: w?.hwnd ?? null,
        pickReason: det.reason ?? ''
      }
    })
    if (!det.running) {
      this.noHudSince = null
      this.set({ reads: null, readAt: null })
    }

    const want = this.state.autoCapture && !harness && w !== null && !w.minimized && w.client.width > 0
    if (!want) {
      this.stopCapture(this.state.autoCapture && det.running ? 'waiting' : 'off')
    } else {
      const c = this.capturing
      const same = c && c.hwnd === w.hwnd && c.width === w.client.width && c.height === w.client.height
      if (!same || this.state.capture !== 'running') {
        if (c && c.hwnd !== w.hwnd) {
          // Moving to another window (a match window opened, or the one captured closed).
          const closed = !windows.some((x) => x.hwnd === c.hwnd)
          log.info(`Live capture: moving to window ${w.hwnd} (${w.process}, "${w.title}"): ${det.reason}${closed ? '; the last one closed' : ''}`)
          this.noHudSince = null
          this.captureWindowClosed = closed
        }
        await this.startCapture(w)
      }
    }
    // The game closed (or capture went off) mid-match: the recording ends with it.
    if (this.recorder) this.updateRecording()
    this.logWindows()
  }

  private logWindows(): void {
    const g = this.state.game
    this.windowLog.write({
      phase: g.phase,
      processes: g.processes,
      windows: g.windows,
      pickedHwnd: g.pickedHwnd,
      pickReason: g.pickReason,
      capturedHwnd: this.state.capturedHwnd
    })
  }

  private async startCapture(w: NonNullable<DetectResult['window']>): Promise<void> {
    if (!this.regions) return
    const source = await CaptureWindow.findSource(w.hwnd)
    if (!source) {
      this.set({ capture: 'error', captureMessage: "Windows didn't offer the TFT window for capture." })
      return
    }
    // The captured image is the window as drawn (its frame bounds); the game is its client area.
    // The engine works out where (detect.py client_in_frame), in real pixels at any display scaling.
    const config: CaptureConfig = {
      fps: this.state.rate,
      recordFps: this.state.record && isUnlocked() ? RECORD_FPS : 0,
      client: w.crop,
      regions: this.regions,
      maxHeight: MAX_CAPTURE_HEIGHT
    }
    this.capture ??= new CaptureWindow(
      (frame) => void this.onFrame(frame),
      (message) => {
        log.warn('Live capture:', message)
        this.capturing = null
        this.set({ capture: 'error', captureMessage: message, capturedHwnd: null })
      }
    )
    this.capturing = { hwnd: w.hwnd, width: w.client.width, height: w.client.height }
    this.capturedWindow = w
    this.stats.captureStarted()
    log.info(`Live capture: window ${w.client.width}x${w.client.height} at ${Math.round((w.dpi / 96) * 100)}% scaling, game area ${JSON.stringify(w.crop)}`)
    this.set({ capture: 'running', captureMessage: null, capturedHwnd: w.hwnd })
    try {
      await this.capture.start(source, config)
    } catch (err) {
      this.capturing = null
      this.set({ capture: 'error', captureMessage: (err as Error).message, capturedHwnd: null })
    }
  }

  private stopCapture(status: 'off' | 'waiting'): void {
    if (this.capturing) log.info('Live capture: stopped')
    this.capturing = null
    this.capturedWindow = null
    this.capture?.stop()
    if (this.state.capture !== status || this.state.captureMessage || this.state.capturedHwnd !== null)
      this.set({ capture: status, captureMessage: null, capturedHwnd: null })
  }

  private async onFrame(frame: CaptureFrame): Promise<void> {
    this.stats.frame(frame.dropped)
    try {
      // The engine busy with a detect: drop this one. Frames are only worth anything new.
      if (!this.capturing || this.engine.isBusy) {
        this.stats.drop()
        return
      }
      const regions: EngineRegion[] = frame.regions.map((r) => ({ ...r, data: new Uint8Array(r.data) }))
      await this.read(frame.width, frame.height, regions, frame.copyMs, frame.capturedAt)
    } finally {
      // The page copies nothing new until now (back-pressure: see src/renderer/src/capture/main.ts).
      this.capture?.readDone()
    }
  }

  private async read(width: number, height: number, regions: EngineRegion[], copyMs = 0, capturedAt = Date.now()): Promise<void> {
    try {
      const reads = this.memory.apply(await this.engine.request<LiveReads>('read', { width, height }, regions), Date.now())
      this.stats.read(reads.ms, copyMs)
      this.updatePhase(reads)
      if (this.recorder) {
        this.recorder.read(capturedAt, reads)
        this.set({ reads, readAt: Date.now(), stats: this.stats.snapshot(), recording: this.recorder.info() })
      } else this.set({ reads, readAt: Date.now(), stats: this.stats.snapshot() })
    } catch (err) {
      log.warn('Live read failed:', (err as Error).message)
    }
  }

  private lastSaved: string | null = null

  /** Dev mode's "Save last frame": two PNGs of the last frame read, in %APPDATA%\TFT Squire\live-frames. */
  async saveFrame(): Promise<LiveFrameSave> {
    if (!this.capture || !this.capturing) return { ok: false, message: 'Nothing is being captured: start TFT with Live capture on.' }
    try {
      const shot = await this.capture.snapshot()
      const dir = join(app.getPath('userData'), 'live-frames')
      mkdirSync(dir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19)
      const clean = join(dir, `frame-${stamp}.png`)
      const regions = join(dir, `frame-${stamp}-regions.png`)
      writeFileSync(clean, Buffer.from(shot.clean))
      writeFileSync(regions, Buffer.from(shot.regions))
      this.lastSaved = regions
      log.info(`Live: saved frame ${shot.width}x${shot.height} to ${clean}`)
      return { ok: true, files: [clean, regions] }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  showSavedFrame(): void {
    if (this.lastSaved) shell.showItemInFolder(this.lastSaved)
  }

  /** Lobby or match from one read's HUD verdict (see the top of this file). */
  private updatePhase(reads: LiveReads): void {
    const g = this.state.game
    if (!g.running && !this.state.fixture) return
    const now = Date.now()
    const hud = reads.hud?.value ?? null
    let phase = g.phase
    if (hud === true) {
      this.noHudSince = null
      this.captureWindowClosed = false
      phase = 'match'
    } else if (hud === false) {
      this.noHudSince ??= now
      // The match's own window closing ends it at once; otherwise wait out carousels and stray frames.
      if (phase !== 'match' || this.captureWindowClosed || now - this.noHudSince >= LOBBY_AFTER_MS) phase = 'lobby'
      this.captureWindowClosed = false
    } // null (unsure): keep what we knew
    if (phase === g.phase) return
    // A match starting or ending: nothing remembered carries over (here, nor in the engine's
    // game tracker: the players and boards it has seen).
    this.memory.clear()
    if (this.engine.running) this.engine.request('reset').catch(() => undefined)
    log.info(`Live: ${phase === 'match' ? 'match started' : g.phase === 'match' ? 'match ended' : phase}`)
    this.set({ game: { ...g, phase, matchSince: phase === 'match' ? now : null } })
    this.updateRecording()
  }

  /** Test harness: crop a screenshot like the capture page does and read it once. */
  private async readFixture(file: string): Promise<void> {
    if (!this.regions) return
    const img = nativeImage.createFromPath(file)
    const { width, height } = img.getSize()
    const regions: EngineRegion[] = []
    for (const [name, r] of Object.entries(this.regions)) {
      const rect = {
        x: Math.floor(r.x * width),
        y: Math.floor(r.y * height),
        width: Math.ceil((r.x + r.w) * width) - Math.floor(r.x * width),
        height: Math.ceil((r.y + r.h) * height) - Math.floor(r.y * height)
      }
      const part = img.crop(rect)
      const size = part.getSize()
      // nativeImage bitmaps are BGRA on Windows; the engine takes RGBA.
      const data = new Uint8Array(part.toBitmap())
      for (let i = 0; i < data.length; i += 4) {
        const b = data[i]!
        data[i] = data[i + 2]!
        data[i + 2] = b
      }
      regions.push({ name, width: size.width, height: size.height, data })
    }
    this.set({ fixture: basename(file) })
    // A fake window list for the dev panel (scripts/harness/fixtures/live-windows.json).
    const fake = process.env['SQUIRE_LIVE_WINDOWS']
    if (fake) {
      const d = JSON.parse(readFileSync(fake, 'utf8')) as Pick<LiveState['game'], 'processes' | 'windows' | 'pickedHwnd' | 'pickReason'>
      this.set({ game: { ...this.state.game, ...d }, capturedHwnd: d.pickedHwnd })
    }
    // The engine's tracker shows a unit once it's been read the same way a few times, and combat
    // takes a few frames to tell (engine/squire_engine/tracker.py CONFIRM, COMBAT_SEEN; the match
    // start resets it after the first read): read the still picture that often.
    for (let i = 0; i < 8; i++) await this.read(width, height, regions)
  }

  // ---- state --------------------------------------------------------------------------------
  private set(patch: Partial<LiveState>): void {
    this.state = { ...this.state, ...patch }
    this.push()
  }

  private push(): void {
    const json = JSON.stringify(this.state)
    if (json === this.lastPushed) return
    this.lastPushed = json
    // The app's own windows (default session); never the hidden capture window.
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && win.webContents.session === session.defaultSession) win.webContents.send(IpcChannels.liveState, this.state)
    }
  }
}

export const live = new LiveService()
