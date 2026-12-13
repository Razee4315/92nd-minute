import { Vector3 as V } from 'three'
import { position, smooth, type Player } from './play'
import { pose } from './finish'

// Facing downfield (-X), the keeper dives to his right (-Z).
export function keeperPose(p: Player, t: number) {
  const load = smooth((t + 1.6) / 1.6)
  const [z, y, roll, lean] = pose(t, [
    [0.14, -1.146, 0.735, 0.01, 0.35],
    [0.23, -1.119, 0.657, 0.09, 0.39],
    [0.305, -1.196, 0.614, 0.26, 0.31],
    [0.39, -1.35, 0.676, 0.52, 0.21],
    [0.465, -1.48, 0.749, 0.82, 0.14],
    [0.56, -1.617, 0.8, 1.13, 0.08],
    [0.64, -1.754, 0.754, 1.35, 0.05],
    [0.75, -1.95, 0.592, 1.56, 0.02],
    [0.86, -2.143, 0.323, 1.713, 0.01],
    [0.93, -2.262, 0.203, 1.6, 0.05],
    [1.055, -2.406, 0.234, 1.5, 0.12],
    [1.28, -2.49, 0.205, 1.49, 0.15],
    [1.8, -2.56, 0.194, 1.41, 0.23],
  ])
  const center = position(p, t)
  if (t > 0.14) center.z = z + 0.097 * smooth((t - 0.37) / 0.23) * (1 - smooth((t - 0.69) / 0.34))
  const reach = smooth((t - 0.27) / 0.302),
    land = smooth((t - 0.68) / 0.28)
  const settle = smooth((t + 0.55) / 0.7)
  const height =
    y + (0.078 + 0.015 * Math.sin(12 * t)) * (1 - load) + 0.009 * Math.sin(t * 14) * (1 - settle)
  function ankle(side: number, sole: number) {
    const step = t * 2.18 + (side > 0 ? 0.5 : 0),
      age = step - Math.round(step)
    const lift = smooth((Math.abs(age) - 0.25) / 0.25)
    const foot = position(p, t - (age * (1 - lift)) / 2.18)
    foot.z += side * (0.26 + 0.078 * load)
    foot.y = sole + 0.074 * lift
    const [x, h, z, angle] =
      side < 0
        ? pose(t, [
            [0.1, 104.24, sole, -1.48, 0],
            [0.235, 104.24, sole, -1.48, 0],
            [0.31, 104.17, 0.169, -1.615, 0.07],
            [0.37, 104.14, sole, -1.69, 0],
            [0.446, 104.14, sole, -1.69, 0],
            [0.54, 104.32, 0.285, -1.26, 0.51],
            [0.65, 104.49, 0.398, -1.11, 1.08],
            [0.78, 104.87, 0.28, -1.326, 1.43],
            [0.91, 104.96, 0.1, -1.61, 1.57],
            [1.28, 105, 0.093, -1.82, 1.57],
          ])
        : pose(t, [
            [0.1, 104.25, sole, -0.809, 0],
            [0.333, 104.25, sole, -0.809, 0],
            [0.418, 104.32, 0.18, -0.75, 0.38],
            [0.57, 104.55, 0.582, -0.944, 1.13],
            [0.745, 104.72, 0.844, -1.296, 1.48],
            [0.932, 104.86, 0.581, -1.567, 1.73],
            [1.21, 104.83, 0.104, -1.699, 1.6],
            [1.8, 104.72, 0.096, -1.79, 1.5],
          ])
    return { goal: foot.lerp(new V(x, h, z), settle), angle }
  }
  function arms(side: number) {
    const high = side > 0
    const ready = new V(-0.31, -1, side * 0.38)
    const hands = new V(-0.76, -0.68, side * 0.24)
    const shoulder = ready.lerp(new V(high ? -0.24 : -0.17, high ? 0.46 : 0.21, -1), reach)
    const elbow = hands.lerp(new V(high ? -0.17 : -0.04, high ? -0.42 : 0.18, -1), reach)
    shoulder.lerp(new V(-0.6, high ? -0.4 : 0.06, -0.72), land)
    elbow.lerp(new V(-0.75, high ? -0.6 : 0.1, high ? 0.38 : -0.63), land)
    return { shoulder, elbow }
  }
  return { center, height, roll, lean, ankle, arms, reach }
}
