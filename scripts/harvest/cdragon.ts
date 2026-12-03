// CommunityDragon's TFT data file (cdragon/tft/en_us.json).
// Used for older sets, and to fill gaps for the current set once CommunityDragon publishes it
// in this format (TFT's move to Unreal Engine means new sets can show up here late or not at all).
//
// What the file looks like (checked against patch 16.23):
// - `items`: every item AND augment from every set, keyed by `apiName`. Augments have isAugment.
// - `setData`: one entry per game mode. Standard sets have mutator "TFTSet<N>"; anything with a
//   suffix (_PVEMODE, _PAIRS, _TURBO, Event...) or "Tutorial" is a variant mode.
// - Champions list their traits by display NAME, not id.
// - Champion art fields are misleadingly named: `tileIcon` = small square HUD icon,
//   `squareIcon` = shop tile art, `icon` = centered splash.
// - Asset paths ("ASSETS/.../x.tex") become URLs by lowercasing, swapping .tex/.dds for .png,
//   and prefixing https://raw.communitydragon.org/<channel>/game/.
import type {
  AugmentTier,
  ChampionCost,
  ItemKind,
  TraitStyle
} from '../../src/renderer/src/types/game.ts'
import type { DraftSet, WithSrc } from './model.ts'
import type { Augment, Champion, Item, Trait } from '../../src/renderer/src/types/game.ts'
import { cachedText, fetchJson, log, normName } from './util.ts'

export type Channel = 'latest' | 'pbe'

interface RawItem {
  apiName: string
  associatedTraits: string[]
  composition: string[]
  desc: string | null
  effects: Record<string, number | null> | null
  icon: string | null
  isAugment: boolean
  name: string | null
  tags: string[]
}

interface RawChampion {
  apiName: string
  name: string
  cost: number
  role: string | null
  traits: string[]
  icon: string | null
  squareIcon: string | null
  tileIcon: string | null
  stats: Record<string, number | null> | null
  ability: {
    name: string
    desc: string
    variables: { name: string; value: (number | null)[] | null }[]
  } | null
}

interface RawTrait {
  apiName: string
  name: string
  desc: string | null
  icon: string | null
  effects: {
    minUnits: number | null
    style: number
    variables: Record<string, number | null>
  }[]
}

interface RawSetData {
  number: number
  mutator: string
  name: string
  champions: RawChampion[]
  traits: RawTrait[]
  items: string[]
  augments: string[]
}

export interface CDragonFile {
  items: RawItem[]
  setData: RawSetData[]
}

export interface CDragon {
  channel: Channel
  /** e.g. "16.23.8418428+branch.releases-16-23.content.release" */
  version: string
  patch: string
  sourceUrl: string
  file: CDragonFile
}

export async function loadCDragon(channel: Channel, force: boolean): Promise<CDragon> {
  const meta = await fetchJson<{ version: string }>(
    `https://raw.communitydragon.org/${channel}/content-metadata.json`
  )
  const version = meta.version
  const patch = version.split('.').slice(0, 2).join('.')
  const sourceUrl = `https://raw.communitydragon.org/${channel}/cdragon/tft/en_us.json`
  const safe = version.replace(/[^\w.-]/g, '_')
  const text = await cachedText(`cdragon-${channel}-${safe}-en_us.json`, sourceUrl, force)
  return { channel, version, patch, sourceUrl, file: JSON.parse(text) as CDragonFile }
}

export function imageUrl(channel: Channel, assetPath: string | null | undefined): string | undefined {
  if (!assetPath || assetPath === 'None') return undefined
  const p = assetPath.toLowerCase().replace(/\.(tex|dds)$/, '.png')
  return `https://raw.communitydragon.org/${channel}/game/${p}`
}

/** The standard-set entry for set N (mutator exactly "TFTSet<N>"), if the file has one. */
export function standardSet(cd: CDragon, n: number): RawSetData | undefined {
  return cd.file.setData.find((s) => s.mutator === `TFTSet${n}`)
}

// Non-playable units that still have a cost and traits (summons, clones, PvE monsters...).
const NON_PLAYABLE = /minion|clone|summon|tracker|fakeunit|pve|enemy|dummy|armorykey|chest/i

function isPlayable(c: RawChampion): boolean {
  return c.cost >= 1 && c.cost <= 7 && c.cost !== 6 && c.traits.length > 0 && !NON_PLAYABLE.test(c.apiName)
}

