import './penaltyOverlay.css'
import { Vector3 as V } from 'three'
import type { Match } from './match'
import { goalHalf, goalTop, type Dive, type PenaltyDuel } from './penaltyDuel'

const NS = 'http://www.w3.org/2000/svg'
const sides = ['Left', 'Centre', 'Right'] as const
const corner = new V()

export const diveName = ({ side, high }: Dive) => sides[side + 1] + (high ? ' high' : ' low')

/** Six zones drawn over the goal the player defends. Tap one, or point at it with keys or a stick. */
export function penaltyOverlay(root: HTMLElement, chosen: () => void) {
  const svg = document.createElementNS(NS, 'svg')
  svg.id = 'diveZones'
  svg.setAttribute('role', 'radiogroup')
  svg.setAttribute('aria-label', 'Choose a dive')
  svg.setAttribute('hidden', '')
  let duel: PenaltyDuel | null = null
  let drawn = ''
  let marked = ''
  const zones = ([true, false] as const).flatMap((high) =>
    ([-1, 0, 1] as const).map((side) => {
      const zone = document.createElementNS(NS, 'polygon')
      zone.setAttribute('role', 'radio')
      zone.setAttribute('aria-label', diveName({ side, high }))
      const choose = (e: Event) => {
        e.preventDefault()
        e.stopPropagation()
        duel?.pick(side, high)
        chosen()
      }
      zone.addEventListener('pointerdown', choose)
      // A screen reader activates a control with a click and no pointer.
      zone.addEventListener('click', choose)
      svg.append(zone)
      return { zone, side, high }
    }))
  root.prepend(svg)
  return {
    sync(m: Match, shown: boolean, screen: (point: V) => { x: number; y: number }) {
      duel = shown && m.duel && !m.duel.struck ? m.duel : null
      if (svg.hasAttribute('hidden') !== !duel) svg.toggleAttribute('hidden', !duel)
      if (!duel) return
      const at = (across: number, y: number) => {
        const p = screen(corner.set(duel!.goalX, y, across * duel!.d))
        return Math.round(p.x * 2) / 2 + ',' + Math.round(p.y * 2) / 2
      }
      const frame = at(-goalHalf, goalTop) + ' ' + at(goalHalf, 0)
      if (frame !== drawn) {
        drawn = frame
        for (const { zone, side, high } of zones) {
          const left = ((side * 2 - 1) * goalHalf) / 3, right = ((side * 2 + 1) * goalHalf) / 3
          const top = high ? goalTop : goalTop / 2, low = high ? goalTop / 2 : 0
          zone.setAttribute('points', [at(left, top), at(right, top), at(right, low), at(left, low)].join(' '))
        }
      }
      const { choice } = duel
      const mark = choice ? diveName(choice) : ''
      if (mark === marked) return
      marked = mark
      for (const { zone, side, high } of zones)
        zone.setAttribute('aria-checked', String(choice?.side === side && choice.high === high))
    },
  }
}
