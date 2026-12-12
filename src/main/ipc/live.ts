import { ipcMain } from 'electron'
import { IpcChannels } from '../../renderer/src/types/api'
import { live } from '../live'

// Live game (src/main/live/): the page reads the state, gets pushed changes, and switches
// Settings > Live capture.
export function registerLiveIpc(): void {
  ipcMain.handle(IpcChannels.liveGetState, () => live.getState())
  ipcMain.handle(IpcChannels.liveStart, () => live.start())
  ipcMain.handle(IpcChannels.liveSetAutoCapture, (_event, on: unknown) => live.setAutoCapture(on === true))
}
