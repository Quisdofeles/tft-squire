// Full-size champion splash art for the Team builder / Comp overview backgrounds.
//
// TFT's own set art (the Unreal export's *_mobile.png, see cdragon-unreal.ts) is a 512x512 crop,
// far too small for a full-window background, and no larger copy exists online (checked
// CommunityDragon's TFT export, Riot's champion pages, Riot Universe, the League wiki). The
// largest art that exists for these champions is League of Legends' own splash:
//   uncentered splash, 1215x717 (CommunityDragon; Data Dragon has the same file).
// So for every TFT champion that is also a League champion (matched by name), we download the
// League skin's uncentered splash, by default the base skin (skin 0). overrides.json can pick a
// different skin per champion ("splashSkin": 9) when the TFT unit is a specific skin line
// (K/DA Akali, True Damage Akali). TFT-only units (Kobuko, Smeech, Baron Nashor...) have no League
// splash and keep the 512 set art.
//
// Sources, in order:
//   1. CommunityDragon CDN: cdn.communitydragon.org/<version>/champion/<key>/splash-art/skin/<n>
//   2. Data Dragon: ddragon.leagueoflegends.com/cdn/img/champion/splash/<Id>_<n>.jpg
// Both are static files (no Riot API). Saved as assets/<set>/champions/splash-full/<id>.webp.
import type { DraftSet } from './model.ts'
import { cachedText, fetchJson, log, normName } from './util.ts'

const DD = 'https://ddragon.leagueoflegends.com'
const CDN = 'https://cdn.communitydragon.org'

interface LolChampion {
  id: string // "MonkeyKing"
  key: string // "62"
  name: string // "Wukong"
}

/** Name fixes where the TFT unit's name isn't the League champion's name. */
const ALIASES: Record<string, string> = {
  nunu: 'nunuwillump'
}

/**
 * Fill each champion's `src.splashFull` (primary URL) and `splashFullFallback` (second source).
 * `splashSkin` (from overrides.json) picks the League skin number; 0 = base.
 * Returns the champions that have no League splash.
 */
export async function fillFullSplash(draft: DraftSet, force: boolean): Promise<string[]> {
  const versions = await fetchJson<string[]>(`${DD}/api/versions.json`)
  const version = versions[0]
  const parsed = JSON.parse(
    await cachedText(`ddragon-${version}-lol-champion.json`, `${DD}/cdn/${version}/data/en_US/champion.json`, force)
  ) as { data: Record<string, LolChampion> }
  const byName = new Map<string, LolChampion>()
  for (const c of Object.values(parsed.data)) {
    byName.set(normName(c.name), c)
    byName.set(normName(c.id), c)
  }

  const missing: string[] = []
  let found = 0
  for (const c of draft.champions) {
    const raw = c as unknown as { splashSkin?: number }
    const skin = Number.isInteger(raw.splashSkin) ? (raw.splashSkin as number) : 0
    delete raw.splashSkin
    const name = normName(c.name)
    const lol = byName.get(ALIASES[name] ?? name) ?? byName.get(normName(c.name.split(/[\s&]/)[0]))
    if (!lol) {
      missing.push(c.name)
      continue
    }
    c.src.splashFull = `${CDN}/latest/champion/${lol.key}/splash-art/skin/${skin}`
    c.src.splashFullFallback = `${DD}/cdn/img/champion/splash/${lol.id}_${skin}.jpg`
    found++
  }
  draft.sources.push({
    name: 'CommunityDragon / Data Dragon (League of Legends splash art)',
    url: `${CDN}/latest/champion/`,
    used: `full-size background splashes, 1215x717 League base-skin art (${found} champions)`,
    version
  })
  if (missing.length) draft.notes.push(`No League splash (background uses the 512 set art): ${missing.join(', ')}.`)
  log(`  League splash art: ${found}/${draft.champions.length} champions`)
  return missing
}
