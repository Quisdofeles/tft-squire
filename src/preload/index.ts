import { contextBridge, ipcRenderer } from 'electron'
import { IpcChannels, type SquireApi } from '../renderer/src/types/api'

// The preload script runs before the page loads, with access to a small slice of Electron.
// contextBridge copies `api` into the page as window.squire. The page can call these functions
// but cannot reach ipcRenderer, Node, or the file system itself.
const api: SquireApi = {
  app: {
    getVersion: () => ipcRenderer.invoke(IpcChannels.appGetVersion)
  },
  comps: {
    list: () => ipcRenderer.invoke(IpcChannels.compsList)
  }
}

contextBridge.exposeInMainWorld('squire', api)
