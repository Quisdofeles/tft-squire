import { registerAppIpc } from './app'
import { registerCompsIpc } from './comps'
import { registerDevIpc } from './dev'
import { registerOrderingIpc } from './ordering'
import { registerSetsIpc } from './sets'
import { registerTierListsIpc } from './tier-lists'
import { registerUpdatesIpc } from './updates'

/** Registers every IPC handler. One file per area; add new areas here. */
export function registerIpc(): void {
  registerAppIpc()
  registerCompsIpc()
  registerOrderingIpc()
  registerSetsIpc()
  registerTierListsIpc()
  registerUpdatesIpc()
  // Dev mode: unlocking, editing the draft, publishing (each edit refused unless unlocked).
  registerDevIpc()
}
