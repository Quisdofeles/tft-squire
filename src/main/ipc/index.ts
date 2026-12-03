import { registerAppIpc } from './app'
import { registerCompsIpc } from './comps'

/** Registers every IPC handler. One file per area; add new areas here. */
export function registerIpc(): void {
  registerAppIpc()
  registerCompsIpc()
}
