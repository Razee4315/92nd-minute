// Node 24 only. Resolve the same application modules as Vite, except the
// drawing stage. Never load a browser, GPU driver, texture or network URL.
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { Texture, TextureLoader } from 'three'
import { scene } from './pose-lab-stage.mjs'

const stage = new URL('./pose-lab-stage.mjs', import.meta.url).href

// Native Node resolves explicit file extensions. The game uses Vite paths
// and some TypeScript parameter properties which need the transform pass.
function registerSource(root) {
  const source = new URL('src/', root).href
  const data = new URL('data/', root).href
  return registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL?.startsWith(source) && specifier.startsWith('.')) {
        if (['./stage', './looks'].includes(specifier))
          return { url: stage, shortCircuit: true }
        const url = new URL(specifier, context.parentURL)
        if (!/\.\w+$/.test(url.pathname)) url.pathname += '.ts'
        return { url: url.href, shortCircuit: true }
      }
      return next(specifier, context)
    },
    load(url, context, next) {
      if (url.startsWith(source) && url.endsWith('.ts')) {
        const code = readFileSync(new URL(url), 'utf8')
        return { format: 'module', source: stripTypeScriptTypes(code, { mode: 'transform', sourceUrl: url }), shortCircuit: true }
      }
      if ((url.startsWith(source) || url.startsWith(data)) && url.endsWith('.json')) {
        const obj = JSON.parse(readFileSync(new URL(url), 'utf8'))
        return { format: 'module', source: 'export default ' + JSON.stringify(obj), shortCircuit: true }
      }
      return next(url, context)
    },
  })
}

async function readAsset(file, playersDir) {
  const match = /^\.\/players\/([a-zA-Z0-9_-]+\.bin)$/.exec(file)
  if (!match) throw Error('Expected a local player binary, received ' + file)
  const bytes = readFileSync(new URL(match[1], playersDir))
  return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }
}

export async function loadRig(shirts, [home, away] = [0, 1], project) {
  const root = project ? pathToFileURL(path.resolve(project) + path.sep) : new URL('../', import.meta.url)
  const playersDir = new URL('public/players/', root)
  const game = name => import(new URL('src/' + name + '.ts', root))
  const hooks = registerSource(root)
  const load = TextureLoader.prototype.loadAsync
  const fetch = globalThis.fetch
  try {
    globalThis.fetch = file => readAsset(file, playersDir)
    TextureLoader.prototype.loadAsync = async () => new Texture()
    const { athlete } = await game('athlete')
    const { crush } = await game('strike')
    const { players, playerHeight } = await game('play')
    const { headToneHex, rosterHead, identityForRosterSlot } = await game('rosterIdentities')
    const { teams } = await game('clubs')
    if (!teams[home] || !teams[away] || home === away) throw Error('Select two distinct club indices')
    const byNumber = new Map()
    // Mirror arena.ts, including reserve heights and club-specific head swaps.
    for (const n of new Set(shirts)) {
      const head = rosterHead(n)
      const player = players.find(p => p.id === n) ?? {
        ...players.find(p => p.id === (n < 0 ? -20 : 10)), id: n, height: playerHeight(n),
      }
      const actor = await athlete(player, head, headToneHex(head))
      const club = n > 0 ? home : away
      const identity = identityForRosterSlot(club, n)
      actor.setClub(club)
      actor.setName(identity.name)
      await actor.setLook(identity, teams[club].secondary)
      if (identity.featured && actor.headId() !== identity.featured.mesh)
        throw Error('Could not load featured head for shirt ' + n)
      byNumber.set(n, actor)
    }
    return { byNumber, scene, crush }
  } finally {
    hooks.deregister()
    globalThis.fetch = fetch
    TextureLoader.prototype.loadAsync = load
  }
}
