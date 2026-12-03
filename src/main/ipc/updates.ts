import { ipcMain } from 'electron'
import { getDownloadedVersion, restartAndInstall } from '../updater'
import { IpcChannels } from '../../renderer/src/types/api'

export function registerUpdatesIpc(): void {
  ipcMain.handle(IpcChannels.updatesGetDownloaded, () => getDownloadedVersion())
  ipcMain.handle(IpcChannels.updatesRestartAndInstall, () => restartAndInstall())
}
