import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IpcChannels, type SquireApi } from '../renderer/src/types/api'
import type { LiveState } from '../renderer/src/types/live'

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
    getVersion: () => ipcRenderer.invoke(IpcChannels.appGetVersion),
    getMode: () => ipcRenderer.invoke(IpcChannels.appGetMode)
  },
  clipboard: {
    read: () => ipcRenderer.invoke(IpcChannels.clipboardRead),
    write: (text) => ipcRenderer.invoke(IpcChannels.clipboardWrite, text)
  },
  comps: {
    list: () => ipcRenderer.invoke(IpcChannels.compsList),
    save: (comp) => ipcRenderer.invoke(IpcChannels.compsSave, comp),
    delete: (id, origin) => ipcRenderer.invoke(IpcChannels.compsDelete, id, origin),
    setTiers: (patches) => ipcRenderer.invoke(IpcChannels.compsSetTiers, patches)
  },
  drafts: {
    get: () => ipcRenderer.invoke(IpcChannels.draftsGet),
    save: (draft) => ipcRenderer.invoke(IpcChannels.draftsSave, draft),
    clear: () => ipcRenderer.invoke(IpcChannels.draftsClear)
  },
  // Dev mode. The main process refuses every edit unless dev mode is unlocked; the password and
  // token never come back to the page.
  devAccess: {
    status: () => ipcRenderer.invoke(IpcChannels.devAccessStatus),
    setup: (password, token) => ipcRenderer.invoke(IpcChannels.devAccessSetup, password, token),
    unlock: (password) => ipcRenderer.invoke(IpcChannels.devAccessUnlock, password),
    lock: () => ipcRenderer.invoke(IpcChannels.devAccessLock),
    replaceToken: (token) => ipcRenderer.invoke(IpcChannels.devAccessReplaceToken, token)
  },
  dev: {
    saveTierLists: (lists) => ipcRenderer.invoke(IpcChannels.devSaveTierLists, lists),
    saveBestInSlot: (setId, championId, builds) => ipcRenderer.invoke(IpcChannels.devSaveBestInSlot, setId, championId, builds),
    saveItemChampions: (setId, itemId, championIds) => ipcRenderer.invoke(IpcChannels.devSaveItemChampions, setId, itemId, championIds),
    saveAugmentCategories: (setId, augmentId, categories) => ipcRenderer.invoke(IpcChannels.devSaveAugmentCategories, setId, augmentId, categories),
    draftStatus: () => ipcRenderer.invoke(IpcChannels.devDraftStatus),
    publish: () => ipcRenderer.invoke(IpcChannels.devPublish),
    discardDraft: () => ipcRenderer.invoke(IpcChannels.devDiscardDraft)
  },
  ordering: {
    get: (setId) => ipcRenderer.invoke(IpcChannels.orderingGet, setId),
    save: (setId, part, tiers) => ipcRenderer.invoke(IpcChannels.orderingSave, setId, part, tiers),
    reset: (setId, part) => ipcRenderer.invoke(IpcChannels.orderingReset, setId, part)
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
    get: (setId) => ipcRenderer.invoke(IpcChannels.tierListsGet, setId)
  },
  live: {
    getState: () => ipcRenderer.invoke(IpcChannels.liveGetState),
    start: () => ipcRenderer.invoke(IpcChannels.liveStart),
    onState: (callback) => on<[LiveState]>(IpcChannels.liveState, callback),
    setAutoCapture: (on) => ipcRenderer.invoke(IpcChannels.liveSetAutoCapture, on),
    saveFrame: () => ipcRenderer.invoke(IpcChannels.liveSaveFrame),
    showFrame: () => ipcRenderer.invoke(IpcChannels.liveShowFrame),
    setRate: (rate) => ipcRenderer.invoke(IpcChannels.liveSetRate, rate),
    watchStats: (on) => ipcRenderer.invoke(IpcChannels.liveWatchStats, on),
    setRecord: (on) => ipcRenderer.invoke(IpcChannels.liveSetRecord, on),
    showSessions: () => ipcRenderer.invoke(IpcChannels.liveShowSessions)
  },
  updates: {
    getDownloadedVersion: () => ipcRenderer.invoke(IpcChannels.updatesGetDownloaded),
    onDownloaded: (callback) => on<[string]>(IpcChannels.updatesDownloaded, callback),
    restartAndInstall: () => ipcRenderer.invoke(IpcChannels.updatesRestartAndInstall)
  }
}

contextBridge.exposeInMainWorld('squire', api)
