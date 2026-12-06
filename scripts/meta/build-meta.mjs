// Clean-data step of `npm run package` / `npm run release`: bundles a fresh copy of the PUBLISHED
// meta data with the app, as the fallback for a first launch offline.
//
//   node scripts/meta/build-meta.mjs      -> out/meta/meta.json (electron-builder copies it to
//                                            resources/meta/meta.json in the installer)
//
// It downloads meta.json from the repo's `meta` branch (what the dev published from the app's
// Dev mode page), checks it with the same rules as Publish (src/main/meta-check.ts, which Node
// runs directly) and writes it. Problems stop the build. Test or scratch comps never get in: a
// publish refuses them, and this checks again.
//
// Until the first publish there's no `meta` branch: then (only then) it bundles the repo's own
// data/ meta files instead, with test / scratch comps left out and listed.
// User data is never part of it. See CLAUDE.md, "Meta data and user data".

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { checkBundle, loadGameNames, readMetaFolder } from '../../src/main/meta-check.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const DATA = join(ROOT, 'data')
const source = (file) => readFileSync(join(ROOT, file), 'utf-8')
const constant = (file, name) => /export const \w+ = (.+)/.exec(source(file).split('\n').find((l) => l.startsWith(`export const ${name} =`)) ?? '')?.[1]

// The app's own constants, read from its sources so the two can't drift apart.
const rules = {
  metaFormat: Number(constant('src/renderer/src/types/meta.ts', 'META_FORMAT')),
  compFormat: Number(constant('src/renderer/src/types/comp.ts', 'COMP_FORMAT')),
  augmentCategories: [...constant('src/renderer/src/types/game.ts', 'AUGMENT_CATEGORIES').matchAll(/'([a-z]+)'/g)].map((m) => m[1])
}
const META_URL = /export const META_URL = '([^']+)'/.exec(source('src/main/meta.ts'))[1]

const game = loadGameNames(DATA)
const fail = (msg) => {
  console.log(`\n${msg}`)
  process.exit(1)
}

console.log('Bundling the published meta data (clean-data step):')
let bundle
let res
try {
  res = await fetch(`${META_URL}?t=${Date.now()}`, { cache: 'no-store' })
} catch (err) {
  fail(`Couldn't download the published meta data (${err.message}). The installer needs a fresh copy: check the internet connection and build again.`)
}

if (res.status === 404) {
  // Nothing published yet: the repo's data/ meta files, this once.
  if (!existsSync(join(DATA, 'comps'))) fail('Nothing is published yet and the repo has no meta files. Publish from the Dev mode page first.')
  console.log('  Nothing published yet: bundling the repo\'s data/ meta files instead.')
  const { bundle: folder, errors } = readMetaFolder(DATA, Object.keys(game))
  const result = checkBundle({ ...folder, metaFormat: rules.metaFormat }, game, rules)
  for (const j of result.junk) console.log(`  left out: comp "${j.name}": ${j.reason}`)
  const skip = new Set(result.junk.map((j) => j.id))
  bundle = { metaFormat: rules.metaFormat, publishedAt: new Date().toISOString(), comps: folder.comps.filter((c) => !skip.has(c?.id)), sets: folder.sets }
  for (const w of result.warnings) console.log(`  note: ${w}`)
  for (const e of [...errors, ...result.errors]) console.log(`  ERROR: ${e}`)
  if (errors.length || result.errors.length) fail('The meta data has errors (above); fix them before building the installer.')
} else {
  if (!res.ok) fail(`Downloading the published meta data failed (HTTP ${res.status}). Build again in a minute.`)
  bundle = JSON.parse(await res.text())
  if (bundle.metaFormat !== rules.metaFormat) fail(`The published meta data has format ${bundle.metaFormat}, but this build reads ${rules.metaFormat}. Publish again from this version of the app first.`)
  const result = checkBundle(bundle, game, rules)
  for (const w of result.warnings) console.log(`  note: ${w}`)
  for (const j of result.junk) console.log(`  ERROR: comp "${j.name}": ${j.reason}`)
  for (const e of result.errors) console.log(`  ERROR: ${e}`)
  if (result.errors.length || result.junk.length) fail('The published meta data has problems (above). Fix them in dev mode and publish again before building.')
  console.log(`  published ${bundle.publishedAt}`)
}

const out = join(ROOT, 'out', 'meta')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'meta.json'), JSON.stringify(bundle, null, 2) + '\n')
console.log(`  ${bundle.comps.length} meta comp(s): ${bundle.comps.map((c) => c.name).join(', ') || 'none'}`)
console.log(`  sets: ${Object.keys(bundle.sets).join(', ')}`)
console.log('  -> out/meta/meta.json')
