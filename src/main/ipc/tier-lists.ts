import { ipcMain } from 'electron'
import { metaSetPart } from '../meta'
import { IpcChannels } from '../../renderer/src/types/api'
import { emptyTierLists, normalizeTierLists, type TierLists } from '../../renderer/src/types/tier-list'

// Item and augment tier lists: meta data, one per set (data/tier-lists/<set-id>.json in the
// repo; the meta bundle in the installed app, see src/main/meta.ts). Read here; the dev saves
// them through dev.ts. A user's own order inside tiers is user data (ordering.ts).

// Set ids are used in file names: only a safe pattern (e.g. "set-19").
export const SET_ID = /^set-\d+$/

export async function getTierLists(setId: string): Promise<TierLists> {
  if (!SET_ID.test(setId)) throw new Error(`Invalid set id: ${setId}`)
  const raw = await metaSetPart(setId, 'tierLists')
  return raw ? normalizeTierLists(raw, setId) : emptyTierLists(setId)
}

export function registerTierListsIpc(): void {
  ipcMain.handle(IpcChannels.tierListsGet, (_event, setId: string) => getTierLists(setId))
}
