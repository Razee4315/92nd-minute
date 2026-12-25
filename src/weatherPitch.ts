import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping, RGFormat, type Texture } from 'three'

// What rain and snow do to the pitch, for the turf shader in stage.ts. Each
// weather compiles only its own code, so a dry pitch costs what it always did.

export const pitchLight = {
  /** The sky that a wet pitch mirrors. */
  mirror: { value: new Color() },
  /** Floodlight standing in the wet. Zero by day. */
  lamps: { value: 0 },
}

type Slot = { value: Texture | null }
/** Pictures from tools/gpu/looks. ground.ts switches them on before the first match. */
export const pitchArt = {
  on: false,
  relief: false,
  weathered: false,
  uniforms: {
    turfArt: { value: null } as Slot,
    fallMap: { value: null } as Slot,
    powderArt: { value: null } as Slot,
    troddenArt: { value: null } as Slot,
    relief: { value: null } as Slot,
    traffic: { value: null } as Slot,
    sward: { value: null } as Slot,
  },
}

// The broad colours and individual runs are laid out once over the whole
// ground. The close material has a different scale and bearing to the
// original surface so the two highest-contrast patterns never tile together.
export const surfaceLight = `
 #ifdef WEATHERED
 {
   vec2 surfaceUV = uvG / vec2(120., 75.);
   vec3 fieldWear = texture2D(traffic, surfaceUV).rgb;
   float beat = fieldWear.b;
   float earthTone = fieldWear.r - .5;
   float valley = fieldWear.g - .54;
   vec3 material = vec3(.474, .502, .53);
   #ifdef FIBRES
     material = texture2D(sward, mat2(.934,.357,-.357,.934) * uvG * (1./2.4)).rgb;
   #endif
   vec3 used;
   #ifdef SOIL
     float gravel = (material.r - .474);
     float straw = material.b - .53;
     float mark = beat * (.5 + smoothstep(.1,.65,material.r) * .62);
     float change = .59 * gravel + .50 * straw + .38 * earthTone - mark * .28;
     used = diffuseColor.rgb * max(.33, .98 + change);
     used *= mix(vec3(.75,.85,.93), vec3(1.12,1.04,.92), smoothstep(.07,.92,fieldWear.g));
     used += vec3(.23,.16,.07) * max(0.,straw - .17);
     #if !defined(RAIN) && !defined(SNOW)
       // Moving cloud penumbra is sampled much more coarsely than the turf.
       #ifdef FIBRES
         float cloud = textureLod(traffic, .62 * surfaceUV + skyShift, 4.).g;
         used *= mix(vec3(.77,.82,.91),vec3(1.11,1.08,1.035),smoothstep(.1,.87,cloud));
       #endif
     #endif
   #else
     float leafTip = material.g - .502;
     float scuff = beat * (1. - .8 * leafTip);
     float local = .29 * earthTone + .14 * valley;
     used = diffuseColor.rgb * max(.44, .98 + .93 * leafTip + local);
     // Short, bruised grass catches less green light. A few blade tips
     // catch the banks of lamps in a grazing view.
     used *= mix(vec3(.90,.96,1.12),vec3(1.48,.81,.7),min(1.,.12 + .79 * scuff));
     used += vec3(.043,.065,.027) * smoothstep(.18,.46,leafTip);
   #endif
   // Chalk should show a little of the grit beneath while staying legible.
   float tooth = (material.r - .478) * .25 + .06 * earthTone - .145 * beat;
   diffuseColor.rgb = mix(used, diffuseColor.rgb * (1.+tooth), white);
 }
 #endif`

/** Bends the light over blades and stones. Computers at High only. */
export const pitchRelief = `
 {
#ifdef SOIL
   vec2 bend=texture2D(relief,mat2(.8,.6,-.6,.8)*uvG*.25).rg*2.-1.;
   bend=vec2(.8,-.6)*bend.x-vec2(.6,.8)*bend.y;
#else
   vec2 bend=(texture2D(relief,uvG*.5).rg*2.-1.)*vec2(1.,-1.);
#endif
#ifdef SNOW
   bend*=.25;
#endif
   normal=normalize(normal+(viewMatrix*vec4(bend.x,0.,-bend.y,0.)).xyz*.55*(1.-white));
 }
`

