import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

// electron-vite builds three separate bundles, one per Electron process:
//   main     -> out/main     (Node.js side: windows, file access, IPC handlers)
//   preload  -> out/preload  (the bridge that exposes window.squire to the page)
//   renderer -> out/renderer (the React UI, a normal Vite web build)
// Main and preload keep their npm dependencies external (loaded from node_modules at runtime);
// the renderer bundles everything like any web app.
export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [react()]
  }
})
