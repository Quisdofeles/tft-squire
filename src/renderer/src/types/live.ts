// Live game: what the engine (engine/, a Python child process of the main process) reads from the
// TFT window. Shared by main, preload and the Live game page. The engine's JSON is passed through
// as it is; these types describe it.

/** One read: a value with how sure the engine is (0-1). Below the threshold it isn't `certain`. */
export interface LiveRead<T> {
  value: T | null
  confidence: number
  certain: boolean
  reason?: string
  /** Unsure now: the last sure value of this read in this match, if any (src/main/live/memory.ts). */
  held?: LiveHeld | null
}

/** The last sure value of a read (an item / augment: its id, with its name), and when it was read. */
export interface LiveHeld {
  value: unknown
  name: string | null
  /** ms since epoch */
  at: number
}

/** An item the engine matched: the app's item id, or an extra item (consumables). */
export interface LiveItemRead extends LiveRead<string> {
  name: string | null
  /** The runner-up, for showing what it might be instead when uncertain. */
  alternative: string | null
}

export interface LiveBenchSlot extends LiveItemRead {
  slot: number
  empty: boolean
}

export interface LiveUnit {
  /** Health bar colour: green = your unit, red = an enemy's. */
  bar: 'green' | 'red' | 'other'
  /** The bar's right end and top, as fractions of the window. */
  x: number
  y: number
  items: (LiveItemRead & { spot: number })[]
  /** Star level, from the marker at the bar's left end (bronze chevron 1, silver diamond 2, gold 3). */
  stars: LiveRead<number>
  /** Which champion it is (the engine's trained model, engine/squire_engine/champions.py): value =
   *  champion id, name, the runner-up's name. Missing from engines older than the model. */
  champion?: LiveItemRead
  /** Whose unit: green bar = mine, red = an enemy's. */
  side: 'mine' | 'enemy' | 'unknown'
  /** Where it stands. My units only: the hex on my half ([row, col], row 0 = the far row; a best
   *  guess, null in combat when it stands elsewhere) or the bench square (0-8, from the left). */
  zone: 'board' | 'bench'
  hex: [number, number] | null
  benchSlot: number | null
  /** A bench square read without a bar (combat hides the bench's bars): no bar, position, stars
   *  or items; `empty` = nothing stands there. */
  probe?: boolean
  empty?: boolean
}

/** One shop card: the champion on it (empty = bought, or the Sell panel while dragging a unit). */
export interface LiveShopSlot extends LiveItemRead {
  slot: number
  empty: boolean
  cost: number | null
}

/** One of the two level reads, without the rest. */
export interface LiveReadBrief {
  value: number | null
  confidence: number
}

export interface LiveReads {
  window: { width: number; height: number; aspectSupported: boolean }
  /** black = every crop is (nearly) black: Windows sent an empty picture. The HUD is then unsure. */
  frame: { black: boolean; brightness: number }
  /** Is the match HUD on screen (true = a match, false = none: lobby, loading; null = unsure).
   *  found = how many of its six fixed parts were matched; anchors = each one's score. */
  hud: LiveRead<boolean> & { found: number; anchors: Record<string, number | null> }
  gold: LiveRead<number>
  /** The level, read twice: "Lvl. N" bottom left (hud) and the badge on my portrait (badge). Both
   *  agree = sure; they disagree = uncertain, value = the "Lvl." one, and both are kept here. */
  level: LiveRead<number> & { hud: LiveReadBrief | null; badge: LiveReadBrief | null }
  /** XP progress, "4/20". */
  xp: LiveRead<{ current: number; needed: number }>
  /** My health: the plate left of my portrait (Tocker's Trials), else my entry in the player list. */
  health: LiveRead<number>
  /** Stage-round from the top bar, "1-7". */
  round: LiveRead<string>
  /** The top bar's timer (planning, then combat), seconds. Tocker's Trials has none. */
  timer?: LiveRead<number>
  /** The game mode, worked out from the frames (engine calibration). */
  mode?: LiveMode
  /** How the mode was told: the bottom panel's spot (seen = it was on screen) and the scores. */
  calibration?: { mode: LiveMode; panel: boolean; scores: Record<string, number> }
  /** The player list (right edge): names (any language), health, level; Double Up's teams. */
  players?: { status: string; reason?: string; entries: LivePlayerEntry[]; big: { y: number; health: LiveRead<number> } | null }
  /** A choice overlay ("Choose One") is on screen. */
  choice?: LiveRead<boolean>
  /** The game's own trait panel, left of the board (read in planning only). */
  traitPanel?: { status: string; reason?: string; traits: LiveTraitPanelRow[]; full: boolean }
  /** The game so far (engine/squire_engine/tracker.py): phase, every player, every board seen. */
  game?: LiveGame
  bench: LiveBenchSlot[]
  units: LiveUnit[]
  /** Chosen augments, left to right (the row above the sword standard). A picture several augments
   *  share (Gold Destiny / Gold Destiny+) is read as "A or B", uncertain. */
  augments: { status: 'not-built' | 'ok'; reason?: string; augments: (LiveItemRead & { slot: number })[] }
  /** The shop's 5 cards, left to right. */
  shop: { status: 'ok' | 'missing'; reason?: string; slots: LiveShopSlot[] }
  /** How long the engine took for this frame. */
  ms: number
}