export function listSets(cd: CDragon): { number: number; mutator: string; name: string; playable: number; standard: boolean }[] {
  return cd.file.setData
    .map((s) => ({
      number: s.number,
      mutator: s.mutator,
      name: s.name,
      playable: s.champions.filter(isPlayable).length,
      standard: s.mutator === `TFTSet${s.number}`
    }))
    .sort((a, b) => b.number - a.number || a.mutator.localeCompare(b.mutator))
}

/** Highest standard set with a real roster. */
export function liveSetNumber(cd: CDragon): number | undefined {
  return listSets(cd).find((s) => s.standard && s.playable >= 20)?.number
}

const STYLE: Record<number, TraitStyle> = {
  1: 'bronze',
  3: 'silver',
  4: 'unique',
  5: 'gold',
  6: 'prismatic'
}

/** Keep only real numeric values with readable names (drops "{hash}" keys and nulls). */
function cleanNumbers(obj: Record<string, number | null> | null | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(obj ?? {})) {
    if (typeof v === 'number' && !k.startsWith('{')) out[k] = v
  }
  return out
}

/** Augment tier from the icon file name suffix: -i/_ii/_iii or 1/2/3. Null if there is none. */
export function augmentTierFromIcon(icon: string | null): AugmentTier | null {
  if (!icon) return null
  const base = icon.toLowerCase().split('/').pop()!.replace(/\.(tex|dds|png)$/, '')
  const m = base.match(/[-_](iii|ii|i)$/) ?? base.match(/[a-z]([123])$/)
  if (!m) return null
  return ({ i: 'silver', '1': 'silver', ii: 'gold', '2': 'gold', iii: 'prismatic', '3': 'prismatic' } as const)[
    m[1] as 'i' | 'ii' | 'iii' | '1' | '2' | '3'
  ]
}

// Support items carry this tag hash in the data (checked on Zeke's Herald, Chalice, Moonstone...).
const SUPPORT_TAG = '{27557a09}'

// Handles both id styles: old engine ("TFT_Item_Deathblade", "TFT17_Item_XEmblemItem") and
// new Unreal engine ("DA_Deathblade", "DA_Component_BFSword", "DA_18_EmblemFae").
function itemKind(i: RawItem): ItemKind | null {
  const id = i.apiName
  const oldStyle = /_Item_/.test(id)
  if ((!oldStyle && !id.startsWith('DA_')) || !i.name || /Debug|Blank|EmptyBag|UnusableSlot|Consumable/.test(id)) return null
  if (i.tags.includes('component') || /^DA_Component_/.test(id)) return 'component'
  if (/EmblemItem$|^DA_.*Emblem/.test(id)) return 'emblem'
  // Riot's support tag wins over id patterns: Randuin's Omen keeps an old Ornn-artifact id and
  // Zz'Rot Portal's only tagged entry is its radiant one, but both are support items.
  if (i.tags.includes(SUPPORT_TAG) || /Support$/.test(id)) return 'support'
  if (/_?Radiant$/.test(id) && !/PsyOps/.test(id) && (/^TFT\d*_Item_/.test(id) || id.startsWith('DA_'))) return 'radiant'
  if (/_Item_Artifact_|_Item_Ornn|^DA_Artifact_/.test(id)) return 'artifact'
  if (i.composition.length === 2) return 'completed'
  return null
}

