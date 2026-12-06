// The published meta data: everything the dev makes that every user sees (read-only).
// One JSON file, meta.json, on the `meta` branch of the GitHub repo (never main):
// - the dev publishes it from the app (Dev mode page > Publish, src/main/meta.ts), which commits
//   it through GitHub's API;
// - every copy of the app (installed or `npm run dev`) fetches it on launch and caches it in
//   %APPDATA%\TFT Squire\meta\meta.json;
// - each build bundles a fresh copy (resources/meta/meta.json, scripts/meta/build-meta.mjs) as the
//   fallback for a first launch offline.
// Pushing code to main never changes what users see; only a publish does.
//
// META_FORMAT is the version of this file's layout. The app only accepts meta.json with exactly
// its own META_FORMAT: an older app that sees newer meta data quietly keeps its cache / bundle.
// Bump it (here; scripts/meta/build-meta.mjs reads it from this file) whenever the layout changes
// in a way an older app can't read.

export const META_FORMAT = 1

/**
 * Meta data for one set (raw file contents; the app normalizes them when it reads them). Each part
 * is null when there is none yet.
 */
export interface MetaSet {
  /** tier-lists/<set-id>.json: item / augment tiers. */
  tierLists: unknown
  /** best-in-slot.json: Best in slot builds. */
  bestInSlot: unknown
  /** item-champions.json: the champions each item is good on. */
  itemChampions: unknown
  /** augment-categories.json: Combat / Econ / Item per augment. */
  augmentCategories: unknown
}

export interface MetaBundle {
  metaFormat: number
  /** When it was published, ISO date-time ('' for an unpublished copy). The newest copy wins. */
  publishedAt: string
  /** Meta comps (raw comp files). */
  comps: unknown[]
  sets: Record<string, MetaSet>
}

/** Dev mode page: the dev's unpublished draft compared with the copy it started from. */
export interface DraftStatus {
  /** What would change for users, in plain words ("Moved comp Ahri AP from A to S"). */
  changes: string[]
  /** What stops a publish: broken data, test or scratch comps. */
  problems: string[]
  /** Not blocking, worth a look. */
  notes: string[]
  /** When the copy this draft started from was published ('' = never published). */
  basePublishedAt: string
}

/** The result of a dev action that can fail in a way the dev should read (plain words). */
export type DevResult = { ok: true } | { ok: false; message: string }

export type PublishResult = { ok: true; changes: string[] } | { ok: false; message: string; problems?: string[] }

/** Dev access on this PC. */
export interface DevAccessStatus {
  /** Dev setup was done here (a password and a verified GitHub token are stored). */
  setUp: boolean
  /** Dev mode is unlocked right now (until the app closes or Lock). */
  unlocked: boolean
}
