import { registerAppIpc } from './app'
import { registerCompsIpc } from './comps'
import { registerSetsIpc } from './sets'
import { registerUpdatesIpc } from './updates'

/** Registers every IPC handler. One file per area; add new areas here. */
export function registerIpc(): void {
  registerAppIpc()
  registerCompsIpc()
  registerSetsIpc()
  registerUpdatesIpc()
}
