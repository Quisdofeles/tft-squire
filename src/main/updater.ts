import { app } from 'electron'
import electronUpdater from 'electron-updater'

// electron-updater is CommonJS; this form works for both ESM and CJS output.
const { autoUpdater } = electronUpdater

/**
 * Checks GitHub Releases (configured under "publish" in electron-builder.yml) for a newer version.
 * If one exists it downloads in the background and installs the next time the app quits.
 * Only runs in the installed app; in dev there is nothing to update.
 */
export function initAutoUpdates(): void {
  if (!app.isPackaged) return

  autoUpdater.on('error', (err) => {
    console.error('[updater]', err)
  })

  autoUpdater.checkForUpdatesAndNotify().catch((err) => {
    console.error('[updater] check failed', err)
  })
}