/** Convert one standard set to the draft model. */
export function convertCDragonSet(cd: CDragon, n: number): DraftSet {
  const set = standardSet(cd, n)
  if (!set) throw new Error(`CommunityDragon (${cd.channel}) has no standard set ${n}.`)
  const notes: string[] = []
  const byApi = new Map(cd.file.items.map((i) => [i.apiName, i]))

  const playable = set.champions.filter(isPlayable)

  // Trait names -> ids. Some names are shared by variants (e.g. Stargazer_*); prefer the shortest id.
  const traitIdByName = new Map<string, string>()
  for (const t of [...set.traits].sort((a, b) => a.apiName.length - b.apiName.length)) {
    if (!traitIdByName.has(t.name)) traitIdByName.set(t.name, t.apiName)
  }
  const usedTraits = new Set<string>()

  const champions: WithSrc<Champion>[] = playable.map((c) => {
    const traits = c.traits.map((name) => {
      const id = traitIdByName.get(name)
      if (!id) notes.push(`Champion ${c.apiName}: trait "${name}" not found in trait list.`)
      return id ?? name
    })
    traits.forEach((t) => usedTraits.add(t))
    const s = c.stats ?? {}
    return {
      id: c.apiName,
      name: c.name,
      cost: c.cost as ChampionCost,
      traits,
      role: c.role ?? null,
      stats: c.stats
        ? {
            hp: s.hp ?? 0,
            mana: s.mana ?? 0,
            initialMana: s.initialMana ?? 0,
            damage: s.damage ?? 0,
            attackSpeed: s.attackSpeed ?? 0,
            armor: s.armor ?? 0,
            magicResist: s.magicResist ?? 0,
            critChance: s.critChance ?? 0,
            critMultiplier: s.critMultiplier ?? 0,
            range: s.range ?? 0
          }
        : null,
      ability: c.ability
        ? {
            name: c.ability.name,
            description: c.ability.desc ?? '',
            variables: Object.fromEntries(
              (c.ability.variables ?? []).map((v) => [v.name, (v.value ?? []).map((x) => x ?? 0)])
            )
          }
        : null,
      iconPath: null,
      tilePath: null,
      splashPath: null,
      src: {
        icon: imageUrl(cd.channel, c.tileIcon),
        tile: imageUrl(cd.channel, c.squareIcon),
        splash: imageUrl(cd.channel, c.icon)
      }
    }
  })

  const traits: WithSrc<Trait>[] = set.traits
    .filter((t) => usedTraits.has(t.apiName))
    .map((t) => ({
      id: t.apiName,
      name: t.name,
      description: t.desc ?? '',
      breakpoints: t.effects
        .filter((e) => typeof e.minUnits === 'number')
        .map((e) => ({
          count: e.minUnits as number,
          style: STYLE[e.style] ?? 'bronze',
          variables: cleanNumbers(e.variables)
        })),
      iconPath: null,
      src: { icon: imageUrl(cd.channel, t.icon) }
    }))

  const items: WithSrc<Item>[] = []
  for (const id of set.items) {
    const raw = byApi.get(id)
    const kind = raw && itemKind(raw)
    if (!raw || !kind) continue
    items.push({
      id,
      name: raw.name!,
      kind,
      description: raw.desc ?? '',
      components: raw.composition,
      iconPath: null,
      src: { icon: imageUrl(cd.channel, raw.icon) }
    })
  }

  const augments: WithSrc<Augment>[] = []
  for (const id of set.augments) {
    const raw = byApi.get(id)
    if (!raw || !raw.name) continue
    augments.push({
      id,
      name: raw.name,
      tier: augmentTierFromIcon(raw.icon),
      description: raw.desc ?? '',
      iconPath: null,
      src: { icon: imageUrl(cd.channel, raw.icon) }
    })
  }

  log(`  CommunityDragon set ${n}: ${champions.length} champions, ${traits.length} traits, ${items.length} items, ${augments.length} augments`)
  return {
    setNumber: n,
    setName: set.name,
    patch: cd.patch,
    sources: [{ name: 'CommunityDragon', url: cd.sourceUrl, used: 'all game data and images', version: cd.version }],
    champions,
    traits,
    items,
    augments,
    notes
  }
}

/**
 * Item recipes and kinds from the newest standard set, keyed by normalized item NAME.
 * Recipes rarely change between sets, so this fills recipes for sources that don't ship them.
 */
export function itemReferenceByName(cd: CDragon): { setNumber: number; byName: Map<string, { kind: ItemKind; components: string[] }> } | undefined {
  const n = liveSetNumber(cd)
  const set = n !== undefined ? standardSet(cd, n) : undefined
  if (!set || n === undefined) return undefined
  const byApi = new Map(cd.file.items.map((i) => [i.apiName, i]))
  const byName = new Map<string, { kind: ItemKind; components: string[] }>()
  for (const id of set.items) {
    const raw = byApi.get(id)
    const kind = raw && itemKind(raw)
    if (!raw || !kind) continue
    // Components are returned as NAMES so they can be matched against another source's ids.
    const components = raw.composition.map((c) => byApi.get(c)?.name ?? c)
    byName.set(normName(raw.name!), { kind, components })
  }
  return { setNumber: n, byName }
}
