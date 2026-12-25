import * as T from 'three'
import { flat, has, planes } from './looks'
import { detail, mobileGpu } from './stage'

/**
 * Every player on the pitch is drawn from one float texture: a row per player holding
 * 81 skin matrices (three texels each) followed by the settings that used to be uniforms.
 * The shared vertex code below reads that row; colours arrive packed into single floats.
 */
export const RIG_WIDTH = 256
export const PARAMS = 243
export const PRINT_COLUMNS = 7
export const PRINT_ROWS = 6

/** Square-root encode so 24 bits cover linear 0..2 without banding in the darks. */
export function pack(r: number, g: number, b: number) {
  const e = (v: number) => Math.round(Math.sqrt(Math.min(2, Math.max(0, v)) / 2) * 255)
  return e(r) * 65536 + e(g) * 256 + e(b)
}

const shared = {
  uRig: { value: null as T.Texture | null },
  digits: { value: null as T.Texture | null },
  uDetail: detail,
  uMobile: { value: mobileGpu ? 1 : 0 },
  uRim: { value: new T.Color(0.55, 0.66, 0.85) },
}
/** The sky along a player's outline, so he stands off the pitch. setGround sets it. */
export const skyRim = shared.uRim
export function setRig(rig: T.Texture, digits: T.Texture) {
  shared.uRig.value = rig
  shared.digits.value = digits
}

