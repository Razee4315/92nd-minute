import * as T from 'three'
import { camera, scene, renderer, lights } from './stage'
import { lawn, stadium } from './stadium'
const output = new T.WebGLRenderTarget(1, 1, { depthTexture: new T.DepthTexture(1, 1), samples: 2 })
const screen = new T.Scene(),
  ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
const uniforms = {
  colorMap: { value: output.texture },
  depthMap: { value: output.depthTexture },
  focus: { value: 10 },
  pixel: { value: new T.Vector2() },
  motion: { value: new T.Vector2() },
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
 uniform float focus;
 float depth(vec2 p){
   float z=texture2D(depthMap,p).x;
   return 15./(300.-z*299.95);
 }
 void main(){
   float d=depth(coord);
   float blur=clamp(abs(1.-focus/d)*2.7-.76,0.,3.6);
   vec3 rgb=texture2D(colorMap,coord).rgb*2.;
   float occ=0.;
   for(int i=0;i<8;i++){
     float f=float(i);
     vec2 dir=vec2(cos(f*2.4),sin(f*2.4));
     vec2 offset=pixel*dir*(2.+f);
     float diff=d-depth(coord+offset);
     occ+=smoothstep(.018,.14,diff)*(1.-smoothstep(.18,.76,diff));
     rgb+=texture2D(colorMap,coord+pixel*(dir*blur*sqrt((f+.5)/8.)+motion*(f/7.-.5))).rgb;
   }
   rgb*=.1*(1.-occ*.055);
   rgb*=vec3(1.025,1.019,1.045)*(1.14-.75*dot(coord-.5,coord-.5));
   rgb=rgb*(2.51*rgb+.03)/(rgb*(2.43*rgb+.59)+.14);
   gl_FragColor=vec4(rgb,1.);
   #include <colorspace_fragment>
 }`,
    }),
  ),
)
export let quality = 2
export function level(q: number) {
  quality = q
  lights[1].castShadow = q > 0
  output.samples = q === 2 ? 2 : 0
  output.dispose()
}
export function render(t: number, point: T.Vector3, velocity: T.Vector3) {
  stadium(t)
  lawn.visible = lawn.visible && quality > 0
  if (quality === 0) {
    renderer.toneMapping = T.ACESFilmicToneMapping
    renderer.render(scene, camera)
    return
  }
  renderer.toneMapping = T.NoToneMapping
  const { width: w, height: h } = renderer.domElement
  output.setSize(w, h)
  uniforms.pixel.value.set(1 / w, 1 / h)
  uniforms.focus.value = point.distanceTo(camera.position)
  camera.updateMatrixWorld()
  const a = point.clone().project(camera),
    b = point.clone().addScaledVector(velocity, 0.004).project(camera)
  uniforms.motion.value.set(((b.x - a.x) * w) / 2, ((b.y - a.y) * h) / 2).clampLength(0, 1.75)
  renderer.setRenderTarget(output)
  renderer.render(scene, camera)
  renderer.setRenderTarget(null)
  renderer.render(screen, ortho)
}
