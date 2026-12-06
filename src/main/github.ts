import { app, net } from 'electron'

// Talking to GitHub for dev mode: checking the dev's token and publishing the meta data.
//
// Publishing commits meta.json (and a README) to the `meta` branch of the repo through GitHub's
// API (no git needed on the PC). The `meta` branch is separate from main and shares no history
// with it: pushing code to main never changes what users see.
//
// The token is only ever put in the Authorization header of these requests. It is never logged,
// never put in an error message, never written anywhere but the encrypted setup file
// (src/main/dev-access.ts).

export const REPO = { owner: 'Quisdofeles', name: 'tft-squire' }
export const META_BRANCH = 'meta'

/** GitHub's API; the dev-only test harness points it at a local fake (SQUIRE_GITHUB_API). */
function apiBase(): string {
  if (__SQUIRE_DEV__ && !app.isPackaged && process.env['SQUIRE_GITHUB_API']) return process.env['SQUIRE_GITHUB_API']
  return 'https://api.github.com'
}

/** A failed GitHub request, with a message in plain words (never the token). */
export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number | null
  ) {
    super(message)
  }
}

interface Reply {
  status: number
  json: unknown
  text: string
}

async function call(token: string, method: string, path: string, body?: unknown, accept = 'application/vnd.github+json'): Promise<Reply> {
  let res: Response
  try {
    res = await net.fetch(`${apiBase()}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'tft-squire',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store'
    })
  } catch {
    throw new GitHubError("Couldn't reach GitHub. Check your internet connection and try again.", null)
  }
  const text = await res.text()
  let json: unknown = null
  try {
    json = text ? (JSON.parse(text) as unknown) : null
  } catch {
    json = null
  }
  return { status: res.status, json, text }
}

const repoPath = (rest = ''): string => `/repos/${REPO.owner}/${REPO.name}${rest}`

/** GitHub's own reason for a refusal (it never contains the token). */
const reason = (r: Reply): string => {
  const m = r.json && typeof r.json === 'object' ? (r.json as { message?: unknown }).message : null
  return typeof m === 'string' && m ? ` (GitHub says: ${m})` : ''
}

function fail(r: Reply, doing: string): never {
  if (r.status === 401) throw new GitHubError(`GitHub didn't accept the token while ${doing}: it may have expired or been deleted. Make a new token and use "Replace token" on the Dev mode page.`, 401)
  if (r.status === 403 || r.status === 404)
    throw new GitHubError(`The token isn't allowed to write to ${REPO.owner}/${REPO.name} (${doing}). It needs "Contents: Read and write" on that repository.${reason(r)}`, r.status)
  if (r.status === 409 || r.status === 422) throw new GitHubError(`GitHub refused the change while ${doing}${reason(r)}. Nothing was published; try again.`, r.status)
  throw new GitHubError(`GitHub answered ${r.status} while ${doing}${reason(r)}. Nothing was published; try again later.`, r.status)
}

const blob = async (token: string, content: string): Promise<string> => {
  const r = await call(token, 'POST', repoPath('/git/blobs'), { content, encoding: 'utf-8' })
  if (r.status !== 201) fail(r, 'uploading the meta data')
  return (r.json as { sha: string }).sha
}

/**
 * Checks that a token can push to the repo: it must read the repo and create a git object in it.
 * The object is a tiny loose blob nothing points to (no branch, commit or file changes; GitHub
 * cleans those up by itself).
 */
export async function verifyToken(token: string): Promise<void> {
  const r = await call(token, 'GET', repoPath())
  if (r.status === 401) throw new GitHubError("GitHub didn't accept this token. Check that it was copied whole and hasn't expired.", 401)
  if (r.status === 403 || r.status === 404)
    throw new GitHubError(`This token can't see ${REPO.owner}/${REPO.name}. Under "Repository access" pick "Only select repositories" and choose tft-squire.`, r.status)
  if (r.status !== 200) fail(r, 'checking the token')
  const w = await call(token, 'POST', repoPath('/git/blobs'), { content: 'tft-squire dev setup check', encoding: 'utf-8' })
  if (w.status === 403 || w.status === 404)
    throw new GitHubError('This token can only read the repository. Give it "Contents: Read and write" under Repository permissions.', w.status)
  if (w.status !== 201) fail(w, 'checking the token')
}

/** The meta.json on the meta branch right now, or null when nothing was published yet. */
export async function readPublished(token: string): Promise<string | null> {
  const ref = await call(token, 'GET', repoPath(`/git/ref/heads/${META_BRANCH}`))
  if (ref.status === 404) return null
  if (ref.status !== 200) fail(ref, 'reading the published meta data')
  const r = await call(token, 'GET', repoPath(`/contents/meta.json?ref=${META_BRANCH}`), undefined, 'application/vnd.github.raw')
  if (r.status === 404) return null
  if (r.status !== 200) fail(r, 'reading the published meta data')
  return r.text
}

/**
 * Replaces the files on the meta branch with `files` in one new commit (creating the branch the
 * first time). The branch only ever holds these files.
 */
export async function publishFiles(token: string, files: { path: string; content: string }[], message: string): Promise<void> {
  const ref = await call(token, 'GET', repoPath(`/git/ref/heads/${META_BRANCH}`))
  if (ref.status !== 200 && ref.status !== 404) fail(ref, 'reading the meta branch')
  const parent = ref.status === 200 ? (ref.json as { object: { sha: string } }).object.sha : null

  const tree: { path: string; mode: string; type: string; sha: string }[] = []
  for (const f of files) tree.push({ path: f.path, mode: '100644', type: 'blob', sha: await blob(token, f.content) })
  const t = await call(token, 'POST', repoPath('/git/trees'), { tree })
  if (t.status !== 201) fail(t, 'preparing the commit')
  const c = await call(token, 'POST', repoPath('/git/commits'), { message, tree: (t.json as { sha: string }).sha, parents: parent ? [parent] : [] })
  if (c.status !== 201) fail(c, 'making the commit')
  const sha = (c.json as { sha: string }).sha
  const u = parent
    ? await call(token, 'PATCH', repoPath(`/git/refs/heads/${META_BRANCH}`), { sha, force: false })
    : await call(token, 'POST', repoPath('/git/refs'), { ref: `refs/heads/${META_BRANCH}`, sha })
  if (u.status !== 200 && u.status !== 201) fail(u, 'updating the meta branch')
}
