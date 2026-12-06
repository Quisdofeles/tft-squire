// Dev mode vs user mode, for the page (the main process decides: src/main/mode.ts).
//
// isDev() is true only when running from the repo with `npm run dev` (or the dev-only test
// harness). Always write the check as `__SQUIRE_DEV__ && isDev()` (the build flag first, at the
// place it's used, also for props such as `__SQUIRE_DEV__ && dev`): in the release build
// __SQUIRE_DEV__ is the constant false, so the minifier drops those branches and the components
// only they use. (A bare isDev() call can't be dropped: the minifier doesn't look inside it.) The
// installed app has no dev mode to unlock, its code isn't there.

let dev = false

/** Asks the main process once, before the app renders (main.tsx). */
export async function loadMode(): Promise<void> {
  if (!__SQUIRE_DEV__) return
  try {
    dev = (await window.squire.app.getMode()) === 'dev'
  } catch {
    dev = false
  }
}

export const isDev = (): boolean => __SQUIRE_DEV__ && dev
