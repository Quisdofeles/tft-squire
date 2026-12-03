import { app, ipcMain } from 'electron'
import { IpcChannels } from '../../renderer/src/types/api'

export function registerAppIpc(): void {
  // app.getVersion() returns the "version" field from package.json.
  ipcMain.handle(IpcChannels.appGetVersion, () => app.getVersion())
}
