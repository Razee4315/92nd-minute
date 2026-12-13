import * as T from 'three'
import { Vector3 as V, Quaternion as Q } from 'three'
import { canvas, scene, shadow } from './stage'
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

const url = '/players/'
type Rig = [string, number, ...number[]]
type Clip = { frames: number[][]; ids: number[] }
const { rig, clips }: { rig: Rig[]; clips: Record<string, Clip> } = await fetch(
  url + 'motion.json',
).then((r) => r.json())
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
        tex.anisotropy = 4
        return tex
      }),
    )
  return texCache.get(name)!
}
const [bodyGeo, cloth, normal, faceNormal] = await Promise.all([
  geometry('m301_body'),
  texture('fabric'),
  texture('body_normal'),
  texture('head_normal'),
])
function kit(p: Player, tint: T.Color) {
  const { tex, ctx } = canvas(512, 512)
  ctx.fillStyle = 'black'
  ctx.fillRect(0, 0, 512, 512)
  ctx.fillStyle = 'white'
  ctx.font = 'bold 420px Arial'
  ctx.textAlign = 'center'
  ctx.fillText(String(Math.abs(p.id)), 256, 404, 485)
  const m = new T.MeshStandardMaterial({
    map: cloth,
    normalMap: normal,
    normalScale: new T.Vector2(0.82, -0.82),
    roughness: 0.84,
  })
  m.onBeforeCompile = (s) => {
    const keeper = Math.abs(p.id) === 1
    const team = keeper ? 0 : Math.sign(p.id)
    const base = keeper ? (p.id === -1 ? 0xffa31e : 0x24cbb6) : p.id > 0 ? 0x102e71 : 0xf8faff
    s.uniforms.digits = { value: tex }
    s.uniforms.jersey = { value: new T.Color(base) }
    s.uniforms.ink = { value: new T.Color(team === 1 ? 0xffdd52 : 0x202040) }
    s.uniforms.tint = { value: tint }
    s.uniforms.team = { value: team }
    s.uniforms.boot = {
      value: new T.Color([0xe5f252, 0xee401b, 0x1a1d29, 0xf8f5e3, 0xe05123][Math.abs(p.id) % 5]),
    }
    s.vertexShader =
      'varying vec3 rest;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n rest=position;')
    s.fragmentShader =
      'varying vec3 rest;uniform sampler2D digits;uniform vec3 ink,jersey,tint,boot;uniform float team;\n' +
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
   if(h>.963&&abs(rest.x)<.209){
     if(team>.5&&h<1.428&&abs(rest.x)<.159){
       float band=cos(rest.x*68.);
       float edge=max(fwidth(band)*.64,.015);
       kit=mix(kit,vec3(.37,.005,.026),smoothstep(-edge,edge,band));
     }
     if(rest.z<-.02){
       vec2 q=vec2(.5-rest.x/.30,(h-1.005)/.407);
       if(q.y>0.&&q.y<1.&&abs(q.x-.5)<.5)printMask=texture2D(digits,q).r;
     }
   }
   if(h>.6&&h<.84&&rest.z>.004){
     vec2 q=vec2(.5+(rest.x+.102)/.102,(h-.633)/.136);
     if(q.y>0.&&q.y<1.&&abs(q.x-.5)<.5)printMask=texture2D(digits,q).r;
   }
   if(team>.5&&h>.32&&h<.338)kit=vec3(.57,.007,.033);
   float shade=clamp(diffuseColor.g*1.78,.36,1.52);
   if(team==0.&&abs(rest.x)>.566){
     diffuseColor.rgb=vec3(.85,.85,.76)*(.73+.26*shade);
     if(abs(rest.x)<.601)diffuseColor.rgb=vec3(.018,.027,.04);
   }
   else if(skin)diffuseColor.rgb*=tint;
   else if(shoe){
     float grain=.016*sin(2400.*rest.x)*cos(2100.*h);
     // Moulded sole plate, stitched heel counter and fine woven upper.
     float seam=h-.023-.009*cos(29.*rest.z);
     float heel=rest.z-.025+h*.44;
     float thread=smoothstep(-.14,.18,sin(rest.z*1280.));
     float leather=.37+.35*smoothstep(.02,.096,h)+grain;
     leather*=.94+.06*sin(700.*rest.z+470.*h)*sin(730.*h-420.*rest.z);
     leather*=.76+.24*smoothstep(-.001,.001,heel);
     leather*=1.-.26*exp(-abs(heel)*680.);
     leather*=.45+.55*smoothstep(-.001,.001,seam);
     leather+=.25*thread*exp(-abs(seam-.003)*1200.);
     leather*=1.-.17*pow(.5+.5*cos(285.*rest.z+102.*h),8.)*smoothstep(.04,.16,rest.z);
     if(h<.018)leather=.135;
     diffuseColor.rgb=boot*(plain?leather:.1+diffuseColor.g*1.1);
   }
   else diffuseColor.rgb=mix(kit,ink,printMask)*shade;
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
  return m
}
const up = new V(0, 1, 0)
function actorBones() {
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
export type LivePose = {
  at: V
  heading: number
  clock: number
  wall?: boolean
  idle: number
  pace?: number
  cycle?: number
  kicking?: number
  celebrate?: number
  lead?: boolean
  bank?: number
  watch?: V
  defeat?: number
  load?: number
}
export async function athlete(p: Player, head = 'm301', tone = 0xffffff) {
  const root = new T.Group(),
    bones = actorBones(),
    lookup = Object.fromEntries(bones.map((b) => [b.name, b]))
  root.add(bones[0])
  root.updateMatrixWorld(true)
  root.name = 'player-' + p.id
  const rest = bones.map((b) => b.quaternion.clone())
  const feet = ['_L_', '_R_'].map((s, i) => {
    const foot = lookup[s + 'Foot']
    const base = world(foot),
      q = rot(foot)
    const points: V[] = []
    const a = bodyGeo.getAttribute('position')
    for (let j = 0; j < a.count; j++) {
      const v = new V().fromBufferAttribute(a, j)
      if (v.y < 0.157 && Math.sign(v.x) === (i === 0 ? 1 : -1)) points.push(v.sub(base))
    }
    const level = Math.min(...points.map((v) => v.y))
    return {
      s,
      foot,
      q,
      points,
      level,
      occlusion: shadow(0.54),
      thigh: lookup[s + 'Thigh'],
      calf: lookup[s + 'Calf'],
      toe: lookup[s + 'Toe0'],
    }
  })
  const sk = new T.Skeleton(bones)
  const skinTint = new T.Color(tone)
  function part(geo: T.BufferGeometry, mat: T.Material) {
    const m = new T.SkinnedMesh(geo, mat)
    root.add(m)
    m.bind(sk, new T.Matrix4())
    m.castShadow = true
    m.receiveShadow = true
    m.boundingSphere = new T.Sphere(new V(0, 0.91, 0), 1.42)
    return m
  }
  const body = part(bodyGeo, kit(p, skinTint))
  body.name = 'kit-' + p.id
  const [face, faceMap] = await Promise.all([geometry(head + '_head'), texture(head + '_head')])
  const skin = new T.MeshStandardMaterial({
    map: faceMap,
    normalMap: head === 'm301' ? faceNormal : null,
    normalScale: new T.Vector2(0.52, -0.52),
    roughness: 0.49,
  })
  skin.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <roughnessmap_fragment>',
        `
 #include <roughnessmap_fragment>
 roughnessFactor=mix(.94,.54,smoothstep(.042,.18,diffuseColor.r));`,
      )
      .replace(
        '#include <opaque_fragment>',
        `
 outgoingLight+=diffuseColor.rgb*vec3(.09,.045,.025)*(1.-max(0.,dot(normal,normalize(vViewPosition))));
 #include <opaque_fragment>`,
      )
  }
  part(face, skin)
  if (Math.abs(p.id) === 1) {
    for (const s of ['_L_', '_R_']) lookup[s + 'Hand'].scale.set(1.14, 1.45, 1.28)
  }
  if (head === 'm300')
    part(
      await geometry('m300_opacity'),
      new T.MeshStandardMaterial({
        map: await texture('m300_opacity'),
        alphaTest: 0.39,
        side: T.DoubleSide,
        roughness: 0.85,
      }),
    )
  scene.add(root)
  const scale = p.height / 1.821,
    shade = shadow(1.45),
    phaseAt = cadence(p),
    contacts = hits
      .filter((h) => h.id === p.id && h.t !== 0)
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
    const { frames, ids } = clips[name],
      u = clamp(f) * (frames.length - 1),
      j = Math.floor(u)
    const a = frames[j],
      b = frames[Math.min(j + 1, frames.length - 1)]
    for (let n = 0; n < ids.length; n++) {
      const q = temp
        .fromArray(a, 1 + n * 4)
        .slerp(dest.fromArray(b, 1 + n * 4), u - j)
        .normalize()
      bones[ids[n]].quaternion.slerp(q, w)
    }
    bones[0].position.y = T.MathUtils.lerp(bones[0].position.y, T.MathUtils.lerp(a[0], b[0], u - j), w)
  }
  const group = new T.Group()
  group.add(root, shade, ...feet.map((f) => f.occlusion))
  scene.add(group)
  const animate = (t: number, live?: LivePose) => {
    const v = velocity(p, t),
      speed = live?.pace ?? v.length(),
      loc = position(p, t),
      target = ball(t).p.sub(loc)
    const keeper = p.id === -1 ? keeperPose(p, t) : undefined
    const stop = live?.defeat ?? (p.id < -1 ? smooth((t - reaction(p.id)) / 0.62) : 0)
    const facing = stop ? velocity(p, Math.min(t, reaction(p.id) + 0.25)) : v
    const finish =
      p.id === 10 && t > -0.65 && t < 0.53 ? finishPose(t, impactX, -feet[1].level * scale) : undefined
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
    if (live) {
      heading = live.heading
      loc.copy(live.at)
      if (live.watch && !live.lead) target.copy(live.watch).sub(loc)
      else target.set(Math.sin(heading), 0, Math.cos(heading))
    }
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
    if (live) root.position.copy(live.at)
    shade.position.copy(root.position).y = 0.005
    if (live?.wall) shade.material.opacity = 1 - live.at.y * 1.75
    bones.forEach((b, i) => b.quaternion.copy(rest[i]))
    const phase = live?.cycle ?? phaseAt(t),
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
    const dv =
      live?.pace !== undefined
        ? new V()
        : velocity(p, t + 0.08)
            .sub(velocity(p, t - 0.08))
            .multiplyScalar(6.25)
    const change = T.MathUtils.clamp(dv.dot(dir) / 5, -1, 1)
    if (speed < 3.4 && Math.abs(change) > 0.1) {
      const w = (1 - smooth((speed - 1.4) / 2)) * Math.abs(change) * 0.44
      clip(change > 0 ? 'walk_to_run' : 'run_to_walk', change > 0 ? 0.52 : 0.48, w)
      if (change < 0) clip('run_stop', 0.76, w)
    }
    if (live?.idle) clip('idle_breathe_01', 0.5 + 0.42 * Math.sin(live.clock * 1.35 + p.id), live.idle)
    const hero = live?.lead ?? p.id === 10
    const cheer =
      live?.celebrate !== undefined
        ? smooth(live.celebrate / 0.34)
        : !live && p.id > 1
          ? smooth((t - reaction(p.id) - 0.12) / 0.36)
          : 0
    if (cheer && !hero)
      clip('cheer_02', 0.115 + 0.063 * (live?.celebrate ?? t - reaction(p.id)), cheer * 0.16)
    const k = live?.kicking ?? 1
    const drive = smooth((k + 0.17) / 0.068) * (1 - smooth((k - 0.114) / 0.179))
    const follow = smooth((k + 0.075) / 0.165)
    const actionTime = live?.celebrate !== undefined ? 0.76 + live.celebrate : t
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
    if (live?.idle)
      pelvis.position.y = T.MathUtils.lerp(
        pelvis.position.y,
        0.887 + 0.006 * Math.sin(live.clock * 2 + p.id),
        live.idle,
      )
    if (keeper) {
      bones.forEach((b, i) => b.quaternion.copy(rest[i]))
      pelvis.position.y = keeper.height / scale
    }
    if (live?.load) pelvis.position.y -= live.load * 0.093
    if (drive) pelvis.position.y = T.MathUtils.lerp(pelvis.position.y, 0.801 + 0.039 * follow, drive)
    root.updateMatrixWorld(true)
    if (drive) {
      turn(pelvis, up, drive * (-0.34 + 0.69 * follow))
      turn(lookup._Spine1, up, drive * (0.59 - 0.82 * follow))
      turn(lookup._Spine1, left, 0.32 * drive)
      turn(lookup._Spine, dir, -0.14 * drive)
      turn(lookup._Head, left, 0.14 * drive)
    }
    if (live?.bank) turn(lookup._Spine, dir, -live.bank * smooth(speed / 3))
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
    if (live?.idle) {
      turn(lookup._Head, up, 0.102 * Math.sin(live.clock * 0.93 + p.id))
      turn(lookup._Spine, left, 0.046 + (live.load ?? 0) * 0.21)
    }
    const blink = Math.pow(Math.max(0, Math.cos((live?.clock ?? t) * 1.92 + p.id)), 85)
    for (const side of ['L', 'R']) {
      lookup['_' + side + 'EyeBlinkTop'].rotateZ(0.31 * blink)
      lookup['_' + side + 'Eye'].rotateY(0.06 * Math.sin(4 * t + p.id))
    }
    lookup._MJaw.rotateZ(0.05 + 0.022 * Math.sin(t * 5) + (hero ? 0.29 : 0.16) * cheer)
    for (const [j, { s, foot, thigh, calf, toe, q, level, occlusion }] of feet.entries()) {
      const side = j ? -1 : 1,
        cycle = phase + 0.5 * j,
        age = cycle - Math.round(cycle)
      const rate = live?.pace
        ? 0.62 + 0.536 * Math.sqrt(speed)
        : (phaseAt(t + 0.005) - phaseAt(t - 0.005)) * 100
      const planted = Math.max(
        stop,
        1 - smooth((Math.abs(age) - Math.min(0.24, (0.28 * scale * rate) / Math.max(speed, 1))) / 0.13),
      )
      const current = world(foot),
        normal = rot(foot)
      const stand = live
        ? live.at
            .clone()
            .addScaledVector(left, side * (live.pace ? 0.099 : 0.143))
            .addScaledVector(
              dir,
              live.pace ? (-age * live.pace) / Math.max(rate, 1.6) : side * (live.wall ? 0.025 : 0.096),
            )
        : position(p, t - age / rate).addScaledVector(left, side * (keeper ? 0.23 : 0.11))
      stand.y = -scale * level + (live?.wall ? live.at.y : 0)
      const dest = current.clone().lerp(stand, planted)
      const flat = new Q().setFromAxisAngle(up, heading).multiply(q)
      const footQ = normal.slerp(flat, planted)
      if (live?.idle) {
        dest.lerp(stand, live.idle)
        footQ.slerp(flat, live.idle)
      }
      if (drive && live) {
        const load = smooth(-k / 0.126),
          release = smooth(k / 0.138)
        const swing = j === 0
        const contact = live.at
          .clone()
          .addScaledVector(dir, swing ? 0.56 + impactX - 0.78 * load + 0.36 * release : 0.261)
          .addScaledVector(left, swing ? -0.045 + 0.16 * load - 0.15 * release : -0.207)
        contact.y = swing ? 0.143 + 0.412 * load + 0.398 * release : -level * scale
        dest.lerp(contact, drive)
        footQ.slerp(
          new Q()
            .setFromEuler(
              new T.Euler(
                swing ? -0.09 + load * 1.12 - 0.26 * release : 0,
                heading + (swing ? 0.4 - 0.3 * release : 0),
                0,
                'YXZ',
              ),
            )
            .multiply(q),
          drive,
        )
      }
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
      const upper = lookup[s + 'UpperArm'],
        fore = lookup[s + 'Forearm'],
        hand = lookup[s + 'Hand']
      if (live?.idle) {
        const guard = live.wall
        aim(
          upper,
          fore,
          left
            .clone()
            .multiplyScalar(side * (guard ? 0.26 : 0.19))
            .addScaledVector(up, -1)
            .addScaledVector(dir, guard ? 0.22 : -0.18),
          live.idle,
        )
        aim(
          fore,
          hand,
          left
            .clone()
            .multiplyScalar(-side * (guard ? 0.8 : 0.16))
            .addScaledVector(up, guard ? -0.45 : -0.95)
            .addScaledVector(dir, guard ? 0.28 : 0.36),
          live.idle,
        )
      }
      if (drive) {
        const reach = side * (1.48 * follow - 0.98)
        aim(
          upper,
          fore,
          left
            .clone()
            .multiplyScalar(side * 0.79)
            .addScaledVector(up, -0.49)
            .addScaledVector(dir, reach),
          drive,
        )
        aim(
          fore,
          hand,
          left
            .clone()
            .multiplyScalar(side * 0.39)
            .addScaledVector(up, -0.19)
            .addScaledVector(dir, reach + 0.35),
          drive,
        )
      }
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
  return Object.assign(animate, { group })
}
