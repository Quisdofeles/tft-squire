import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, type BrowserWindowConstructorOptions, nativeTheme, shell } from 'electron'
import { handleAssetProtocol, registerAssetScheme } from './asset-protocol'
import { assetsDir } from './paths'
import { registerIpc } from './ipc'
import { harnessUnlock } from './dev-access'
import { live } from './live'
import { initMeta, resetMeta } from './meta'
import { initAutoUpdates } from './updater'
import { loadWindowState, registerWindowIpc, setupWindow } from './window'

// The main process: owns windows, the file system and anything else Node can do.
// The React UI never touches these directly; it asks through window.squire (see src/preload).

/** Smallest window the layout is designed for (see the responsive system in tokens.css). */
const MIN_WIDTH = 1280
const MIN_HEIGHT = 720

/**
 * Dev-only test harness: `SQUIRE_HARNESS=scripts/harness/<script>.mjs` runs that script instead
 * of opening the normal window (screenshots at many window sizes, scripted UI checks). Never
 * active in the installed app. See scripts/harness/README.md.
 */
const harness = __SQUIRE_DEV__ && !app.isPackaged ? process.env['SQUIRE_HARNESS'] : undefined
if (harness && process.env['SQUIRE_USERDATA']) app.setPath('userData', resolve(process.env['SQUIRE_USERDATA']))

/**
 * One copy at a time: a second copy would start a second engine and capture window and write the
 * same files. It quits at once (before any window, engine or file) and the running copy comes to
 * the front. The harness runs its own copies (its own user data folder) and skips the lock.
 */
const firstCopy = harness ? true : app.requestSingleInstanceLock()
if (!firstCopy) app.exit(0)
let mainWindow: BrowserWindow | null = null
app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
})

/** Loads the app page into a window: the Vite dev server in dev, the built files otherwise. */
function loadApp(win: BrowserWindow, hash = ''): Promise<void> {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) return win.loadURL(devUrl + (hash ? `#${hash}` : ''))
  return win.loadFile(join(__dirname, '../renderer/index.html'), hash ? { hash } : undefined)
}

function windowOptions(extra: BrowserWindowConstructorOptions = {}): BrowserWindowConstructorOptions {
  return {
    width: 1600,
    height: 900,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    title: 'TFT Squire',
    // Matches --c-void in tokens.css so there is no white flash before the page paints.
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    // No Windows title bar: the page draws its own (components/TitleBar.tsx, src/main/window.ts).
    frame: false,
    // Taskbar / Alt+Tab icon (also in dev; the installed .exe carries the same icon).
    icon: join(assetsDir, 'brand', 'app-icon.ico'),
    ...extra,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      ...extra.webPreferences
    }
  }
}

function createWindow(): void {
  const state = loadWindowState()
  const win = new BrowserWindow(windowOptions({ x: state.x, y: state.y, width: state.width, height: state.height }))
  mainWindow = win
  setupWindow(win, state)

  win.once('ready-to-show', () => win.show())
  // The hidden capture window (src/main/live/capture.ts) must not keep the app alive.
  win.on('closed', () => live.shutdown())

  // Never let a page-level beforeunload hold the window: closing goes through the page's own
  // branded "Save this comp?" dialog instead (setupWindow's close handshake).
  win.webContents.on('will-prevent-unload', (event) => event.preventDefault())

  // Links that would open a new window open in the user's browser instead.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })

  loadApp(win)
}

// The squire-asset:// image scheme has to be declared before the app is ready.
registerAssetScheme()

// Dark native UI (scrollbar corners, the OS file picker if we ever use one).
nativeTheme.themeSource = 'dark'

app.whenReady().then(async () => {
  if (!firstCopy) return
  app.setAppUserModelId('com.quisdofeles.tftsquire')
  registerIpc()
  registerWindowIpc()
  // Start fetching the published meta data now, while the window opens. (The test harness sets
  // up its own meta sources first; it loads on the first request instead.)
  if (!harness) initMeta()
  handleAssetProtocol()

  if (harness) {
    const mod = (await import(/* @vite-ignore */ pathToFileURL(resolve(harness)).href)) as {
      default: (ctx: unknown) => Promise<void>
    }
    try {
      await mod.default({ app, BrowserWindow, windowOptions, loadApp, resetMeta, harnessUnlock })
    } catch (err) {
      console.error('Harness failed:', err)
      process.exitCode = 1
    }
    app.exit(Number(process.exitCode ?? 0))
    return
  }

  createWindow()
  initAutoUpdates()
  // Live game: starts the engine now only if Settings > Live capture is on.
  live.init()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('will-quit', () => live.shutdown())

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
