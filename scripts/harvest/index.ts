// TFT Squire harvest: pulls one TFT set's game data and images into data/sets/set-XX/ and
// assets/set-XX/. Run with `npm run harvest -- [--set N] [--pbe] [--list] [--force]`.
//
// Sources, in order (later ones only fill gaps, except overrides which always win):
//   1. Data Dragon (Riot's static CDN) for the current live set: names, costs, icons, lists.
//      CommunityDragon's en_us.json instead, for older sets or --pbe.
//   2. CommunityDragon en_us.json, same set: fills traits, breakpoints, stats, tiers... once it
//      has the set. Item recipes from its newest set, matched by item name.
//   3. CommunityDragon Unreal export: champion splash art and the in-game Team Planner's art.
//   3b. League of Legends Wiki: the set's own champion art, wide (full-size backgrounds);
//       League of Legends splash art (CommunityDragon CDN, Data Dragon) as its fallback.
//   4. CommunityDragon client data (tftchampions-teamplanner.json): in-game Team Planner codes.
//   5. data/sets/set-XX/overrides.json: hand-maintained corrections. Always wins.
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import type { SetManifest } from '../../src/renderer/src/types/game.ts'
import { fillArtFromUnreal, pickVersion } from './cdragon-unreal.ts'
import { fillFullSplash } from './lol-splash.ts'
import { fillWikiSplash } from './tft-wiki-splash.ts'
import {
  type Channel,
  convertCDragonSet,
  itemReferenceByName,
  listSets,
  liveSetNumber,
  loadCDragon,
  standardSet
} from './cdragon.ts'
import { convertDDragon, type DDragon, loadDDragon } from './ddragon.ts'
import { downloadAll, type ImageJob } from './download.ts'
import { type DraftSet, fillGaps, type Src } from './model.ts'
import { applyOverrides } from './overrides.ts'
import { fillTeamPlannerCodes } from './team-planner.ts'
import { log, normName, repoRoot, writeFileSafe } from './util.ts'

const SIZE_LIMIT_MB = 150

const { values: args } = parseArgs({
  options: {
    set: { type: 'string' },
    pbe: { type: 'boolean', default: false },
    list: { type: 'boolean', default: false },
    force: { type: 'boolean', default: false }
  }
})

async function dirSize(dir: string): Promise<number> {
  let total = 0
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const e of entries) {
    const p = join(dir, e.name)
    total += e.isDirectory() ? await dirSize(p) : (await stat(p)).size
  }
  return total
}

