import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, screen } from 'electron'
import { log } from './log'
import { IpcChannels } from '../renderer/src/types/api'

// The app window is frameless: no Windows title bar. The page draws its own (TitleBar.tsx) with
// a drag region and minimize / maximize / close buttons that call the handlers below.
// What Windows still gives a frameless window here: resizing from every edge and corner,
// Aero Snap (drag to the screen edges, Win+arrows, Win+Z), and double-click on the drag region
// to maximize. The snap-layouts flyout that appears when hovering the native maximize button
// only exists for the native button, so our own maximize button doesn't show it.
//
// Size and position are remembered in <userData>/window-state.json.
//
// Closing: the page may have unsaved work (Team builder). So a close request (our ×, Alt+F4,
// the taskbar) is held, the page is asked (window:close-requested), and it answers with
// confirm or cancel. If the page doesn't acknowledge within a moment (hung, still loading),
// the window just closes.

interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}

const DEFAULT_STATE: WindowState = { width: 1600, height: 900, maximized: false }
const ACK_TIMEOUT_MS = 1500

const stateFile = (): string => join(app.getPath('userData'), 'window-state.json')

/** Saved size / position, if it still fits on a connected screen. */
export function loadWindowState(): WindowState {
  try {
    const s = JSON.parse(readFileSync(stateFile(), 'utf-8')) as WindowState
    if (!(s.width > 0 && s.height > 0)) return DEFAULT_STATE
    if (s.x !== undefined && s.y !== undefined) {
      const area = screen.getDisplayMatching({ x: s.x, y: s.y, width: s.width, height: s.height }).workArea
      const visible = s.x < area.x + area.width - 100 && s.x + s.width > area.x + 100 && s.y >= area.y - 10 && s.y < area.y + area.height - 100
      if (!visible) return { width: s.width, height: s.height, maximized: !!s.maximized }
    }
    return { ...s, maximized: !!s.maximized }
  } catch {
    return DEFAULT_STATE
  }
}

function trackWindowState(win: BrowserWindow): void {
  let timer: NodeJS.Timeout | undefined
  const save = (): void => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (win.isDestroyed() || win.isMinimized()) return
      const b = win.getNormalBounds()
      const state: WindowState = { x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() }
      mkdir(app.getPath('userData'), { recursive: true })
        .then(() => writeFile(stateFile(), JSON.stringify(state)))
        .catch((err) => log.warn('Saving window state failed', err))
    }, 400)
  }
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize'] as const) win.on(ev as 'resize', save)
  win.on('close', save)
}

/** Close requests wait for the page; these track the one window's handshake. */
let approved = false
let asking = false
let ackTimer: NodeJS.Timeout | undefined

/** Programmatic quits (installing an update) skip the page's unsaved-work check. */
app.on('before-quit', () => {
  approved = true
})

export function setupWindow(win: BrowserWindow, state: WindowState): void {
  if (state.maximized) win.maximize()
  trackWindowState(win)

  const sendMax = (): void => win.webContents.send(IpcChannels.windowMaximizedChanged, win.isMaximized())
  win.on('maximize', sendMax)
  win.on('unmaximize', sendMax)

  win.on('close', (e) => {
    if (approved) return
    e.preventDefault()
    if (asking) return
    asking = true
    win.webContents.send(IpcChannels.windowCloseRequested)
    ackTimer = setTimeout(() => {
      approved = true
      win.close()
    }, ACK_TIMEOUT_MS)
  })
}

export function registerWindowIpc(): void {
  const of = (e: Electron.IpcMainInvokeEvent): BrowserWindow | null => BrowserWindow.fromWebContents(e.sender)
  ipcMain.handle(IpcChannels.windowMinimize, (e) => of(e)?.minimize())
  ipcMain.handle(IpcChannels.windowToggleMaximize, (e) => {
    const w = of(e)
    if (w) w.isMaximized() ? w.unmaximize() : w.maximize()
  })
  ipcMain.handle(IpcChannels.windowClose, (e) => of(e)?.close())
  ipcMain.handle(IpcChannels.windowIsMaximized, (e) => of(e)?.isMaximized() ?? false)
  ipcMain.handle(IpcChannels.windowCloseAck, () => clearTimeout(ackTimer))
  ipcMain.handle(IpcChannels.windowCloseConfirm, (e) => {
    clearTimeout(ackTimer)
    approved = true
    of(e)?.close()
  })
  ipcMain.handle(IpcChannels.windowCloseCancel, () => {
    clearTimeout(ackTimer)
    asking = false
  })
}
