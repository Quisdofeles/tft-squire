import { app, clipboard, ipcMain } from 'electron'
import { devMode } from '../mode'
import { IpcChannels } from '../../renderer/src/types/api'

export function registerAppIpc(): void {
  // app.getVersion() returns the "version" field from package.json.
  ipcMain.handle(IpcChannels.appGetVersion, () => app.getVersion())
  // Dev mode only from `npm run dev` (src/main/mode.ts); the installed app is always 'user'.
  ipcMain.handle(IpcChannels.appGetMode, () => (devMode ? 'dev' : 'user'))

  // Clipboard (plain text). The page could use navigator.clipboard, but reading it there needs a
  // permission prompt and a recent click; the main process can always read it.
  ipcMain.handle(IpcChannels.clipboardRead, () => clipboard.readText())
  ipcMain.handle(IpcChannels.clipboardWrite, (_event, text: unknown) => {
    if (typeof text === 'string') clipboard.writeText(text)
  })
}
