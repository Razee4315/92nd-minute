import type { Vector3 as V } from 'three'

/** An assistant referee as the match keeps him. Number 0 has the far line, number 1 the near one. */
export type Assistant = {
  pos: V
  vel: V
  face: V
  cycle: number
  /** What the flag says, and match time since it has. */
  flag: 'down' | 'up' | 'out' | 'point'
  flagAt: number
  /** Which way 'out' points along the touchline, 1 or -1. */
  flagSide: number
}

/** Draws both assistants and their flags. Called once a frame by drawMatch, after the camera is set. */
export function drawAssistants(_men: readonly Assistant[], _time: number, _ball: V, _visible: (at: V) => boolean, _light: boolean) {}
