// npm run release: builds the installer and publishes it as a GitHub Release (dev only).
//
// Needs a GitHub token with write access to the repo in GH_TOKEN. The token is only sent to
// api.github.com / uploads.github.com in request headers: never printed, logged or written.
//
// Why not electron-builder's own publishing: it uploads files in parallel, and on v0.1.1 two
// uploads both tried to create the Release at once; one lost, and latest.yml (the file installed
// apps read to find updates) never got uploaded. So here, one step at a time:
//   1. Checks: GH_TOKEN set, no uncommitted changes, HEAD pushed to origin, no Release for this
//      version yet.
//   2. Builds: typecheck, release build, the published meta data (scripts/meta/build-meta.mjs),
//      the Live game engine (scripts/engine/build-engine.mjs), then the installer with electron-builder --publish never (it still writes app-update.yml).
//   3. Creates the Release as a DRAFT (installed apps can't see drafts), uploads the installer,
//      its .blockmap and latest.yml one after another, and checks all three are there, complete,
//      with the right sizes.
//   4. Publishes the draft (tag v<version> on HEAD, marked latest), then checks the public
//      "latest" Release from outside: the three files listed, and latest.yml downloads and
//      matches the local one.
// Any failure stops with a clear message and a non-zero exit code. A failure before step 4
// leaves at most a draft Release, which users never see (delete it on GitHub and run again).

import { execSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const token = process.env.GH_TOKEN
const fail = (msg) => {
  console.error(`\n✗ RELEASE FAILED: ${msg}\n`)
  process.exit(1)
}
const step = (msg) => console.log(`\n▸ ${msg}`)

if (!token) fail('GH_TOKEN is not set.')
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const builderYml = readFileSync(join(root, 'electron-builder.yml'), 'utf8')
const owner = /^\s*owner:\s*(\S+)/m.exec(builderYml)?.[1]
const repo = /^\s*repo:\s*(\S+)/m.exec(builderYml)?.[1]
if (!owner || !repo) fail('electron-builder.yml has no publish owner / repo.')
const tag = `v${version}`
const api = `https://api.github.com/repos/${owner}/${repo}`
const git = (cmd) => execSync(`git ${cmd}`, { cwd: root, encoding: 'utf8' }).trim()

/** A GitHub API call. Errors say what failed, never the token. */
async function gh(method, url, body, headers = {}) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...headers },
    body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body)
  })
  const text = await res.text()
  return { status: res.status, ok: res.ok, json: text ? JSON.parse(text) : null }
}

// ---- 1. Checks ----
step(`Checks for ${tag}`)
if (git('status --porcelain')) fail('There are uncommitted changes. Commit (and push) first.')
const head = git('rev-parse HEAD')
git('fetch --quiet origin')
if (!git(`branch -r --contains ${head}`).includes('origin/')) fail(`HEAD ${head.slice(0, 7)} isn't pushed to origin yet.`)
const who = await gh('GET', api)
if (!who.ok) fail(`Can't read ${owner}/${repo} with this token (HTTP ${who.status}).`)
if (!who.json.permissions?.push) fail(`This token can't push to ${owner}/${repo}.`)
const existing = await gh('GET', `${api}/releases?per_page=100`)
if (!existing.ok) fail(`Can't list Releases (HTTP ${existing.status}).`)
if (existing.json.some((r) => r.tag_name === tag)) fail(`A Release for ${tag} already exists (maybe a draft). Bump the version, or delete it on GitHub first.`)
console.log(`  ${owner}/${repo}, commit ${head.slice(0, 7)}, token can push`)

// ---- 2. Build (the token is kept out of the build tools' environment) ----
const buildEnv = { ...process.env }
delete buildEnv.GH_TOKEN
const run = (label, cmd) => {
  step(label)
  const r = spawnSync(cmd, { cwd: root, env: buildEnv, stdio: 'inherit', shell: true })
  if (r.status !== 0) fail(`${label} failed (exit ${r.status}).`)
}
run('Typecheck', 'npm run typecheck')
run('Release build', 'npx electron-vite build --mode release')
run('Published meta data', 'node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/meta/build-meta.mjs')
run('Live game engine', 'node scripts/engine/build-engine.mjs')
run('Installer', 'npx electron-builder --win --publish never')

const exe = `tft-squire-setup-${version}.exe`
const files = [exe, `${exe}.blockmap`, 'latest.yml'].map((name) => ({ name, path: join(root, 'dist', name) }))
for (const f of files) if (!existsSync(f.path)) fail(`The build didn't make dist/${f.name}.`)
const latestYml = readFileSync(join(root, 'dist/latest.yml'), 'utf8')
if (!latestYml.includes(`version: ${version}`) || !latestYml.includes(`url: ${exe}`)) fail('dist/latest.yml is not for this version.')

// ---- 3. Draft Release + uploads, one at a time ----
step(`Creating the draft Release ${tag}`)
const created = await gh('POST', `${api}/releases`, { tag_name: tag, target_commitish: head, name: version, draft: true, prerelease: false })
if (!created.ok) fail(`Couldn't create the draft Release (HTTP ${created.status}: ${created.json?.message ?? ''}).`)
const releaseId = created.json.id
const uploadBase = created.json.upload_url.replace(/\{.*\}$/, '')
for (const f of files) {
  const size = statSync(f.path).size
  console.log(`  uploading ${f.name} (${(size / 1048576).toFixed(1)} MB)`)
  const up = await gh('POST', `${uploadBase}?name=${encodeURIComponent(f.name)}`, readFileSync(f.path), { 'Content-Type': 'application/octet-stream' })
  if (!up.ok) fail(`Uploading ${f.name} failed (HTTP ${up.status}: ${up.json?.message ?? ''}). The Release is still a draft: users can't see it.`)
}
const checkAssets = (assets, where) => {
  for (const f of files) {
    const a = assets.find((x) => x.name === f.name)
    if (!a) fail(`${f.name} is missing from the ${where}.`)
    if (a.state !== 'uploaded' || a.size !== statSync(f.path).size) fail(`${f.name} on the ${where} is incomplete (${a.state}, ${a.size} bytes).`)
  }
}
const draft = await gh('GET', `${api}/releases/${releaseId}`)
if (!draft.ok) fail(`Couldn't read the draft back (HTTP ${draft.status}).`)
checkAssets(draft.json.assets, 'draft Release')
console.log('  all three files are on the draft, complete')

// ---- 4. Publish, then check from outside ----
step('Publishing')
const pub = await gh('PATCH', `${api}/releases/${releaseId}`, { draft: false, make_latest: 'true' })
if (!pub.ok) fail(`Publishing the draft failed (HTTP ${pub.status}: ${pub.json?.message ?? ''}).`)
const latest = await gh('GET', `${api}/releases/latest`)
if (!latest.ok || latest.json.tag_name !== tag) fail(`The latest Release on GitHub isn't ${tag} (got ${latest.json?.tag_name ?? latest.status}).`)
checkAssets(latest.json.assets, 'published Release')
const ymlRes = await fetch(`https://github.com/${owner}/${repo}/releases/latest/download/latest.yml`)
const ymlText = ymlRes.ok ? await ymlRes.text() : ''
if (ymlText.trim() !== latestYml.trim()) fail(`latest.yml downloaded from the latest Release doesn't match dist/latest.yml (HTTP ${ymlRes.status}).`)
console.log(`\n✓ ${tag} is live: ${latest.json.html_url}`)
console.log(`  ${files.map((f) => f.name).join(', ')}: all on the Release, latest.yml verified.`)
