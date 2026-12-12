import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import type { LivePhase, LiveWindowInfo } from '../../renderer/src/types/live'

// The Live game window list, written to %APPDATA%\TFT Squire\logs\live-windows.log every time it
// changes (a window opens, closes, is renamed, resized, shown, hidden or minimised; capture moves
// to another window; the phase changes). Only the Windows process and window lists: names, ids,
// titles, classes, sizes. Never pixels. Kept for finding which window a match runs in.
// Over MAX_BYTES the file moves to live-windows.old.log (one old file kept).

const MAX_BYTES = 5 * 1024 * 1024

export const windowLogFile = (): string => join(app.getPath('logs'), 'live-windows.log')

export interface WindowSnapshot {
  phase: LivePhase
  processes: { pid: number; name: string }[]
  windows: LiveWindowInfo[]
  pickedHwnd: number | null
  pickReason: string
  capturedHwnd: number | null
}

const hex = (h: number): string => `0x${h.toString(16).toUpperCase().padStart(8, '0')}`

function describe(w: LiveWindowInfo): string {
  const state = [w.visible ? 'visible' : 'hidden', w.minimized && 'minimised', w.cloaked && 'cloaked', w.owned && 'owned']
    .filter(Boolean)
    .join(', ')
  return `hwnd ${hex(w.hwnd)}  ${w.process} (pid ${w.pid})  title "${w.title}"  class "${w.className}"  ${w.width}x${w.height}  dpi ${w.dpi}  ${state}`
}

export class WindowLog {
  private last = ''

  /** Writes the snapshot if it differs from the last one written. */
  write(s: WindowSnapshot): void {
    const lines = [
      `phase ${s.phase} | capture on ${s.capturedHwnd ? hex(s.capturedHwnd) : 'none'} | picked ${s.pickedHwnd ? hex(s.pickedHwnd) : 'none'} (${s.pickReason})`,
      `  processes: ${s.processes.map((p) => `${p.name} (pid ${p.pid})`).join(', ') || 'none'}`,
      ...s.windows.map((w) => `  ${w.hwnd === s.capturedHwnd ? 'CAPTURED ' : w.hwnd === s.pickedHwnd ? 'PICKED   ' : '         '}${describe(w)}`)
    ]
    const body = lines.join('\n')
    if (body === this.last) return
    this.last = body
    try {
      const file = windowLogFile()
      mkdirSync(join(file, '..'), { recursive: true })
      try {
        if (statSync(file).size > MAX_BYTES) {
          const old = join(file, '..', 'live-windows.old.log')
          rmSync(old, { force: true })
          renameSync(file, old)
        }
      } catch {
        // no file yet
      }
      appendFileSync(file, `${new Date().toISOString()} ${body}\n\n`)
    } catch {
      // logging must never break the live service
    }
  }
}
