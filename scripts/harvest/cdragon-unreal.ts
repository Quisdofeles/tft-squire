// CommunityDragon's export of the Unreal Engine version of TFT (explore.communitydragon.org/tft/).
// Since TFT moved to Unreal, new sets' files land here as a raw dump: art is converted to PNG,
// but gameplay data stays in binary form. We only use it for large champion splash art:
//   tft/plugins/gamefeatures/set_<N>/content/champions/<folder>/ui/*mobile*.png (512x512)
// Usually t_<N>_<folder>_mobile.png, but some use other names (t_set19_akali_mobile_512x512.png)
// or sit one folder deeper (ui/adjusted/t_set19_renata_mobile_adj_512x512.png).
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

/** Fill missing champion splash URLs from the Unreal export. Returns how many were filled. */
export async function fillSplashFromUnreal(draft: DraftSet, channel: Channel, force: boolean): Promise<number> {
  const missing = draft.champions.filter((c) => !c.src.splash)
  if (missing.length === 0) return 0

  const version = await pickVersion(draft.setNumber, channel)
  if (!version) {
    draft.notes.push(`CommunityDragon Unreal export has no ${draft.setNumber}.x version; no splash art.`)
    return 0
  }
  // The file list is large (~24 MB), cached per version.
  const list = await cachedText(
    `cdragon-unreal-${version}-files.exported.txt`,
    `${BASE}/${version}/cdragon/files.exported.txt`,
    force && channel === 'pbe'
  )
  const n = draft.setNumber
  const re = new RegExp(`^tft/plugins/gamefeatures/set_${n}/content/champions/([^/]+)/ui/(?:[^/]+/)?[^/]*mobile[^/]*\\.png$`, 'gm')
  const folders = new Map<string, string>() // normalized folder name -> file path
  for (const m of list.matchAll(re)) if (!folders.has(normName(m[1]))) folders.set(normName(m[1]), m[0])

  let filled = 0
  const unmatched: string[] = []
  for (const c of missing) {
    // Try the display name ("Twisted Fate" -> "twistedfate"), its first word ("Nunu & Willump"
    // -> "nunu"), then the id without prefix/number ("DA_AkaliKDA19" -> "akalikda").
    const idName = c.id.replace(/^DA_|^TFT\d*_/, '').replace(/\d+/g, '')
    const candidates = [normName(c.name), normName(c.name.split(/[\s&]/)[0]), normName(idName)]
    const path = candidates.map((k) => folders.get(k)).find(Boolean)
    if (path) {
      c.src.splash = `${BASE}/${version}/${path}`
      filled++
    } else {
      unmatched.push(c.name)
    }
  }
  if (filled) {
    draft.sources.push({ name: 'CommunityDragon (Unreal export)', url: `${BASE}/${version}/`, used: 'champion splash art', version })
  }
  if (unmatched.length) draft.notes.push(`No splash art found for: ${unmatched.join(', ')}.`)
  log(`  Unreal export ${version}: splash art for ${filled}/${missing.length} champions`)
  return filled
}
