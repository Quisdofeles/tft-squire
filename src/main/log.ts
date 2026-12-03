import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

// Minimal file logger for the main process. An installed app has no visible console, so problems
// (e.g. a failed update check) are written to:
//   %APPDATA%\TFT Squire\logs\main.log
// Logging must never throw; a failed write is ignored.

function write(level: string, args: unknown[]): void {
  const text = args
    .map((a) => (a instanceof Error ? (a.stack ?? a.message) : typeof a === 'string' ? a : JSON.stringify(a)))
    .join(' ')
  const line = `${new Date().toISOString()} [${level}] ${text}\n`
  if (level === 'error') console.error(line.trimEnd())
  else console.log(line.trimEnd())
  try {
    const dir = app.getPath('logs')
    mkdirSync(dir, { recursive: true })
    appendFileSync(join(dir, 'main.log'), line)
  } catch {
    // ignore
  }
}

export const log = {
  info: (...args: unknown[]) => write('info', args),
  warn: (...args: unknown[]) => write('warn', args),
  error: (...args: unknown[]) => write('error', args),
  debug: (...args: unknown[]) => write('debug', args)
}