const rigVertex = /* glsl */ `
uniform highp sampler2D uRig;
attribute float aRow;
attribute vec4 skinIndex, skinWeight;
vec4 rig0, rig1, rig2;
vec4 param(int i) { return texelFetch(uRig, ivec2(${PARAMS} + i, int(aRow + .5)), 0); }
void loadRig() {
  int row = int(aRow + .5);
  // Weights are bytes. Normalise them here, or the world translation would drift.
  vec4 w = skinWeight / dot(skinWeight, vec4(1.));
  ivec4 b = ivec4(skinIndex + .5) * 3;
  rig0 = texelFetch(uRig, ivec2(b.x, row), 0) * w.x;
  rig1 = texelFetch(uRig, ivec2(b.x + 1, row), 0) * w.x;
  rig2 = texelFetch(uRig, ivec2(b.x + 2, row), 0) * w.x;
  if (w.y > 0.) {
    rig0 += texelFetch(uRig, ivec2(b.y, row), 0) * w.y;
    rig1 += texelFetch(uRig, ivec2(b.y + 1, row), 0) * w.y;
    rig2 += texelFetch(uRig, ivec2(b.y + 2, row), 0) * w.y;
  }
  if (w.z > 0.) {
    rig0 += texelFetch(uRig, ivec2(b.z, row), 0) * w.z;
    rig1 += texelFetch(uRig, ivec2(b.z + 1, row), 0) * w.z;
    rig2 += texelFetch(uRig, ivec2(b.z + 2, row), 0) * w.z;
  }
  if (w.w > 0.) {
    rig0 += texelFetch(uRig, ivec2(b.w, row), 0) * w.w;
    rig1 += texelFetch(uRig, ivec2(b.w + 1, row), 0) * w.w;
    rig2 += texelFetch(uRig, ivec2(b.w + 2, row), 0) * w.w;
  }
}
vec3 rigPoint(vec3 p) { vec4 q = vec4(p, 1.); return vec3(dot(rig0, q), dot(rig1, q), dot(rig2, q)); }
vec3 rigNormal(vec3 n) { return normalize(vec3(dot(rig0.xyz, n), dot(rig1.xyz, n), dot(rig2.xyz, n))); }
`
// Bend the shared bind-pose head into this player's own jaw, width, crown and nose.
const faceVertex = /* glsl */ `
vec3 personal(vec3 p) {
  vec4 k = param(7);
  float nose = param(8).x;
  float face = smoothstep(1.55, 1.61, p.y);
  float chin = face * (1. - smoothstep(1.61, 1.676, p.y));
  float crown = smoothstep(1.725, 1.806, p.y);
  float bridge = smoothstep(.115, .145, p.z) * (1. - smoothstep(0., .025, abs(p.x)));
  return vec3(
    p.x * (1. + k.y * face + k.x * chin) + k.w * crown * .009,
    p.y + k.z * crown * (1. + k.w * p.x * 7.) - k.x * chin * .047,
    p.z * smoothstep(1.35, 1.475, p.y) + nose * bridge + crown * k.z * .32);
}
`
const unpack = /* glsl */ `
vec3 unpackC(highp float f) {
  highp vec3 c = vec3(floor(f / 65536.), mod(floor(f / 256.), 256.), mod(f, 256.)) / 255.;
  return c * c * 2.;
}
`
// What makes the one shared body a different man in every kit, and the kit more than paint.
// Whatever shifts by place moves duplicate corners alike, so no seam or hem can come apart.
const bodyVertex = /* glsl */ `
uniform float uDetail, uMobile;
vec3 dressed(vec3 p) {
  vec4 own = param(8);
  float ax = abs(p.x), side = p.x < 0. ? -1. : 1., y = p.y;
  // Lean to strong: chest and waist, then thighs and calves, then the arms around their own line.
  float torso = smoothstep(.95, 1.1, y) * (1. - smoothstep(1.38, 1.45, y)) * (1. - smoothstep(.19, .25, ax));
  float legs = smoothstep(.2, .32, y) * (1. - smoothstep(.8, .92, y)) * smoothstep(0., .05, ax) * (1. - smoothstep(.25, .3, ax));
  float arms = smoothstep(.2, .27, ax) * (1. - smoothstep(.48, .54, ax)) * step(.95, y);
  vec3 v = vec3(ax - .588, y - 1.046, p.z - .081);
  vec3 across = v - vec3(.743, -.642, .187) * dot(v, vec3(.743, -.642, .187));
  vec3 shift = torso * vec3(ax * .06, 0., (p.z - .02) * .08)
    + legs * vec3(ax - mix(.14, .1, smoothstep(.15, .55, y)), 0., p.z - .02) * .1
    + arms * across * .17;
  vec3 q = p + shift * vec3(side, 1., 1.) * own.y;
  // Loose cloth fills and falls at the hems. It only ever moves outwards, so no skin shows through.
  if (uMobile < .5 || uDetail > .5) {
    float hem = (1. - smoothstep(1.02, 1.2, y)) * smoothstep(.945, .985, y) * (1. - smoothstep(.2, .24, ax));
    float leg = (1. - smoothstep(.64, .74, y)) * smoothstep(.55, .578, y) * (1. - smoothstep(.25, .3, ax));
    float cuff = smoothstep(.235, .275, ax) * (1. - smoothstep(.285, .3, ax)) * step(1.1, y);
    float loose = hem * .013 + leg * .012 + cuff * .007;
    if (loose > 0.) {
      float wave = .5 + .25 * sin(own.w + y * 38. + p.x * 23.) + .25 * sin(2. * own.w + p.z * 31. - y * 19.);
      q += normal * loose * wave * (.15 + .85 * own.z);
    }
  }
  // A goalkeeper wears long sleeves and padded gloves with a cuff that stands off the wrist.
  if (ax > .37 && param(2).w > 7.5) {
    float along = dot(v, vec3(.596, -.733, .329));
    float sleeve = .004 * smoothstep(.37, .41, ax) * (1. - smoothstep(-.07, -.05, along));
    float flare = .008 * smoothstep(-.06, -.045, along) * (1. - smoothstep(0., .02, along));
    q += normal * (sleeve + flare + .002 * smoothstep(0., .02, along)) * step(.8, y);
  }
  return q;
}
`
function rigged(s: T.WebGLProgramParametersWithUniforms, declare: string, begin: string, end = '') {
  Object.assign(s.uniforms, shared)
  s.vertexShader =
    rigVertex +
    declare +
    s.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n loadRig(); objectNormal = rigNormal(objectNormal);')
      .replace('#include <begin_vertex>', begin)
      .replace('#include <skinning_vertex>', 'transformed = rigPoint(transformed);' + end)
}

