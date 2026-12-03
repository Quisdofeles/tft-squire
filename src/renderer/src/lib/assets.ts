import { ASSET_SCHEME } from '../types/api'

/**
 * Turns an image path from the game data (relative to assets/, e.g.
 * "set-19/champions/icons/DA_Leona19.png") into a URL the page can load.
 * The main process serves these from the local assets/ folder; nothing comes from the internet.
 */
export function assetUrl(path: string): string {
  return `${ASSET_SCHEME}://assets/${path.split('/').map(encodeURIComponent).join('/')}`
}
