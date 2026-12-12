import type { CaptureBridge, CaptureConfig, CaptureFrame } from '../types/live'

// The hidden capture window's page (never shown; src/main/live/capture.ts).
//
// The main process picks the TFT window and tells Electron to hand exactly that window to
// getDisplayMedia (Windows Graphics Capture, the same API OBS uses for window capture). This page
// then reads frames off the stream with MediaStreamTrackProcessor, which works in a hidden
// window, keeps about `fps` frames a second (the rest are closed at once), crops only the
// engine's regions on a small canvas, and sends their pixels to the main process.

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

function stop(): void {
  session++
  reader?.cancel().catch(() => undefined)
  reader = null
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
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