export type LiveMode = 'ranked' | 'doubleup' | 'tockers'

/** One entry of the player list, as read in one frame. */
export interface LivePlayerEntry {
  /** Where it sits, window fraction. */
  y: number
  name: LiveRead<string>
  health: LiveRead<number>
  level: LiveRead<number>
  /** My own entry (my name is drawn gold). */
  me: boolean
  /** Double Up: the team's bracket colour, and which team from the top. */
  team?: 'yellow' | 'purple' | 'cyan' | 'pink' | null
  teamIndex?: number
}

/** planning: buying and moving units (boards update); combat; carousel; choice: an augment or
 *  item choice overlay; unknown: no round seen yet. */
export type LiveGamePhase = 'planning' | 'combat' | 'carousel' | 'choice' | 'unknown'

/** A unit the tracker has confirmed (read the same way a few times, in planning). */
/** An item on a unit, or an augment: a sure read, or the best guess while it's unverified (label:
 *  what it could be, for look-alikes: "Trade Sector or Trade Sector+"). */
export interface LiveTrackedMark {
  id: string | null
  certain: boolean
  label: string | null
}

export interface LiveTrackedUnit {
  /** null = a unit stands here but the model can't tell which champion (shown as unknown). */
  champion: string | null
  /** false = never read surely, but named the same way frame after frame: shown unverified. */
  certain: boolean
  stars: number
  items: LiveTrackedMark[]
  /** Board units: the hex on my half, [row, col], row 0 = the far row. */
  hex?: [number, number]
  /** Bench units: the square, 0-8 from the left. */
  slot?: number
}

export interface LiveTrackedPlayer {
  key: string
  /** As read (OCR, any language); null = not read yet (ranked never shows my own name while I
   *  look at my board: it's learnt when I scout or at a carousel). */
  name: string | null
  me: boolean
  team: string | null
  health: number | null
  level: number | null
  alive: boolean
  /** Place in the player list (sorted by health). */
  order: number
  /** Others only: their champions from the last combat recap that showed them (the game's
   *  "Damage Dealt" list after a fight with me: who fought, not where they stood). */
  seen?: { round: string | null; champions: string[]; complete: boolean } | null
  /** Mine only (other players' boards aren't tracked). */
  board?: LiveTrackedUnit[]
  bench?: LiveTrackedUnit[]
  augments?: LiveTrackedMark[]
}

export interface LiveGame {
  mode: LiveMode | null
  round: string | null
  roundType: 'pvp' | 'pve' | 'carousel' | 'augment' | null
  /** From the round number and the units on screen, never the timer (it's only shown). */
  phase: LiveGamePhase
  /** My board (or my fight) is on screen in this frame. */
  onScreen: boolean
  me: LiveTrackedPlayer
  opponents: LiveTrackedPlayer[]
  /** The last shop seen (champion ids, null = empty card). */
  shop: (string | null)[]
  /** Enemies of the current PvE round (minions and monsters, not champions). */
  minions: number
  /** Our board's traits against the game's own trait panel (planning, my board on screen). */
  traitCheck?: LiveTraitCheck | null
}

/** One row of the game's trait panel (engine traitpanel.py). count: null = not read. */
export interface LiveTraitPanelRow {
  row: number
  trait: LiveRead<string> & { name: string | null; text: string }
  count: number | null
  active: boolean
}

/** engine traitmath.py: settling = they differ, but not for long enough to say so yet. */
export interface LiveTraitCheck {
  state: 'match' | 'settling' | 'mismatch'
  diffs: { id: string; name: string; game: number; ours: number }[]
  /** Board units we can't name ("?"): a difference is expected then. */
  unknownUnits: number
  panelRows: number
  panelRead: number
  /** Every row was read: a trait of ours missing from the panel counts as a difference. */
  complete: boolean
  game: { id: string; name: string | null; count: number }[]
  /** Counts the game gives beyond my units this match (engine traitmath.BONUS_FRAMES). */
  bonus?: { id: string; name: string; count: number }[]
}

