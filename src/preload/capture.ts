import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { type CaptureBridge, CaptureChannels, type CaptureConfig } from '../renderer/src/types/live'

// Preload of the hidden capture window only (src/main/live/capture.ts). The capture page gets
// start / stop orders from the main process, a way to send frames and errors back, and dev mode's
// "Save last frame" (only when the main process asks). No Node, no file access.

const bridge: CaptureBridge = {
  onStart: (callback) => {
    ipcRenderer.on(CaptureChannels.start, (_e: IpcRendererEvent, config: CaptureConfig) => callback(config))
  },
  onStop: (callback) => {
    ipcRenderer.on(CaptureChannels.stop, () => callback())
  },
  sendFrame: (frame) => ipcRenderer.send(CaptureChannels.frame, frame),
  sendError: (message) => ipcRenderer.send(CaptureChannels.error, message),
  onSnapshot: (callback) => {
    ipcRenderer.on(CaptureChannels.snapshot, (_e: IpcRendererEvent, id: number) => callback(id))
  },
  sendSnapshot: (id, result) => ipcRenderer.send(CaptureChannels.snapshotResult, id, result),
  onReadDone: (callback) => {
    ipcRenderer.on(CaptureChannels.readDone, () => callback())
  }
}

contextBridge.exposeInMainWorld('squireCapture', bridge)