export const rainPitch = `
 {
   // Water lies in broad patches and darkens everything in between.
#ifdef ART
   float pool=smoothstep(.62,.74,fall.r+dot(diffuseColor.rgb,vec3(.1)));
#else
   float pool=smoothstep(.43,.455,textureLod(grass,uvG*.019,5.).g);
#endif
#ifdef ART
   // Soaked ground is much darker than dry, stones and earth most of all.
   diffuseColor.rgb*=mix(vec3(.58,.60,.63),vec3(.38,.41,.45),pool)*mix(1.,1.5,white);
#else
   diffuseColor.rgb*=mix(vec3(.8,.82,.84),vec3(.56,.6,.63),pool)*mix(1.,1.12,white);
#endif
   vec3 ground=vec3(uvG.x-7.5,0.,37.5-uvG.y);
   vec3 eye=normalize(cameraPosition-ground);
   float ruffle=texture2D(grass,uvG*.31).g-.41;
   float graze=pow(1.-clamp(eye.y+ruffle*.05,0.,1.),4.);
#ifdef ART
   vec3 shine=mirror*(.02+graze*.8)*mix(.26,1.,pool);
#else
   vec3 shine=mirror*(.03+graze)*mix(.42,1.,pool);
#endif
#ifndef DAYLIGHT
#ifndef SOIL
   // The far pylons and the lamps under the far roof run down the wet turf towards the camera.
   vec3 ray=vec3(-eye.x+ruffle*.12,eye.y,-eye.z);
   vec3 left=ray-normalize(vec3(-21.,34.,-54.)-ground),right=ray-normalize(vec3(126.,34.,-54.)-ground);
   float lit=exp(-left.x*left.x*90.-left.y*left.y*10.)+exp(-right.x*right.x*90.-right.y*right.y*10.);
   vec2 roof=ground.xy+ray.xy*(ground.z+46.)/max(.05,-ray.z);
   float row=(roof.y-17.)*.16;
   lit+=.34*exp(-row*row)*(.5-.5*cos((roof.x-52.5)*.608));
   shine+=lamps*lit*mix(.3,1.,pool)*(.25+2.6*max(0.,ruffle+.12))*vec3(1.,.98,.92);
#endif
#endif
   totalEmissiveRadiance+=shine*(1.-white*.5);
 }
`

/** Soft cloud noise, 32 cells to a tile, drawn once: working it out in every pixel is too much for a phone. */
export const snowNoise = { clouds: { value: null as Texture | null }, blades: { value: null as Texture | null } }
/**
 * The green of the grass picture alone. Snow looks it up twice for every pixel, and a quarter of
 * the bytes makes that much quicker. Until the picture is here the whole picture stands in.
 */