export interface LiveGameWindow {
  title: string
  width: number
  height: number
  minimized: boolean
  /** Covers its whole monitor (borderless or exclusive fullscreen). */
  fillsMonitor: boolean
}

/** One top-level window of a TFT / Riot / League process (window list only; the dev panel). */
export interface LiveWindowInfo {
  hwnd: number
  pid: number
  process: string
  title: string
  className: string
  /** Client area size. */
  width: number
  height: number
  visible: boolean
  minimized: boolean
  /** The window's DPI (96 = 100% display scaling, 120 = 125%, 144 = 150%, 168 = 175%). */
  dpi: number
  /** Hidden by Windows itself (DWM cloaked), though "visible". */
  cloaked: boolean
  /** Has an owner window (dialogs, popups). */
  owned: boolean
}

export type LiveEngineStatus ='off' | 'starting' | 'ready' | 'unavailable' | 'error'
export type LiveCaptureStatus = 'off' | 'waiting' | 'running' | 'error'

/**
 * Where the player is:
 * - closed: the TFT client isn't running.
 * - open: it runs, but without Live capture there are no pixels to tell the lobby from a match
 *   (the client process is the same in both).
 * - lobby: capture runs and the match HUD isn't on screen (lobby, loading screen).
 * - match: the match HUD is on screen.
 */
export type LivePhase = 'closed' | 'open' | 'lobby' | 'match'

export interface LiveState {
  engine: LiveEngineStatus
  engineMessage: string | null
  /** Settings > Live capture: capture by itself whenever a TFT game is detected. */
  autoCapture: boolean
  game: {
    /** The TFT client process is running (from the process list). */
    running: boolean
    window: LiveGameWindow | null
    /** When the process was first seen running (ms since epoch). */
    since: number | null
    phase: LivePhase
    /** When the current match was first seen (ms since epoch), for "Live for 00:00". */
    matchSince: number | null
    /** Diagnostics (dev panel, live-windows.log): watched processes and all their windows. */
    processes: { pid: number; name: string }[]
    windows: LiveWindowInfo[]
    /** The window picked for capture (engine/squire_engine/detect.py) and why. */
    pickedHwnd: number | null
    pickReason: string
  }
  /** The window the capture stream is on right now (null: not capturing). */
  capturedHwnd: number | null
  /** Where the window list is logged (shown in the dev panel). */
  windowLog: string
  capture: LiveCaptureStatus
  captureMessage: string | null
  reads: LiveReads | null
  /** When the reads were made (ms since epoch). */
  readAt: number | null
  /** Reads below this confidence are shown as uncertain. */
  threshold: number
  /** Test harness only: the reads come from a screenshot fixture, not the game. */
  fixture: string | null
  /** Reads a second asked of capture (LIVE_RATES; dev mode sets it, settings.json keeps it). */
  rate: number
  /** Dev mode's live stats (null until the dev panel asks for them). */
  stats: LiveStats | null
  /** Dev mode: record every match (video of the TFT window + every read), settings.json live.record. */
  record: boolean
  /** The match being recorded now, or null. */
  recording: LiveRecording | null
  /** Total size of the recorded sessions on disk (bytes), for the dev card. */
  sessionsBytes: number
}

/** A match being recorded (src/main/live/recording.ts). */
export interface LiveRecording {
  /** The session's folder (dev mode shows it). */
  folder: string
  startedAt: number
  /** Video + log written so far, bytes. */
  bytes: number
  /** Reads logged so far. */
  reads: number
  /** Video parts (a new one each time capture restarts: window change, minimise). */
  parts: number
}

/** Recording: 10 frames a second, ~6 Mbit/s (~2.7 GB an hour at 1440p). */
export const RECORD_FPS = 10
export const RECORD_BITS_PER_SECOND = 6_000_000

/** The capture rates dev mode offers, in reads a second. */
export const LIVE_RATES = [1, 2, 4, 8, 12, 24] as const
export const DEFAULT_LIVE_RATE = 2

/** One of TFT Squire's own processes in the dev stats (never the game's). */
export interface LiveProcessUsage {
  /** What it is: App (main process), Page, Capture page, GPU process, Engine, ... */
  name: string
  pid: number
  /** Share of the whole CPU (all cores = 100%), since the last sample. */
  cpu: number
  /** Working set, MB. */
  memoryMb: number
  /** Busiest GPU engine's utilisation, % (Windows' GPU counters); null = no GPU work seen. */
  gpu: number | null
}

