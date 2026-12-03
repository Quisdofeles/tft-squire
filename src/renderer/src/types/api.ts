import type { Comp } from './comp'

// The contract between the renderer (React) and the main process.
// The preload script implements this and exposes it as window.squire.
// Adding a capability = add a method here, an ipcMain handler in src/main/ipc/, and the bridge in src/preload/.

export interface SquireApi {
  app: {
    /** App version from package.json. */
    getVersion: () => Promise<string>
  }
  comps: {
    /** All comps found in data/comps/. */
    list: () => Promise<Comp[]>
  }
  updates: {
    /** Version of an update that has finished downloading, or null if none yet. */
    getDownloadedVersion: () => Promise<string | null>
    /** Called when an update finishes downloading. Returns a function that unsubscribes. */
    onDownloaded: (callback: (version: string) => void) => () => void
    /** Quit, install the downloaded update, and relaunch. */
    restartAndInstall: () => Promise<void>
  }
}

/** IPC channel names, shared by main and preload so they can't drift apart. */
export const IpcChannels = {
  appGetVersion: 'app:get-version',
  compsList: 'comps:list',
  updatesGetDownloaded: 'updates:get-downloaded',
  updatesRestartAndInstall: 'updates:restart-and-install',
  /** Main -> renderer push event. */
  updatesDownloaded: 'updates:downloaded'
} as const
