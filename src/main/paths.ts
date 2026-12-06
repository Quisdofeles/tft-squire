import { join } from 'node:path'
import { app } from 'electron'

// Where game data and assets live on disk.
// - In dev: the repo folders (data/, assets/), next to package.json.
// - In the installed app: electron-builder copies them to resources/data and resources/assets
//   (see extraResources in electron-builder.yml). There, data/ holds only game data: the meta
//   data comes from the published copy (src/main/meta.ts), with meta/meta.json as the fallback.
const root = app.isPackaged ? process.resourcesPath : app.getAppPath()

export const dataDir = join(root, 'data')
export const assetsDir = join(root, 'assets')

/**
 * The meta data bundled with this build (a fresh copy of the published meta data, fetched by
 * scripts/meta/build-meta.mjs when packaging). Dev builds: out/meta/meta.json, or the test
 * harness's SQUIRE_META_BUNDLE.
 */
export const bundledMetaFile = (): string =>
  app.isPackaged
    ? join(process.resourcesPath, 'meta', 'meta.json')
    : (__SQUIRE_DEV__ && process.env['SQUIRE_META_BUNDLE']) || join(app.getAppPath(), 'out', 'meta', 'meta.json')
