import * as T from 'three'
import { livingGlsl, livingUniforms, Neighbours, peopleAcross, peopleRows, personCard, Row } from './livingCrowd'
import { flat, has, slot } from './looks'
import { air, airGlsl, lateTexture, makeRandom, outlineGlsl, softCutout, worldFile } from './skarduKit'
import { mobileGpu, softEdges } from './stage'
import { stadiumUniforms } from './stadiumAtmosphere'

// Every spectator is one camera-facing quad from a photographic atlas. The
// vertex shader picks the pose: seated or standing, on their feet with arms up
// after a goal, or seen from behind when the camera is behind their stand.

// Atlas cells, 16 to a row, in the order build-world.py packs them.
const SIT = 0, CHEER = 18, STAND = 36, WOMEN = 48, BACK = 54
// The same person celebrating, for every seated and standing cell.
const cheers = [
  18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 33, 34, 32, 31, 35,
  18, 19, 20, 21, 22, 23, 30, 31, 34, 33, 18, 30,
  48, 51, 48, 51, 52, 48,
]
const cheerOf = (cell: number) => cheers[cell < CHEER ? cell : cell - CHEER]
// Dark winter jackets and plain shalwar kameez fill the terraces. Pakols,
// waistcoats and bright tops are the exception.
const seatWeights = [9, 8, 8, 7, 9, 8, 7, 7, 2, 4, 4, 2, 0.7, 1.4, 3, 0.7, 2, 1.6]
const standWeights = [9, 8, 8, 7, 9, 8, 0.7, 2, 3, 2, 8, 0.7]
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
const seatTotal = sum(seatWeights), standTotal = sum(standWeights)
const tints = [0xffffff, 0xf2ece4, 0xdfe4ee, 0xe9d9cd, 0xcfcfd6, 0xd8cbbd, 0xf6e6e2]

/** Whether the page with every person in every pose was shipped. Asked once it is needed. */
const posed = () => has('world/people-local.webp')
export const localPeople = slot('world/people-local.webp', true, flat(0, 0, 0, 0, true))

