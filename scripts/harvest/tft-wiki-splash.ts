// Full-size champion splash art for the Team builder / Comp overview backgrounds: the set's own
// art, from the League of Legends Wiki (wiki.leagueoflegends.com, community-run).
//
// TFT's files (the Unreal export, see cdragon-unreal.ts) only have the set art as a 512x512 crop
// (*_mobile.png) and a 256x152 shop tile. The wiki hosts the same art uncropped, wide (usually
// 1006x596), in "Category:TFT champion skins", named "<Champion> <Skin>Skin TFT.png".
//
// Which file is this set's? File names don't say the set, so:
//   1. Candidates per champion: files whose title starts with the champion's name.
//   2. Each candidate's 300px thumbnail is compared with the set's 512 art (normalized
//      cross-correlation of small grayscale copies, over a range of crop sizes and positions):
//      the 512 art is a square crop of the wide art, so the right file contains it.
//   3. The set's files are uploaded together (Set 19: within two days). The window starts two
//      weeks before the earliest confident match; candidates outside it are dropped and the
//      comparison is redone, which settles champions whose art was re-cropped (lower scores).
// Where the 512 crop sits in the wide art also gives the face position (`splashFocus`), unless
// overrides.json sets it. overrides.json "splashWiki" forces a file by title.
//
// Only the wiki's static API (api.php, read only) and image files are used, with an honest
// User-Agent. Thumbnails are cached in .cache/harvest/wiki-thumbs/.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import type { DraftSet } from './model.ts'
import { cacheDir, exists, fetchBuffer, fetchJson, log, repoRoot, writeFileSafe } from './util.ts'

const WIKI = 'https://wiki.leagueoflegends.com/en-us'
const CATEGORY = 'Category:TFT_champion_skins'
/** Matches at or above this are trusted to date the set's uploads. */
const CONFIDENT = 0.85
/** The set art's face spot (lib/backgrounds.ts SET_ART_FACE), as a share of the crop. */
const CROP_FACE = { x: 0.5, y: 0.4 }
/** Wiki names that differ from the TFT unit's name. */
const ALIASES: Record<string, string[]> = { 'Nunu & Willump': ['Nunu'] }

interface WikiFile {
  title: string // "Leona KDAManagerSkin TFT.png"
  url: string
  width: number
  height: number
  uploaded: string // ISO time
}

interface Match {
  file: WikiFile
  score: number
  /** Where the set art sits in the wide file (shares of its width / height). */
  x: number
  y: number
  w: number
  h: number
}

async function listFiles(): Promise<WikiFile[]> {
  const files: WikiFile[] = []
  let cont: Record<string, string> = {}
  for (;;) {
    const q = new URLSearchParams({
      action: 'query',
      generator: 'categorymembers',
      gcmtitle: CATEGORY,
      gcmtype: 'file',
      gcmlimit: '500',
      prop: 'imageinfo',
      iiprop: 'url|size|timestamp',
      format: 'json',
      ...cont
    })
    type Page = { title: string; imageinfo?: { url: string; width: number; height: number; timestamp: string }[] }
    const j = await fetchJson<{ query?: { pages: Record<string, Page> }; continue?: Record<string, string> }>(`${WIKI}/api.php?${q}`)
    for (const p of Object.values(j.query?.pages ?? {})) {
      const i = p.imageinfo?.[0]
      if (i) files.push({ title: p.title.replace(/^File:/, ''), url: i.url, width: i.width, height: i.height, uploaded: i.timestamp })
    }
    if (!j.continue) return files
    cont = j.continue
  }
}

const T = 24 // the set art is compared at 24x24

async function gray(buf: Buffer, w: number, h: number): Promise<Float32Array> {
  const data = await sharp(buf).resize(w, h, { fit: 'fill' }).removeAlpha().greyscale().raw().toBuffer()
  return Float32Array.from(data)
}

/** Best position of `crop` (square) inside `wide`, over crop sizes 30–100% of its height. */
async function locate(crop: Float32Array, cropNorm: number, wide: Buffer): Promise<Omit<Match, 'file'>> {
  const meta = await sharp(wide).metadata()
  let best = { score: -2, x: 0, y: 0, w: 0, h: 0 }
  for (let f = 0.3; f <= 1.0001; f *= 1.05) {
    const H = Math.round(T / f)
    const W = Math.round((H * meta.width!) / meta.height!)
    const img = await gray(wide, W, H)
    for (let y = 0; y + T <= H; y++)
      for (let x = 0; x + T <= W; x++) {
        let sum = 0
        let sq = 0
        let cross = 0
        for (let j = 0; j < T; j++) {
          const row = (y + j) * W + x
          for (let i = 0; i < T; i++) {
            const p = img[row + i]
            sum += p
            sq += p * p
            cross += p * crop[j * T + i]
          }
        }
        const variance = sq - (sum * sum) / (T * T)
        if (variance <= 1e-6) continue
        const score = cross / (Math.sqrt(variance) * cropNorm)
        if (score > best.score) best = { score, x: x / W, y: y / H, w: T / W, h: T / H }
      }
  }
  return best
}

