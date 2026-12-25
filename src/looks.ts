import * as T from 'three'
import { mobileGpu, modestGpu, renderer } from './stage'

// Baked light, skies, pitch surfaces and relief from tools/gpu/looks. Which files
// were shipped is known when the game is built, so a missing one simply means that
// today's shader is compiled instead. Phones never see or ask for the HD set.

type Shipped = { phone: string[]; hd: string[] }
declare const __LOOKS__: Shipped
const shipped: Shipped = typeof __LOOKS__ === 'undefined' ? { phone: [], hd: [] } : __LOOKS__

// stage.ts and this file need each other, so nothing here may run while they load.
let names: Set<string> | undefined
let hd = false
let compact: Set<string> | undefined
function selectedQuality() {
  const option = document.querySelector<HTMLSelectElement>('select#quality')
  if (option) return option.value
  try { return localStorage.getItem('92.quality') } catch { return null }
}
function choose() {
  const quality = selectedQuality()
  // A full-size screen can still use shared graphics memory. Choose the
  // pack once, before uploading textures. Swapping it during play would
  // leave both packs resident and cause stalls on slower machines.
  hd =
    !mobileGpu &&
    (quality !== '0' || !shipped.phone.length) &&
    shipped.hd.length > 0 &&
    Math.max(screen.width, screen.height) * devicePixelRatio >= 1280 &&
    renderer.capabilities.maxTextureSize >= 12288
  if (hd && modestGpu && quality !== '2') {
    // Lighting, UVs and calibration must come from the same bake. The
    // 4096² version alone costs 64 MiB per ground plus a temporary
    // 4096×12288 upload. Keep HD fabric, faces, pitch, crowd and sky.
    const small = new Set(shipped.phone)
    const lighting = ['light/skardu.webp', 'light/night.webp', 'light/light.json', 'uv-skardu.bin', 'uv-night.bin']
    if (lighting.every(f => small.has(f))) compact = new Set(lighting)
  }
  // A restored context gives back ordinary textures by itself, but not drawn ones.
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    for (const pack of packed) void pack().catch(() => {})
  })
  return new Set(hd ? shipped.hd : shipped.phone)
}
export const has = (...files: string[]) => files.every((file) => (names ??= choose()).has(file))
const url = (file: string) => `./looks/${hd && !compact?.has(file) ? 'hd' : 'phone'}/${file}`

// ------------------------------------------------------------------ loading

// Uploads take turns with a pause in between. A burst of large textures next to a
// match's worth of new shaders is what can make a graphics driver give up.
let line: Promise<unknown> = Promise.resolve()
function takeTurn<R>(job: () => R): Promise<R> {
  const mine = line.then(() => new Promise((next) => setTimeout(next, 24))).then(job)
  line = mine.catch(() => {})
  return mine
}

// How many pictures and files are on their way, so that a match can wait for its ground.
let coming = 0
/** Counts a load until it is finished, whichever way it ends. */
export async function counted<R>(job: () => Promise<R>) {
  coming++
  try {
    return await job()
  } finally {
    coming--
  }
}
/** Settles once the people, the earth and the walls are all there, or after `most` milliseconds. Undefined when nothing is on its way. */
export function artReady(most: number) {
  if (!coming) return undefined
  const end = performance.now() + most
  return (async () => {
    // One file can ask for the next, so it has to stay quiet for a moment.
    for (let quiet = 0; quiet < 2 && performance.now() < end; quiet = coming ? 0 : quiet + 1) await new Promise((next) => setTimeout(next, 50))
  })()
}

