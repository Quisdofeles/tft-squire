import { app, BrowserWindow } from 'electron'
import electronUpdater from 'electron-updater'
import { log } from './log'
import { IpcChannels } from '../renderer/src/types/api'

// electron-updater is CommonJS; this form works for both ESM and CJS output.
const { autoUpdater } = electronUpdater

// How updates work:
// 1. On startup the installed app asks GitHub Releases (publish config in electron-builder.yml,
//    baked into the app as resources/app-update.yml) whether there is a newer version.
// 2. If so, it downloads the new installer in the background.
// 3. When the download finishes we tell the UI, which shows a "Restart now" notice.
// 4. The update installs silently when the app closes, or right away if the user clicks Restart now.
// Any failure (offline, GitHub down, no releases yet) is logged and otherwise ignored.

let downloadedVersion: string | null = null

export function getDownloadedVersion(): string | null {
  return downloadedVersion
}

export function restartAndInstall(): void {
  if (!downloadedVersion) return
  // isSilent: run the installer without its wizard. isForceRunAfter: relaunch the app afterwards.
  autoUpdater.quitAndInstall(true, true)
}

export function initAutoUpdates(): void {
  // No update checks in dev; there is nothing installed to update.
  if (!app.isPackaged) return

  autoUpdater.logger = log
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.disableWebInstaller = true // we ship a full installer, not a web installer

  autoUpdater.on('error', (err) => {
    log.error('[updater] error', err)
  })

  autoUpdater.on('update-downloaded', (info) => {
    downloadedVersion = info.version
    log.info(`[updater] update ${info.version} downloaded; installs on quit`)
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(IpcChannels.updatesDownloaded, info.version)
    }
  })

  // checkForUpdates (not checkForUpdatesAndNotify): we show our own in-app notice instead of
  // a Windows notification.
  autoUpdater.checkForUpdates().catch((err) => {
    log.error('[updater] check failed', err)
  })
}
