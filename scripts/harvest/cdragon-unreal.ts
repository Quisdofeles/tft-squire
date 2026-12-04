// CommunityDragon's export of the Unreal Engine version of TFT (explore.communitydragon.org/tft/).
// Since TFT moved to Unreal, new sets' files land here as a raw dump: art is converted to PNG,
// but gameplay data stays in binary form. We only use it for champion art, all under
//   tft/plugins/gamefeatures/set_<N>/content/champions/<folder>/ui/ (sometimes ui/adjusted/):
// - splash: *mobile*.png (512x512). Usually t_<N>_<folder>_mobile.png, but some use other names
//   (t_set19_akali_mobile_512x512.png) or sit one folder deeper (ui/adjusted/...).
// - Team Planner art, exactly what the in-game planner shows:
//   portrait (128px, pool cards): *teamplanner_portrait.png (Sona: *teamplannerportait.png)
//   planner (256px, board cards): *teamplanner_splash.png (Sona: *teamplannersplash.png)
//   A few champions only have one *teamplanner*_256x256.png; it is used for both.
// The version folder name ("19.1.0") is also the TFT patch, which Data Dragon doesn't give us.
// Versions are folders like "19.1.0"; the "latest" alias can lag behind the live game, so we pick
// the highest version whose major number is the set number (or "pbe" for --pbe).
import type { Channel } from './cdragon.ts'
import type { DraftSet } from './model.ts'
import { cachedText, fetchText, log, normName } from './util.ts'

const BASE = 'https://explore.communitydragon.org/tft'

/** Unreal export version folder for a set, e.g. "19.1.0" (or "pbe"). */
export async function pickVersion(setNumber: number, channel: Channel): Promise<string | undefined> {
  if (channel === 'pbe') return 'pbe'
  const listing = await fetchText(`${BASE}/`)
  const versions = [...listing.matchAll(/href="(\d+)\.(\d+)\.(\d+)\/"/g)]
    .map((m) => [Number(m[1]), Number(m[2]), Number(m[3])] as const)
    .filter(([major]) => major === setNumber)
    .sort((a, b) => b[1] - a[1] || b[2] - a[2])
  return versions[0]?.join('.')
}

interface FolderArt {
  splash?: string
  portrait?: string
  planner?: string
}

/** Sort key so that the first file found per kind is stable (e.g. Seraphine's f1 form first). */
const byPath = (a: RegExpMatchArray, b: RegExpMatchArray): number => a[0].localeCompare(b[0])

/**
 * Fill champion art URLs from the Unreal export: splash where missing, plus the Team Planner
 * portrait and card art. Returns how many champions got any art.
 */
export async function fillArtFromUnreal(draft: DraftSet, channel: Channel, force: boolean): Promise<number> {
  const version = await pickVersion(draft.setNumber, channel)
  if (!version) {
    draft.notes.push(`CommunityDragon Unreal export has no ${draft.setNumber}.x version; no splash or Team Planner art.`)
    return 0
  }
  // The file list is large (~24 MB), cached per version.
  const list = await cachedText(
    `cdragon-unreal-${version}-files.exported.txt`,
    `${BASE}/${version}/cdragon/files.exported.txt`,
    force && channel === 'pbe'
  )
  const n = draft.setNumber
  const re = new RegExp(`^tft/plugins/gamefeatures/set_${n}/content/champions/([^/]+)/ui/(?:[^/]+/)?([^/]+\\.png)$`, 'gm')
  const folders = new Map<string, FolderArt>() // normalized folder name -> art paths
  for (const m of [...list.matchAll(re)].sort(byPath)) {
    const art = folders.get(normName(m[1])) ?? {}
    const file = m[2].toLowerCase()
    if (file.includes('mobile')) art.splash ??= m[0]
    else if (/teamplanner_?port/.test(file)) art.portrait ??= m[0]
    else if (/teamplanner_?splash/.test(file)) art.planner ??= m[0]
    else if (/teamplanner.*256x256/.test(file)) {
      art.portrait ??= m[0]
      art.planner ??= m[0]
    }
    folders.set(normName(m[1]), art)
  }

  const url = (path: string): string => `${BASE}/${version}/${path}`
  let splash = 0
  let planner = 0
  const noSplash: string[] = []
  const noPlanner: string[] = []
  for (const c of draft.champions) {
    // Try the display name ("Twisted Fate" -> "twistedfate"), the id without prefix/number
    // ("DA_AkaliKDA19" -> "akalikda"), then the name's first word ("Nunu & Willump" -> "nunu").
    const idName = c.id.replace(/^DA_|^TFT\d*_/, '').replace(/\d+/g, '')
    const candidates = [normName(c.name), normName(idName), normName(c.name.split(/[\s&]/)[0])]
    const pick = (kind: keyof FolderArt): string | undefined =>
      candidates.map((k) => folders.get(k)?.[kind]).find(Boolean)
    if (!c.src.splash) {
      const p = pick('splash')
      if (p) {
        c.src.splash = url(p)
        splash++
      } else noSplash.push(c.name)
    }
    const portrait = pick('portrait')
    const card = pick('planner')
    if (portrait) c.src.portrait = url(portrait)
    if (card) c.src.planner = url(card)
    if (portrait || card) planner++
    if (!portrait || !card) noPlanner.push(c.name)
  }
  if (splash || planner) {
    const used = [splash && 'champion splash art', planner && 'Team Planner portraits and card art'].filter(Boolean).join(', ')
    draft.sources.push({ name: 'CommunityDragon (Unreal export)', url: `${BASE}/${version}/`, used, version })
  }
  if (noSplash.length) draft.notes.push(`No splash art found for: ${noSplash.join(', ')}.`)
  if (noPlanner.length) draft.notes.push(`No Team Planner art found for: ${noPlanner.join(', ')}.`)
  log(`  Unreal export ${version}: splash for ${splash} champions, Team Planner art for ${planner}/${draft.champions.length}`)
  return splash + planner
}