let material: T.ShaderMaterial | undefined
function crowdMaterial() {
  return (material ??= new T.ShaderMaterial({
    ...softCutout(),
    side: T.DoubleSide,
    defines: posed() ? { POSED: 1 } : {},
    uniforms: {
      ...air,
      softEdges,
      ...livingUniforms,
      roar: stadiumUniforms.roar,
      surge: stadiumUniforms.surge,
      tension: stadiumUniforms.tension,
      motion: stadiumUniforms.motion,
      goalWave: stadiumUniforms.goalWave,
      celebrationEnd: stadiumUniforms.celebrationEnd,
      homePrimary: stadiumUniforms.homePrimary,
      awayPrimary: stadiumUniforms.awayPrimary,
      people: posed() ? localPeople.uniform : lateTexture(worldFile('crowd'), [92, 78, 72, 255]),
    },
    vertexShader: `
      attribute vec4 spot;
      attribute vec4 pose;
      attribute vec4 dye;
      uniform float time, roar, surge, tension, motion, goalWave, celebrationEnd;
      uniform vec3 sun, sky, sunDir;
      uniform vec3 homePrimary, awayPrimary;
      varying vec4 vCoat;
      varying vec2 vUv; varying vec3 vLight; varying float vAway, vRise;
      const float turnOf = 6.28318;
      ${livingGlsl}
      void main() {
        float phase = pose.w * .0246;
        float nerve = fract(phase * 7.31 + spot.x * .173);
        // Visiting sections run from the western end up to the staircase.
        bool guest = spot.x < 34.2;
        vec4 reaction = react(spot.xz, guest, phase, nerve);
#ifdef POSED
        bool staff = pose.y > 3.5;
        if (staff) reaction = vec4(0.);
#endif
        float up = reaction.x;
        vCoat = vec4(0.);
        // Whoever is perched on a wall climbs onto it to cheer.
        float facing = floor(dye.a * 255. + .5), perched = step(3.5, facing);
        facing -= 4. * perched;
        vec3 feet = spot.xyz + vec3(0., .52, -.28) * perched * up;
        vec2 toEye = cameraPosition.xz - spot.xz;
        float gap = max(length(toEye), .001);
        toEye /= gap;
        vec2 look = facing < .5 ? vec2(0., 1.) : facing < 1.5 ? vec2(0., -1.) : facing < 2.5 ? vec2(1., 0.) : vec2(-1., 0.);
        bool behind = dot(toEye, look) < -.12;
        vec2 corner = position.xy;
#ifdef POSED
        // pose: person, what they do at rest.
        float row = doing(pose.y, up, phase, nerve, reaction.y, surge);
        if (reaction.z > .12) row = pose.y;
        if (perched > .5 && up < .38) row = pose.y;
        float tall = tallOf(row) * spot.w;
        if (behind && !staff) { row = 3.; tall = (pose.y < .5 && up < .5 ? 1.72 : 1.8) * spot.w; }
        // Women and girls have one picture each, in the last places of the row of backs.
        float column = pose.x;
        if (pose.z > .5) { row = 3.; tall = 1.8 * spot.w; column = behind ? pose.x - 18. : pose.x; }
        else if (behind && !staff) column = mod(pose.x, 18.);
        float side = nerve > .5 && !staff ? -1. : 1.;
        if (!staff && !behind && pose.z < .5 && (pose.x < 7. || pose.x >= 18.) && fract(phase * 5.71) < .41) {
          vCoat = vec4(guest ? awayPrimary : homePrimary, row + 1.);
        }
        float rise = riseSize(up, pose.y, row, reaction.z, phase);
#else
        up = step(.5, up);
        float rise = 1.;
        float cell = behind ? pose.z : mix(pose.x, pose.y, up);
        // Metres covered by one cell: seated, cheering, standing.
        float tall = cell < 17.5 ? 1.36 : cell < 35.5 ? 2.2 : 1.8;
        if (behind && pose.x < 17.5) tall = 1.72;
        tall *= spot.w;
        float side = nerve > .5 && cell < 53.5 ? -1. : 1.;
#endif
        float beat = time * (3.65 + nerve * 1.2) + phase * turnOf;
        float lift = motion * reaction.w * up;
        vec3 right = vec3(toEye.y, 0., -toEye.x);
        // The card is half as wide as it is tall, so a body height counts twice across it.
        float sway = motion * (2. * living(corner.y, phase, nerve, spot.xz, right.xz, up) + up * sin(beat * .5) * .07 * corner.y);
        // Lean back a little so high cameras never see a flattened crowd.
        vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        // A man sitting on a wall stays upright: leaning back, his shins would go into it and leave the shoes behind.
        vec3 lean = normalize(mix(vec3(0., 1., 0.), camUp, .42 * (1. - perched * (1. - up))));
        // Nobody may stand in front of a lens that sits inside the crowd.
        float clear = step(3.2, length(cameraPosition - spot.xyz - vec3(0., 1., 0.)));
        vec3 p = feet + (right * (corner.x + sway) * tall * .5 + lean * corner.y * tall * rise + vec3(0., lift, 0.)) * clear;
#ifdef POSED
        vUv = vec2((column + .5 + position.x * side * .97) / ${peopleAcross}., (row + 1. - .004 - corner.y * .99) / ${peopleRows}.);
#else
        float column = mod(cell, 16.), line = floor(cell / 16.);
        vUv = vec2((column + .5 + corner.x * side * .96) / 16., (line + 1. - .004 - corner.y * .99) / 4.);
#endif
        vRise = corner.y;
        float front = max(.35, dot(vec3(toEye.x, .25, toEye.y), sunDir) * .75 + .45);
        vLight = dye.rgb * dye.rgb * (sky * .95 + sun * front * .82);
        vec4 view = viewMatrix * vec4(p, 1.);
        vAway = length(view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform sampler2D people;
      varying vec4 vCoat;
      varying vec2 vUv; varying vec3 vLight; varying float vAway, vRise;
      ${airGlsl}
      ${outlineGlsl}
      void main() {
        vec4 c = texture2D(people, vUv);
        // Small mips lose coverage, so far figures would thin out without this.
        float a = outline(c.a * (1. + min(vAway, 140.) * .006));
        // Rows shade each other from the waist down.
        vec3 color = c.rgb * vLight * mix(.42, 1., smoothstep(0., .62, vRise));
        // Keep faces, hair, hands and local dress. A few supporters have
        // dyed their jackets, leaving the highlights and seams visible.
        if (vCoat.a > .1) {
          float hem = vCoat.a < 1.5 ? .465 : vCoat.a < 2.5 ? .36 : .475;
          float neck = vCoat.a < 1.5 ? .70 : vCoat.a < 2.5 ? .64 : .785;
          float torso = smoothstep(hem, hem + .045, vRise) * (1. - smoothstep(neck - .04, neck, vRise));
          float grey = max(c.g, max(c.r, c.b));
          float warm = smoothstep(.12, .4, (c.r - c.g) / (.01 + grey));
          float wool = (1. - warm) * (1. - smoothstep(.12, .24, grey));
          color = mix(color, vLight * vCoat.rgb * min(.85, grey * 5.9), .61 * wool * torso);
        }
        gl_FragColor = vec4(throughAir(color, vAway), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
}

export class Crowd {
  private spot: number[] = []
  private pose: number[] = []
  private dye: number[] = []
  private random: () => number
  private faces = new Neighbours(18)
  private families = new Neighbours(6)
  private keep: number
  constructor(seed: number) {
    this.random = makeRandom(seed)
    // A phone keeps two of every three people; packed rows still read as full.
    this.keep = mobileGpu ? 0.66 : 1
  }

  private choose(weights: number[], total: number) {
    let r = this.random() * total
    for (let i = 0; i < weights.length; i++) if ((r -= weights[i]) < 0) return i
    return 0
  }

  private push(x: number, y: number, z: number, facing: number, light: number, cell: number, back: number) {
    const r = this.random
    if (r() > this.keep) return
    this.spot.push(x, y, z, 0.93 + r() * 0.13)
    if (posed()) {
      const woman = cell >= WOMEN && cell < BACK
      const person = woman ? 18 + this.families.pick(cell - WOMEN) : this.faces.pick(Math.floor(r() * peopleAcross))
      this.pose.push(person, cell < CHEER ? Row.sit : Row.stand, woman ? 1 : 0, Math.floor(r() * 256))
    } else this.pose.push(cell, cheerOf(cell), back, Math.floor(r() * 256))
    const tint = tints[Math.floor(r() * tints.length)]
    const l = Math.sqrt(light) * (0.86 + r() * 0.14)
    this.dye.push(((tint >> 16) & 255) * l, ((tint >> 8) & 255) * l, (tint & 255) * l, facing)
  }

  /** `facing`: 0 towards +z, 1 towards -z, 2 towards +x, 3 towards -x, 4 like 0 but on a wall with dangling legs. */
  sit(x: number, y: number, z: number, facing: number, light = 1) {
    const cell = this.choose(seatWeights, seatTotal)
    this.push(x, y, z, facing, light, SIT + cell, this.backOf(cell))
  }

  stand(x: number, y: number, z: number, facing: number, light = 1, families = 0.03) {
    if (this.random() < families) {
      this.push(x, y, z, facing, light, WOMEN + Math.floor(this.random() * 6), BACK + Math.floor(this.random() * 6))
      return
    }
    const cell = this.choose(standWeights, standTotal)
    this.push(x, y, z, facing, light, STAND + cell, this.backOf(cell))
  }

  private backOf(cell: number) {
    return BACK + (cell < 3 ? cell : Math.floor(this.random() * 6))
  }

  /** Somebody beside the pitch. `who` counts along the bottom row of the page, or if negative along the standing crowd. */
  staff(x: number, z: number, who: number, tall: number, light = 1) {
    if (!posed()) return
    this.spot.push(x, 0, z, tall / 1.8)
    this.pose.push(Math.abs(who), who < 0 ? Row.stand : Row.staff, 0, Math.floor(this.random() * 256))
    const l = 255 * Math.sqrt(light)
    this.dye.push(l, l, l, 0)
  }

  get size() { return this.spot.length / 4 }

  build(parent: T.Object3D, name: string) {
    const g = personCard()
    g.instanceCount = this.size
    g.setAttribute('spot', new T.InstancedBufferAttribute(new Float32Array(this.spot), 4))
    g.setAttribute('pose', new T.InstancedBufferAttribute(new Uint8Array(this.pose), 4))
    g.setAttribute('dye', new T.InstancedBufferAttribute(new Uint8Array(this.dye), 4, true))
    const bounds = new T.Box3()
    const p = new T.Vector3()
    for (let i = 0; i < this.spot.length; i += 4) bounds.expandByPoint(p.set(this.spot[i], this.spot[i + 1], this.spot[i + 2]))
    g.boundingSphere = bounds.expandByScalar(2.5).getBoundingSphere(new T.Sphere())
    const mesh = new T.Mesh(g, crowdMaterial())
    mesh.name = name
    mesh.matrixAutoUpdate = false
    parent.add(mesh)
  }
}
