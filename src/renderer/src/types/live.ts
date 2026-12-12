// Live game: what the engine (engine/, a Python child process of the main process) reads from the
// TFT window. Shared by main, preload and the Live game page. The engine's JSON is passed through
// as it is; these types describe it.

/** One read: a value with how sure the engine is (0-1). Below the threshold it isn't `certain`. */
export interface LiveRead<T> {
  value: T | null
  confidence: number
  certain: boolean
  reason?: string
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
  /** My health, on the plate left of my portrait (Tocker's Trials layout). */
  health: LiveRead<number>
  /** Stage-round from the top bar, "1-7". */
  round: LiveRead<string>
  bench: LiveBenchSlot[]
  units: LiveUnit[]
  augments: { status: 'not-built' | 'ok'; reason?: string; augments: LiveItemRead[] }
  /** How long the engine took for this frame. */
  ms: number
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
}

/** One frame's crops, RGBA. width / height = the game window's client size in the capture. */
export interface CaptureFrame {
  width: number
  height: number
  regions: { name: string; width: number; height: number; data: ArrayBuffer }[]
}

/** IPC between the capture page and the main process (not part of window.squire). */
export const CaptureChannels = {
  start: 'live-capture:start',
  stop: 'live-capture:stop',
  frame: 'live-capture:frame',
  error: 'live-capture:error',
  snapshot: 'live-capture:snapshot',
  snapshotResult: 'live-capture:snapshot-result'
} as const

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
}
