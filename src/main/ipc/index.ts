import { devMode } from '../mode'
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
  // Meta data editing: dev mode only. In the release build __SQUIRE_DEV__ is false, so this
  // branch and dev.ts are left out of the installed app entirely.
  if (__SQUIRE_DEV__ && devMode) registerDevIpc()
}
