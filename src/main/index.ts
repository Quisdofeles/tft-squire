import { join } from 'node:path'
import { app, BrowserWindow, dialog, nativeTheme, shell } from 'electron'
import { handleAssetProtocol, registerAssetScheme } from './asset-protocol'
import { registerIpc } from './ipc'
import { initAutoUpdates } from './updater'

// The main process: owns windows, the file system and anything else Node can do.
// The React UI never touches these directly; it asks through window.squire (see src/preload).

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'TFT Squire',
    // Matches --color-bg-0 in tokens.css so there is no white flash before the page paints.
    backgroundColor: '#0b0c10',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.once('ready-to-show', () => win.show())

  // The page blocks closing (via beforeunload) while it has unsaved changes. Electron then asks
  // us what to do; show a native dialog. preventDefault() here means "close anyway".
  win.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['Discard changes', 'Keep editing'],
      defaultId: 1,
      cancelId: 1,
      title: 'Unsaved changes',
      message: 'You have unsaved changes in the Team Builder.',
      detail: 'Close anyway and lose them?'
    })
    if (choice === 0) event.preventDefault()
  })

  // Links that would open a new window open in the user's browser instead.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })

  // In dev, electron-vite runs a Vite dev server (with hot reload) and sets this URL.
  // In the built app we load the static files from out/renderer.
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) {
    win.loadURL(devUrl)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// The squire-asset:// image scheme has to be declared before the app is ready.
registerAssetScheme()

// Dark native title bar on Windows.
nativeTheme.themeSource = 'dark'

app.whenReady().then(() => {
  app.setAppUserModelId('com.quisdofeles.tftsquire')
  registerIpc()
  handleAssetProtocol()
  createWindow()
  initAutoUpdates()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
