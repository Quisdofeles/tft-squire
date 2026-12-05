// data/sets/<set-id>/overrides.json: hand-maintained corrections and gap-fills.
// Applied LAST, so they always win over Data Dragon and CommunityDragon.
//
// Shape (every section optional; entries are keyed by id and only the listed fields are used):
// {
//   "set":       { "name": "Prismatic Tour", "teamPlannerSet"?: "TFTSet19" },
//   "champions": { "<id>": { "name"?, "cost"?, "traits"?: ["<trait id>"], "role"?: "Attack Assassin",
//                            "unlockable"?: true, "unlockCondition"?, "teamSlots"?: 2,
//                            "teamPlannerCode"?: 1001,
//                            "splashWiki"?: "Leona KDAManagerSkin TFT.png",
//                            "splashFocus"?: { "x": 72, "y": 30 }, "splashFlip"?: true,
//                            "splashSkin"?: 9 } },
//                            splashWiki = force the League Wiki file for the full splash (the
//                            harvest normally finds it by comparing images, tft-wiki-splash.ts).
//                            splashFocus = where the face is in the full splash, in % of the
//                            image; the harvest computes it, set it only to correct one.
//                            Backgrounds place it in the open space.
//                            splashFlip = show the full splash mirrored. splashFocus stays in
//                            the original image. Champions without a full splash: splashFocus
//                            is for the set art.
//                            splashSkin = League skin (0 = base) for the fallback League splash.
//   "traits":    { "<id>": { "name"?, "description"?, "type"?: "origin" | "class", "countBy"?: "stars",
//                            "breakpoints"?: [{ "count": 2, "style": "bronze", "effect"?: "..." }] } },
//   "items":     { "<id>": { "name"?, "kind"?, "components"?: ["<item id>"], "trait"?, "unique"?: true,
//                            "slots"?: 3, "exclude"?: true } },
//   "augments":  { "<id>": { "name"?, "tier"?: "silver" | "gold" | "prismatic" } }
// }
// Any key starting with "_" (e.g. "_source", "_note") is documentation and ignored by the script.
import { readFile } from 'node:fs/promises'
import type { DraftSet } from './model.ts'
import { exists } from './util.ts'

type Section = Record<string, Record<string, unknown>>
interface Overrides {
  set?: { name?: string; teamPlannerSet?: string }
  champions?: Section
  traits?: Section
  items?: Section
  augments?: Section
}

const ALLOWED = {
  champions: ['name', 'cost', 'traits', 'role', 'unlockable', 'unlockCondition', 'teamSlots', 'teamPlannerCode', 'splashSkin', 'splashFocus', 'splashFlip', 'splashWiki'],
  traits: ['name', 'description', 'breakpoints', 'countBy', 'type'],
  items: ['name', 'kind', 'components', 'trait', 'unique', 'slots'],
  augments: ['name', 'tier']
} as const

export async function applyOverrides(draft: DraftSet, path: string): Promise<number> {
  if (!(await exists(path))) return 0
  const o = JSON.parse(await readFile(path, 'utf-8')) as Overrides
  let applied = 0
  if (o.set?.name) draft.setName = o.set.name
  if (o.set?.teamPlannerSet) draft.teamPlannerSet = o.set.teamPlannerSet

  for (const section of ['champions', 'traits', 'items', 'augments'] as const) {
    const entries = o[section] ?? {}
    const list = draft[section] as { id: string }[]
    const byId = new Map(list.map((e) => [e.id, e as Record<string, unknown>]))
    for (const [id, patch] of Object.entries(entries)) {
      if (id.startsWith('_')) continue
      const target = byId.get(id)
      if (!target) {
        draft.notes.push(`overrides.json: ${section}.${id} doesn't match any harvested entry.`)
        continue
      }
      if (section === 'items' && patch.exclude === true) {
        draft.items = draft.items.filter((i) => i.id !== id)
        applied++
        continue
      }
      for (const key of ALLOWED[section]) {
        if (key in patch) {
          target[key] = patch[key]
          applied++
        }
      }
    }
  }
  return applied
}
