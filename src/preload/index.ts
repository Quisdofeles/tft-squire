import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IpcChannels, type SquireApi } from '../renderer/src/types/api'

// The preload script runs before the page loads, with access to a small slice of Electron.
// contextBridge copies `api` into the page as window.squire. The page can call these functions
// but cannot reach ipcRenderer, Node, or the file system itself.
const api: SquireApi = {
  app: {
    getVersion: () => ipcRenderer.invoke(IpcChannels.appGetVersion)
  },
  clipboard: {
    read: () => ipcRenderer.invoke(IpcChannels.clipboardRead),
    write: (text) => ipcRenderer.invoke(IpcChannels.clipboardWrite, text)
  },
  comps: {
    list: () => ipcRenderer.invoke(IpcChannels.compsList),
    save: (comp) => ipcRenderer.invoke(IpcChannels.compsSave, comp),
    delete: (id) => ipcRenderer.invoke(IpcChannels.compsDelete, id)
  },
  sets: {
    list: () => ipcRenderer.invoke(IpcChannels.setsList),
    get: (setId) => ipcRenderer.invoke(IpcChannels.setsGet, setId)
  },
  tierLists: {
    get: (setId) => ipcRenderer.invoke(IpcChannels.tierListsGet, setId),
    save: (lists) => ipcRenderer.invoke(IpcChannels.tierListsSave, lists)
  },
  updates: {
    getDownloadedVersion: () => ipcRenderer.invoke(IpcChannels.updatesGetDownloaded),
    onDownloaded: (callback) => {
      // Wrap so the page never receives the raw IPC event object.
      const listener = (_event: IpcRendererEvent, version: string): void => callback(version)
      ipcRenderer.on(IpcChannels.updatesDownloaded, listener)
      return () => {
        ipcRenderer.removeListener(IpcChannels.updatesDownloaded, listener)
      }
    },
    restartAndInstall: () => ipcRenderer.invoke(IpcChannels.updatesRestartAndInstall)
  }
}

contextBridge.exposeInMainWorld('squire', api)
