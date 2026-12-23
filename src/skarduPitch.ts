import * as T from 'three'
import { flat, picture } from './looks'
import { lateTexture, worldFile } from './skarduKit'
import { pitchArt } from './weatherPitch'

// The dirt of Shaheen Ground for the turf shader in stage.ts: pale packed
// earth, thin olive grass where nobody runs, trodden goalmouths and chalk that
// has mostly blown away. Four texture lookups, because every pixel of the pitch pays for them.

const wrap = (t: T.Texture) => { t.wrapS = t.wrapT = T.RepeatWrapping }

/** The new picture, or today's if it does not arrive. */
function art(file: string, first: [number, number, number], colour: boolean, old: string) {
  const uniform = { value: flat(...first, 255, colour) as T.Texture }
  void picture(file, colour, colour).then((found) => {
    if (found) {
      uniform.value.dispose()
      uniform.value = found.texture
      return
    }
    lateTexture(worldFile(old), [...first, 255], (t) => {
      if (colour) wrap(t)
      else t.colorSpace = T.NoColorSpace
      uniform.value = t
    })
  })
  return uniform
}

let uniforms: Record<string, { value: T.Texture }> | undefined
/** Merge into shader.uniforms. Images start loading on the first call. */
export function soilUniforms() {
  return (uniforms ??= pitchArt.on ? {
    soilEarth: art('pitch/earth.webp', [152, 135, 117], true, 'earth'),
    soilGrass: art('pitch/drygrass.webp', [140, 124, 98], true, 'drygrass'),
    soilWorn: art('pitch/worn.webp', [40, 140, 150], false, 'worn'),
  } : {
    soilEarth: lateTexture(worldFile('earth'), [152, 135, 117, 255], wrap),
    soilGrass: lateTexture(worldFile('drygrass'), [140, 124, 98, 255], wrap),
    soilWorn: lateTexture(worldFile('worn'), [40, 140, 150, 255], (t) => { t.colorSpace = T.NoColorSpace }),
  })
}

/** Goes in front of the fragment shader. */
export const soilHeader = `
  uniform sampler2D soilEarth, soilGrass, soilWorn;
#ifdef ART
  // Four metres of earth and two of grass to a tile.
  const vec2 soilScale = vec2(.25, .5);
#else
  const vec2 soilScale = vec2(.29, .31);
#endif
  // m: metres across the 120 x 75 m surface. line: how much white marking is here.
  vec3 skarduSoil(vec2 m, float line) {
    vec3 worn = texture2D(soilWorn, m / vec2(120., 75.)).rgb;
    vec2 q = mat2(.8, .6, -.6, .8) * m;
    vec3 earth = texture2D(soilEarth, q * soilScale.x).rgb;
    float broad = texture2D(soilEarth, m.yx * .037).g / .24;
    vec3 dry = texture2D(soilGrass, q.yx * soilScale.y).rgb;
    // Trodden places are paler and smoother, the rest keeps its grit.
    vec3 color = earth * mix(vec3(.88, .84, .73), vec3(1.22, 1.16, 1.02), worn.g) * mix(1., broad, .9);
    // Patches thin out blade by blade instead of ending at an outline.
    float speck = dry.g * .62 + earth.g * .5 * broad - .2;
    float blades = smoothstep(.3, 1.05, worn.r + speck * 3.8) * smoothstep(.02, .35, worn.r);
    vec3 grass = dry * vec3(.56, .68, .33) * mix(1., broad, .6);
    color = mix(color, grass, blades * .8);
    float chalk = line * mix(.62, 1., smoothstep(.12, .5, worn.b + (earth.g - .24) * 1.6));
    return mix(color, vec3(.86, .83, .75) * (.86 + .55 * earth.g), chalk);
  }
`
