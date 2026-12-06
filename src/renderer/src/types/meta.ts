// The published meta data: everything the dev makes that every user sees (read-only).
// One JSON file, meta.json, made by scripts/meta/ from the repo's data/ files:
// - bundled with each release (resources/meta/meta.json; `npm run package` builds it, the
//   clean-data step: only validated, real meta data goes in),
// - published to the `meta` branch on GitHub by `npm run publish-meta` (the app fetches it on
//   launch and caches it in %APPDATA%\TFT Squire\meta\meta.json).
// Pushing code to main never changes what users see; only publish-meta does.
//
// META_FORMAT is the version of this file's layout. The app only accepts meta.json with exactly
// its own META_FORMAT: an older app that sees newer meta data quietly keeps its cache / bundle.
// Bump it (here; scripts/meta/meta-lib.mjs reads it from this file) whenever the layout changes in
// a way an older app can't read.

export const META_FORMAT = 1

/** Meta data for one set (raw file contents; the app normalizes them when it reads them). */
export interface MetaSet {
  /** data/tier-lists/<set-id>.json */
  tierLists: unknown
  /** data/sets/<set-id>/best-in-slot.json */
  bestInSlot: unknown
  /** data/sets/<set-id>/item-champions.json */
  itemChampions: unknown
}

export interface MetaBundle {
  metaFormat: number
  /** When publish-meta (or the build) made it, ISO date-time. Newer wins between cache and bundle. */
  publishedAt: string
  /** Meta comps (raw data/comps/*.json contents). */
  comps: unknown[]
  sets: Record<string, MetaSet>
}