async function thumbnail(file: WikiFile): Promise<Buffer> {
  const path = join(cacheDir, 'wiki-thumbs', `${file.title.replace(/[^\w.-]+/g, '_')}-${file.uploaded.replace(/\D/g, '')}.png`)
  if (await exists(path)) return readFile(path)
  const name = file.url.split('/images/')[1].split('?')[0]
  const buf = await fetchBuffer(`${WIKI}/images/thumb/${name}/300px-${name}`)
  await writeFileSafe(path, buf)
  return buf
}

/**
 * Set each champion's `src.splashFull` to its set art on the wiki (the League splash from
 * lol-splash.ts becomes the fallback) and `splashFocus` to where its face is. Needs the set's
 * 512 art (`src.splash`). Returns the champions without a wiki match.
 */
export async function fillWikiSplash(draft: DraftSet, setId: string): Promise<string[]> {
  const files = (await listFiles()).filter((f) => f.width >= 900)
  log(`  League Wiki: ${files.length} wide TFT skin files`)
  const raw = (c: DraftSet['champions'][number]): { splashWiki?: string; splashFocus?: unknown } =>
    c as unknown as { splashWiki?: string; splashFocus?: unknown }

  // The set's 512 art per champion, as a normalized 24x24 grayscale template.
  const templates = new Map<string, { crop: Float32Array; norm: number }>()
  for (const c of draft.champions) {
    const local = join(repoRoot, 'assets', setId, 'champions', 'splash', `${c.id}.webp`)
    const buf = (await exists(local)) ? await readFile(local) : c.src.splash ? await fetchBuffer(c.src.splash) : null
    if (!buf) continue
    const crop = await gray(buf, T, T)
    const mean = crop.reduce((a, b) => a + b, 0) / crop.length
    let norm = 0
    for (let i = 0; i < crop.length; i++) {
      crop[i] -= mean
      norm += crop[i] ** 2
    }
    templates.set(c.id, { crop, norm: Math.sqrt(norm) })
  }

  const candidates = (name: string): WikiFile[] => {
    const names = [name, ...(ALIASES[name] ?? [])].map((n) => `${n.toLowerCase()} `)
    return files.filter((f) => names.some((n) => f.title.toLowerCase().startsWith(n)))
  }
  const scored = new Map<string, Match[]>()
  let done = 0
  for (const c of draft.champions) {
    const t = templates.get(c.id)
    const list: Match[] = []
    if (t)
      for (const file of candidates(c.name)) {
        try {
          list.push({ file, ...(await locate(t.crop, t.norm, await thumbnail(file))) })
        } catch (e) {
          draft.notes.push(`Wiki thumbnail failed for ${file.title}: ${e instanceof Error ? e.message : e}`)
        }
      }
    scored.set(c.id, list.sort((a, b) => b.score - a.score))
    process.stdout.write(`\r  matching set art: ${++done}/${draft.champions.length}`)
  }
  process.stdout.write('\n')

  // The set's upload window, from the confident matches.
  const confident = [...scored.values()].map((l) => l[0]).filter((m) => m && m.score >= CONFIDENT)
  const earliest = Math.min(...confident.map((m) => Date.parse(m.file.uploaded)))
  const from = Number.isFinite(earliest) ? earliest - 14 * 864e5 : 0

  const missing: string[] = []
  const unsure: string[] = []
  for (const c of draft.champions) {
    const forced = raw(c).splashWiki
    delete raw(c).splashWiki
    const list = scored.get(c.id) ?? []
    const pick = forced
      ? (list.find((m) => m.file.title === forced) ?? null)
      : (list.find((m) => Date.parse(m.file.uploaded) >= from) ?? null)
    if (!pick) {
      missing.push(c.name)
      continue
    }
    c.src.splashFullFallback = c.src.splashFull // the League splash, if any
    c.src.splashFull = pick.file.url
    if (pick.score < CONFIDENT) unsure.push(`${c.name} (${pick.file.title}, ${pick.score.toFixed(2)})`)
    // Face position, unless overrides.json set it. Low scores can be misplaced: check those
    // with scripts/harness/splash-check.mjs.
    if (!raw(c).splashFocus) {
      const r = (v: number): number => Math.round(Math.min(100, Math.max(0, v * 100)))
      c.splashFocus = { x: r(pick.x + CROP_FACE.x * pick.w), y: r(pick.y + CROP_FACE.y * pick.h) }
    }
  }
  draft.sources.push({
    name: 'League of Legends Wiki (TFT champion skins)',
    url: `${WIKI}/${CATEGORY}`,
    used: `full-size backgrounds: the set's own champion art, ~1006x596 (${draft.champions.length - missing.length} champions)`
  })
  if (missing.length) draft.notes.push(`No set art on the League Wiki (background uses the League splash or 512 set art): ${missing.join(', ')}.`)
  if (unsure.length) draft.notes.push(`Wiki set art matched with low confidence (check the face position): ${unsure.join('; ')}.`)
  log(`  League Wiki set art: ${draft.champions.length - missing.length}/${draft.champions.length} champions`)
  return missing
}
