import * as T from 'three'
import {
  camera, scene, renderer, lights, detail, glow, gradeGlsl, mobileGpu, modestGpu, resurface, softEdges, throttleShadows,
} from './stage'
import { lawn, stadium, type NetHit } from './stadium'
import { stepWeather } from './weatherView'

// Light is kept well above white until the grade, so lamps, clouds and white shirts in the sun
// still differ from each other, and night stands do not break into bands. The packed format is
// as small as the plain one and goes to whoever is short of memory speed.
const packedLight = (mobileGpu || modestGpu) && renderer.extensions.has('EXT_color_buffer_float')
const halfLight =
  renderer.extensions.has('EXT_color_buffer_float') || (!mobileGpu && renderer.extensions.has('EXT_color_buffer_half_float'))
const maxSamples = (() => {
  const wanted = Math.min(mobileGpu || modestGpu ? 2 : 4, renderer.capabilities.maxSamples || 0)
  if (!halfLight || !wanted) return wanted
  // Not every driver smooths edges in these formats, so ask for this one.
  const gl = renderer.getContext() as WebGL2RenderingContext
  const known = gl.getInternalformatParameter(gl.RENDERBUFFER, packedLight ? gl.R11F_G11F_B10F : gl.RGBA16F, gl.SAMPLES) as Int32Array | null
  return Math.min(wanted, known?.[0] ?? 0)
})()
const output = new T.WebGLRenderTarget(1, 1, {
  format: packedLight ? T.RGBFormat : T.RGBAFormat,
  type: packedLight ? T.UnsignedInt101111Type : halfLight ? T.HalfFloatType : T.UnsignedByteType,
  depthTexture: new T.DepthTexture(1, 1),
  samples: maxSamples,
})
/** Lamps glow on High. The small copies of the picture that this needs are made by the graphics card. */
const glows = halfLight && !mobileGpu
function shrinkable(on: boolean) {
  output.texture.generateMipmaps = on
  output.texture.minFilter = on ? T.LinearMipmapLinearFilter : T.LinearFilter
}
shrinkable(glows)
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
  smoothEdges: { value: 0 },
  glow: { value: 0 },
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
 uniform float detail, mobile, focus, smoothEdges, glow; uniform vec4 film; uniform vec3 depthParams;
 ${gradeGlsl}
 float raw(vec2 p){return textureLod(depthMap,p,0.).x;}
 // A single glint must not grow into a disc when it is out of focus.
 vec3 seen(vec2 p){return min(textureLod(colorMap,p,0.).rgb,vec3(8.));}
 float lum(vec3 c){float l=dot(c,vec3(.299,.587,.114));return l/(1.+l);}
 // Where the picture has only one sample to a pixel: finds the way an edge runs and
 // blends along it. Open grass and sky leave after five looks.
 vec3 smoothed(vec2 p){
   vec3 here=seen(p);
   float a=lum(seen(p+pixel*vec2(-1.,-1.))),b=lum(seen(p+pixel*vec2(1.,-1.)));
   float c=lum(seen(p+pixel*vec2(-1.,1.))),e=lum(seen(p+pixel*vec2(1.,1.))),o=lum(here);
   float lo=min(o,min(min(a,b),min(c,e))),hi=max(o,max(max(a,b),max(c,e)));
   if(hi-lo<max(.03,hi*.11))return here;
   vec2 along=vec2(-((a+b)-(c+e)),(a+c)-(b+e));
   float scale=1./(min(abs(along.x),abs(along.y))+max((a+b+c+e)*.03125,.0078));
   along=clamp(along*scale,-6.,6.)*pixel;
   vec3 near=.5*(seen(p-along*.16667)+seen(p+along*.16667));
   vec3 wide=near*.5+.25*(seen(p-along*.5)+seen(p+along*.5));
   float w=lum(wide);
   return w<lo||w>hi?near:wide;
 }
 // Four looks between the pixels of a small copy, so its squares never show.
 vec3 small(float level){
   vec2 o=pixel*exp2(level)*.5;
   return .25*(textureLod(colorMap,coord+o,level).rgb+textureLod(colorMap,coord-o,level).rgb
     +textureLod(colorMap,coord+vec2(o.x,-o.y),level).rgb+textureLod(colorMap,coord+vec2(-o.x,o.y),level).rgb);
 }
 void main(){
   if(abs(coord.y-.5)>.5-film.x){gl_FragColor=vec4(0.,0.,0.,1.);return;}
   // Live performance mode keeps the same colour grade without reading depth
   // or neighbouring pixels. Cutscenes still use depth of field.
   bool fast=detail<.5 && film.z<1. && dot(motion,motion)<.0025;
   float z0=fast?1.:raw(coord);
   float d=fast?focus:depthParams.x/(depthParams.y-z0*depthParams.z);
   float blur=clamp(abs(1.-focus/d)*2.7-.76,0.,3.6);
   if(film.z>0.)blur=clamp(abs(1.-focus/d)*film.z-.8,0.,11.);
   blur*=min(1.,1./(900.*max(pixel.x,pixel.y)));
   bool stationary=blur<.05 && dot(motion,motion)<.0025;
   vec3 rgb=stationary&&smoothEdges>.5?smoothed(coord):seen(coord);
   // Incremental 2.4 rad rotation avoids per-tap sin/cos on mobile GPUs.
   const float kCos=-0.7373937155412454;
   const float kSin=0.675463180551151;
   if(!stationary){
     bool heavyDof=film.z>5. && blur>.7;
     int taps=mobile>.5
       ?(detail<.5?4:(detail<1.5?(heavyDof?8:4):(heavyDof?16:6)))
       :(detail<.5?4:(heavyDof?(detail>1.5?24:12):8));
     float invTaps=1./float(taps),invTapsM1=1./float(taps-1);
     vec2 dir=vec2(1.,0.);
     rgb*=2.;
     for(int i=0;i<taps;i++){
       float f=float(i);
       rgb+=seen(coord+pixel*(dir*blur*sqrt((f+.5)*invTaps)+motion*(f*invTapsM1-.5)));
       dir=vec2(dir.x*kCos-dir.y*kSin,dir.x*kSin+dir.y*kCos);
     }
     rgb/=float(taps)+2.;
   }
   // Shade where surfaces meet. Each pair of looks lies on opposite sides, and on anything flat
   // the two cancel out exactly, so the open pitch stays clean however steeply it is seen.
   if(detail>.5 && z0<.9999){
     int pairs=mobile>.5?(detail<1.5?2:3):4;
     float metres=d*d*depthParams.z/depthParams.x;
     float occ=0.;
     vec2 way=vec2(1.,0.);
     for(int i=0;i<pairs;i++){
       vec2 o=pixel*way*(2.+2.2*float(i));
       float bend=(2.*z0-raw(coord+o)-raw(coord-o))*metres;
       occ+=smoothstep(.03,.20,bend)*(1.-smoothstep(.5,1.4,bend));
       way=vec2(way.x*kCos-way.y*kSin,way.x*kSin+way.y*kCos);
     }
     rgb*=1.-occ*(.52/float(pairs))*(1.-smoothstep(55.,100.,d));
   }
   // Only what is brighter than white spills over.
   if(glow>0.){
     vec3 spill=small(3.)*.45+small(4.5)*.33+small(6.)*.22;
     rgb+=glow*clamp(spill-.85,0.,4.)*vec3(1.,.97,.92);
   }
   rgb=matchGrade(rgb*(1.02-.55*dot(coord-.5,coord-.5)));
   gl_FragColor=vec4(rgb*film.y,1.);
   #include <colorspace_fragment>
   // Half a step of noise keeps the evening sky from showing steps.
   gl_FragColor.rgb+=(fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))-.5)/255.;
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
  const nextSamples = q === 2 ? maxSamples : 0, shrinks = q === 2 && glows
  if (output.samples !== nextSamples || output.texture.generateMipmaps !== shrinks) {
    output.samples = nextSamples
    shrinkable(shrinks)
    output.dispose()
  }
}
/** Compile every material, visible or not, for the output paths this quality uses. */
export function warm() {
  const tone = renderer.toneMapping
  if (quality === 0 || (mobileGpu && quality === 1)) {
    renderer.toneMapping = T.CustomToneMapping
    renderer.compile(scene, camera)
  }
  renderer.toneMapping = T.NoToneMapping
  renderer.setRenderTarget(output)
  renderer.compile(scene, camera)
  renderer.setRenderTarget(null)
  renderer.compile(screen, ortho)
  renderer.toneMapping = tone
}
/** Whether the browser really gave the canvas several samples to a pixel. */
const smoothScreen = Boolean(renderer.getContext().getContextAttributes()?.antialias)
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
    // The same colours as the shader above, only without its darker corners.
    renderer.toneMapping = T.CustomToneMapping
    renderer.toneMappingExposure = 1
    softEdges.value = smoothScreen ? 1 : 0
    renderer.render(scene, camera)
    return
  }
  const { width: w, height: h } = renderer.domElement
  if (w <= 0 || h <= 0) return
  syncShadows(point, bars)
  renderer.toneMapping = T.NoToneMapping
  renderer.toneMappingExposure = 1
  if (output.width !== w || output.height !== h) output.setSize(w, h)
  softEdges.value = output.samples > 0 ? 1 : 0
  // Close-ups and scenes show every step along an arm, so they are smoothed on the lowest level too.
  uniforms.smoothEdges.value = output.samples === 0 ? 1 : 0
  uniforms.glow.value = output.texture.generateMipmaps ? glow.value : 0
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
