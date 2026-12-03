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
export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    build: {
      minify: true
    },
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [react()]
  }
})