/** Dev mode's live stats: capture and reading over the last few seconds, and what it costs. */
export interface LiveStats {
  /** Reads finished per second (the last STATS_WINDOW_S seconds). */
  readsPerSecond: number
  /** Average time the engine took per read, ms. */
  readMs: number | null
  /** Average time the capture page took to copy one frame's regions off the GPU, ms. */
  copyMs: number | null
  /** Frames skipped because the last one was still being read, per second and since capture started. */
  droppedPerSecond: number
  droppedTotal: number
  /** TFT Squire's own processes: each, and the totals. */
  processes: LiveProcessUsage[]
  cpu: number
  /** All our processes together on the busiest GPU engine type (3D, Copy, VideoDecode...). */
  gpu: number | null
  gpuEngine: string | null
  memoryMb: number
  /** Why GPU numbers are missing, if they are. */
  gpuNote: string | null
  /** When the process numbers were last sampled (ms since epoch). */
  sampledAt: number | null
}

// ---- The hidden capture window (src/main/live/capture.ts, src/renderer/src/capture/) ----------

/** What the capture page crops from each frame. */
export interface CaptureConfig {
  /** Frames per second to read (the stream is limited to this too). */
  fps: number
  /** The game window's client area inside the captured image, as fractions (windowed mode has a border). */
  client: { x: number; y: number; w: number; h: number }
  /** The engine's regions, as fractions of the client area. */
  regions: Record<string, { x: number; y: number; w: number; h: number }>
  /** Crops are scaled down so the window would be at most this tall (4K sends 1440p-sized crops). */
  maxHeight: number
  /** Dev mode's recording: the stream runs at least this fast so the video can (0 = no recording). */
  recordFps: number
}

/** Main -> capture page: record the stream (a match started with recording on). */
export interface RecordConfig {
  fps: number
  bitsPerSecond: number
}

/** One frame's crops, RGBA. width / height = the game window's client size in the capture. */
export interface CaptureFrame {
  width: number
  height: number
  /** Frames the page skipped since capture started, because the last one was still being read. */
  dropped: number
  /** How long the page took to copy this frame's regions off the GPU, ms. */
  copyMs: number
  /** When the frame arrived (ms since epoch): lines a read up with the recorded video. */
  capturedAt: number
  regions: { name: string; width: number; height: number; data: ArrayBuffer }[]
}

/** IPC between the capture page and the main process (not part of window.squire). */
export const CaptureChannels = {
  start: 'live-capture:start',
  stop: 'live-capture:stop',
  frame: 'live-capture:frame',
  error: 'live-capture:error',
  snapshot: 'live-capture:snapshot',
  snapshotResult: 'live-capture:snapshot-result',
  /** Main -> page: the frame sent last has been read (or dropped): the next one may be copied. */
  readDone: 'live-capture:read-done',
  /** Main -> page: start / stop recording the stream (dev mode's Record matches). */
  recordStart: 'live-capture:record-start',
  recordStop: 'live-capture:record-stop',
  /** Page -> main: a video part started, a piece of it, and its end. */
  recordPart: 'live-capture:record-part',
  recordChunk: 'live-capture:record-chunk',
  recordPartEnd: 'live-capture:record-part-end'
} as const

/** A video part's start (page -> main). */
export interface RecordPart {
  part: number
  mimeType: string
  /** When the recorder started (ms since epoch): the video's time 0. */
  startedAt: number
}

/** Dev mode's "Save last frame": the last frame read, as PNGs (clean, and with the regions drawn). */
export interface CaptureSnapshot {
  clean: ArrayBuffer
  regions: ArrayBuffer
  width: number
  height: number
}

/** The Live game page's "Save last frame" answer: the files written, or why nothing was. */
export type LiveFrameSave = { ok: true; files: string[] } | { ok: false; message: string }

/** What the capture preload (src/preload/capture.ts) gives the capture page, as window.squireCapture. */
export interface CaptureBridge {
  onStart: (callback: (config: CaptureConfig) => void) => void
  onStop: (callback: () => void) => void
  sendFrame: (frame: CaptureFrame) => void
  sendError: (message: string) => void
  /** Dev mode's "Save last frame": the main process asks for the last frame read. */
  onSnapshot: (callback: (id: number) => void) => void
  sendSnapshot: (id: number, result: CaptureSnapshot | { error: string }) => void
  /** The frame sent last is done with: the page may copy the next one. */
  onReadDone: (callback: () => void) => void
  /** Dev mode's recording: start / stop orders, and the video going back in pieces. */
  onRecordStart: (callback: (config: RecordConfig) => void) => void
  onRecordStop: (callback: () => void) => void
  sendRecordPart: (part: RecordPart) => void
  sendRecordChunk: (part: number, data: ArrayBuffer) => void
  sendRecordPartEnd: (part: number) => void
}
