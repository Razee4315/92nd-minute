import { Vector3 } from 'three'

export type RestartAim = { x: number; z: number; elevation: number; speed: number }

/** World heading, degrees above horizontal and km/h to launch velocity in m/s. */
export function restartVelocity(aim: RestartAim): Vector3 {
  const angle = aim.elevation * Math.PI / 180
  const speed = aim.speed / 3.6
  return new Vector3(aim.x, 0, aim.z).normalize()
    .multiplyScalar(speed * Math.cos(angle)).setY(speed * Math.sin(angle))
}
