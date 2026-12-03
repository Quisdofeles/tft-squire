import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ipcMain } from 'electron'
import { dataDir } from '../paths'
import { IpcChannels } from '../../renderer/src/types/api'
import type { Comp } from '../../renderer/src/types/comp'

const compsDir = join(dataDir, 'comps')

async function loadComps(): Promise<Comp[]> {
  const files = (await readdir(compsDir)).filter((f) => f.endsWith('.json'))
  const comps = await Promise.all(
    files.map(async (file) => {
      const raw = await readFile(join(compsDir, file), 'utf-8')
      // No runtime validation yet; the JSON is trusted to match the Comp type.
      return JSON.parse(raw) as Comp
    })
  )
  return comps.sort((a, b) => a.name.localeCompare(b.name))
}

export function registerCompsIpc(): void {
  ipcMain.handle(IpcChannels.compsList, () => loadComps())
}
