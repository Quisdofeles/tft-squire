import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IpcChannels, type SquireApi } from '../renderer/src/types/api'

// The preload script runs before the page loads, with access to a small slice of Electron.
// contextBridge copies `api` into the page as window.squire. The page can call these functions
// but cannot reach ipcRenderer, Node, or the file system itself.

/** Subscribe to a main -> renderer event; the page never sees the raw IPC event object. */
function on<T extends unknown[]>(channel: string, callback: (...args: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, ...args: unknown[]): void => callback(...(args as T))
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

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
    delete: (id) => ipcRenderer.invoke(IpcChannels.compsDelete, id),
    setTiers: (patches) => ipcRenderer.invoke(IpcChannels.compsSetTiers, patches)
  },
  drafts: {
    get: () => ipcRenderer.invoke(IpcChannels.draftsGet),
    save: (draft) => ipcRenderer.invoke(IpcChannels.draftsSave, draft),
    clear: () => ipcRenderer.invoke(IpcChannels.draftsClear)
  },
  window: {
    minimize: () => ipcRenderer.invoke(IpcChannels.windowMinimize),
    toggleMaximize: () => ipcRenderer.invoke(IpcChannels.windowToggleMaximize),
    close: () => ipcRenderer.invoke(IpcChannels.windowClose),
    isMaximized: () => ipcRenderer.invoke(IpcChannels.windowIsMaximized),
    onMaximizedChange: (callback) => on<[boolean]>(IpcChannels.windowMaximizedChanged, callback),
    onCloseRequested: (callback) => on<[]>(IpcChannels.windowCloseRequested, callback),
    ackClose: () => ipcRenderer.invoke(IpcChannels.windowCloseAck),
    confirmClose: () => ipcRenderer.invoke(IpcChannels.windowCloseConfirm),
    cancelClose: () => ipcRenderer.invoke(IpcChannels.windowCloseCancel)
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
    onDownloaded: (callback) => on<[string]>(IpcChannels.updatesDownloaded, callback),
    restartAndInstall: () => ipcRenderer.invoke(IpcChannels.updatesRestartAndInstall)
  }
}

contextBridge.exposeInMainWorld('squire', api)