export function drawBlades(grass: Texture) {
  if (snowNoise.blades.value && snowNoise.blades.value !== grass) return
  snowNoise.blades.value = grass
  const image = grass.image as HTMLImageElement | undefined
  if (!image?.width) return
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true })
  canvas.width = image.width
  canvas.height = image.height
  if (!pen) return
  pen.drawImage(image, 0, 0)
  const { data, width, height } = pen.getImageData(0, 0, image.width, image.height), green = new Uint8Array(width * height * 2)
  // Pictures are stored from the top, textures from the bottom.
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const to = ((height - 1 - y) * width + x) * 2
    green[to] = green[to + 1] = data[(y * width + x) * 4 + 1]
  }
  const texture = new DataTexture(green, width, height, RGFormat)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 2
  texture.needsUpdate = true
  snowNoise.blades.value = texture
}
export function drawClouds() {
  if (snowNoise.clouds.value) return
  const cells = 32, size = 256, step = size / cells
  let seed = 4711
  const heights = Float32Array.from({ length: cells * cells }, () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  const data = new Uint8Array(size * size)
  const ease = (t: number) => t * t * (3 - 2 * t)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = Math.floor(x / step), j = Math.floor(y / step), u = ease(x / step - i), v = ease(y / step - j)
    const at = (a: number, b: number) => heights[(b % cells) * cells + (a % cells)]
    data[y * size + x] = Math.round(255 * ((at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v))
  }
  const texture = new DataTexture(data, size, size, RedFormat)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  snowNoise.clouds.value = texture
}

export const snowPitch = `
 {
   // Two sizes of cloud noise. It is fine enough that no stretched picture ever shows as a smear.
#define CLOUD(q,o) o=texture2D(clouds,(q)*.03125).r;
   float big,mid,small,lit;
   CLOUD(uvG*.115,big)
   CLOUD(mat2(.8,.6,-.6,.8)*uvG*.31,mid)
   CLOUD(mat2(.6,-.8,.8,.6)*uvG*.92,small)
   CLOUD(mat2(.6,-.8,.8,.6)*uvG*.92+vec2(.22,.3),lit)
   float crisp=texture2D(blades,uvG*.71).g-.44;
   float grain=texture2D(blades,mat2(.8,.6,-.6,.8)*uvG*1.9).g-.44;
   // Scraped thin along the runs, and worn through at the goalmouths and the centre spot.
   float runs;
   CLOUD(mat2(.94,-.34,.34,.94)*uvG*vec2(.17,.55)+mid*.9,runs)
   vec2 fromGoal=(abs(uvG-vec2(60.,37.5))-vec2(49.5,0.))*vec2(.2,.13);
   vec2 fromSpot=(uvG-vec2(60.,37.5))*.17;
   float worn=.34*exp(-dot(fromGoal,fromGoal))+.16*exp(-dot(fromSpot,fromSpot));
   // How deep the snow lies, about nought to one. Blades and stones break its edge.
   float deep=.30+.42*big+.30*mid+.16*small-.26*smoothstep(.62,.95,runs)-worn;
#ifdef ART
   // Thinner where people have trodden all week, so the ground keeps showing through.
   deep-=.07+fall.g*.10;
#endif
   float cover=smoothstep(.36,.60,deep+crisp*1.25+grain*.75);
   // Even deep snow has a few tips standing out of it.
   cover*=1.-.7*smoothstep(.05,.2,crisp*.8+grain*.8-deep*.1);
   // The lines are swept, so chalk still stands out against a strip of open ground.
   vec2 at=vec2(vMapUv.x*2.,1.-vMapUv.y*2.);
   // A narrow broom's width, with an edge the bristles left ragged.
   vec4 near=vec4(.0011,.0004,.0018,.0006)*(.9+1.6*crisp+.5*small)*(1.+min(1.2,fwidth(uvG.y)*5.));
   // A blurred look first: most of the pitch is nowhere near a line.
   float brushed=0.;
   if(textureLod(map,at,4.).r>.004)brushed=textureLod(map,at+near.xw,1.).r+textureLod(map,at-near.xw,1.).r
     +textureLod(map,at+vec2(-near.y,near.z),1.).r+textureLod(map,at+vec2(near.y,-near.z),1.).r;
   cover*=1.-smoothstep(.4,.85,brushed+crisp*1.6)*.9;
   // Lumps are bright on the side that faces the light and blue-grey behind.
   float lump=(small-lit)*1.5+grain*1.1+crisp*.6;
   vec3 powder=mix(vec3(.70,.77,.87),vec3(1.10,1.10,1.08),smoothstep(-.62,.42,lump+(deep-.55)*.5));
#ifdef ART
   vec2 lay=mat2(.8,.6,-.6,.8)*uvG*.5;
   // Only the picture that shows is read; both only where one turns into the other.
   vec2 layX=dFdx(lay),layY=dFdy(lay);
   float trod=smoothstep(.75,.35,deep);
   vec3 upper=trod<.97?textureGrad(powderArt,lay,layX,layY).rgb:vec3(0.);
   vec3 under=trod>.03?textureGrad(troddenArt,lay,layX,layY).rgb:vec3(0.);
   powder*=(trod>=.97?under:trod<=.03?upper:mix(upper,under,trod))*1.08;
#endif
#ifndef DAYLIGHT
#ifndef SOIL
   powder*=.44+.34*flood;
#endif
#endif
   // Cold wet ground between the snow keeps its own colour, dusted where the snow is thin.
   vec3 open=diffuseColor.rgb*mix(vec3(.86,.9,.92),vec3(1.12),white);
   open=mix(open,powder,.16*(1.-white)*smoothstep(.1,.5,deep));
   diffuseColor.rgb=mix(open,powder,cover*.98*(1.-white));
 }
`
