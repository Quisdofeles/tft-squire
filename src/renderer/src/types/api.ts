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
}

/** IPC channel names, shared by main and preload so they can't drift apart. */
export const IpcChannels = {
  appGetVersion: 'app:get-version',
  compsList: 'comps:list'
} as const
