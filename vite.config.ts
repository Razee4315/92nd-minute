import { defineConfig } from 'vite'
import { looksArt } from './tools/looks-plugin.mjs'

const host = process.env.TAURI_DEV_HOST

export default defineConfig({
  clearScreen: false,
  plugins: [looksArt()],
  optimizeDeps: {
    entries: ['index.html'],
    include: ['three', 'three/addons/utils/BufferGeometryUtils.js'],
  },
  server: {
    warmup: { clientFiles: ['./src/entry.ts', './src/matchGame.ts'] },
    host: host || undefined,
    hmr: host ? { protocol: 'ws', host, port: 4340 } : undefined,
    watch: { ignored: ['**/src-tauri/**', '**/.capture/**', '**/artifacts/**'] },
  },
})
