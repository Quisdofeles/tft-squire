import { join } from 'node:path'
import { app, BrowserWindow, desktopCapturer, type DesktopCapturerSource, ipcMain, session } from 'electron'
import { CaptureChannels, type CaptureConfig, type CaptureFrame, type CaptureSnapshot } from '../../renderer/src/types/live'
import { log } from '../log'

// The hidden capture window: a never-shown window whose page receives the TFT window's video
// (Windows Graphics Capture, through getDisplayMedia) and sends back only the cropped regions.
//
// Only ever the TFT window: the source is looked up by the game window's handle (from the
// engine's window list), and the display-media handler hands the page that one source, never a
// screen. It runs in its own session ('live-capture'), so this handler can't affect the app's
// main window.
//
// Why a window and not the main process: Electron's main process can only take thumbnails of
// every window at once (desktopCapturer.getSources), which is heavy at full size. A page can hold
// a light live stream of one window and read a frame from it when it wants.

const PARTITION = 'live-capture'

export class CaptureWindow {
  private win: BrowserWindow | null = null
  private source: DesktopCapturerSource | null = null
  private ready: Promise<void> | null = null
  private snapshots = new Map<number, (result: CaptureSnapshot | { error: string }) => void>()
  private nextSnapshot = 1

  constructor(
    private readonly onFrame: (frame: CaptureFrame) => void,
    private readonly onError: (message: string) => void
  ) {
    ipcMain.on(CaptureChannels.frame, (event, frame: CaptureFrame) => {
      if (this.win && event.sender === this.win.webContents) this.onFrame(frame)
    })
    ipcMain.on(CaptureChannels.error, (event, message: string) => {
      if (this.win && event.sender === this.win.webContents) this.onError(String(message))
    })
    ipcMain.on(CaptureChannels.snapshotResult, (event, id: number, result: CaptureSnapshot | { error: string }) => {
      if (!this.win || event.sender !== this.win.webContents) return
      this.snapshots.get(id)?.(result)
      this.snapshots.delete(id)
    })
    const ses = session.fromPartition(PARTITION)
    // getDisplayMedia from the capture page: only ever the TFT window picked in start().
    ses.setDisplayMediaRequestHandler((_request, callback) => {
      if (this.source) callback({ video: this.source })
      else callback({})
    })
  }

  /** Finds the window's capture source by its handle (hwnd), or null if Windows doesn't list it. */
  static async findSource(hwnd: number): Promise<DesktopCapturerSource | null> {
    // thumbnailSize 0x0: just the list, no pictures of any window.
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })
    return sources.find((s) => s.id.startsWith(`window:${hwnd}:`)) ?? null
  }

  private ensureWindow(): Promise<void> {
    if (this.win && !this.win.isDestroyed() && this.ready) return this.ready
    const win = new BrowserWindow({
      show: false,
      width: 320,
      height: 240,
      skipTaskbar: true,
      focusable: false,
      webPreferences: {
        preload: join(__dirname, '../preload/capture.js'),
        partition: PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // A hidden window's timers and frames would otherwise be slowed down.
        backgroundThrottling: false
      }
    })
    this.win = win
    win.on('closed', () => {
      if (this.win === win) {
        this.win = null
        this.ready = null
      }
    })
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    this.ready =
      !app.isPackaged && devUrl
        ? win.loadURL(`${devUrl}/capture.html`)
        : win.loadFile(join(__dirname, '../renderer/capture.html'))
    return this.ready
  }

  async start(source: DesktopCapturerSource, config: CaptureConfig): Promise<void> {
    this.source = source
    await this.ensureWindow()
    log.info(`Live capture: starting on "${source.name}" at ${config.fps} fps`)
    this.win?.webContents.send(CaptureChannels.start, config)
  }

  /** Dev mode's "Save last frame": the last frame the page read, as two PNGs. */
  snapshot(): Promise<CaptureSnapshot> {
    const win = this.win
    if (!win || win.isDestroyed() || !this.source) return Promise.reject(new Error("Capture isn't running."))
    const id = this.nextSnapshot++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.snapshots.delete(id)
        reject(new Error("The capture window didn't answer."))
      }, 10000)
      this.snapshots.set(id, (result) => {
        clearTimeout(timer)
        if ('error' in result) reject(new Error(result.error))
        else resolve(result)
      })
      win.webContents.send(CaptureChannels.snapshot, id)
    })
  }

  /** The frame sent last has been read (or dropped): the page may copy the next one. */
  readDone(): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(CaptureChannels.readDone)
  }

  /** The capture page's webContents id (dev stats tell its process apart). */
  get contentsId(): number | null {
    return this.win && !this.win.isDestroyed() ? this.win.webContents.id : null
  }

  stop(): void {
    if (!this.source && !this.win) return
    this.source = null
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(CaptureChannels.stop)
  }

  /** Closes the hidden window (the app is quitting, or the user turned capture off). */
  destroy(): void {
    this.stop()
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
    this.ready = null
  }
}
