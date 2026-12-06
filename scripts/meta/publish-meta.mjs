// npm run publish-meta: publish the repo's meta data to users.
//
//   npm run publish-meta                 validate, show what changed, ask, then publish
//   npm run publish-meta -- --dry-run    validate and show what changed; publish nothing
//   npm run publish-meta -- --yes        don't ask (still validates and shows the summary)
//
// What it does:
// 1. Validates the meta data (scripts/meta/meta-lib.mjs): schema, unknown ids, and no test or
//    scratch comps (those are errors here, so clean data/comps/ first). Any problem: nothing is
//    published.
// 2. Fetches the `meta` branch and compares with what's published now: comps added / removed /
//    changed (and tier moves), item and augment tier changes, Best in slot and item champions.
// 3. After a yes, commits meta.json (+ a README) to the `meta` branch and pushes it. The branch
//    has no shared history with main and holds nothing else; the app reads
//    https://raw.githubusercontent.com/Quisdofeles/tft-squire/meta/meta.json on launch.
//    Your working folder and current branch are never touched (git plumbing commands only).
//
// Pushing code to main never changes what users see: only this command does.

import { execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { collectMeta, report, ROOT } from './meta-lib.mjs'

const args = new Set(process.argv.slice(2))
const dryRun = args.has('--dry-run')
const yes = args.has('--yes')
const BRANCH = 'meta'

const git = (gitArgs, input) => execFileSync('git', gitArgs, { cwd: ROOT, encoding: 'utf-8', input, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const tryGit = (gitArgs) => {
  try {
    return git(gitArgs)
  } catch {
    return null
  }
}

// ---- 1. validate ----
console.log('Checking the meta data...')
const result = collectMeta()
if (!report(result, { junkIsError: true })) {
  console.log('\nNot published: fix the problems above first (test or scratch comps must be deleted or moved out of data/comps/).')
  process.exit(1)
}
const next = result.bundle

// ---- 2. compare with what's published ----
console.log(`\nFetching the published meta data (origin/${BRANCH})...`)
const fetched = tryGit(['fetch', 'origin', `${BRANCH}:refs/remotes/origin/${BRANCH}`]) !== null
const parent = tryGit(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${BRANCH}`])
let before = null
if (parent) {
  try {
    before = JSON.parse(git(['show', `${parent}:meta.json`]))
  } catch {
    before = null
  }
}
if (!fetched && !parent) console.log('  (no published meta data yet: this is the first publish)')

const lines = []
const say = (s) => lines.push(s)
const byId = (list) => new Map((list ?? []).map((c) => [c.id, c]))
const stable = (v) => JSON.stringify(v, (k, x) => (k === 'updatedAt' || k === 'publishedAt' ? undefined : x))

const oldComps = byId(before?.comps)
const newComps = byId(next.comps)
for (const [id, c] of newComps) {
  const o = oldComps.get(id)
  if (!o) say(`  + comp added: "${c.name}" (${c.tier} tier)`)
  else if (stable(o) !== stable(c)) {
    const bits = []
    if (o.tier !== c.tier) bits.push(`tier ${o.tier} -> ${c.tier}`)
    if (o.name !== c.name) bits.push(`renamed from "${o.name}"`)
    if ((o.order ?? null) !== (c.order ?? null) && o.tier === c.tier) bits.push('place in tier')
    if (stable(o.board) !== stable(c.board)) bits.push('board')
    if (stable(o.stats) !== stable(c.stats) || o.trend !== c.trend || stable(o.playstyle) !== stable(c.playstyle)) bits.push('stats')
    say(`  ~ comp changed: "${c.name}"${bits.length ? ` (${bits.join(', ')})` : ''}`)
  }
}
for (const [id, o] of oldComps) if (!newComps.has(id)) say(`  - comp removed: "${o.name}"`)

const setIds = new Set([...Object.keys(before?.sets ?? {}), ...Object.keys(next.sets)])
for (const setId of setIds) {
  const o = before?.sets?.[setId] ?? {}
  const n = next.sets[setId] ?? {}
  for (const kind of ['items', 'augments']) {
    const tierMap = (t) => {
      const m = new Map()
      for (const [tier, ids] of Object.entries(t?.[kind] ?? {})) if (Array.isArray(ids)) ids.forEach((id, i) => m.set(id, `${tier}${i}`))
      return m
    }
    const a = tierMap(o.tierLists)
    const b = tierMap(n.tierLists)
    const moved = [...new Set([...a.keys(), ...b.keys()])].filter((id) => (a.get(id) ?? '')[0] !== (b.get(id) ?? '')[0])
    const reordered = [...b.keys()].filter((id) => a.has(id) && a.get(id)[0] === b.get(id)[0] && a.get(id) !== b.get(id))
    if (moved.length) say(`  ~ ${setId} ${kind}: ${moved.length} changed tier (${moved.slice(0, 6).map((id) => `${id.replace(/^TFT\d*_(Item_|Augment_)?/, '')} ${(a.get(id) ?? '-')[0]}->${(b.get(id) ?? '-')[0]}`).join(', ')}${moved.length > 6 ? ', ...' : ''})`)
    if (reordered.length) say(`  ~ ${setId} ${kind}: order changed inside tiers`)
  }
  const diffKeys = (x, y) => [...new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})])].filter((k) => stable(x?.[k]) !== stable(y?.[k]))
  const bis = diffKeys(o.bestInSlot?.champions, n.bestInSlot?.champions)
  if (bis.length) say(`  ~ ${setId} Best in slot: ${bis.length} champion(s) (${bis.slice(0, 6).map((k) => n.bestInSlot?.champions?.[k]?.name ?? o.bestInSlot?.champions?.[k]?.name ?? k).join(', ')}${bis.length > 6 ? ', ...' : ''})`)
  const ic = diffKeys(o.itemChampions?.items, n.itemChampions?.items)
  if (ic.length) say(`  ~ ${setId} item champions: ${ic.length} item(s) (${ic.slice(0, 6).map((k) => n.itemChampions?.items?.[k]?.name ?? o.itemChampions?.items?.[k]?.name ?? k).join(', ')}${ic.length > 6 ? ', ...' : ''})`)
}
if (before && before.metaFormat !== next.metaFormat) say(`  ! meta format ${before.metaFormat} -> ${next.metaFormat}: app versions that read ${before.metaFormat} keep their cached copy`)

console.log(`\nWhat changes for users (${next.comps.length} meta comp(s) in total):`)
if (!lines.length) {
  console.log('  nothing: the published meta data is already up to date.')
  process.exit(0)
}
for (const l of lines) console.log(l)

if (dryRun) {
  console.log('\nDry run: nothing published.')
  process.exit(0)
}

// ---- 3. publish ----
if (!yes) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const answer = (await rl.question(`\nPublish this to the '${BRANCH}' branch on GitHub? (y/N) `)).trim().toLowerCase()
  rl.close()
  if (answer !== 'y' && answer !== 'yes') {
    console.log('Not published.')
    process.exit(0)
  }
}

const bundle = { ...next, publishedAt: new Date().toISOString() }
const readme = `# TFT Squire meta data

This branch is written by \`npm run publish-meta\` only. It holds meta.json: the meta comps, item and
augment tier lists, Best in slot and item champions that every copy of TFT Squire fetches on launch.
It shares no history with main. Don't edit it by hand.
`
const blob = (text) => git(['hash-object', '-w', '--stdin'], text)
const tree = git(['mktree'], `100644 blob ${blob(JSON.stringify(bundle, null, 2) + '\n')}\tmeta.json\n100644 blob ${blob(readme)}\tREADME.md\n`)
const message = `Publish meta data (${bundle.comps.length} comps)\n\n${lines.map((l) => l.trim()).join('\n')}\n`
const commit = git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-F', '-'], message)
git(['update-ref', `refs/heads/${BRANCH}`, commit])
console.log(`\nCommitted ${commit.slice(0, 7)} to '${BRANCH}'. Pushing...`)
try {
  execFileSync('git', ['push', 'origin', `${BRANCH}:${BRANCH}`], { cwd: ROOT, stdio: 'inherit' })
} catch {
  console.log(`\nThe push failed. The commit is on your local '${BRANCH}' branch; run "git push origin ${BRANCH}" to retry.`)
  process.exit(1)
}
console.log('Published. Users get it the next time they open the app (GitHub may take a few minutes).')
