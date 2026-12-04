// TFT's in-game Team Planner codes. The game exports a team as text like
//   02 + ten 3-hex-digit champion codes ("000" = empty) + "TFTSet19"
// and each champion has its own number ("team_planner_code"). Riot's client data has these
// numbers; CommunityDragon mirrors it as tftchampions-teamplanner.json, keyed by set
// ("TFTSet18": [{ character_id, team_planner_code, ... }]).
// New sets can be missing from that file (Set 19 is, as of patch 16.23), so overrides.json can
// supply `teamPlannerCode` per champion and `set.teamPlannerSet`; overrides still win.
import type { Channel } from './cdragon.ts'
import type { DraftSet } from './model.ts'
import { cachedText, log } from './util.ts'

interface RawEntry {
  character_id: string
  team_planner_code: number
}

export async function fillTeamPlannerCodes(draft: DraftSet, channel: Channel, cdVersion: string, force: boolean): Promise<void> {
  const setKey = `TFTSet${draft.setNumber}`
  // Default suffix; overrides.json can replace it (applied later).
  draft.teamPlannerSet ??= setKey
  const url = `https://raw.communitydragon.org/${channel}/plugins/rcp-be-lol-game-data/global/default/v1/tftchampions-teamplanner.json`
  let data: Record<string, RawEntry[]>
  try {
    const safe = cdVersion.replace(/[^\w.-]/g, '_')
    data = JSON.parse(await cachedText(`cdragon-${channel}-${safe}-tftchampions-teamplanner.json`, url, force))
  } catch (e) {
    draft.notes.push(`Team Planner codes unavailable: ${e instanceof Error ? e.message : e}`)
    return
  }
  const entries = data[setKey]
  if (!entries) {
    draft.notes.push(`CommunityDragon's Team Planner file has no ${setKey} (it has ${Object.keys(data).join(', ')}); codes rely on overrides.json.`)
    return
  }
  const byId = new Map(entries.map((e) => [e.character_id, e.team_planner_code]))
  let filled = 0
  for (const c of draft.champions) {
    const code = byId.get(c.id)
    if (c.teamPlannerCode === undefined && typeof code === 'number' && code > 0) {
      c.teamPlannerCode = code
      filled++
    }
  }
  draft.sources.push({ name: 'CommunityDragon (client data)', url, used: `in-game Team Planner codes (${filled} champions)` })
  log(`  Team Planner codes: ${filled}/${draft.champions.length} from CommunityDragon`)
}
