import { ipcMain } from 'electron'
import { isUnlocked } from '../dev-access'
import { IpcChannels } from '../../renderer/src/types/api'
import { live } from '../live'

// Live game (src/main/live/): the page reads the state, gets pushed changes, and switches
// Settings > Live capture.
export function registerLiveIpc(): void {
  ipcMain.handle(IpcChannels.liveGetState, () => live.getState())
  ipcMain.handle(IpcChannels.liveStart, () => live.start())
  ipcMain.handle(IpcChannels.liveSetAutoCapture, (_event, on: unknown) => live.setAutoCapture(on === true))
  // Dev mode only: save the last frame the engine read (only ever on the button's click).
  ipcMain.handle(IpcChannels.liveSaveFrame, () =>
    isUnlocked() ? live.saveFrame() : { ok: false as const, message: 'Saving frames is a dev mode tool.' }
  )
  // Dev mode only: the capture rate (reads a second) and the live stats.
  ipcMain.handle(IpcChannels.liveSetRate, (_event, rate: unknown) => (isUnlocked() ? live.setRate(Number(rate)) : live.getState()))
  ipcMain.handle(IpcChannels.liveWatchStats, (_event, on: unknown) => live.watchStats(isUnlocked() && on === true))
  ipcMain.handle(IpcChannels.liveShowFrame, () => {
    if (isUnlocked()) live.showSavedFrame()
  })
  // Dev mode only: record matches (video of the TFT window + every read) and their folder.
  ipcMain.handle(IpcChannels.liveSetRecord, (_event, on: unknown) => (isUnlocked() ? live.setRecord(on === true) : live.getState()))
  ipcMain.handle(IpcChannels.liveShowSessions, () => {
    if (isUnlocked()) live.showSessions()
  })
}
