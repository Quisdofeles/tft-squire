import { resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { net, protocol } from 'electron'
import { ASSET_SCHEME } from '../renderer/src/types/api'
import { assetsDir } from './paths'
import { log } from './log'

// Serves images from the assets/ folder to the page through a custom URL scheme:
//   squire-asset://assets/set-19/champions/icons/DA_Leona19.png -> <assetsDir>/set-19/champions/...
//
// Why not plain file:// URLs? In dev the page is served by Vite from http://localhost, and a web
// page can't load file:// images. A custom scheme works the same in dev and in the installed app,
// and the Content-Security-Policy only has to allow this one scheme (see src/renderer/index.html).

/** Must run before app 'ready'. "standard" makes squire-asset:// URLs parse like https:// ones. */
export function registerAssetScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: ASSET_SCHEME, privileges: { standard: true, secure: true } }])
}

/** Must run after app 'ready'. */
export function handleAssetProtocol(): void {
  const root = resolve(assetsDir)
  protocol.handle(ASSET_SCHEME, async (request) => {
    const url = new URL(request.url)
    const file = resolve(root, decodeURIComponent(url.pathname).replace(/^\/+/, ''))
    // Only serve files inside assets/ (blocks "../" tricks).
    if (url.host !== 'assets' || !file.startsWith(root + sep)) {
      return new Response('Not found', { status: 404 })
    }
    try {
      return await net.fetch(pathToFileURL(file).toString())
    } catch {
      log.warn(`asset not found: ${file}`)
      return new Response('Not found', { status: 404 })
    }
  })
}
