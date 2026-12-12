import type { CaptureBridge, CaptureConfig, CaptureFrame, CaptureSnapshot } from '../types/live'

// The hidden capture window's page (never shown; src/main/live/capture.ts).
//
// The main process picks the TFT window and tells Electron to hand exactly that window to
// getDisplayMedia (Windows Graphics Capture, the same API OBS uses for window capture). This page
// then reads frames off the stream with MediaStreamTrackProcessor, which works in a hidden
// window, keeps about `fps` frames a second (the rest are closed at once), crops only the
// engine's regions on a small canvas, and sends their pixels to the main process.
//
// Dev mode's "Save last frame": the page keeps a copy of the last frame it sent (one frame, in
// memory) and only when the main process asks (the button's click) turns it into two PNGs: the
// frame as captured, and the same frame with the game's area and every crop region drawn on it.

// WebCodecs' MediaStreamTrackProcessor (Chromium) isn't in TypeScript's DOM types yet.
declare class MediaStreamTrackProcessor {
  constructor(init: { track: MediaStreamTrack })
  readonly readable: ReadableStream<VideoFrame>
}

declare global {
  interface Window {
    squireCapture: CaptureBridge
  }
}

const bridge = window.squireCapture
let stream: MediaStream | null = null
let reader: ReadableStreamDefaultReader<VideoFrame> | null = null
let session = 0
/** The last frame whose crops were sent, with the config they were cut with. */
let lastRead: { frame: VideoFrame; config: CaptureConfig } | null = null

// Debug drawing only (saved PNGs, never shown in the app): the game's area and the crop regions.
// Not from tokens.css: this page loads no CSS at all (its CSP is default-src 'none').
const CLIENT_STROKE = '#00e5ff'
const REGION_STROKE = '#ffd400'
const LABEL_FILL = 'rgba(0, 0, 0, 0.7)'

function stop(): void {
  session++
  reader?.cancel().catch(() => undefined)
  reader = null
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
  lastRead?.frame.close()
  lastRead = null
}

async function snapshot(): Promise<CaptureSnapshot> {
  if (!lastRead) throw new Error('No frame has been read yet.')
  const { frame, config } = lastRead
  const w = frame.displayWidth
  const h = frame.displayHeight
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No canvas.')
  ctx.drawImage(frame, 0, 0, w, h)
  const clean = await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()
  const cx = config.client.x * w
  const cy = config.client.y * h
  const cw = config.client.w * w
  const ch = config.client.h * h
  const line = Math.max(2, Math.round(h / 480))
  ctx.lineWidth = line
  ctx.strokeStyle = CLIENT_STROKE
  ctx.strokeRect(cx, cy, cw, ch)
  ctx.font = `${Math.max(12, Math.round(h / 90))}px sans-serif`
  ctx.textBaseline = 'top'
  for (const [name, r] of Object.entries(config.regions)) {
    const x = cx + r.x * cw
    const y = cy + r.y * ch
    ctx.strokeStyle = REGION_STROKE
    ctx.strokeRect(x, y, r.w * cw, r.h * ch)
    const tw = ctx.measureText(name).width + line * 4
    const th = Math.max(12, Math.round(h / 90)) + line * 2
    ctx.fillStyle = LABEL_FILL
    ctx.fillRect(x, y, tw, th)
    ctx.fillStyle = REGION_STROKE
    ctx.fillText(name, x + line * 2, y + line)
  }
  const regions = await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()
  return { clean, regions, width: w, height: h }
}

function crop(frame: VideoFrame, config: CaptureConfig): CaptureFrame {
  const vw = frame.displayWidth
  const vh = frame.displayHeight
  // The game's client area inside the captured image (a windowed game has a border around it).
  const cx = config.client.x * vw
  const cy = config.client.y * vh
  const cw = config.client.w * vw
  const ch = config.client.h * vh
  const scale = Math.min(1, config.maxHeight / ch)
  const regions: CaptureFrame['regions'] = []
  for (const [name, r] of Object.entries(config.regions)) {
    const sx = cx + r.x * cw
    const sy = cy + r.y * ch
    const sw = r.w * cw
    const sh = r.h * ch
    const dw = Math.max(1, Math.round(sw * scale))
    const dh = Math.max(1, Math.round(sh * scale))
    const canvas = new OffscreenCanvas(dw, dh)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) continue
    ctx.drawImage(frame, sx, sy, sw, sh, 0, 0, dw, dh)
    regions.push({ name, width: dw, height: dh, data: ctx.getImageData(0, 0, dw, dh).data.buffer as ArrayBuffer })
  }
  return { width: Math.round(cw), height: Math.round(ch), regions }
}

async function start(config: CaptureConfig): Promise<void> {
  stop()
  const mine = ++session
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: config.fps, max: config.fps } },
      audio: false
    })
  } catch (err) {
    bridge.sendError(`Couldn't capture the TFT window (${(err as Error).message}).`)
    return
  }
  if (mine !== session) return
  const track = stream.getVideoTracks()[0]
  if (!track) {
    bridge.sendError("Couldn't capture the TFT window (no video).")
    return
  }
  track.addEventListener('ended', () => {
    if (mine === session) bridge.sendError('The TFT window capture ended.')
  })
  reader = new MediaStreamTrackProcessor({ track }).readable.getReader()
  const interval = 1000 / config.fps
  let last = -Infinity
  while (mine === session && reader) {
    let result: ReadableStreamReadResult<VideoFrame>
    try {
      result = await reader.read()
    } catch {
      break
    }
    if (result.done) break
    const frame = result.value
    try {
      const now = performance.now()
      if (now - last >= interval * 0.9) {
        last = now
        bridge.sendFrame(crop(frame, config))
        lastRead?.frame.close()
        lastRead = { frame: frame.clone(), config }
      }
    } catch (err) {
      bridge.sendError(`Capture failed (${(err as Error).message}).`)
    } finally {
      frame.close()
    }
  }
}

bridge.onStart((config) => void start(config))
bridge.onStop(stop)
bridge.onSnapshot((id) => {
  snapshot().then(
    (result) => bridge.sendSnapshot(id, result),
    (err: Error) => bridge.sendSnapshot(id, { error: err.message })
  )
})
