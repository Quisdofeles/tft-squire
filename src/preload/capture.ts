import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { type CaptureBridge, CaptureChannels, type CaptureConfig } from '../renderer/src/types/live'

// Preload of the hidden capture window only (src/main/live/capture.ts). The capture page gets
// four functions: start / stop orders from the main process, and a way to send frames and errors
// back. No Node, no file access.

const bridge: CaptureBridge = {
  onStart: (callback) => {
    ipcRenderer.on(CaptureChannels.start, (_e: IpcRendererEvent, config: CaptureConfig) => callback(config))
  },
  onStop: (callback) => {
    ipcRenderer.on(CaptureChannels.stop, () => callback())
  },
  sendFrame: (frame) => ipcRenderer.send(CaptureChannels.frame, frame),
  sendError: (message) => ipcRenderer.send(CaptureChannels.error, message)
}

contextBridge.exposeInMainWorld('squireCapture', bridge)
