// Build-time flags, replaced by electron-vite (`define` in electron.vite.config.ts).

/**
 * True in dev builds (`npm run dev`, the test harness), false in the release build that
 * `npm run package` / `npm run release` make. Dev-only code sits behind `if (__SQUIRE_DEV__)` so
 * the bundler drops it from the installed app entirely: dev mode isn't hidden there, it's absent.
 */
declare const __SQUIRE_DEV__: boolean