// Knit, seams and pores for close-ups and replays. Only the HD set carries them.
const weave = has('detail/fabric.webp') ? { value: flat(128, 128, 255) as T.Texture } : null
const pores = has('detail/skin.webp') ? { value: flat(128, 128, 255) as T.Texture } : null
if (weave) void planes('detail/fabric.webp', true).then((art) => { if (art) weave.value = art.texture })
if (pores) void planes('detail/skin.webp', true).then((art) => { if (art) pores.value = art.texture })
/** Adds the fine relief to the normal map. `size` is how often the swatch repeats across the atlas. */
const withRelief = (size: string, on: string, strength: string, scale = 'normalScale') =>
  T.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', `mapN.xy *= ${scale};
    {
      vec2 fineAt = vNormalMapUv * ${size};
      vec2 stepX = dFdx(fineAt), stepY = dFdy(fineAt);
      // Gone long before it could shimmer.
      float near = (${on}) * (1. - smoothstep(.004, .016, max(length(stepX), length(stepY)))) * step(1.5, uDetail);
      if (near > .01) mapN.xy += (textureGrad(fineRelief, fineAt, stepX, stepY).rg * 2. - 1.) * near * ${strength};
    }`)

export function kitMaterial(cloth: T.Texture, normal: T.Texture) {
  const m = new T.MeshStandardMaterial({
    map: cloth,
    normalMap: normal,
    normalScale: new T.Vector2(0.82, -0.82),
    roughness: 0.84,
  })
  m.customProgramCacheKey = () => 'player-kit-batch'
  m.onBeforeCompile = (s) => {
    rigged(
      s,
      bodyVertex + 'varying vec3 rest; flat varying highp vec4 vA, vB, vC, vD;\n',
      `vec3 transformed = dressed(position); rest = position;
      vA = param(0); vB = param(1); vC = param(2); vD = param(3);`,
    )
    if (weave) s.uniforms.fineRelief = weave
    s.fragmentShader =
      (weave ? 'uniform sampler2D fineRelief;\n' : '') +
      kitDeclare +
      s.fragmentShader
        .replace('void main() {', kitUnpack)
        .replace('#include <map_fragment>', kitMap)
        .replace('#include <color_fragment>', kitColor)
        .replace('#include <roughnessmap_fragment>', kitRough)
        .replace('#include <metalnessmap_fragment>', kitMetal)
        .replace('#include <normal_fragment_maps>', kitNormal.replace('#include <normal_fragment_maps>', weave
          ? withRelief('26.', 'skin || shoe || glove ? 0. : 1.', '.55', 'normalScale * bump')
          : T.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * bump;')))
        .replace('#include <aomap_fragment>', kitScatter)
  }
  return m
}

export function faceMaterial(map: T.Texture, normal: T.Texture, normalScale: number, hairGate: number, fitted = false) {
  const m = new T.MeshStandardMaterial({
    map,
    normalMap: normal,
    normalScale: new T.Vector2(normalScale, -normalScale),
    roughness: 0.49,
  })
  m.customProgramCacheKey = () => 'player-face-batch'
  m.onBeforeCompile = (s) => {
    rigged(
      s,
      faceVertex +
        'attribute vec3 aOpen, aSmile, aBrow, aBlink; varying vec3 facePoint; flat varying highp vec4 vA, vB; flat varying highp vec2 vC;\n',
      `vec3 transformed = personal(position); facePoint = transformed;
      vec4 mood = param(6);
      transformed += aOpen * mood.x + aSmile * mood.y + aBrow * mood.z + aBlink * mood.w;
      vA = param(4); vB = param(5); vC = vec2(param(2).x, param(3).x);`,
    )
    s.uniforms.hairGate = { value: hairGate }
    s.uniforms.fitted = { value: fitted }
    if (pores) s.uniforms.fineRelief = pores
    s.fragmentShader =
      (pores ? 'uniform sampler2D fineRelief;\n' : '') +
      'uniform bool fitted;\n' + faceDeclare +
      s.fragmentShader
        .replace('void main() {', faceUnpack)
        .replace('#include <map_fragment>', faceMap)
        .replace('#include <color_fragment>', faceColor)
        .replace('#include <roughnessmap_fragment>', faceRough)
        .replace('#include <metalnessmap_fragment>', faceMetal)
        .replace('#include <aomap_fragment>', faceScatter)
        .replace('#include <opaque_fragment>', faceOut)
        .replace('#include <normal_fragment_maps>', pores ? withRelief('15.', 'lkEye || lkMouthIn ? 0. : lkSkinMask', '.40') : '#include <normal_fragment_maps>')
  }
  return m
}

export function shadowMaterial() {
  const m = new T.MeshDepthMaterial()
  m.customProgramCacheKey = () => 'player-shadow-batch'
  m.onBeforeCompile = (s) => {
    rigged(s, '', 'vec3 transformed = position; loadRig();')
  }
  return m
}

// The sky catches the outline of head, shoulders and shorts, most of all from above, and lifts
// a dark kit off the pitch behind it. It costs far less than one more light.
const outlineLight = /* glsl */ `{
          float edgeOn = 1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
          float skyward = .35 + .65 * clamp(dot(normal, (viewMatrix * vec4(0., 1., 0., 0.)).xyz), 0., 1.);
          reflectedLight.indirectDiffuse += (diffuseColor.rgb * .75 + .04) * uRim * (edgeOn * edgeOn * edgeOn * skyward);
        }
        `
// Printed names and numbers live in one atlas; each player owns a cell.
const kitDeclare = /* glsl */ `
varying vec3 rest;
flat varying highp vec4 vA, vB, vC, vD;
uniform sampler2D digits;
uniform float uDetail, uMobile;
uniform vec3 uRim;
#define vLookBodyPos rest
#define uLookBodyDetail uDetail
#define uLookBodyMobile uMobile
vec3 jersey, trimColor, ink, boot, uLookBodySkinMul, uLookBootAccent, uLookArmbandA, uLookArmbandB, uLookGloveAccent, uLookBodySssTint;
vec4 uLookBodyParams;
float design, dust;
// How fast q changes over the screen comes along, because it is only read for some of the pixels
// and the card cannot work out the right size of the picture there by itself.
vec4 printAt(vec2 q, vec2 stepX, vec2 stepY) {
  const vec2 cells = vec2(${PRINT_COLUMNS}., ${PRINT_ROWS}.);
  float col = mod(vC.z, cells.x), row = floor(vC.z / cells.x);
  vec2 at = vec2((col + clamp(q.x, .01, .99)) / cells.x, 1. - (row + 1. - clamp(q.y, .01, .99)) / cells.y);
  return textureGrad(digits, at, stepX / cells, stepY / cells);
}
// A stripe of cloth around d = 0. Thinner than a pixel it fades instead of breaking up.
float stripe(float d, float w, float aa) {
  return (1. - smoothstep(w - aa * .6, w + aa * .6, abs(d))) * min(1., 2. * w / aa);
}
${unpack}`
const kitUnpack = /* glsl */ `void main() {
  jersey = unpackC(vA.x); trimColor = unpackC(vA.y); ink = unpackC(vA.z); uLookBodySkinMul = unpackC(vA.w);
  boot = unpackC(vB.x); uLookBootAccent = unpackC(vB.y); uLookArmbandA = unpackC(vB.z); uLookArmbandB = unpackC(vB.w);
  uLookBodySssTint = unpackC(vC.x); design = vC.y; dust = vD.y; uLookGloveAccent = unpackC(vD.z);
  float flags = vC.w;
  uLookBodyParams = vec4(vD.x, mod(floor(flags / 2.), 4.), mod(flags, 2.), step(7.5, flags));
`
const kitMap = /* glsl */ `
   #include <map_fragment>
   vec2 st=vec2(vMapUv.x,1.-vMapUv.y)*1024.;
   float ed=min(st.x,1024.-st.x),h=rest.y;
   bool skin=(ed<302.&&st.y>=209.&&st.y<322.)||(ed<304.&&st.y>=594.&&abs(rest.x)>.287);
   bool shoe=h<.155&&st.y>700.;
   vec2 dX=dFdx(rest.xy),dY=dFdy(rest.xy);
   float tall=fwidth(h);
   // Use plain synthetic panels on the quarter, heel and tongue.
   float mid=abs(rest.x)-.114-rest.z*.22;
   bool plain=shoe&&(abs(mid)>.022||rest.z<.046||rest.z>.138);
   vec3 kit=jersey;
   float printMask=0.;
   float x=abs(rest.x);
   float aa=clamp(tall+fwidth(rest.x),.001,.024);
   bool front=rest.z>.024;
   // Only a goalkeeper has these: metres past the wrist, towards the palm and across the hand.
   bool glove=false,sleeve=false;
   float along=0.,palm=0.,across=0.,bump=1.;
   if(design==-1.&&x>.287&&h>.8){
     vec3 hand=vec3(x-.588,h-1.046,rest.z-.081);
     along=dot(hand,vec3(.596,-.733,.329));
     palm=dot(hand,vec3(-.734,-.663,-.146));
     across=dot(hand,vec3(.325,-.154,-.933));
     glove=x>.5&&along>-.055;
     sleeve=skin&&!glove;
     skin=skin&&!glove&&!sleeve;
     bump=glove?.4:sleeve?.5:1.;
   }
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
     if(front||h>1.412||x>.151)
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
       if(q.y>0.&&q.y<1.&&abs(q.x-.5)<.5)printMask=printAt(q,dX*vec2(-1./.30,1./.407),dY*vec2(-1./.30,1./.407)).g;
     }
   }
   // Every edge is as wide as a pixel, so none of them breaks into steps.
   if(x>=.209-aa&&h>1.1){
     if(design==4.||design==-1.)kit=mix(kit,trimColor,smoothstep(-aa,aa,x-.209));
     // The band at the end of a short sleeve. A goalkeeper's runs on to the wrist.
     if(design!=-1.)kit=mix(kit,ink,stripe(x-.286,.012,aa));
     kit=mix(kit,design==-1.?ink:trimColor,stripe(x-.263,.004,aa));
   }
   if(h<.963+aa&&h>.52){
     bool darkShorts=design==0.||design==2.;
     vec3 shorts=design==-2.||darkShorts?trimColor:jersey;
     shorts=mix(shorts,darkShorts?jersey:design==5.||design==3.?trimColor:ink,smoothstep(-aa,aa,x-.183));
     kit=mix(shorts,kit,smoothstep(-aa*.5,aa*.5,h-.963));
   }
   if(h>.6&&h<.84&&rest.z>.004&&design!=-2.){
     vec2 q=vec2(.5+(rest.x+.102)/.102,(h-.633)/.136);
     // Too small to read it would only be a torn scrap of colour.
     if(q.y>0.&&q.y<1.&&abs(q.x-.5)<.5)printMask=printAt(q,dX*vec2(1./.102,1./.136),dY*vec2(1./.102,1./.136)).r*(1.-smoothstep(.012,.024,tall));
     if(design==0.||design==2.){
       kit=mix(kit,jersey,printMask);
       printMask=0.;
     }
   }
   if(h<.52&&design==-2.)kit=trimColor;
   if(h<.52)kit=mix(kit,trimColor,max(stripe(h-.339,.012,aa),stripe(h-.313,.004,aa)));
   float shade=clamp(diffuseColor.g*1.78,.36,1.52);
   if(glove){
     // Pale latex in the palm, club colour on the back, white in between along the edge of the hand.
     float back=1.-smoothstep(-aa*.5,.004+aa*.5,palm);
     vec3 latex=mix(vec3(.80,.80,.75),vec3(.86,.86,.80),smoothstep(.008,.016,palm));
     latex=mix(latex,mix(vec3(.85),uLookGloveAccent,.75),back);
     // The seams between the fingers.
     float seam=max(stripe(across+.012,.002,aa),max(stripe(across-.010,.002,aa),stripe(across-.030,.002,aa)));
     latex*=1.-.28*seam*smoothstep(.085,.1,along);
     // A dark cuff that ends in a straight line across the wrist, with a strap around it.
     vec3 cuff=mix(vec3(.018,.027,.04),mix(vec3(.85),trimColor,.6),stripe(along+.018,.006,aa));
     diffuseColor.rgb=mix(cuff,latex,smoothstep(-aa*.5,aa*.5,along-.012))*(.78+.2*shade);
   }
   else if(sleeve){
     // The picture under a sleeve is bare skin, so only a hint of its shading is used.
     float folds=.5+.25*sin(along*92.+rest.z*41.)+.25*sin(along*57.-rest.z*63.);
     vec3 knit=mix(trimColor,ink,.8*stripe(along+.082,.005,aa));
     diffuseColor.rgb=knit*(.84+.12*folds);
   }
   else if(skin){}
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
  
   // Ground dust climbs from the boots as the match goes on.
   if(dust>.001){
     float puff=.5+.25*sin(rest.x*57.+sin(rest.y*41.)*2.1)+.25*sin(rest.y*73.+rest.z*49.);
     float reach=smoothstep(1.02,.06,h)*(.35+.65*puff);
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.36,.29,.21),clamp(dust*reach,0.,.72));
   }
