import * as T from 'three'
import { stadiumUniforms } from './stadiumAtmosphere'

// What makes a picture of a person look alive. Both grounds share it. Everything is worked
// out from the time and the person, so it costs a few sums per corner and nothing per frame.

/** Rows of the people pages from tools/gpu/looks/people4.py, 24 people across. */
export const Row = { sit: 0, cheer: 1, stand: 2, back: 3, staff: 4 } as const
export const peopleAcross = 24
export const peopleRows = 5

/** A card with a hip and shoulders, so that a body can lean and a head can turn on its own. */
export function personCard() {
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 0.52, 0, 0.5, 0.52, 0, -0.5, 1, 0, 0.5, 1, 0], 3))
  g.setIndex([0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4])
  return g
}

export const livingUniforms = { ballSpot: stadiumUniforms.ballSpot }

export const livingGlsl = `
  uniform vec2 ballSpot;
  float dice(float n) { return fract(sin(n * 78.233) * 43758.5453); }
  /** How far a point at height t (0 feet, 1 head) moves along \`right\`, in body heights. */
  float living(float t, float phase, float nerve, vec2 at, vec2 right, float up) {
    // Everyone has their own clock. Weight goes from foot to foot, never twice the same.
    float own = phase * 41.7, slow = time * (.32 + .55 * nerve) + own;
    float shift = .62 * sin(slow) + .38 * sin(slow * .43 + own * 1.7);
    // Now and then somebody fidgets, while the neighbours sit still.
    float restless = smoothstep(.80, 1., sin(time * (.10 + .11 * nerve) + own * 3.1));
    float fidget = restless * sin(time * (3.1 + 2.3 * nerve) + own);
    // Heads follow the ball a little after bodies do.
    vec2 toBall = ballSpot - at;
    float follow = clamp(dot(toBall, right) / (length(toBall) + 9.), -1., 1.);
    float head = max(0., t - .5) * 2.;
    return (1. - .7 * up) * (t * (shift * .017 + fidget * .011) + t * t * follow * .030 * (.6 + .8 * nerve)
      + head * (.012 * sin(slow * 1.63 + own * 2.3) + .016 * restless * sin(time * 1.9 + own * 5.)));
  }
  /** What somebody does right now: a row of the page. \`up\` is 1 when on their feet for the match. */
  float doing(float base, float up, float phase, float nerve, float roar, float surge) {
    if (base > 3.5) return base;
    float own = phase * 41.7;
    if (up > .5) {
      // After a goal nearly all throw up their arms, and now and then one just stands and looks.
      float pick = dice(floor(time * (.42 + .3 * nerve) + own) + own);
      if (roar > .18) return pick < .9 ? 1. : 2.;
      // A near miss brings them to their feet, and a few cannot hold back their hands.
      return pick < .86 - .2 * surge ? 2. : 1.;
    }
    // In quiet spells one in thirty gets up, stretches or waves for a few seconds.
    float turn = time * (.050 + .035 * nerve) + own, slot = floor(turn);
    if (dice(slot * 3.7 + own) > .89 && fract(turn) < .3) return dice(slot + own * 2.) > .25 ? 2. : 1.;
    return base;
  }
  /** Metres that one cell of each row is tall. */
  float tallOf(float row) { return row < .5 ? 1.36 : row < 1.5 ? 2.2 : 1.8; }
`
