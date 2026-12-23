import * as T from 'three'
import { camera, scene, renderer, lights, detail, mobileGpu, resurface, throttleShadows } from './stage'
import { lawn, stadium, type NetHit } from './stadium'
import { stepWeather } from './weatherView'

const maxSamples = Math.min(2, renderer.capabilities.maxSamples || 0)
const output = new T.WebGLRenderTarget(1, 1, {
  depthTexture: new T.DepthTexture(1, 1),
  samples: maxSamples,
})
const screen = new T.Scene(),
  ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
const uniforms = {
  detail,
  mobile: { value: mobileGpu ? 1 : 0 },
  colorMap: { value: output.texture },
  depthMap: { value: output.depthTexture },
  focus: { value: 10 },
  pixel: { value: new T.Vector2() },
  motion: { value: new T.Vector2() },
  film: { value: new T.Vector4(0, 1, 0, 0) },
  depthParams: { value: new T.Vector3(15, 300, 299.95) },
}
screen.add(
  new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms,
      vertexShader: `varying vec2 coord;
 void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `
 varying vec2 coord;
 uniform sampler2D colorMap,depthMap;
 uniform vec2 pixel,motion;
 uniform float detail, mobile, focus; uniform vec4 film; uniform vec3 depthParams;
 float depth(vec2 p){
   float z=textureLod(depthMap,p,0.).x;
   return depthParams.x/(depthParams.y-z*depthParams.z);
 }
 void main(){
   if(abs(coord.y-.5)>.5-film.x){gl_FragColor=vec4(0.,0.,0.,1.);return;}
   // Live performance mode keeps the same colour grade without reading depth
   // or neighbouring pixels. Cutscenes still use depth of field.
   bool fast=detail<.5 && film.z<1. && dot(motion,motion)<.0025;
   float d=fast?focus:depth(coord);
   float blur=clamp(abs(1.-focus/d)*2.7-.76,0.,3.6);
   if(film.z>0.)blur=clamp(abs(1.-focus/d)*film.z-.8,0.,11.);
   blur*=min(1.,1./(900.*max(pixel.x,pixel.y)));
   vec3 rgb=texture2D(colorMap,coord).rgb*2.;
   float occ=0.;
   bool heavyDof=film.z>5. && blur>.7;
   int taps=fast?0:mobile>.5
     ?(detail<.5?4:(detail<1.5?(heavyDof?8:4):(heavyDof?16:6)))
     :(detail<.5?4:(heavyDof?(detail>1.5?24:12):8));
   int ssaoTaps=mobile>.5?(detail<1.5?4:6):8;
   float occScale=mobile>.5?(detail<1.5?.11:.0733):(detail<.5?.11:.055);
   bool stationary=blur<.05 && dot(motion,motion)<.0025;
   float invTaps=taps>0?1./float(taps):0.;
   float invTapsM1=taps>1?1./float(taps-1):0.;
   // Incremental 2.4 rad rotation avoids per-tap sin/cos on mobile GPUs.
   const float kCos=-0.7373937155412454;
   const float kSin=0.675463180551151;
   vec2 dir=vec2(1.,0.);
   for(int i=0;i<taps;i++){
     float f=float(i);
     if(i<ssaoTaps){
       vec2 offset=pixel*dir*(2.+f);
       float diff=d-depth(coord+offset);
       occ+=smoothstep(.018,.14,diff)*(1.-smoothstep(.18,.76,diff));
     }
     if(!stationary){
       vec2 tapUv=coord+pixel*(dir*blur*sqrt((f+.5)*invTaps)+motion*(f*invTapsM1-.5));
       rgb+=textureLod(colorMap,tapUv,0.).rgb;
     }
     dir=vec2(dir.x*kCos-dir.y*kSin,dir.x*kSin+dir.y*kCos);
   }
   rgb*=(1.-occ*occScale)/(stationary?2.:float(taps)+2.);
   if(film.z>0.){
     rgb=mix(vec3(dot(rgb,vec3(.22,.69,.09))),rgb,.92)*vec3(1.02,.94,.93);
     rgb+=vec3(.001,.004,.009)*(1.-smoothstep(.0,.08,rgb.g));
     rgb*=.81;
   }
   rgb=mix(vec3(dot(rgb,vec3(.22,.69,.09))),rgb,.93);
   rgb*=vec3(1.025,1.019,1.045)*(1.14-.75*dot(coord-.5,coord-.5));
   rgb=max(vec3(0.),1.035*rgb-.002);
   rgb=rgb*(2.51*rgb+.03)/(rgb*(2.43*rgb+.59)+.14);
   gl_FragColor=vec4(rgb*film.y,1.);
   #include <colorspace_fragment>
 }`,
    }),
  ),
)
export let quality = 2
let shadowFrame = 0
let shadowDirty = true
let lastShadowBars = -1
let lastShadowTime = 0
const lastShadowCam = new T.Vector3()
const lastShadowFocus = new T.Vector3()
function syncShadows(point: T.Vector3, bars: number) {
  if (!throttleShadows) return
  const now = typeof performance !== 'undefined' ? performance.now() : 0
  const stale = lastShadowTime === 0 || now - lastShadowTime > 50
  const jumped =
    shadowFrame === 0 ||
    stale ||
    camera.position.distanceToSquared(lastShadowCam) > 2.25 ||
    point.distanceToSquared(lastShadowFocus) > 2.25 ||
    bars !== lastShadowBars
  if (shadowDirty || jumped || shadowFrame % 2 === 0) {
    renderer.shadowMap.needsUpdate = true
    shadowDirty = false
    lastShadowTime = now
  }
  lastShadowCam.copy(camera.position)
  lastShadowFocus.copy(point)
  lastShadowBars = bars
  shadowFrame++
}
export function level(q: number) {
  if (q === quality) return
  quality = detail.value = q
  resurface()
  const size = mobileGpu ? [768, 1024, 1280][q] : [1024, 1280, 2048][q]
  lights[0].shadow.mapSize.set(size, size)
  // The highest level throws shadows across the whole view, the others only around the play.
  const reach = [27, 30, 36][q]
  Object.assign(lights[0].shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach })
  lights[0].shadow.camera.updateProjectionMatrix()
  lights[0].shadow.map?.dispose()
  lights[0].shadow.map = null
  shadowDirty = true
  const nextSamples = q === 2 ? maxSamples : 0
  if (output.samples !== nextSamples) {
    output.samples = nextSamples
    output.dispose()
  }
}
/** Compile every material, visible or not, for the output paths this quality uses. */
export function warm() {
  const tone = renderer.toneMapping
  if (quality === 0 || (mobileGpu && quality === 1)) {
    renderer.toneMapping = T.ACESFilmicToneMapping
    renderer.compile(scene, camera)
  }
  renderer.toneMapping = T.NoToneMapping
  renderer.setRenderTarget(output)
  renderer.compile(scene, camera)
  renderer.setRenderTarget(null)
  renderer.compile(screen, ortho)
  renderer.toneMapping = tone
}
const a = new T.Vector3(),
  b = new T.Vector3()
export function render(
  t: number,
  point: T.Vector3,
  velocity: T.Vector3,
  film?: { bars: number; fade: number; aperture: number; hit?: NetHit },
) {
  stadium(t, film?.hit)
  stepWeather(film !== undefined && (film.bars > 0 || film.aperture > 3))
  lawn.visible = lawn.visible && (mobileGpu ? quality > 1 : quality > 0)
  const bars = film?.bars || 0
  const fade = film?.fade ?? 1
  const aperture = film?.aperture || 0
  const velSq = velocity.lengthSq()
  // Bypass offscreen FBO + DepthTexture on Performance mode during live play,
  // and on mobile Balanced during standard live gameplay (only engaging FBO for replays/letterbox/heavy DOF).
  const direct =
    bars === 0 &&
    fade > 0.999 &&
    (quality === 0 || (mobileGpu && quality === 1 && aperture < 1.8 && velSq < 1e-4))
  if (direct) {
    syncShadows(point, bars)
    renderer.toneMapping = T.ACESFilmicToneMapping
    renderer.toneMappingExposure = film ? 0.92 : 1
    renderer.render(scene, camera)
    return
  }
  const { width: w, height: h } = renderer.domElement
  if (w <= 0 || h <= 0) return
  syncShadows(point, bars)
  renderer.toneMapping = T.NoToneMapping
  renderer.toneMappingExposure = 1
  if (output.width !== w || output.height !== h) output.setSize(w, h)
  uniforms.film.value.set(bars, fade, aperture, 0)
  uniforms.pixel.value.set(1 / w, 1 / h)
  uniforms.depthParams.value.set(camera.near * camera.far, camera.far, camera.far - camera.near)
  uniforms.focus.value = point.distanceTo(camera.position)
  camera.updateMatrixWorld()
  if (velSq > 1e-8) {
    a.copy(point).project(camera)
    b.copy(point).addScaledVector(velocity, 0.004).project(camera)
    uniforms.motion.value.set(((b.x - a.x) * w) / 2, ((b.y - a.y) * h) / 2).clampLength(0, 1.75)
  } else {
    uniforms.motion.value.set(0, 0)
  }
  renderer.setRenderTarget(output)
  renderer.render(scene, camera)
  renderer.setRenderTarget(null)
  renderer.render(screen, ortho)
}
