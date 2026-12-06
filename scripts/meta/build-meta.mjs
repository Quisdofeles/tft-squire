// Clean-data step of `npm run package` / `npm run release`: bundles the meta data with the app.
//
//   node scripts/meta/build-meta.mjs      -> out/meta/meta.json (electron-builder copies it to
//                                            resources/meta/meta.json in the installer)
//
// Only real meta data goes in: comps that look like test or scratch work (test ids, default or
// "(copy)" names, empty boards) are left out and listed; broken data (bad JSON, unknown ids)
// stops the build. The installer never contains data/comps/, data/tier-lists/, best-in-slot.json
// or item-champions.json themselves (electron-builder.yml), only this file. User data is never
// part of it. See CLAUDE.md, "Meta data and publish-meta".

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { collectMeta, report, ROOT } from './meta-lib.mjs'

const result = collectMeta()
console.log('Bundling meta data (clean-data step):')
if (!report(result, { junkIsError: false })) {
  console.log('\nThe meta data has errors (above); fix them before building the installer.')
  process.exit(1)
}
const bundle = { ...result.bundle, publishedAt: new Date().toISOString() }
const out = join(ROOT, 'out', 'meta')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'meta.json'), JSON.stringify(bundle, null, 2) + '\n')
console.log(`  ${bundle.comps.length} meta comp(s): ${bundle.comps.map((c) => c.name).join(', ') || 'none'}`)
console.log(`  sets: ${Object.keys(bundle.sets).join(', ')}`)
console.log('  -> out/meta/meta.json')
