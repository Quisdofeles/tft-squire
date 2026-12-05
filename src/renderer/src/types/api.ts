import type { Comp, CompDraft, CompEntry, CompList, CompTierPatch } from './comp'
import type { SetData, SetManifest } from './game'
import type { TierLists } from './tier-list'

// The contract between the renderer (React) and the main process.
// The preload script implements this and exposes it as window.squire.
// Adding a capability = add a method here, an ipcMain handler in src/main/ipc/, and the bridge in src/preload/.

export interface SquireApi {
  app: {
    /** App version from package.json. */
    getVersion: () => Promise<string>
  }
  clipboard: {
    /** Plain text on the system clipboard ('' when empty). */
    read: () => Promise<string>
    write: (text: string) => Promise<void>
  }
  comps: {
    /** Shipped comps (data/comps/) and comps saved on this PC, plus where Save writes. */
    list: () => Promise<CompList>
    /** Save (create or overwrite by id). Dev: data/comps/. Installed app: the user data folder. */
    save: (comp: Comp) => Promise<CompEntry>
    /** Delete a comp from the folder Save writes to. */
    delete: (id: string) => Promise<void>
    /**
     * Tier list drag and drop: change comps' tier / hit tier / order and save them at once.
     * (Installed app: a read-only shipped comp gets a copy on this PC with the same id, which
     * then wins over the shipped one.)
     */
    setTiers: (patches: CompTierPatch[]) => Promise<CompEntry[]>
  }
  drafts: {
    /** The Team builder's unsaved comp from last time, or null. */
    get: () => Promise<CompDraft | null>
    save: (draft: CompDraft) => Promise<void>
    clear: () => Promise<void>
  }
  window: {
    minimize: () => Promise<void>
    /** Maximize, or restore when maximized. */
    toggleMaximize: () => Promise<void>
    /** Asks to close: the page gets onCloseRequested first (unsaved work), then confirmClose. */
    close: () => Promise<void>
    isMaximized: () => Promise<boolean>
    onMaximizedChange: (callback: (maximized: boolean) => void) => () => void
    /**
     * The window is about to close (title bar ×, Alt+F4, taskbar). Call ackClose() right away,
     * then confirmClose() to let it close or cancelClose() to keep it open.
     */
    onCloseRequested: (callback: () => void) => () => void
    ackClose: () => Promise<void>
    confirmClose: () => Promise<void>
    cancelClose: () => Promise<void>
  }
  sets: {
    /** Manifests of every harvested set in data/sets/, newest set first. */
    list: () => Promise<SetManifest[]>
    /** All game data for one set, e.g. get('set-19'). Image paths go through assetUrl(). */
    get: (setId: string) => Promise<SetData>
  }
  tierLists: {
    /** The set's item and augment tier lists (this PC's copy, else the shipped one, else empty). */
    get: (setId: string) => Promise<TierLists>
    /** Save. Dev: data/tier-lists/. Installed app: the user data folder. */
    save: (lists: TierLists) => Promise<TierLists>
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
  clipboardRead: 'clipboard:read',
  clipboardWrite: 'clipboard:write',
  compsList: 'comps:list',
  compsSave: 'comps:save',
  compsDelete: 'comps:delete',
  compsSetTiers: 'comps:set-tiers',
  draftsGet: 'drafts:get',
  draftsSave: 'drafts:save',
  draftsClear: 'drafts:clear',
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowIsMaximized: 'window:is-maximized',
  windowCloseAck: 'window:close-ack',
  windowCloseConfirm: 'window:close-confirm',
  windowCloseCancel: 'window:close-cancel',
  /** Main -> renderer push events. */
  windowMaximizedChanged: 'window:maximized-changed',
  windowCloseRequested: 'window:close-requested',
  setsList: 'sets:list',
  setsGet: 'sets:get',
  tierListsGet: 'tier-lists:get',
  tierListsSave: 'tier-lists:save',
  updatesGetDownloaded: 'updates:get-downloaded',
  updatesRestartAndInstall: 'updates:restart-and-install',
  /** Main -> renderer push event. */
  updatesDownloaded: 'updates:downloaded'
} as const

/**
 * Custom URL scheme the main process uses to serve files from the assets/ folder, e.g.
 * squire-asset://assets/set-19/champions/icons/DA_Leona19.png. Works the same in dev and in the
 * installed app, and is the only extra image source the Content-Security-Policy allows.
 */
export const ASSET_SCHEME = 'squire-asset'
