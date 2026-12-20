import * as T from 'three'
import { expression, sculpt } from './expressions'
import { Vector3 as V, Quaternion as Q } from 'three'
import { canvas, detail, mobileGpu, scene, shadow } from './stage'
import { teams } from './clubs'
import {
  ball,
  clamp,
  flights,
  hits,
  passes,
  position,
  reaction,
  smooth,
  velocity,
  type Player,
} from './play'
import { contact, finishCrush, finishPose } from './finish'
import { keeperPose } from './keeper'
import { animateLive, createLiveState, type GoalkeepingPose, type LivePose } from './liveMotion'

export type { GoalkeepingPose, LivePose }

const url = './players/'
type Rig = [string, number, ...number[]]
type Clip = { frames: number[][]; ids: number[] }
const motion = fetch(url + 'motion.json').then(
  (r): Promise<{ rig: Rig[]; clips: Record<string, Clip> }> => r.json(),
)
const geoCache = new Map<string, Promise<T.BufferGeometry>>(),
  texCache = new Map<string, Promise<T.Texture>>()
async function geometry(name: string) {
  if (!geoCache.has(name))
    geoCache.set(
      name,
      fetch(url + name + '.bin')
        .then((r) => r.arrayBuffer())
        .then((data) => {
          const [count, indexCount] = new Uint32Array(data, 0, 2)
          const g = new T.BufferGeometry()
          let offset = 8
          for (const [key, n, Type] of [
            ['position', 3, Float32Array],
            ['normal', 3, Float32Array],
            ['uv', 2, Float32Array],
            ['skinIndex', 4, Uint16Array],
            ['skinWeight', 4, Float32Array],
          ] as const) {
            const a = new Type(data, offset, count * n)
            offset += a.byteLength
            g.setAttribute(key, new T.BufferAttribute(a, n))
          }
          g.setIndex(new T.BufferAttribute(new Uint16Array(data, offset, indexCount), 1))
          return g
        }),
    )
  return geoCache.get(name)!
}
function texture(name: string) {
  if (!texCache.has(name))
    texCache.set(
      name,
      new T.TextureLoader().loadAsync(url + name + '.webp').then((tex) => {
        tex.colorSpace = name.includes('normal') ? T.NoColorSpace : T.SRGBColorSpace
        tex.anisotropy = mobileGpu ? 1 : 4
        return tex
      }),
    )
  return texCache.get(name)!
}
const bodyAssets = Promise.all([
  geometry('m301_body'),
  texture('fabric'),
  texture('body_normal'),
  texture('head_normal'),
  motion,
])
// Keep one atlas per actor so opposite teams can share a number but have
// independent lettering. Red is the shorts number, green is the shirt print.
function kitPrint(number: number) {
  const { tex, ctx } = canvas(256, 256)
  ctx.scale(0.5, 0.5)
  ctx.textAlign = 'center'
  let current: string | undefined
  function setName(name: string) {
    if (name === current) return
    current = name
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = 'black'
    ctx.fillRect(0, 0, 512, 512)
    ctx.fillStyle = name ? '#f00' : 'white'
    ctx.font = 'bold 420px Arial'
    ctx.fillText(String(number), 256, 404, 485)
    if (name) {
      ctx.globalCompositeOperation = 'lighter'
      ctx.fillStyle = '#0f0'
      ctx.font = 'italic 800 88px "Barlow Condensed", sans-serif'
      ctx.fillText(name.toUpperCase(), 256, 102, 456)
      ctx.font = 'bold 376px Arial'
      ctx.fillText(String(number), 256, 425, 448)
    }
    tex.needsUpdate = true
  }
  setName('')
  return { tex, setName }
}
function kit(p: Player, tint: T.Color, cloth: T.Texture, normal: T.Texture) {
  const keeper = Math.abs(p.id) === 1
  const official = p.id === 0
  const jersey = new T.Color(),
    trim = new T.Color(),
    ink = new T.Color()
  const design = { value: 0 }
  function setClub(index: number) {
    const club = teams[index]
    if (!club) return
    design.value = official ? -2 : keeper ? -1 : index
    jersey.set(official ? '#ddff19' : keeper ? club.keeperPrimary : club.primary)
    trim.set(official ? '#141929' : keeper ? club.keeperSecondary : club.secondary)
    const darkPrint = keeper
      ? 0.2126 * jersey.r + 0.7152 * jersey.g + 0.0722 * jersey.b > 0.22
      : official || index === 1 || index === 2
    ink.set(darkPrint ? '#141929' : index === 0 ? '#ffdd52' : '#ffffff')
  }
  setClub(p.id < 0 ? 1 : 0)
  const { tex, setName } = kitPrint(Math.abs(p.id))
  const m = new T.MeshStandardMaterial({
    map: cloth,
    normalMap: normal,
    normalScale: new T.Vector2(0.82, -0.82),
    roughness: 0.84,
  })
  m.onBeforeCompile = (s) => {
    s.uniforms.digits = { value: tex }
    s.uniforms.jersey = { value: jersey }
    s.uniforms.trimColor = { value: trim }
    s.uniforms.ink = { value: ink }
    s.uniforms.tint = { value: tint }
    s.uniforms.design = design
    s.uniforms.uDetail = detail
    s.uniforms.uMobile = { value: mobileGpu ? 1 : 0 }
    s.uniforms.boot = {
      value: new T.Color([0xe5f252, 0xee401b, 0x1a1d29, 0xf8f5e3, 0xe05123][Math.abs(p.id) % 5]),
    }
    s.vertexShader =
      'varying vec3 rest;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n rest=position;')
    s.fragmentShader =
      'varying vec3 rest;uniform sampler2D digits;uniform vec3 ink,jersey,trimColor,tint,boot;uniform float design,uDetail,uMobile;\n' +
      s.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
   #include <map_fragment>
   vec2 st=vec2(vMapUv.x,1.-vMapUv.y)*1024.;
   float ed=min(st.x,1024.-st.x),h=rest.y;
   bool skin=(ed<302.&&st.y>=209.&&st.y<322.)||(ed<304.&&st.y>=594.&&abs(rest.x)>.287);
   bool shoe=h<.155&&st.y>700.;
   // Use plain synthetic panels on the quarter, heel and tongue.
   float mid=abs(rest.x)-.114-rest.z*.22;
   bool plain=shoe&&(abs(mid)>.022||rest.z<.046||rest.z>.138);
   vec3 kit=jersey;
   float printMask=0.;
   float x=abs(rest.x);
   float aa=clamp(fwidth(h)+fwidth(rest.x),.001,.024);
   bool front=rest.z>.024;
   if(h>.963&&x<.209){
     // Stripes, shoulder piping, sash, hoops, contrasting yoke and a double chevron.
     float d=1.;
     if(design==0.) d=max(abs(mod(rest.x+.046,.092)-.046)-.023,h-1.435);
     if(design==1.) d=abs(h+.36*x-1.496)-.009;
     if(design==2.) d=abs(h-.98*rest.x-1.245)-.055;
     if(design==3.) d=abs(mod(h,.117)-.0585)-.024;
     if(design==4.) d=1.44-h-.39*x;
     if(design==5.) d=abs(abs(h-.59*x-1.266)-.034)-.016;
     if(design==-1.) d=abs(h-.45*x-1.33)-.027;
     if(design==-2.&&front) d=max(abs(h-1.337)-.005,abs(x-.089)-.039);
     if(front||h>1.412||x>.151||design==0.)
       kit=mix(kit,trimColor,1.-smoothstep(-aa,aa,d));
     if(front){
       float collar=h-1.452-.63*x;
       kit=mix(kit,ink,smoothstep(-aa,aa,collar));
       kit*=1.-.24*(1.-smoothstep(.001,.001+aa,abs(collar+.004)));
       if(design!=-2.&&rest.x<0.){
         // Embroidered pair of offset pennants.
         vec2 mark=vec2(rest.x+.087,h-1.342);
         float flag=max(abs(mark.x+.008)-.009,abs(mark.y-.45*mark.x)-.004);
         flag=min(flag,max(abs(mark.x-.011)-.006,abs(mark.y-.45*mark.x+.009)-.004));
         kit=mix(kit,ink,1.-smoothstep(-aa*.5,aa*.5,flag));
       }
     }
     if(front&&rest.x>0.&&h>1.305&&h<1.37&&(uMobile<.5||uDetail>.5||aa<.012)){
       // Miniature shield with the same motif as the fixture badge.
       vec2 badge=vec2(rest.x-.087,h-1.34);
       float rim=max(max(abs(badge.x)-.023,badge.y-.025),.72*abs(badge.x)-badge.y-.03);
       float motif=abs(badge.y-badge.x*.7);
       if(design==0.)motif=abs(mod(badge.x+.006,.012)-.006);
       if(design==1.)motif=abs(abs(badge.y+.65*badge.x)-.006);
       if(design==2.)motif=abs(badge.y-abs(badge.x)+.008);
       if(design==3.)motif=abs(mod(badge.y+.006,.012)-.006);
       if(design==4.)motif=abs(abs(badge.y)-abs(badge.x));
       if(design==5.)motif=abs(badge.y+abs(badge.x)-.008);
       vec3 embroidery=mix(trimColor,jersey,smoothstep(.0035-aa*.4,.0035+aa*.4,motif));
       embroidery=mix(embroidery,ink,smoothstep(-.004-aa*.4,-.004+aa*.4,rim));
       kit=mix(kit,embroidery,1.-smoothstep(-aa*.4,aa*.4,rim));
     }
     if(rest.z<-.02&&design!=-2.){
       vec2 q=vec2(.5-rest.x/.30,(h-1.005)/.407);
       if(q.y>0.&&q.y<1.&&abs(q.x-.5)<.5)printMask=texture2D(digits,q).g;
     }
   }
   if(x>=.209&&h>1.1){
     if(design==4.||design==-1.)kit=trimColor;
     if(abs(x-.286)<.012)kit=ink;
     if(abs(x-.263)<.004)kit=trimColor;
   }
   if(h<.963&&h>.52){
     if(design==-2.||design==2.||design==5.)kit=trimColor;
     if(x>.183)kit=ink;
   }
   if(h>.6&&h<.84&&rest.z>.004&&design!=-2.){
     vec2 q=vec2(.5+(rest.x+.102)/.102,(h-.633)/.136);
     if(q.y>0.&&q.y<1.&&abs(q.x-.5)<.5)printMask=texture2D(digits,q).r;
     if(design==2.){
       kit=mix(kit,jersey,printMask);
       printMask=0.;
     }
   }
   if(h<.52&&design==-2.)kit=trimColor;
   if(abs(h-.339)<.012||abs(h-.313)<.004)kit=trimColor;
   float shade=clamp(diffuseColor.g*1.78,.36,1.52);
   if(design==-1.&&abs(rest.x)>.566){
     diffuseColor.rgb=vec3(.85,.85,.76)*(.73+.26*shade);
     if(abs(rest.x)<.601)diffuseColor.rgb=vec3(.018,.027,.04);
   }
   else if(skin)diffuseColor.rgb*=tint;
   else if(shoe){
     if(plain){
       float leather=.37+.35*smoothstep(.02,.096,h);
       if(uMobile<.5||uDetail>1.5||aa<.004){
         float grain=.016*sin(2400.*rest.x)*cos(2100.*h);
         // Moulded sole plate, stitched heel counter and fine woven upper.
         float seam=h-.023-.009*cos(29.*rest.z);
         float heel=rest.z-.025+h*.44;
         float thread=smoothstep(-.14,.18,sin(rest.z*1280.));
         leather+=grain;
         leather*=.94+.06*sin(700.*rest.z+470.*h)*sin(730.*h-420.*rest.z);
         leather*=.76+.24*smoothstep(-.001,.001,heel);
         leather*=1.-.26*exp(-abs(heel)*680.);
         leather*=.45+.55*smoothstep(-.001,.001,seam);
         leather+=.25*thread*exp(-abs(seam-.003)*1200.);
         leather*=1.-.17*pow(.5+.5*cos(285.*rest.z+102.*h),8.)*smoothstep(.04,.16,rest.z);
       }
       if(h<.018)leather=.135;
       diffuseColor.rgb=boot*leather;
     } else {
       diffuseColor.rgb=boot*(.1+diffuseColor.g*1.1);
     }
   }
   else {
     // Knitted diagonal ribs and flatlock seams along the raglan panels.
     float bib=(1.-smoothstep(.09,.167,x))*smoothstep(1.09,1.27,h);
     shade=mix(shade,.9,.84*bib);
     if(aa<.003 && (uMobile<.5 || uDetail>.5)){
       float closeUp=1.-smoothstep(.001,.003,aa);
       float weave=sin(1950.*(rest.x+h))*sin(1570.*(rest.x-h));
       shade*=1.+.052*closeUp*weave;
     }
     if(h>1.25 && x<.217 && (uMobile<.5 || uDetail>1.5 || aa<.008)){
       float panel=abs(x+.62*(h-1.47)-.107);
       float seam=1.-smoothstep(.001,.001+aa,panel);
       float stitch=1.-smoothstep(.0005,.0005+aa,abs(panel-.003));
       shade*=1.-.27*seam+.14*stitch;
     }
     diffuseColor.rgb=mix(kit,ink,printMask)*shade;
   }
  `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
  if(skin)roughnessFactor=.59;
  if(shoe)roughnessFactor=.61;`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
   if(!plain){
     #include <normal_fragment_maps>
   }`,
        )
  }
  return { material: m, setClub, setName }
}
const up = new V(0, 1, 0)
function actorBones(rig: Rig[]) {
  const bones = rig.map(([name, , x, y, z, ...q]) => {
    const b = new T.Bone()
    b.name = name
    b.position.set(x, y, z)
    b.quaternion.fromArray(q).normalize()
    return b
  })
  rig.forEach(([, parent], i) => {
    if (parent >= 0) bones[parent].add(bones[i])
  })
  return bones
}
const world = (b: T.Object3D) => b.getWorldPosition(new V())
const rot = (b: T.Object3D) => b.getWorldQuaternion(new Q())
function setWorld(b: T.Bone, q: Q, w = 1) {
  const local = rot(b.parent!).invert().multiply(q)
  b.quaternion.slerp(local, w)
}
function turn(b: T.Bone, axis: V, amount: number) {
  setWorld(b, new Q().setFromAxisAngle(axis, amount).multiply(rot(b)))
}
function aim(b: T.Bone, child: T.Bone, target: V, w = 1) {
  const dir = world(child).sub(world(b)).normalize()
  const q = new Q().setFromUnitVectors(dir, target.normalize())
  setWorld(b, q.multiply(rot(b)), w)
}
// Position the ankle by solving a two-link chain in world space, keeping
// the bend plane forward of the pelvis even as the player turns.
function solve(hip: T.Bone, knee: T.Bone, foot: T.Bone, dest: V, pole: V) {
  const start = world(hip),
    link = dest.clone().sub(start),
    a = world(knee).distanceTo(start),
    b = world(foot).distanceTo(world(knee))
  const len = Math.min(link.length(), a + b - 0.0001),
    axis = link.normalize()
  const x = (a * a + len * len - b * b) / (2 * len)
  pole.addScaledVector(axis, -pole.dot(axis)).normalize()
  const bend = axis
    .clone()
    .multiplyScalar(x)
    .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - x * x)))
  aim(hip, knee, bend)
  aim(knee, foot, dest.clone().sub(world(knee)))
}
function cadence(p: Player) {
  const cycles = [p.id * 0.381966]
  const stride = (1.8 / p.height) ** 0.55 * (1 + 0.036 * Math.sin(p.id * 4.3))
  for (let i = 1; i <= 1800; i++) {
    const speed = velocity(p, i / 100 - 15).length()
    cycles.push(cycles[i - 1] + Math.min(2.21, (0.57 + 0.53 * Math.sqrt(speed)) * stride) / 100)
  }
  return (t: number) => {
    const f = (t + 15) * 100,
      i = Math.floor(f)
    return T.MathUtils.lerp(cycles[i], cycles[i + 1], f - i)
  }
}
// Deform the bind pose once, keeping the neck seam and all facial bone weights.
// The separate hair shell uses the same deformation as the scalp.
function personalize(source: T.BufferGeometry, id: number) {
  const geo = new T.BufferGeometry()
  geo.setIndex(source.index)
  for (const [name, attribute] of Object.entries(source.attributes))
    geo.setAttribute(name, attribute)
  const pos = source.getAttribute('position').clone()
  const jaw = 0.082 * Math.sin(id * 7.1 + 1)
  const width = 0.058 * Math.cos(id * 4.3)
  const lift = 0.013 * (0.5 + 0.5 * Math.sin(id * 3.6))
  const part = Math.sin(id * 5.8)
  const nose = 0.007 * Math.cos(id * 2.5)
  const smoothstep = T.MathUtils.smoothstep
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i)
    const face = smoothstep(y, 1.545, 1.61)
    const chin = face * (1 - smoothstep(y, 1.61, 1.676))
    const crown = smoothstep(y, 1.725, 1.806)
    const bridge = smoothstep(z, 0.115, 0.145) * (1 - smoothstep(Math.abs(x), 0, 0.025))
    pos.setXYZ(
      i,
      x * (1 + width * face + jaw * chin) + part * crown * 0.009,
      y + lift * crown * (1 + part * x * 7) - jaw * chin * 0.047,
      // The longer neck on m021 extends below the collar. Tuck its base
      // into the torso so it cannot break through the front of the shirt.
      z * smoothstep(y, 1.35, 1.475) + nose * bridge + crown * lift * 0.32,
    )
  }
  geo.setAttribute('position', pos)
  return geo
}
// Every actor uses the same boot mesh and unscaled bind pose.
const soles: { points: V[]; level: number; support: V[] }[] = []
function sole(index: number, foot: T.Bone, bodyGeo: T.BufferGeometry) {
  if (soles[index]) return soles[index]
  const base = world(foot)
  const points: V[] = []
  const a = bodyGeo.getAttribute('position')
  for (let j = 0; j < a.count; j++) {
    if (a.getY(j) < 0.157 && Math.sign(a.getX(j)) === (index === 0 ? 1 : -1))
      points.push(new V().fromBufferAttribute(a, j).sub(base))
  }
  // Store the small set of extremal vertices that can meet the ground at
  // different pitch/roll angles. This works through a tumble as well as a run.
  const level = Math.min(...points.map((v) => v.y))
  const hull = new Set<V>()
  for (let pitch = -1.5; pitch <= 1.5; pitch += 0.09) {
    for (let roll = -1; roll <= 1; roll += 0.2) {
      const axis = new V(roll, Math.cos(pitch), -Math.sin(pitch))
      hull.add(points.reduce((a, b) => (a.dot(axis) < b.dot(axis) ? a : b)))
    }
  }
  const toLocal = rot(foot).invert()
  const support = Array.from(hull, (p) => p.clone().applyQuaternion(toLocal))
  return (soles[index] = { points, level, support })
}

export async function athlete(p: Player, head = 'm301', tone = 0xffffff) {
  // Request each distinct face while the shared rig and kit download. All
  // players with the same head reuse the cached geometry and texture promises.
  const [[bodyGeo, cloth, normal, faceNormal, { rig, clips }], face, faceMap, hair] =
    await Promise.all([
      bodyAssets,
      geometry(head + '_head'),
      texture(head + '_head'),
      head === 'm300' ? Promise.all([geometry('m300_opacity'), texture('m300_opacity')]) : null,
    ])
  const root = new T.Group(),
    bones = actorBones(rig),
    lookup = Object.fromEntries(bones.map((b) => [b.name, b]))
  root.add(bones[0])
  root.updateMatrixWorld(true)
  root.name = 'player-' + p.id
  const rest = bones.map((b) => b.quaternion.clone())
  const headRestQ = rot(lookup._Head)
  const feet = ['_L_', '_R_'].map((s, i) => {
    const foot = lookup[s + 'Foot']
    return {
      s,
      foot,
      q: rot(foot),
      ...sole(i, foot, bodyGeo),
      occlusion: shadow(0.54),
      thigh: lookup[s + 'Thigh'],
      calf: lookup[s + 'Calf'],
      toe: lookup[s + 'Toe0'],
    }
  })
  const sk = new T.Skeleton(bones)
  const complexion = new T.Color(1, 0.98, 0.96).multiplyScalar(0.91 + 0.14 * Math.cos(p.id * 2.7))
  const skinTint = new T.Color(tone).multiply(complexion)
  function part(geo: T.BufferGeometry, mat: T.Material) {
    const m = new T.SkinnedMesh(geo, mat)
    root.add(m)
    m.bind(sk, new T.Matrix4())
    m.castShadow = true
    m.receiveShadow = true
    m.boundingSphere = new T.Sphere(new V(0, 0.91, 0), 1.42)
    return m
  }
  const { material, setClub, setName } = kit(p, skinTint, cloth, normal)
  const body = part(bodyGeo, material)
  body.name = 'kit-' + p.id
  const skin = new T.MeshStandardMaterial({
    color: complexion,
    map: faceMap,
    normalMap: head === 'm301' ? faceNormal : null,
    normalScale: new T.Vector2(0.52, -0.52),
    roughness: 0.49,
  })
  skin.onBeforeCompile = (s) => {
    s.uniforms.beard = { value: Math.max(0, Math.sin(p.id * 4.2)) * 0.68 }
    s.uniforms.iris = {
      value: new T.Color([0xc4dfe1, 0xb99265, 0x928272, 0xacc6a4][Math.abs(p.id * 7) % 4]),
    }
    s.uniforms.hairLight = { value: Math.max(0, Math.cos(p.id * 1.47)) * 0.045 }
    s.uniforms.uDetail = detail
    s.uniforms.uMobile = { value: mobileGpu ? 1 : 0 }
    s.vertexShader =
      'varying vec3 facePoint;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n facePoint=position;',
      )
    s.fragmentShader =
      'varying vec3 facePoint; uniform vec3 iris; uniform float beard,hairLight,uDetail,uMobile;\n' +
      s.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
        float cheek=abs(facePoint.x);
        vec2 atlas=vMapUv;
        if(atlas.y<.4 && facePoint.y<1.65 && facePoint.y>1.57 && facePoint.z>.055){
          float enamel=smoothstep(.113,.122,atlas.x)*step(atlas.x,.138)*step(.106,atlas.y)*step(atlas.y,.269);
          diffuseColor.rgb=mix(diffuseColor.rgb*.26,vec3(.49,.43,.39)*(.35+diffuseColor.r)* (1.-.56*smoothstep(.009,.022,cheek)),enamel);
        }
        float jawLine=1.593+max(0.,cheek-.022)*.96;
        float stubble=(1.-smoothstep(jawLine-.01,jawLine+.006,facePoint.y))
          *smoothstep(.042,.092,facePoint.z)*smoothstep(1.544,1.568,facePoint.y);
        float lip=smoothstep(.026,.032,cheek)+smoothstep(.006,.012,abs(facePoint.y-1.611));
        stubble*=min(1.,lip);
        // Filter fine detail as the player recedes from camera (and skip sub-pixel grain on mobile Performance).
        float microDetail=(uMobile<.5||uDetail>.5)?(1.-smoothstep(.00065,.0027,fwidth(facePoint.y)+fwidth(facePoint.x))):0.;
        float grain=0.;
        if(microDetail>.001){
          grain=fract(52.982*fract(dot(floor(atlas*1536.),vec2(.06711,.00584))))-.5;
          diffuseColor.rgb*=1.+grain*.074*microDetail;
        }
        diffuseColor.rgb*=1.-beard*stubble*(.8+.36*grain*microDetail);
        bool eye=atlas.y<.15 && atlas.x>.18 && atlas.x<.35 && facePoint.y>1.66 && facePoint.y<1.71;
        if(eye){
          // Soft shadow from the upper eyelid and a stadium light reflection.
          diffuseColor.rgb*=1.-.44*smoothstep(1.685,1.693,facePoint.y);
          float radial=length((atlas-vec2(.263,.068))*vec2(1.,.91));
          diffuseColor.rgb*=mix(iris,vec3(1.),.42+.58*smoothstep(.009,.014,radial));
          vec2 glint=(atlas-vec2(.258,.073))*vec2(450.,540.);
          diffuseColor.rgb+=vec3(.24)*exp(-dot(glint,glint));
        }
        float fade=smoothstep(1.716,1.78,facePoint.y);
        float crown=fade*(1.-smoothstep(.02,.125,diffuseColor.r));
        float locks=max(crown,smoothstep(1.762,1.79,facePoint.y));
        diffuseColor.rgb+=vec3(1.,.53,.23)*hairLight*crown*(.36+diffuseColor.r*16.);
        if(microDetail>.001 && locks>.001){
          float strand=sin(2140.*facePoint.x+380.*facePoint.y+3.*sin(130.*facePoint.z));
          diffuseColor.rgb*=1.+locks*microDetail*(.19*strand+.32*grain);
        }`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
 #include <roughnessmap_fragment>
 float skinHairMask=clamp(locks+.5*beard*stubble,0.,1.);
 roughnessFactor=eye ? .21 : mix(.54,.92,skinHairMask)-(uMobile<.5 ? .055*microDetail*(1.-skinHairMask) : 0.);`,
        )
        .replace(
          '#include <opaque_fragment>',
          `
 outgoingLight+=diffuseColor.rgb*vec3(.09,.045,.025)*(1.-max(0.,dot(normal,normalize(vViewPosition))));
 #include <opaque_fragment>`,
        )
  }
  const portrait = part(sculpt(personalize(face, p.id), bones.indexOf(lookup._MUpperLip)), skin)
  const jaw = lookup._MJaw
  const jawRest = rest[bones.indexOf(jaw)]
  const lids = [lookup._LEyeBlinkTop, lookup._REyeBlinkTop].map((bone) => ({
    bone,
    neutral: rest[bones.indexOf(bone)],
  }))
  function emote(t: number, live?: LivePose, cheer = 0, exertion = 0) {
    const weights = portrait.morphTargetInfluences!
    if (live?.light && !live.reaction && !live.anthem && live.celebrate === undefined) {
      weights.fill(0)
      jaw.quaternion.copy(jawRest)
      for (const { bone, neutral } of lids) bone.quaternion.copy(neutral)
      return
    }
    expression(weights, p.id, t, live, cheer, exertion)
    // Replace the clip's jaw and lid rotations so two expressions never stack.
    const open = weights[0]
    const roarBoost = open > 0.55 ? (open - 0.55) * 0.085 : 0
    jaw.quaternion.copy(jawRest)
    jaw.rotateZ(0.145 * open + roarBoost)
    for (const { bone, neutral } of lids) bone.quaternion.copy(neutral)
  }
  if (Math.abs(p.id) === 1) {
    for (const s of ['_L_', '_R_']) lookup[s + 'Hand'].scale.set(1.14, 1.45, 1.28)
  }
  if (hair)
    part(
      personalize(hair[0], p.id),
      new T.MeshStandardMaterial({
        map: hair[1],
        alphaTest: 0.39,
        side: T.DoubleSide,
        roughness: 0.85,
      }),
    )
  scene.add(root)
  let filmCadence: ReturnType<typeof cadence> | undefined
  const scale = p.height / 1.821,
    shade = shadow(1.45),
    phaseAt = (t: number) => (filmCadence ??= cadence(p))(t),
    contacts = hits
      // The film's terminal ball marker also uses zero, the live official's ID.
      .filter((h) => p.id !== 0 && h.id === p.id && h.t !== 0)
      .map((h) => {
        const forward = flights[hits.indexOf(h)].initial.clone().setY(0).normalize()
        const axis = new V(forward.z, 0, -forward.x)
        const pass = passes.some((e) => Math.abs(h.t - e.t) < 0.05)
        const offset = contact(
          feet[h.side === 1 ? 1 : 0].points,
          scale,
          -h.side,
          0.38,
          -0.09,
          0.149,
          -0.04,
        )
        return { ...h, forward, axis, pass, offset, yaw: Math.atan2(forward.x, forward.z) }
      })
  root.scale.setScalar(scale)
  const impactX = contact(feet[0].points, scale, 1, 0.4, -0.09, 0.143, -0.045, finishCrush)
  const temp = new Q(),
    dest = new Q()
  function clip(name: string, f: number, w = 1) {
    if (w <= 0) return
    const { frames, ids } = clips[name],
      u = clamp(f) * (frames.length - 1),
      j = Math.floor(u),
      frac = u - j
    const a = frames[j],
      b = frames[Math.min(j + 1, frames.length - 1)]
    const full = w >= 1
    for (let n = 0; n < ids.length; n++) {
      const q = temp
        .fromArray(a, 1 + n * 4)
        .slerp(dest.fromArray(b, 1 + n * 4), frac)
        .normalize()
      if (full) bones[ids[n]].quaternion.copy(q)
      else bones[ids[n]].quaternion.slerp(q, w)
    }
    const py = T.MathUtils.lerp(a[0], b[0], frac)
    bones[0].position.y = full ? py : T.MathUtils.lerp(bones[0].position.y, py, w)
  }
  const group = new T.Group()
  group.add(root, shade, ...feet.map((f) => f.occlusion))
  scene.add(group)
  const liveState = createLiveState()
  const pelvisRestX = bones[0].position.x
  const liveRig = {
    player: p,
    root,
    bones,
    lookup,
    rest,
    feet,
    headRestQ,
    shade,
    scale,
    impactX,
    clip,
    phaseAt,
  }
  const animate = (t: number, live?: LivePose) => {
    // The keeper's weight shift is an offset from bind pose on every frame.
    bones[0].position.x = pelvisRestX
    if (live) {
      const freekickApproach =
        p.id === 10 &&
        t > -0.65 &&
        t < -0.45 &&
        live.pace === undefined &&
        live.cycle === undefined &&
        live.kicking === undefined &&
        live.celebrate === undefined &&
        live.goalkeeping === undefined &&
        !live.wall &&
        !live.watch &&
        !live.lead
      const approachFinish = freekickApproach
        ? finishPose(t, impactX, -feet[1].level * scale)
        : undefined
      animateLive(liveRig, liveState, t, live, approachFinish)
      emote(t, live, 0, liveState.exertion)
      return
    }
    const v = velocity(p, t),
      speed = v.length(),
      loc = position(p, t),
      target = ball(t).p.sub(loc)
    const keeper = p.id === -1 ? keeperPose(p, t) : undefined
    const stop = p.id < -1 ? smooth((t - reaction(p.id)) / 0.62) : 0
    const facing = stop ? velocity(p, Math.min(t, reaction(p.id) + 0.25)) : v
    const finish =
      p.id === 10 && t > -0.65 && t < 0.53
        ? finishPose(t, impactX, -feet[1].level * scale)
        : undefined
    const w = finish?.weight ?? 0
    const kick = contacts.find((h) => Math.abs(h.t - t) < 0.34),
      dt = kick ? t - kick.t : 1
    const weight = 1 - smooth((Math.abs(dt) - 0.04) / (kick?.pass ? 0.26 : 0.14))
    let heading = finish
      ? T.MathUtils.lerp(Math.atan2(v.x, v.z), Math.PI / 2, w)
      : keeper
        ? -Math.PI / 2 +
          Math.atan2(target.z, Math.max(5, -target.x)) * 0.65 * (1 - smooth((t + 0.38) / 0.55))
        : Math.atan2(facing.x, facing.z)
    if (kick?.pass) heading = T.MathUtils.lerp(heading, kick.yaw, weight * 0.65)
    const dir = new V(Math.sin(heading), 0, Math.cos(heading)),
      left = new V(dir.z, 0, -dir.x)
    root.rotation.set(0, heading, 0, 'YXZ')
    root.position.copy(loc)
    if (kick?.pass) {
      const hip = kick.p
        .clone()
        .setY(0)
        .addScaledVector(kick.forward, -0.42)
        .addScaledVector(kick.axis, kick.side * 0.116)
      root.position.addScaledVector(hip.sub(position(p, kick.t)), weight * 0.78)
    }
    if (keeper) root.position.copy(keeper.center)
    if (finish) root.position.lerp(finish.root, w)
    shade.position.copy(root.position).y = 0.005
    bones.forEach((b, i) => b.quaternion.copy(rest[i]))
    const phase = phaseAt(t),
      loop = (x: number) => x - Math.floor(x)
    clip('run_slow_01', loop(phase + 0.9))
    const run = smooth((speed - 2.5) / 2.2),
      sprint = smooth((speed - 4.6) / 2.25)
    if (run) clip('run_neutral_01', loop(phase + 0.94), run)
    if (sprint)
      clip(p.id % 2 ? 'run_fast_01' : 'run_fast_02', loop(phase + (p.id % 2 ? 0.92 : 0.47)), sprint)
    if (speed < 2.3)
      clip('run_start', 0.06 + 0.042 * Math.sin(t * 3 + p.id), 1 - smooth((speed - 0.6) / 1.7))
    if (speed < 1.2)
      clip('idle_breathe_01', 0.35 + 0.28 * Math.sin(t * 0.49 + p.id), 1 - smooth(speed / 1.2))
    const dv = velocity(p, t + 0.08)
      .sub(velocity(p, t - 0.08))
      .multiplyScalar(6.25)
    const change = T.MathUtils.clamp(dv.dot(dir) / 5, -1, 1)
    if (speed < 3.4 && Math.abs(change) > 0.1) {
      const w = (1 - smooth((speed - 1.4) / 2)) * Math.abs(change) * 0.44
      clip(change > 0 ? 'walk_to_run' : 'run_to_walk', change > 0 ? 0.52 : 0.48, w)
      if (change < 0) clip('run_stop', 0.76, w)
    }
    const hero = p.id === 10
    const cheer = p.id > 1 ? smooth((t - reaction(p.id) - 0.12) / 0.36) : 0
    if (cheer && !hero) clip('cheer_02', 0.115 + 0.063 * (t - reaction(p.id)), cheer * 0.16)
    const actionTime = t
    const pump =
      smooth((actionTime - 0.76) / 0.46) * (1 - smooth((actionTime - 1.26) / 0.32)) +
      0.55 * smooth((actionTime - 1.57) / 0.25)
    const pelvis = bones[0]
    pelvis.position.y = T.MathUtils.lerp(
      pelvis.position.y + 0.014,
      0.827 + 0.032 * smooth(dt / 0.18),
      weight,
    )
    pelvis.position.y += 0.005 * Math.sin(t * 5 + p.id)
    if (kick?.pass) bones.forEach((b, i) => b.quaternion.slerp(rest[i], weight * 0.86))
    if (finish) {
      bones.forEach((b, i) => b.quaternion.slerp(rest[i], w))
      pelvis.position.y = T.MathUtils.lerp(pelvis.position.y, finish.h / scale, w)
    }
    if (keeper) {
      bones.forEach((b, i) => b.quaternion.copy(rest[i]))
      pelvis.position.y = keeper.height / scale
    }
    root.updateMatrixWorld(true)
    turn(pelvis, up, weight * (kick?.side || 0) * (-0.35 + 0.73 * smooth((dt + 0.121) / 0.186)))
    if (!keeper)
      turn(
        lookup._Spine1,
        dir,
        -(kick?.side ?? 0) * 0.16 * weight -
          T.MathUtils.clamp(dv.dot(left) * 0.028, -0.18, 0.18) * (1 - weight),
      )
    if (!keeper)
      turn(
        lookup._Spine1,
        left,
        0.39 * weight +
          (0.135 * change + 0.07 * sprint) * (1 - weight) * (1 - w) +
          0.012 * Math.cos(t * 3),
      )
    if (keeper) {
      turn(pelvis, dir, keeper.roll)
      turn(lookup._Spine, left, keeper.lean)
      turn(lookup._Head, left, -keeper.lean * 0.92)
      turn(lookup._Neck, dir, -keeper.roll * 0.21)
    }
    const bodyAngle = Math.atan2(target.dot(left), target.dot(dir))
    turn(
      lookup._Head,
      up,
      T.MathUtils.clamp(bodyAngle, -0.86, 0.86) *
        (keeper ? 0.32 : 0.8) *
        (1 - weight) *
        (1 - w) *
        (1 - cheer) *
        (1 - stop) +
        (hero ? 0.13 * Math.sin(actionTime * 6) : 0.49 * Math.sin(p.id * 2)) * cheer,
    )
    turn(lookup._Head, left, 0.18 * weight + 0.065 + 0.61 * stop - (hero ? 0.21 : 0.08) * cheer)
    turn(lookup._Spine, left, 0.18 * stop)
    if (finish) {
      turn(pelvis, up, w * finish.hips)
      turn(lookup._Spine, up, w * (finish.chest - finish.hips) * 0.58)
      turn(lookup._Spine1, up, w * (finish.chest - finish.hips) * 0.42)
      turn(lookup._Spine, dir, w * finish.bank)
      turn(lookup._Spine, left, w * finish.bend * 0.56)
      turn(lookup._Spine1, left, w * finish.bend * 0.44)
      turn(lookup._Head, up, w * (-finish.chest + 0.27 * (1 - finish.release)))
      turn(lookup._Head, left, w * (0.24 + 0.21 * finish.spread - 0.52 * finish.release))
    }
    emote(t, undefined, cheer)
    for (const side of ['L', 'R']) {
      lookup['_' + side + 'Eye'].rotateY(0.06 * Math.sin(4 * t + p.id))
    }
    for (const [j, { s, foot, thigh, calf, toe, q, level, occlusion }] of feet.entries()) {
      const side = j ? -1 : 1,
        cycle = phase + 0.5 * j,
        age = cycle - Math.round(cycle)
      const rate = (phaseAt(t + 0.005) - phaseAt(t - 0.005)) * 100
      const planted = Math.max(
        stop,
        1 -
          smooth(
            (Math.abs(age) - Math.min(0.24, (0.28 * scale * rate) / Math.max(speed, 1))) / 0.13,
          ),
      )
      const current = world(foot),
        normal = rot(foot)
      const stand = position(p, t - age / rate).addScaledVector(left, side * (keeper ? 0.23 : 0.11))
      stand.y = -scale * level
      const dest = current.clone().lerp(stand, planted)
      const flat = new Q().setFromAxisAngle(up, heading).multiply(q)
      const footQ = normal.slerp(flat, planted)
      if (kick) {
        const { forward, axis, yaw, offset, pass } = kick
        const goal = kick.p.clone()
        let angle = yaw,
          pitch = 0
        if (kick.side === -side) {
          const load = smooth((-dt - 0.016) / 0.12),
            release = smooth((dt - 0.012) / 0.128)
          const swing = pass ? 1 : 0.53
          const travel = (pass ? 0.77 : 0.49) * Math.tanh(dt / (pass ? 0.064 : 0.055))
          goal
            .addScaledVector(forward, offset + travel)
            .addScaledVector(axis, side * (-0.04 + 0.13 * load - 0.16 * release) * swing)
          goal.y = 0.149 + (0.37 * load + 0.24 * release) * swing
          if (!pass) goal.addScaledVector(axis, -0.04 * side * (1 - swing))
          // Recover into the incoming stride, especially on the square cut-back.
          const heel = root.position
            .clone()
            .addScaledVector(dir, -0.52)
            .addScaledVector(left, 0.16 * side)
            .setY(goal.y)
          goal.lerp(heel, load)
          angle += side * (0.38 - 0.32 * release)
          pitch = -0.09 + 1.19 * load - 0.14 * release
        } else {
          goal.addScaledVector(forward, -0.261).addScaledVector(axis, (pass ? 0.25 : 0.19) * side)
          goal.y = -level * scale
          angle = heading + 0.07 * side
        }
        const drive = new Q().setFromEuler(new T.Euler(pitch, angle, 0, 'YXZ')).multiply(q)
        footQ.slerp(drive, weight)
        dest.lerp(goal, weight)
      }
      if (keeper) {
        const { goal, angle } = keeper.ankle(side, -scale * level)
        dest.copy(goal)
        footQ.copy(flat).premultiply(new Q().setFromAxisAngle(dir, angle))
      }
      if (finish) {
        const f = finish.feet[j]
        dest.lerp(f.goal, w)
        footQ.slerp(
          new Q().setFromEuler(new T.Euler(f.pitch, heading + f.yaw, 0, 'YXZ')).multiply(q),
          w,
        )
      }
      dest.y = Math.max(dest.y, 0.091 * scale)
      solve(thigh, calf, foot, dest, dir.clone().addScaledVector(left, 0.1 * side))
      setWorld(foot, footQ)
      toe.quaternion.slerp(rest[bones.indexOf(toe)], keeper ? 1 : Math.max(weight, planted, w))
      const anchor = world(foot)
      occlusion.position.copy(anchor).addScaledVector(dir, 0.065).y = 0.008
      occlusion.rotation.z = heading
      occlusion.material.opacity = 1 - smooth((anchor.y - 0.115) / 0.26)
      occlusion.visible = occlusion.material.opacity > 0.01
      const upper = lookup[s + 'UpperArm'],
        fore = lookup[s + 'Forearm'],
        hand = lookup[s + 'Hand']
      const fist = hero && side === -1 ? cheer : 0
      if (kick?.pass) {
        const push = side * kick.side * (0.76 - 1.31 * smooth((dt + 0.027) / 0.19))
        aim(
          upper,
          fore,
          left
            .clone()
            .multiplyScalar(side * 0.75)
            .addScaledVector(up, -0.59)
            .addScaledVector(dir, push - 0.16),
          weight,
        )
        aim(
          fore,
          hand,
          left
            .clone()
            .multiplyScalar(side * 0.44)
            .addScaledVector(up, -0.32 + push * 0.35)
            .addScaledVector(dir, 0.77 + push),
          weight,
        )
      }
      if (fist) {
        aim(
          upper,
          fore,
          left
            .clone()
            .multiplyScalar(-0.48)
            .addScaledVector(up, -0.97 + 1.44 * pump)
            .addScaledVector(dir, 0.22 + 0.41 * pump),
          fist,
        )
        aim(
          fore,
          hand,
          left
            .clone()
            .multiplyScalar(0.22)
            .addScaledVector(up, 0.81)
            .addScaledVector(dir, 0.61 - 0.86 * pump),
          fist,
        )
        aim(hand, lookup[s + 'Finger2'], world(hand).sub(world(fore)), fist)
      } else if (cheer && !hero && side === (p.id % 2 ? -1 : 1)) {
        const lift = 0.21 + 0.37 * Math.sin(actionTime * 6.4 + p.id)
        aim(
          upper,
          fore,
          left
            .clone()
            .multiplyScalar(0.66 * side)
            .addScaledVector(up, lift)
            .addScaledVector(dir, 0.43),
          cheer,
        )
        aim(
          fore,
          hand,
          up
            .clone()
            .addScaledVector(left, -side * 0.11)
            .addScaledVector(dir, 0.22),
          cheer,
        )
      }
      if (stop) {
        const hip = world(thigh)
          .addScaledVector(left, side * 0.093)
          .addScaledVector(up, 0.094)
          .addScaledVector(dir, 0.067)
        const old = [upper.quaternion.clone(), fore.quaternion.clone()]
        solve(upper, fore, hand, hip, left.clone().multiplyScalar(side).addScaledVector(dir, -0.66))
        upper.quaternion.slerp(old[0], 1 - stop)
        fore.quaternion.slerp(old[1], 1 - stop)
        aim(hand, lookup[s + 'Finger2'], up.clone().negate().addScaledVector(dir, 0.34), stop)
      }
      if (finish) {
        const { drive, lift, curl } = finish,
          swing = -side * drive
        aim(
          upper,
          fore,
          left
            .clone()
            .multiplyScalar(side * (0.22 + lift * 0.97))
            .addScaledVector(up, -1 + lift + 0.19 * side * lift)
            .addScaledVector(dir, swing - 0.21),
          w,
        )
        aim(
          fore,
          hand,
          left
            .clone()
            .multiplyScalar(side * (0.04 + lift * 0.88))
            .addScaledVector(up, curl * 0.82 + 0.29 * swing - 0.24 - lift * 0.57)
            .addScaledVector(dir, 0.87 + swing * 0.94),
          w,
        )
      }
      if (keeper) {
        const { shoulder, elbow } = keeper.arms(side)
        aim(upper, fore, shoulder)
        aim(fore, hand, elbow)
        aim(hand, lookup[s + 'Finger2'], elbow)
      }
      for (let k = 1; k <= 4; k++) {
        const finger = s + 'Finger' + k
        lookup[finger].rotateZ(0.04 + 0.78 * fist)
        lookup[finger + '1'].rotateZ(0.1 + 0.93 * fist)
        lookup[finger + '2'].rotateZ(0.08 + 0.54 * fist)
      }
      lookup[s + 'Finger0'].rotateZ(0.46 * fist)
    }
  }
  return Object.assign(animate, { group, setClub, setName })
}
