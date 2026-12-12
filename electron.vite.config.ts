import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

// electron-vite builds three separate bundles, one per Electron process:
//   main     -> out/main     (Node.js side: windows, file access, IPC handlers)
//   preload  -> out/preload  (the bridge that exposes window.squire to the page)
//   renderer -> out/renderer (the React UI, a normal Vite web build)
// Main and preload keep their npm dependencies external (loaded from node_modules at runtime);
// the renderer bundles everything like any web app.
// electron-vite disables minification by default; we turn it on for the renderer (the big bundle).
// Main and preload stay unminified so error stack traces in the log stay readable.
//
// __SQUIRE_DEV__ (types/build-flags.d.ts): false only for `electron-vite build --mode release`,
// which `npm run package` / `npm run release` use. Every dev-mode feature is behind it, so the
// installed app's bundles don't contain dev mode at all. `npm run dev` and the test harness's
// plain `electron-vite build` keep it true.
export default defineConfig(({ mode }) => {
  const define = { __SQUIRE_DEV__: JSON.stringify(mode !== 'release') }
  return {
    main: { define },
    // Two preloads and two pages: the app (index) and the hidden Live game capture window
    // (capture, src/main/live/capture.ts).
    preload: {
      define,
      build: {
        rollupOptions: {
          input: { index: resolve('src/preload/index.ts'), capture: resolve('src/preload/capture.ts') }
        }
      }
    },
    renderer: {
      define,
      build: {
        minify: true,
        rollupOptions: {
          input: { index: resolve('src/renderer/index.html'), capture: resolve('src/renderer/capture.html') }
        }
      },
      resolve: {
        alias: {
          '@renderer': resolve('src/renderer/src')
        }
      },
      plugins: [react()]
    }
  }
})
