import type { CaptureBridge, CaptureConfig, CaptureFrame, CaptureSnapshot, RecordConfig } from '../types/live'

// The hidden capture window's page (never shown; src/main/live/capture.ts).
//
// The main process picks the TFT window and tells Electron to hand exactly that window to
// getDisplayMedia (Windows Graphics Capture, the same API OBS uses for window capture). This page
// then reads frames off the stream with MediaStreamTrackProcessor, which works in a hidden
// window and keeps about `fps` frames a second (the rest are closed at once).
//
// Copying off the GPU: a captured frame is a GPU texture. Each kept frame is drawn ONCE onto one
// GPU-backed canvas (scaled down there to 1440p-equivalent on a 4K window), and only each
// region's rectangle is read back to the CPU (getImageData). Measured on a 2560 x 1440 frame:
// ~9 ms, against ~120 ms for the old way (a canvas per region, every one pulling the whole frame
// off the GPU again). The regions are ~63% of the frame (the board alone ~58%).
//
// Back-pressure: one frame at a time. While the main process is still reading the last frame
// (the engine), new frames are closed without any copying and counted as dropped; the main
// process says when it's done (onReadDone).
//
// Dev mode's "Save last frame": the page keeps a copy of the last frame it sent (one frame, in
// memory) and only when the main process asks (the button's click) turns it into two PNGs: the
// frame as captured, and the same frame with the game's area and every crop region drawn on it.
//
// Dev mode's match recording: while the main process says so, a MediaRecorder (Chromium's own
// encoder, on the GPU where it can) records a copy of the same stream at RECORD_FPS and sends the
// video in one-second pieces; the main process writes the file. Each capture start is a new part
// (the window changed, or it was minimised); the parts' start times line them up with the reads.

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
/** A frame has been sent and not yet read: copy nothing new until the main process says so. */
let waiting = false
let dropped = 0
/** The one canvas frames are drawn on (GPU-backed: no willReadFrequently), reused while its size fits. */
let canvas: OffscreenCanvas | null = null
// Debug drawing only (saved PNGs, never shown in the app): the game's area and the crop regions.
// Not from tokens.css: this page loads no CSS at all (its CSP is default-src 'none').
const CLIENT_STROKE = '#00e5ff'
const REGION_STROKE = '#ffd400'
const LABEL_FILL = 'rgba(0, 0, 0, 0.7)'

/** Containers / codecs to record in, best first (H.264 is encoded on the GPU on most PCs). */
const RECORD_TYPES = ['video/mp4;codecs=avc1.640033', 'video/webm;codecs=h264', 'video/webm;codecs=vp9', 'video/webm']
/** Recording asked for (null = off), and the recorder of the current part. */
let recordConfig: RecordConfig | null = null
let recorder: MediaRecorder | null = null
let recordPart = 0

function startRecorder(): void {
  stopRecorder()
  const source = stream?.getVideoTracks()[0]
  if (!recordConfig || !source) return
  const track = source.clone()
  // The stream may run faster (the read rate): the video only needs RECORD_FPS.
  track.applyConstraints({ frameRate: { max: recordConfig.fps } }).catch(() => undefined)
  const mimeType = RECORD_TYPES.find((t) => MediaRecorder.isTypeSupported(t))
  if (!mimeType) {
    track.stop()
    bridge.sendError("Can't record: no video format is supported.")
    return
  }
  const part = ++recordPart
  const rec = new MediaRecorder(new MediaStream([track]), { mimeType, videoBitsPerSecond: recordConfig.bitsPerSecond })
  // Pieces go out in order: each waits for the one before it.
  let queue = Promise.resolve()
  rec.ondataavailable = (e: BlobEvent) => {
    if (e.data.size === 0) return
    queue = queue.then(async () => bridge.sendRecordChunk(part, await e.data.arrayBuffer()))
  }
  rec.onstart = () => bridge.sendRecordPart({ part, mimeType, startedAt: Date.now() })
  rec.onstop = () => {
    track.stop()
    void queue.then(() => bridge.sendRecordPartEnd(part))
  }
  rec.onerror = () => bridge.sendError('Recording failed.')
  rec.start(1000)
  recorder = rec
}

function stopRecorder(): void {
  if (recorder && recorder.state !== 'inactive') recorder.stop()
  recorder = null
}

function stop(): void {
  stopRecorder()
  session++
  reader?.cancel().catch(() => undefined)
  reader = null
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
  lastRead?.frame.close()
  lastRead = null
  waiting = false
  dropped = 0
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
  const t0 = performance.now()
  const vw = frame.displayWidth
  const vh = frame.displayHeight
  // The game's client area inside the captured image (a windowed game has a border around it).
  const cx = config.client.x * vw
  const cy = config.client.y * vh
  const cw = config.client.w * vw
  const ch = config.client.h * vh
  const scale = Math.min(1, config.maxHeight / ch)
  // The client area, drawn once on the GPU at the size the engine wants.
  const dw = Math.max(1, Math.round(cw * scale))
  const dh = Math.max(1, Math.round(ch * scale))
  if (!canvas || canvas.width !== dw || canvas.height !== dh) canvas = new OffscreenCanvas(dw, dh)
  const ctx = canvas.getContext('2d')
  const regions: CaptureFrame['regions'] = []
  if (ctx) {
    ctx.drawImage(frame, cx, cy, cw, ch, 0, 0, dw, dh)
    // Only each region's rectangle comes back to the CPU.
    for (const [name, r] of Object.entries(config.regions)) {
      const x = Math.min(dw - 1, Math.floor(r.x * dw))
      const y = Math.min(dh - 1, Math.floor(r.y * dh))
      const w = Math.max(1, Math.min(dw - x, Math.round(r.w * dw)))
      const h = Math.max(1, Math.min(dh - y, Math.round(r.h * dh)))
      regions.push({ name, width: w, height: h, data: ctx.getImageData(x, y, w, h).data.buffer as ArrayBuffer })
    }
  }
  return {
    width: Math.round(cw),
    height: Math.round(ch),
    regions,
    dropped,
    copyMs: Math.round((performance.now() - t0) * 10) / 10,
    capturedAt: Date.now()
  }
}

async function start(config: CaptureConfig): Promise<void> {
  stop()
  const mine = ++session
  try {
    // Recording needs the stream at least as fast as the video; the read loop keeps its own rate.
    const fps = Math.max(config.fps, config.recordFps)
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: fps, max: fps } },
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
  if (recordConfig) startRecorder()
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
        if (waiting) {
          // Still reading the last one: skip this frame before any copying.
          dropped++
        } else {
          waiting = true
          bridge.sendFrame(crop(frame, config))
          lastRead?.frame.close()
          lastRead = { frame: frame.clone(), config }
        }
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
bridge.onReadDone(() => {
  waiting = false
})
bridge.onRecordStart((config) => {
  recordConfig = config
  if (stream) startRecorder()
})
bridge.onRecordStop(() => {
  recordConfig = null
  stopRecorder()
})
bridge.onSnapshot((id) => {
  snapshot().then(
    (result) => bridge.sendSnapshot(id, result),
    (err: Error) => bridge.sendSnapshot(id, { error: err.message })
  )
})
