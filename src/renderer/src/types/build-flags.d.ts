// Build-time flags, replaced by electron-vite (`define` in electron.vite.config.ts).

/**
 * True in dev builds (`npm run dev`, the test harness), false in the release build that
 * `npm run package` / `npm run release` make. Only the dev-only TEST HARNESS hooks sit behind it
 * (SQUIRE_HARNESS and friends), so the installed app has none of them. Dev mode itself is in every
 * build, locked behind the dev password (src/main/dev-access.ts).
 */
declare const __SQUIRE_DEV__: boolean
