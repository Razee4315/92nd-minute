import { defineConfig } from 'vite'

const host = process.env.TAURI_DEV_HOST

export default defineConfig({
  clearScreen: false,
  server: {
    host: host || undefined,
    hmr: host ? { protocol: 'ws', host, port: 4340 } : undefined,
    watch: { ignored: ['**/src-tauri/**', '**/.capture/**', '**/artifacts/**'] },
  },
})
