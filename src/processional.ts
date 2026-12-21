import * as T from 'three'
import { daylight, scene } from './stage'
import { Kit, Layer } from './skarduKit'
import { letter, textWidth } from './skarduLetters'

// The players' tunnel of the night stadium: a steel canopy rolled out to the
// touchline before kick-off, then rolled away again.
export const canopy = new T.Group()
canopy.position.set(52.5, 0, -40.48)
canopy.visible = false
scene.add(canopy)

let built = false
function build() {
  built = true
  const kit = new Kit()
  const long = 6, half = 2.7, high = 3.02
  // Kit coordinates are world coordinates, so stand where the group stands.
  kit.local(52.5, 0, -40.48, 0, () => {
    // A rubber floor, lower than the boot shadows.
    kit.quad([-half, 0.003, long], [half, 0.003, long], [half, 0.003, 0], [-half, 0.003, 0], 0x35413c, { ao: [0.9, 0.5], lit: [0.6, 0.2] })
    for (const s of [-1, 1]) {
      const wall = (x: number, y0: number, y1: number, hex: number, ao: readonly [number, number], layer: number = Layer.plain) => {
        const inside = s < 0
          ? [[x, y0, long], [x, y0, 0], [x, y1, 0], [x, y1, long]] as const
          : [[x, y0, 0], [x, y0, long], [x, y1, long], [x, y1, 0]] as const
        kit.quad(inside[0], inside[1], inside[2], inside[3], hex, { ao, layer, lit: [0, 0] })
        kit.quad(inside[1], inside[0], inside[3], inside[2], hex, { ao: [ao[0] * 0.7, ao[1] * 0.7], layer, lit: [0, 0] })
      }
      wall(s * 2.6, 0, 1.05, 0x0f4a34, [0.7, 1])
      wall(s * 2.6, 1.05, 1.12, 0xf4efe4, [1, 1])
      wall(s * 2.6, 1.12, high, 0x7f8a85, [0.9, 1.1], Layer.tin)
      for (let i = 0; i <= 5; i++) {
        const z = 0.1 + i * 1.16
        kit.box(s * 2.5 - 0.07, s * 2.5 + 0.07, 0, high, z - 0.05, z + 0.05, 0xdfd9ca, { ao: [0.6, 1] }, 'ut')
        kit.box(Math.min(0, s * 2.5), Math.max(0, s * 2.5), high - 0.14, high, z - 0.05, z + 0.05, 0xdfd9ca, { ao: [0.9, 0.9] }, 't')
      }
      // A plain lamp strip along each side of the roof.
      kit.quad([s * 1.5 - 0.09, high - 0.02, 0.2], [s * 1.5 + 0.09, high - 0.02, 0.2], [s * 1.5 + 0.09, high - 0.02, long - 0.1], [s * 1.5 - 0.09, high - 0.02, long - 0.1], 0xfff1d8, { layer: Layer.lamp })
    }
    kit.quad([-half, high, 0], [half, high, 0], [half, high, long], [-half, high, long], 0x55615c, { layer: Layer.tin, ao: [0.6, 0.8] })
    kit.box(-half - 0.08, half + 0.08, high, high + 0.62, 0, long, 0x0d3b2a, { ao: [1, 1] }, 'u', 0x39423f)
    const word = 'PLAYERS'
    letter(kit, word, { at: [-textWidth(word) * 0.19, high + 0.12, long + 0.012], right: [1, 0, 0], height: 0.38, color: 0xf4efe4, steps: 4 })
  })
  const holder = new T.Group()
  holder.position.set(-52.5, 0, 40.48)
  canopy.add(holder)
  kit.build(holder, 'Tunnel')
}

export function procession(_time: number) {
  // Skardu and Valley Park have a real gateway or wall there instead.
  canopy.visible = !daylight.value
  if (canopy.visible && !built) build()
}