const mb = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(1)} MB`

/** Same set from CommunityDragon fills empty fields by id; then item recipes by name. */
function fillFromCDragon(draft: DraftSet, cd: Awaited<ReturnType<typeof loadCDragon>>): void {
  if (standardSet(cd, draft.setNumber)) {
    const extra = convertCDragonSet(cd, draft.setNumber)
    let filled = 0
    for (const section of ['champions', 'traits', 'items', 'augments'] as const) {
      const byId = new Map((extra[section] as { id: string; src: Src }[]).map((e) => [e.id, e]))
      for (const e of draft[section] as { id: string; src: Src }[]) {
        const match = byId.get(e.id)
        if (match) filled += fillGaps(e, match)
      }
    }
    draft.sources.push({ name: 'CommunityDragon', url: cd.sourceUrl, used: `gap-fill for set ${draft.setNumber} (${filled} fields)` })
  } else {
    draft.notes.push(
      `CommunityDragon (${cd.channel}) has no set ${draft.setNumber} yet; champion traits, breakpoints and augment tiers rely on overrides.json.`
    )
  }

  // Recipes: items still without components get them from CommunityDragon's newest set by name.
  const ref = itemReferenceByName(cd)
  if (!ref) return
  const idByName = new Map(draft.items.map((i) => [normName(i.name), i.id]))
  let recipes = 0
  const unknown: string[] = []
  for (const item of draft.items) {
    if (item.components.length > 0 || item.kind !== 'completed') continue
    const r = ref.byName.get(normName(item.name))
    if (!r) {
      unknown.push(item.name)
      continue
    }
    item.kind = r.kind
    const ids = r.components.map((name) => idByName.get(normName(name)))
    if (ids.every(Boolean)) {
      item.components = ids as string[]
      if (ids.length) recipes++
    }
  }
  if (ref.setNumber !== draft.setNumber) {
    draft.sources.push({
      name: 'CommunityDragon',
      url: cd.sourceUrl,
      used: `item recipes and kinds matched by name from set ${ref.setNumber} (${recipes} recipes)`
    })
  }
  if (unknown.length) draft.notes.push(`No recipe/kind found (left as "completed", no components): ${unknown.join(', ')}.`)
}

function buildJobs(draft: DraftSet, setId: string): ImageJob[] {
  const assetsRoot = join(repoRoot, 'assets')
  const jobs: ImageJob[] = []
  const add = (url: string | undefined, rel: string, format: 'png' | 'webp', label: string, fallbackUrl?: string): void => {
    if (url) jobs.push({ url, fallbackUrl, dest: join(assetsRoot, rel), format, label: `${label}|${rel}` })
  }
  for (const c of draft.champions) {
    add(c.src.icon, `${setId}/champions/icons/${c.id}.png`, 'png', `champion ${c.id} icon`)
    add(c.src.tile, `${setId}/champions/tiles/${c.id}.webp`, 'webp', `champion ${c.id} tile`)
    add(c.src.splash, `${setId}/champions/splash/${c.id}.webp`, 'webp', `champion ${c.id} splash`)
    add(c.src.splashFull, `${setId}/champions/splash-full/${c.id}.webp`, 'webp', `champion ${c.id} splash-full`, c.src.splashFullFallback)
    add(c.src.portrait, `${setId}/champions/planner-portraits/${c.id}.webp`, 'webp', `champion ${c.id} portrait`)
    add(c.src.planner, `${setId}/champions/planner-cards/${c.id}.webp`, 'webp', `champion ${c.id} planner`)
  }
  for (const t of draft.traits) add(t.src.icon, `${setId}/traits/${t.id}.png`, 'png', `trait ${t.id}`)
  for (const i of draft.items) add(i.src.icon, `${setId}/items/${i.id}.png`, 'png', `item ${i.id}`)
  for (const a of draft.augments) add(a.src.icon, `${setId}/augments/${a.id}.png`, 'png', `augment ${a.id}`)
  return jobs
}

async function main(): Promise<void> {
  const channel: Channel = args.pbe ? 'pbe' : 'latest'
  log(`Loading sources (${channel})...`)
  const cd = await loadCDragon(channel, args.force)
  let dd: DDragon | undefined
  if (channel === 'latest') {
    try {
      dd = await loadDDragon(args.force)
    } catch (e) {
      log(`  Data Dragon unavailable: ${e instanceof Error ? e.message : e}`)
    }
  }
  const cdLive = liveSetNumber(cd)

  if (args.list) {
    log('')
    if (dd) log(`Data Dragon ${dd.version}: set ${dd.setNumber} (${dd.champions.length} units)  <- current live set`)
    log(`CommunityDragon ${channel} (${cd.version}):`)
    for (const s of listSets(cd)) {
      const tag = s.standard ? (s.number === cdLive ? 'standard, newest' : 'standard') : 'variant mode'
      log(`  set ${String(s.number).padStart(2)}  ${s.mutator.padEnd(28)} ${s.name.padEnd(12)} ${String(s.playable).padStart(3)} units  ${tag}`)
    }
    log('\nHarvest picks: Data Dragon\'s set when it matches, otherwise the newest CommunityDragon standard set.')
    return
  }

  const target = args.set ? Number(args.set) : Math.max(dd?.setNumber ?? 0, cdLive ?? 0)
  if (!Number.isInteger(target) || target <= 0) throw new Error(`Invalid --set value: ${args.set}`)

  let draft: DraftSet
  if (dd && dd.setNumber === target) {
    draft = convertDDragon(dd)
    fillFromCDragon(draft, cd)
  } else if (standardSet(cd, target)) {
    draft = convertCDragonSet(cd, target)
  } else {
    throw new Error(
      `Set ${target} not found. Data Dragon has set ${dd?.setNumber ?? '-'}; ` +
        `CommunityDragon ${channel} has standard sets ${listSets(cd).filter((s) => s.standard).map((s) => s.number).join(', ')}.`
    )
  }

  const setId = `set-${target}`
  const dataDir = join(repoRoot, 'data', 'sets', setId)
  try {
    await fillArtFromUnreal(draft, channel, args.force)
  } catch (e) {
    draft.notes.push(`Unreal export lookup failed: ${e instanceof Error ? e.message : e}`)
  }
  await fillTeamPlannerCodes(draft, channel, cd.version, args.force)
  // TFT patch: the Unreal export's version folder ("19.1.0" -> "19.1"). Data Dragon only has the
  // League client version ("16.23"), which is what draft.patch holds until now.
  try {
    const ue = await pickVersion(target, channel)
    const m = ue?.match(/^(\d+)\.(\d+)\./)
    if (m && Number(m[1]) === target) draft.patch = `${m[1]}.${m[2]}`
    else draft.notes.push(`TFT patch unknown; manifest "patch" is the data source version (${draft.patch}).`)
  } catch (e) {
    draft.notes.push(`TFT patch lookup failed: ${e instanceof Error ? e.message : e}`)
  }
  const overrides = await applyOverrides(draft, join(dataDir, 'overrides.json'))
  if (overrides) {
    draft.sources.push({ name: 'overrides.json', url: `data/sets/${setId}/overrides.json`, used: `hand-maintained corrections (${overrides} fields)` })
  }
  // After overrides: they can pick the League skin per champion ("splashSkin").
  try {
    await fillFullSplash(draft, args.force)
  } catch (e) {
    draft.notes.push(`League splash lookup failed: ${e instanceof Error ? e.message : e}`)
  }
  // The set's own art, wide, from the League Wiki (the League splash above becomes its fallback).
  try {
    await fillWikiSplash(draft, setId)
  } catch (e) {
    draft.notes.push(`League Wiki set art lookup failed: ${e instanceof Error ? e.message : e}`)
  }

  // Emblems: link each to the trait it grants, by name ("Rock Emblem" -> trait named "Rock").
  const traitByName = new Map(draft.traits.map((t) => [normName(t.name), t.id]))
  for (const i of draft.items) {
    if (i.kind !== 'emblem' || i.trait) continue
    const t = traitByName.get(normName(i.name.replace(/\s*Emblem$/i, '')))
    if (t) i.trait = t
    else draft.notes.push(`Emblem ${i.name} doesn't match any trait name.`)
  }

  // Integrity checks: references that point nowhere.
  const traitIds = new Set(draft.traits.map((t) => t.id))
  const itemIds = new Set(draft.items.map((i) => i.id))
  for (const c of draft.champions) {
    for (const t of c.traits) if (!traitIds.has(t)) draft.notes.push(`Champion ${c.id} references unknown trait ${t}.`)
  }
  for (const i of draft.items) {
    for (const c of i.components) if (!itemIds.has(c)) draft.notes.push(`Item ${i.id} references unknown component ${c}.`)
  }

  // Images.
  log(`Downloading images for ${setId}${args.force ? ' (--force)' : ''}...`)
  const jobs = buildJobs(draft, setId)
  const result = await downloadAll(jobs, args.force)
  const failedDest = new Set(result.failed.map((f) => f.job.dest))
  const pathFor = new Map<string, string>() // label prefix -> relative path
  for (const j of jobs) {
    if (failedDest.has(j.dest)) continue
    const [label, rel] = j.label.split('|')
    pathFor.set(label, rel)
  }
  for (const c of draft.champions) {
    c.iconPath = pathFor.get(`champion ${c.id} icon`) ?? null
    c.tilePath = pathFor.get(`champion ${c.id} tile`) ?? null
    c.splashPath = pathFor.get(`champion ${c.id} splash`) ?? null
    c.splashFullPath = pathFor.get(`champion ${c.id} splash-full`) ?? null
    c.plannerPortraitPath = pathFor.get(`champion ${c.id} portrait`) ?? null
    c.plannerSplashPath = pathFor.get(`champion ${c.id} planner`) ?? null
  }
  for (const t of draft.traits) t.iconPath = pathFor.get(`trait ${t.id}`) ?? null
  for (const i of draft.items) i.iconPath = pathFor.get(`item ${i.id}`) ?? null
  for (const a of draft.augments) a.iconPath = pathFor.get(`augment ${a.id}`) ?? null

  // Write JSON (without the remote `src` URLs).
  const strip = <T extends { src: Src }>(list: T[]): Omit<T, 'src'>[] => list.map(({ src: _src, ...rest }) => rest)
  const kindOrder = ['component', 'completed', 'emblem', 'radiant', 'artifact', 'support']
  const champions = strip([...draft.champions].sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name)))
  const traits = strip([...draft.traits].sort((a, b) => a.name.localeCompare(b.name)))
  const items = strip(
    [...draft.items].sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || a.name.localeCompare(b.name))
  )
  const augments = strip([...draft.augments].sort((a, b) => a.name.localeCompare(b.name)))
  const manifest: SetManifest = {
    setId,
    setNumber: target,
    setName: draft.setName,
    patch: draft.patch,
    teamPlannerSet: draft.teamPlannerSet,
    channel,
    sources: draft.sources,
    harvestedAt: new Date().toISOString(),
    counts: { champions: champions.length, traits: traits.length, items: items.length, augments: augments.length }
  }
  const json = (v: unknown): string => JSON.stringify(v, null, 2) + '\n'
  await writeFileSafe(join(dataDir, 'champions.json'), json(champions))
  await writeFileSafe(join(dataDir, 'traits.json'), json(traits))
  await writeFileSafe(join(dataDir, 'items.json'), json(items))
  await writeFileSafe(join(dataDir, 'augments.json'), json(augments))
  await writeFileSafe(join(dataDir, 'manifest.json'), json(manifest))

  // Report.
  const size = await dirSize(join(repoRoot, 'assets', setId))
  log('')
  log(`=== ${setId}: ${draft.setName} (patch ${draft.patch}, ${channel}) ===`)
  log(`Champions ${champions.length} | Traits ${traits.length} | Items ${items.length} | Augments ${augments.length}`)
  log(`Images: ${result.downloaded} downloaded, ${result.skipped} already present, ${result.failed.length} failed`)
  const gaps = [
    ['champions without traits', draft.champions.filter((c) => c.traits.length === 0).length],
    ['champions without splash', draft.champions.filter((c) => !c.splashPath).length],
    ['champions without full splash', draft.champions.filter((c) => !c.splashFullPath).length],
    ['champions without Team Planner art', draft.champions.filter((c) => !c.plannerPortraitPath || !c.plannerSplashPath).length],
    ['champions without Team Planner code', draft.champions.filter((c) => c.teamPlannerCode === undefined).length],
    ['traits without description', draft.traits.filter((t) => !t.description && !t.breakpoints.some((b) => b.effect)).length],
    ['champions without icon', draft.champions.filter((c) => !c.iconPath).length],
    ['traits without breakpoints', draft.traits.filter((t) => t.breakpoints.length === 0).length],
    ['augments without tier', draft.augments.filter((a) => !a.tier).length]
  ] as const
  for (const [label, n] of gaps) if (n) log(`  ${label}: ${n}`)
  for (const f of result.failed) log(`  FAILED ${f.job.label.split('|')[0]}: ${f.error}`)
  for (const n of draft.notes) log(`  note: ${n}`)
  log(`Assets on disk (assets/${setId}): ${mb(size)}, of which full splashes ${mb(await dirSize(join(repoRoot, 'assets', setId, 'champions', 'splash-full')))}`)
  if (size > SIZE_LIMIT_MB * 1024 * 1024) {
    log(`WARNING: over ${SIZE_LIMIT_MB} MB. Check before committing; this ships inside the installer.`)
  }
  log('Sources:')
  for (const s of draft.sources) log(`  ${s.name}: ${s.used}`)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