async function read(file: string) {
  const reply = await fetch(url(file))
  if (!reply.ok) throw new Error(`${file} ${reply.status}`)
  return reply
}
const facts = new Map<string, Promise<unknown>>()
/** A few numbers that belong to a picture. Read once, and too small to keep a match waiting. */
export function readJson<R>(file: string): Promise<R> {
  let json = facts.get(file)
  if (!json) {
    json = read(file).then((reply) => reply.json())
    facts.set(file, json)
    json.catch(() => facts.delete(file))
  }
  return json as Promise<R>
}
export const readBytes = (file: string) => counted(async () => (await read(file)).arrayBuffer())
export const readImage = (file: string) =>
  counted(async () => createImageBitmap(await (await read(file)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))

export type Art = { texture: T.Texture; dispose(): void }
const kept = new Map<string, Promise<Art | null>>()
function once(file: string, make: () => Promise<Art>) {
  let art = kept.get(file)
  if (!art) {
    art = counted(make).catch((error) => {
      kept.delete(file)
      console.warn('Art not used: ' + file, error instanceof Error ? error.message : '')
      return null
    })
    kept.set(file, art)
  }
  return art
}

/** A picture whose top row is v = 0. */
export const picture = (file: string, colour: boolean, repeat: boolean, upright = false) =>
  once(file, async () => {
    const image = await readImage(file)
    const texture = new T.Texture(image)
    texture.flipY = false
    texture.colorSpace = colour ? T.SRGBColorSpace : T.NoColorSpace
    if (repeat) texture.wrapS = texture.wrapT = T.RepeatWrapping
    // Pitch pictures repeat and are seen almost edge-on. People always face the camera.
    texture.anisotropy = upright ? 1 : mobileGpu ? 2 : repeat && !modestGpu ? 16 : hd || repeat ? 8 : 4
    await takeTurn(() => {
      texture.needsUpdate = true
      renderer.initTexture(texture)
    })
    return { texture, dispose: () => { texture.dispose(); image.close() } }
  })

// Light maps and relief are three grey pictures under each other, because WebP
// blurs colour. The GPU packs them into one texture, so a match reads it once.
const packScene = new T.Scene()
const packCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
let packer: T.ShaderMaterial | undefined
const packed = new Set<() => Promise<void>>()

export const planes = (file: string, repeat: boolean) =>
  once(file, async () => {
    let target: T.WebGLRenderTarget | undefined
    const pack = async () => {
      const image = await readImage(file)
      const stack = new T.Texture(image)
      stack.flipY = false
      stack.format = T.RedFormat
      stack.generateMipmaps = false
      stack.minFilter = stack.magFilter = T.NearestFilter
      await takeTurn(() => {
        stack.needsUpdate = true
        renderer.initTexture(stack)
      })
      await takeTurn(() => {
        if (!packer) {
          packer = new T.ShaderMaterial({
            depthTest: false,
            depthWrite: false,
            uniforms: { stack: { value: null }, rows: { value: 1 } },
            vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
            fragmentShader: `
              uniform sampler2D stack; uniform int rows;
              void main() {
                ivec2 p = ivec2(gl_FragCoord.xy);
                gl_FragColor = vec4(texelFetch(stack, p, 0).r, texelFetch(stack, p + ivec2(0, rows), 0).r, texelFetch(stack, p + ivec2(0, 2 * rows), 0).r, 1.);
              }`,
          })
          const cover = new T.Mesh(new T.PlaneGeometry(2, 2), packer)
          cover.frustumCulled = false
          packScene.add(cover)
        }
        const width = image.width, height = image.height / 3
        // Light maps keep one texel of margin, which mipmaps would bleed across.
        target ??= new T.WebGLRenderTarget(width, height, {
          depthBuffer: false,
          generateMipmaps: repeat,
          minFilter: repeat ? T.LinearMipmapLinearFilter : T.LinearFilter,
          wrapS: repeat ? T.RepeatWrapping : T.ClampToEdgeWrapping,
          wrapT: repeat ? T.RepeatWrapping : T.ClampToEdgeWrapping,
          anisotropy: repeat && !mobileGpu ? (modestGpu ? 4 : 8) : 1,
        })
        packer.uniforms.stack.value = stack
        packer.uniforms.rows.value = height
        const before = renderer.getRenderTarget(), tone = renderer.toneMapping
        const shadows = renderer.shadowMap.autoUpdate, due = renderer.shadowMap.needsUpdate
        renderer.toneMapping = T.NoToneMapping
        renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false
        renderer.setRenderTarget(target)
        renderer.render(packScene, packCamera)
        renderer.setRenderTarget(before)
        renderer.toneMapping = tone
        renderer.shadowMap.autoUpdate = shadows
        renderer.shadowMap.needsUpdate = due
        packer.uniforms.stack.value = null
        stack.dispose()
        image.close()
      })
    }
    await pack()
    packed.add(pack)
    return { texture: target!.texture, dispose: () => { packed.delete(pack); target!.dispose() } }
  })

/** A place for one picture that is only worn on one ground. `standIn` shows until it is here. */
export function slot(file: string, colour: boolean, standIn: T.Texture) {
  const uniform = { value: standIn }
  let turn = 0
  return {
    uniform,
    async wear(on: boolean) {
      const mine = ++turn
      uniform.value = standIn
      if (!on || !has(file)) return
      const art = await picture(file, colour, false, true)
      if (art && mine === turn) uniform.value = art.texture
    },
  }
}
/** The address of a player file: the finer one if it was shipped, or today's. */
export const playerFile = (file: string) => (has('players/' + file) ? url('players/' + file) : './players/' + file)

/** Frees every picture that is not in the list, so only one ground and weather stay in memory. */
export function keepOnly(files: ReadonlySet<string>) {
  for (const [file, art] of kept) {
    if (files.has(file)) continue
    kept.delete(file)
    void art.then((a) => a?.dispose())
  }
}

/** One flat pixel that stands in until the real picture has arrived. */
export function flat(r: number, g: number, b: number, a = 255, colour = false) {
  const t = new T.DataTexture(new Uint8Array([r, g, b, a]), 1, 1)
  t.colorSpace = colour ? T.SRGBColorSpace : T.NoColorSpace
  t.needsUpdate = true
  return t
}
