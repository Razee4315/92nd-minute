import * as T from 'three'
import { camera, scene, renderer, lights, detail } from './stage'
import { lawn, stadium, type NetHit } from './stadium'
const output = new T.WebGLRenderTarget(1, 1, { depthTexture: new T.DepthTexture(1, 1), samples: 2 })
const screen = new T.Scene(),
  ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
const uniforms = {
  detail,
  colorMap: { value: output.texture },
  depthMap: { value: output.depthTexture },
  focus: { value: 10 },
  pixel: { value: new T.Vector2() },
  motion: { value: new T.Vector2() },
  film: { value: new T.Vector4(0, 1, 0, 0) },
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
 uniform float detail, focus; uniform vec4 film;
 float depth(vec2 p){
   float z=textureLod(depthMap,p,0.).x;
   return 15./(300.-z*299.95);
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
   int taps=fast?0:detail<.5?4:(film.z>5.&&blur>.7?(detail>1.5?24:12):8);
   bool stationary=blur<.05 && dot(motion,motion)<.0025;
   for(int i=0;i<taps;i++){
     float f=float(i);
     vec2 dir=vec2(cos(f*2.4),sin(f*2.4));
     vec2 offset=pixel*dir*(2.+f);
     float diff=i<8?d-depth(coord+offset):0.;
     occ+=smoothstep(.018,.14,diff)*(1.-smoothstep(.18,.76,diff));
     if(!stationary) rgb+=textureLod(colorMap,coord+pixel*(dir*blur*sqrt((f+.5)/float(taps))+motion*(f/float(taps-1)-.5)),0.).rgb;
   }
   rgb*=(1.-occ*(detail<.5?.11:.055))/(stationary?2.:float(taps)+2.);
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
export function level(q: number) {
  if (q === quality) return
  quality = detail.value = q
  lights[1].castShadow = q > 0
  for (const light of lights.slice(0, 2)) {
    const size = [768, 1024, 1536][q]
    light.shadow.mapSize.set(size, size)
    light.shadow.map?.dispose()
    light.shadow.map = null
  }
  output.samples = q === 2 ? 2 : 0
  output.dispose()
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
  lawn.visible = lawn.visible && quality > 0
  if (quality === 0 && !film) {
    renderer.toneMapping = T.ACESFilmicToneMapping
    renderer.render(scene, camera)
    return
  }
  renderer.toneMapping = T.NoToneMapping
  const { width: w, height: h } = renderer.domElement
  output.setSize(w, h)
  uniforms.film.value.set(film?.bars || 0, film?.fade ?? 1, film?.aperture || 0, 0)
  uniforms.pixel.value.set(1 / w, 1 / h)
  uniforms.focus.value = point.distanceTo(camera.position)
  camera.updateMatrixWorld()
  a.copy(point).project(camera)
  b.copy(point).addScaledVector(velocity, 0.004).project(camera)
  uniforms.motion.value.set(((b.x - a.x) * w) / 2, ((b.y - a.y) * h) / 2).clampLength(0, 1.75)
  renderer.setRenderTarget(output)
  renderer.render(scene, camera)
  renderer.setRenderTarget(null)
  renderer.render(screen, ortho)
}
