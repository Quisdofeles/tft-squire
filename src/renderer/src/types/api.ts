import type { Comp, CompDraft, CompEntry, CompList, CompOrigin, CompTierPatch } from './comp'
import type { SetData, SetManifest } from './game'
import type { OrderPart, TierLists, UserOrdering } from './tier-list'

// The contract between the renderer (React) and the main process.
// The preload script implements this and exposes it as window.squire.
// Adding a capability = add a method here, an ipcMain handler in src/main/ipc/, and the bridge in src/preload/.

/**
 * 'dev' = running from the repo (`npm run dev`, or the dev-only test harness): meta data can be
 * edited and is saved into the repo. 'user' = the installed app: meta data is read-only.
 */
export type AppMode = 'dev' | 'user'

export interface SquireApi {
  app: {
    /** App version from package.json. */
    getVersion: () => Promise<string>
    /** Dev or user mode (never 'dev' in the installed app). */
    getMode: () => Promise<AppMode>
  }
  clipboard: {
    /** Plain text on the system clipboard ('' when empty). */
    read: () => Promise<string>
    write: (text: string) => Promise<void>
  }
  comps: {
    /** Meta comps and this PC's user comps. */
    list: () => Promise<CompList>
    /**
     * Save (create or overwrite by id), by the comp's origin: user comps go to the user data
     * folder; meta comps go to data/comps/ and only in dev mode (refused otherwise).
     */
    save: (comp: Comp) => Promise<CompEntry>
    /** Delete a user comp (or, in dev mode, a meta comp). */
    delete: (id: string, origin: CompOrigin) => Promise<void>
    /**
     * Tier list moves: change comps' tier / order and save them at once. Meta comps only in dev
     * mode; users change their own comps' tiers here and reorder everything else via ordering.
     */
    setTiers: (patches: CompTierPatch[]) => Promise<CompEntry[]>
  }
  drafts: {
    /** The Team builder's unsaved comp from last time, or null. */
    get: () => Promise<CompDraft | null>
    save: (draft: CompDraft) => Promise<void>
    clear: () => Promise<void>
  }
  ordering: {
    /** The user's own order inside tiers for a set (user mode; empty in dev mode). */
    get: (setId: string) => Promise<UserOrdering>
    /** Saves the given tiers' order for one list (other tiers keep theirs). */
    save: (setId: string, part: OrderPart, tiers: UserOrdering[OrderPart]) => Promise<void>
    /** Back to the dev's order for one list. */
    reset: (setId: string, part: OrderPart) => Promise<void>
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
    /** All game data for one set (plus its meta: Best in slot, item champions). */
    get: (setId: string) => Promise<SetData>
  }
  tierLists: {
    /** The set's item and augment tier lists (meta data). */
    get: (setId: string) => Promise<TierLists>
  }
  updates: {
    /** Version of an update that has finished downloading, or null if none yet. */
    getDownloadedVersion: () => Promise<string | null>
    /** Called when an update finishes downloading. Returns a function that unsubscribes. */
    onDownloaded: (callback: (version: string) => void) => () => void
    /** Quit, install the downloaded update, and relaunch. */
    restartAndInstall: () => Promise<void>
  }
  /**
   * Meta data editing, saved into the repo's data/ files. Dev builds only: the installed app's
   * preload doesn't have it at all (and the main process has no handlers for it).
   */
  dev?: {
    saveTierLists: (lists: TierLists) => Promise<TierLists>
    /** One champion's Best in slot builds (each 3 item ids, at most 8). */
    saveBestInSlot: (setId: string, championId: string, builds: string[][]) => Promise<void>
    /** The champions one item is good on. */
    saveItemChampions: (setId: string, itemId: string, championIds: string[]) => Promise<void>
  }
}

/** IPC channel names, shared by main and preload so they can't drift apart. */
export const IpcChannels = {
  appGetVersion: 'app:get-version',
  appGetMode: 'app:get-mode',
  clipboardRead: 'clipboard:read',
  clipboardWrite: 'clipboard:write',
  compsList: 'comps:list',
  compsSave: 'comps:save',
  compsDelete: 'comps:delete',
  compsSetTiers: 'comps:set-tiers',
  draftsGet: 'drafts:get',
  draftsSave: 'drafts:save',
  draftsClear: 'drafts:clear',
  orderingGet: 'ordering:get',
  orderingSave: 'ordering:save',
  orderingReset: 'ordering:reset',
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
  devSaveTierLists: 'dev:save-tier-lists',
  devSaveBestInSlot: 'dev:save-best-in-slot',
  devSaveItemChampions: 'dev:save-item-champions',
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
