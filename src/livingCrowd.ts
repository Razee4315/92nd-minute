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

// Distribute actual faces without immediate neighbours repeating the same portrait.
// Recoloured copies of a face must be excluded as well.
export class Neighbours {
  private recent: number[] = []
  constructor(private count: number) {}

  pick(suggestion: number) {
    let who = suggestion % this.count
    while (this.recent.includes(who)) who = (who + 5) % this.count
    this.recent.push(who)
    if (this.recent.length > 3) this.recent.shift()
    return who === suggestion % this.count ? suggestion : who
  }
}

export const livingUniforms = {
  ballSpot: stadiumUniforms.ballSpot,
  scoringClubSide: stadiumUniforms.scoringClubSide,
  walkoutScarf: stadiumUniforms.walkoutScarf,
  lateDrama: stadiumUniforms.lateDrama,
}

export const livingGlsl = `
  uniform vec2 ballSpot;
  uniform float scoringClubSide, walkoutScarf, lateDrama;
  float dice(float n) { return fract(sin(n * 78.233) * 43758.5453); }
  // x = standing, y = celebrating, z = dejection, w = height of a hop.
  // A shot can get either end on its feet. Once it's in, the travelling
  // support reacts to the identity of the scorer, even after half-time.
  vec4 react(vec2 at, bool guest, float phase, float nerve) {
    float delay = abs(at.x - (celebrationEnd > 0. ? 105. : 0.)) * .0055
      + .051 + .18 * fract(phase * 5.93) + .018 * sin(at.y + at.x * .6);
    float age = goalWave * (1. / 2.55) - delay;
    float arrived = smoothstep(0., .42, age);
    float yes = (scoringClubSide > 0.) == guest ? 0. : 1.;
    float goal = roar * arrived;
    float local = 1. - .46 * smoothstep(18., 104., length(ballSpot - at));
    float waiting = surge * .72 * local + tension * (.13 + lateDrama * .09);
    // The goal surge used to override loyalty and trigger the whole ground.
    waiting *= 1. - smoothstep(.015, .44, roar);
    float song = walkoutScarf * (.55 + .085 * sin(time * 1.85 - at.x * .19));
    float cheer = max(yes * goal, song);
    float threshold = nerve * .9 + .095;
    float onFeet = smoothstep(threshold - .15, threshold + .13, max(waiting, cheer));
    // A wave starts at the net. Stand up before leaving the ground, then
    // settle for a full beat. Only some supporters make a second jump.
    // Use goal time so the same cheer is in sync on a slow-motion replay.
    float jump = 0.;
    if (yes * goal > .01 && nerve < .64) {
      float elapsed = max(0., age - .42 - .26 * fract(phase * 3.82));
      float period = 1.03 + .47 * fract(phase * 2.53);
      float count = floor(elapsed / period);
      float air = (.265 + .125 * fract(phase * 1.37)) * (1. - .12 * min(1., count));
      float t = clamp(elapsed - count * period, 0., air);
      // y(t) = 1/2 g t (T-t) keeps height consistent with hang time.
      if (count < .5 || (count < 1.5 && nerve < .35))
        jump = 4.905 * t * (air - t) * smoothstep(.3, .86, goal);
    }
    return vec4(onFeet, cheer, goal * (1. - yes), jump);
  }
  float riseSize(float up, float base, float row, float loss, float phase) {
    float sink = loss * (.025 + .066 * fract(phase * 4.81));
    float rising = 1. - smoothstep(.38, .89, up);
    float duck = (row > .5 && base < .5 && up > .38 ? .21 * rising : 0.);
    return 1. - motion * (sink + duck);
  }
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
    if (up > .38) {
      // After a goal nearly all throw up their arms, and now and then one just stands and looks.
      float pick = dice(floor(time * (.26 + .17 * nerve) + own) + own);
      if (roar > .18) return pick < .64 + .26 * roar ? 1. : 2.;
      // A near miss brings them to their feet, and a few cannot hold back their hands.
      return pick < .86 - .2 * surge ? 2. : 1.;
    }
    // In quiet spells one in thirty gets up, stretches or waves for a few seconds.
    float turn = time * (.050 + .035 * nerve) + own, slot = floor(turn);
    if (dice(slot * 3.7 + own) > .89 && fract(turn) < .3) return dice(slot + own * 2.) > .18 ? 2. : 1.;
    return base;
  }
  /** Metres that one cell of each row is tall. */
  float tallOf(float row) { return row < .5 ? 1.36 : row < 1.5 ? 2.2 : 1.8; }
`