`
const kitColor = /* glsl */ `#include <color_fragment>
        vec2 lkBSt = vec2(vMapUv.x, 1.0 - vMapUv.y) * 1024.0;
        float lkBEd = min(lkBSt.x, 1024.0 - lkBSt.x);
        float lkBAx = abs(vLookBodyPos.x);
        float lkBY = vLookBodyPos.y;
        float lkBZ = vLookBodyPos.z;
        bool lkBSkin = skin && (
          (lkBEd < 302.0 && lkBSt.y >= 209.0 && lkBSt.y < 322.0) ||
          (lkBEd < 304.0 && lkBSt.y >= 594.0 && lkBAx > 0.287)
        );
        bool lkBShoe = lkBY < 0.155 && lkBSt.y > 700.0;
        float lkTapeMask = 0.0;
        float lkBandMask = 0.0;
        if (lkBSkin) {
          // Exact head-to-body calibration + per-player skin variation.
          diffuseColor.rgb *= uLookBodySkinMul;
          // Subtle anatomical knee/elbow/sleeve-cuff occlusion for grounded 3D limb depth.
          float lkKneeD = (lkBY - 0.505) / 0.055;
          float lkKneeWarm = exp(-lkKneeD * lkKneeD) * smoothstep(0.0, 0.06, lkBZ);
          float lkCuffAo = 1.0 - smoothstep(0.287, 0.304, lkBAx);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(1.03, 0.99, 0.97), lkKneeWarm * 0.42);
          diffuseColor.rgb *= 1.0 - 0.09 * lkCuffAo * step(0.287, lkBAx);

          // Athletic wrist tape (1 = left, 2 = right, 3 = both).
          float lkTapeCode = uLookBodyParams.y;
          if (lkTapeCode > 0.5 && lkBAx > 0.524 && lkBAx < 0.564) {
            bool lkOnSide = (lkTapeCode > 2.5) ||
              (lkTapeCode < 1.5 && vLookBodyPos.x > 0.0) ||
              (lkTapeCode > 1.5 && lkTapeCode < 2.5 && vLookBodyPos.x < 0.0);
            if (lkOnSide) {
              float lkEdge = smoothstep(0.524, 0.529, lkBAx) * (1.0 - smoothstep(0.559, 0.564, lkBAx));
              float lkWrap = 0.93 + 0.07 * sin(lkBAx * 420.0);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.85, 0.82) * lkWrap, lkEdge);
              lkTapeMask = lkEdge;
            }
          }

          // Captain armband on left upper bicep just below the sleeve cuff.
          if (uLookBodyParams.z > 0.5 && vLookBodyPos.x > 0.296 && vLookBodyPos.x < 0.346 && lkBY > 1.12) {
            float lkBand = smoothstep(0.296, 0.301, vLookBodyPos.x) * (1.0 - smoothstep(0.341, 0.346, vLookBodyPos.x));
            float lkStripe = 1.0 - smoothstep(0.005, 0.009, abs(vLookBodyPos.x - 0.321));
            vec3 lkBandCol = mix(uLookArmbandA, uLookArmbandB, lkStripe);
            diffuseColor.rgb = mix(diffuseColor.rgb, lkBandCol * 0.92, lkBand);
            lkBandMask = lkBand;
          }
        } else if (lkBShoe) {
          // Sleek heel counter / soleplate trim accent on modern football boots.
          float lkHeelTab = (1.0 - smoothstep(0.018, 0.052, lkBZ)) * smoothstep(0.028, 0.072, lkBY) * (1.0 - smoothstep(0.088, 0.118, lkBY));
          diffuseColor.rgb = mix(diffuseColor.rgb, uLookBootAccent * 0.72, lkHeelTab * 0.55);
        }
        `
const kitRough = /* glsl */ `#include <roughnessmap_fragment>
  if(skin)roughnessFactor=.59;
  if(shoe)roughnessFactor=.61;
  if(glove)roughnessFactor=mix(.6,.78,smoothstep(.004,.014,palm));`
const kitMetal = /* glsl */ `#include <metalnessmap_fragment>
        if (lkBSkin) {
          float lkSkinBare = (1.0 - lkTapeMask) * (1.0 - lkBandMask);
          float lkBodyRough = mix(0.57, 0.47, uLookBodyParams.x);
          roughnessFactor = mix(roughnessFactor, lkBodyRough, lkSkinBare);
          if (lkTapeMask > 0.1) roughnessFactor = mix(roughnessFactor, 0.78, lkTapeMask);
          if (lkBandMask > 0.1) roughnessFactor = mix(roughnessFactor, 0.52, lkBandMask);
        } else if (lkBShoe) {
          roughnessFactor = mix(0.62, 0.44, smoothstep(0.022, 0.065, lkBY));
        }
        `
const kitNormal = /* glsl */ `
   if(!plain){
     #include <normal_fragment_maps>
   }`
const kitScatter = /* glsl */ `#include <aomap_fragment>
        if (lkBSkin) {
          float lkSkinBare = (1.0 - lkTapeMask) * (1.0 - lkBandMask);
          if (lkSkinBare > 0.02) {
            float lkBLit = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.299, 0.587, 0.114));
            float lkBTerm = smoothstep(0.02, 0.25, lkBLit) * (1.0 - smoothstep(0.34, 0.96, lkBLit));
            float lkBRim = pow(max(0.0001, 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0)), 2.5) * smoothstep(0.01, 0.15, lkBLit);
            reflectedLight.indirectDiffuse += diffuseColor.rgb * uLookBodySssTint * lkSkinBare * (0.52 * lkBTerm + 0.28 * lkBRim);
          }
        }
        ${outlineLight}`

const faceDeclare = /* glsl */ `
varying vec3 facePoint;
flat varying highp vec4 vA, vB;
flat varying highp vec2 vC;
uniform float uDetail, uMobile, hairGate;
uniform vec3 uRim;
#define vLookPos facePoint
#define uLookDetail uDetail
#define uLookMobile uMobile
vec3 iris, uLookSkinShift, uLookSssTint, uLookHairTint;
vec4 uLookFaceParams;
float beard, hairLight;
float lkGauss(float d) { return exp(-d * d); }
${unpack}`
const faceUnpack = /* glsl */ `void main() {
  uLookSkinShift = unpackC(vA.x); uLookHairTint = unpackC(vA.y); iris = unpackC(vA.z); uLookSssTint = unpackC(vC.x);
  uLookFaceParams = vec4(vB.x, vC.y, vB.y, hairGate); beard = vB.z; hairLight = vB.w;
`
const faceMap = /* glsl */ `#include <map_fragment>
        float cheek=abs(facePoint.x);
        vec2 atlas=vMapUv;
        bool combed=fitted && atlas.x>.376 && atlas.y<.221;
        bool extra=combed || (fitted && atlas.x>.765 && atlas.y<.362);
        if(!extra && atlas.y<.4 && facePoint.y<1.65 && facePoint.y>1.57 && facePoint.z>.055){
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
        }`
const faceColor = /* glsl */ `#include <color_fragment>
        float lkAx = abs(vLookPos.x);
        float lkY = vLookPos.y;
        float lkZ = vLookPos.z;
        bool lkEye = vMapUv.y < 0.15 && vMapUv.x > 0.18 && vMapUv.x < 0.35 && lkY > 1.66 && lkY < 1.71;
        bool lkMouthIn = !extra && vMapUv.y < 0.40 && lkY < 1.65 && lkY > 1.57 && lkZ > 0.055;
        // Geometric + luminance-gated hair mask so receding hairlines (m010) and dark skin (m007) stay crisp.
        float lkDarkGate = 1.0 - smoothstep(uLookFaceParams.w * 0.55, uLookFaceParams.w, diffuseColor.r);
        float lkCrown = smoothstep(1.724, 1.772, lkY) * mix(lkDarkGate, 1.0, smoothstep(1.758, 1.785, lkY));
        float lkBackHair = smoothstep(0.025, -0.022, lkZ) * smoothstep(1.585, 1.645, lkY) * mix(lkDarkGate, 1.0, smoothstep(1.66, 1.73, lkY));
        float lkSideHair = smoothstep(0.068, 0.088, lkAx) * smoothstep(1.682, 1.732, lkY) * smoothstep(0.055, 0.012, lkZ) * lkDarkGate;
        float lkHairMask = clamp(max(lkCrown, max(lkBackHair, lkSideHair)), 0.0, 1.0);
        if(fitted && lkY<1.635 && lkZ>.043 && !lkMouthIn){
          float whisker = smoothstep(1.53,1.566,lkY) * (1.-smoothstep(.024,.109,diffuseColor.r));
          lkHairMask=max(lkHairMask,whisker);
          locks=max(locks,.91*whisker);
          diffuseColor.rgb *= 1.+microDetail*whisker*(grain*.51+.12*sin(1461.*lkAx+cos(718.*lkY+lkAx*429.)*3.));
        }
        if(extra) lkHairMask=combed?1.:0.;
        float lkSkinMask = (lkEye || lkMouthIn || extra) ? 0.0 : (1.0 - lkHairMask);

        // Apply calibrated per-player skin tone & undertone variation cleanly to skin only.
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uLookSkinShift, lkSkinMask);

        // Anatomical facial color zones: subtle cheek/nose/ear warmth & sculpted crevice AO.
        float lkFront = smoothstep(0.048, 0.105, lkZ);
        float lkCheek = lkFront * lkGauss((lkAx - 0.044) / 0.028) * lkGauss((lkY - 1.648) / 0.024);
        float lkNoseTip = smoothstep(0.118, 0.146, lkZ) * lkGauss(lkAx / 0.016) * lkGauss((lkY - 1.646) / 0.020);
        float lkEar = smoothstep(0.074, 0.094, lkAx) * smoothstep(-0.025, 0.018, lkZ) * (1.0 - smoothstep(0.025, 0.052, lkZ)) * lkGauss((lkY - 1.655) / 0.036);
        float lkEarNose = clamp(lkEar + lkNoseTip * 0.85, 0.0, 1.0);
        float lkWarmZone = clamp(lkCheek * 0.85 + lkNoseTip * 0.72 + lkEar * 0.75, 0.0, 1.0);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(1.0 + uLookFaceParams.x * 1.15, 1.0 - uLookFaceParams.x * 0.35, 1.0 - uLookFaceParams.x * 0.55), lkWarmZone * lkSkinMask);

        // Subtle healthy lip saturation & sculpted socket/neck-collar occlusion for broadcast depth.
        float lkLip = smoothstep(0.104, 0.128, lkZ) * lkGauss(lkAx / 0.025) * lkGauss((lkY - 1.611) / 0.010) * lkSkinMask;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(1.03, 0.94, 0.93), lkLip * 0.45);
        float lkSocketAo = lkFront * lkGauss((lkAx - 0.031) / 0.017) * lkGauss((lkY - 1.688) / 0.014) * lkSkinMask;
        float lkCollarAo = (1.0 - smoothstep(1.485, 1.545, lkY)) * lkSkinMask;
        diffuseColor.rgb *= 1.0 - 0.075 * lkSocketAo - 0.10 * lkCollarAo;

        // Per-player hair tone shift on scalp hair only.
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uLookHairTint, lkHairMask);

        // Crisp limbal ring definition around the iris on close-ups.
        if (lkEye) {
          float lkIrisR = length((vMapUv - vec2(0.263, 0.068)) * vec2(1.0, 0.91));
          float lkLimbal = lkGauss((lkIrisR - 0.0118) / 0.0022);
          diffuseColor.rgb *= 1.0 - 0.28 * lkLimbal;
        }
        `
const faceRough = /* glsl */ `
 #include <roughnessmap_fragment>
 float skinHairMask=clamp(locks+.5*beard*stubble,0.,1.);
 roughnessFactor=eye ? .21 : mix(.54,.92,skinHairMask)-(uMobile<.5 ? .055*microDetail*(1.-skinHairMask) : 0.);
 if(extra)roughnessFactor=combed?.79:((atlas.x<.872 && diffuseColor.r<.07)?.26:.86);`
const faceMetal = /* glsl */ `#include <metalnessmap_fragment>
        // Anatomical facial roughness: T-zone, upper cheekbones and lips catch subtle floodlight sheen.
        float lkTZone = smoothstep(0.088, 0.132, lkZ) * (
          lkGauss(lkAx / 0.034) * lkGauss((lkY - 1.720) / 0.024) +
          lkGauss(lkAx / 0.014) * lkGauss((lkY - 1.668) / 0.028)
        );
        float lkCheekHi = smoothstep(0.075, 0.115, lkZ) * lkGauss((lkAx - 0.043) / 0.022) * lkGauss((lkY - 1.656) / 0.018);
        float lkOilZone = clamp(lkTZone * 0.85 + lkCheekHi * 0.72 + lkLip * 0.9, 0.0, 1.0);
        if (lkEye) {
          roughnessFactor = 0.15;
        } else if (lkSkinMask > 0.05) {
          float lkHi = (uLookMobile < 0.5 || uLookDetail > 0.5) ? 1.0 : 0.45;
          roughnessFactor = clamp(roughnessFactor - uLookFaceParams.y * lkOilZone * 0.16 * lkSkinMask * lkHi, 0.34, 0.94);
        }
        `
const faceScatter = /* glsl */ `#include <aomap_fragment>
        // Physically grounded warm subsurface scatter wrap around the light terminator & ear/nose rim.
        vec3 lkViewDir = normalize(vViewPosition);
        float lkNdotV = clamp(dot(normal, lkViewDir), 0.0, 1.0);
        float lkLit = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.299, 0.587, 0.114));
        float lkTerm = smoothstep(0.015, 0.24, lkLit) * (1.0 - smoothstep(0.32, 0.96, lkLit));
        float lkRim = pow(max(0.0001, 1.0 - lkNdotV), 2.35) * (0.38 + 0.62 * lkEarNose) * smoothstep(0.01, 0.14, lkLit);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * uLookSssTint * lkSkinMask * (0.68 * lkTerm + 0.44 * lkRim);
        // Subtle shifted-normal anisotropic crown hair sheen under stadium lights.
        if (lkHairMask > 0.02 && (uLookMobile < 0.5 || uLookDetail > 0.5)) {
          vec3 lkHairHalf = normalize(lkViewDir + vec3(0.0, 0.78, 0.28));
          vec3 lkShiftedN = normalize(normal + vec3(0.0, 0.22, 0.0));
          float lkSheen = pow(max(0.0001, clamp(dot(lkShiftedN, lkHairHalf), 0.0, 1.0)), 16.0);
          reflectedLight.directSpecular += diffuseColor.rgb * lkSheen * uLookFaceParams.z * lkHairMask * (0.45 + 0.85 * lkLit);
        }
        ${outlineLight}`
const faceOut = /* glsl */ `
 outgoingLight+=diffuseColor.rgb*vec3(.09,.045,.025)*(1.-max(0.,dot(normal,normalize(vViewPosition))));
 #include <opaque_fragment>`
