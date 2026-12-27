// Browser-only dev server for pipeline/UI work without Electron.
// The renderer falls back to File System Access APIs when window.gr is absent.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  plugins: [react()],
  server: { port: 5199 }
})
