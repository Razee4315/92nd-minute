// Tells the game which pictures from tools/gpu/looks it was built with, and keeps the
// HD set out of Android packages. The files live in public/looks/phone and public/looks/hd.
// LOOKS_ART points at another folder while new art is being tried out.
import { cpSync, createReadStream, existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'

const types = { '.webp': 'image/webp', '.json': 'application/json', '.bin': 'application/octet-stream' }

export function looksArt({ folder = process.env.LOOKS_ART, android = process.env.TAURI_ENV_PLATFORM === 'android' } = {}) {
  const trial = folder ? resolve(folder) : null
  const source = trial ?? resolve('public/looks')
  const list = (kind) => {
    const root = join(source, kind)
    if (!existsSync(root) || (android && kind === 'hd')) return []
    return readdirSync(root, { recursive: true }).map(String).filter((f) => types[extname(f)]).map((f) => f.split(sep).join('/')).sort()
  }
  let out = 'dist'
  return {
    name: 'looks-art',
    config: () => ({ define: { __LOOKS__: JSON.stringify({ phone: list('phone'), hd: list('hd') }) } }),
    configResolved(config) { out = resolve(config.root, config.build.outDir) },
    configureServer(server) {
      if (!trial) return
      server.middlewares.use('/looks', (request, response, next) => {
        const file = resolve(trial, '.' + decodeURIComponent(new URL(request.url, 'http://x').pathname))
        if (!file.startsWith(trial + sep) || !existsSync(file) || !statSync(file).isFile()) return next()
        response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream')
        createReadStream(file).pipe(response)
      })
    },
    closeBundle() {
      const target = join(out, 'looks')
      if (trial && existsSync(out)) {
        for (const kind of ['phone', 'hd']) if (existsSync(join(trial, kind))) cpSync(join(trial, kind), join(target, kind), { recursive: true })
      }
      // Phones use the small set only, and the small goal net (src/goalNet.ts picks it by device).
      if (android) for (const extra of ['looks/hd', 'net/net-hd.bin']) rmSync(join(out, extra), { recursive: true, force: true })
    },
  }
}
