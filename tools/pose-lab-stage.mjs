// The rig and its instanced head batches still come from the game. Only the
// stage, texture maps and the canvas that prints kit numbers have no GPU here.
import { Scene, Texture } from 'three'

export const scene = new Scene()
export const mobileGpu = false
export const renderer = { capabilities: { getMaxAnisotropy: () => 1 } }
export const camera = null, daylight = null, lights = [], shadowFade = null, weather = null, detail = null
export const playerFile = name => name
export const has = () => false
export const flat = () => new Texture()
export const planes = async () => null
const noop = () => {}
export function canvas() {
  return {
    tex: new Texture(),
    ctx: {
      save: noop, translate: noop, beginPath: noop, rect: noop, clip: noop, scale: noop,
      fillText: noop, fillRect: noop, restore: noop,
    },
  }
}
