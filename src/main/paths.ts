import { join } from 'node:path'
import { app } from 'electron'

// Where game data and assets live on disk.
// - In dev: the repo folders (data/, assets/), next to package.json.
// - In the installed app: electron-builder copies them to resources/data and resources/assets
//   (see extraResources in electron-builder.yml).
const root = app.isPackaged ? process.resourcesPath : app.getAppPath()

export const dataDir = join(root, 'data')
export const assetsDir = join(root, 'assets')
