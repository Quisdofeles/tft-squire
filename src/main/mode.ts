import { app } from 'electron'

// Dev mode vs user mode.
//
// Dev mode only exists in a dev build (`npm run dev`, the test harness) running from the repo.
// The installed app is always user mode, with no way in: `npm run package` builds with
// __SQUIRE_DEV__ = false (electron.vite.config.ts), so this whole expression is the constant
// `false` there and the bundler drops every dev-only branch and handler.
//
// SQUIRE_MODE=user lets the dev-only test harness check user mode from a dev build (and a dev can
// use it to preview what users see). It's ignored in the installed app, like the rest of this line.

export const devMode: boolean = __SQUIRE_DEV__ && !app.isPackaged && process.env['SQUIRE_MODE'] !== 'user'
