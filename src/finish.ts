import { Euler, MathUtils, Vector3 as V, Quaternion as Q } from 'three'
import { smooth, R } from './play'
import { strike, crush } from './strike'

// Time in seconds. Monotone Hermite tangents keep a planted interval flat
// while allowing a fast, continuous swing through the contact sample.
export function pose(t: number, keys: number[][]) {
  let i = 0
  while (i < keys.length - 2 && t > keys[i+1][0]) i++
  const a = keys[i], b = keys[i+1], d = b[0]-a[0]
  const u = MathUtils.clamp((t-a[0])/d,0,1)
  function tangent(j:number,k:number) {
    const l=keys[j-1], m=keys[j], r=keys[j+1]
    if(!l||!r)return 0
    const x=(m[k]-l[k])/(m[0]-l[0]), y=(r[k]-m[k])/(r[0]-m[0])
    return x*y<=0?0:2*x*y/(x+y)
  }
  return a.slice(1).map((v,k)=>MathUtils.lerp(v,b[k+1],smooth(u))+
     d*u*(1-u)*((1-u)*tangent(i,k+1)-u*tangent(i+1,k+1)))
}

// Project the open instep onto the compressed surface of the ball.
// Foot vertices are relative to the ankle in the unposed skeleton.
export function contact(points:V[], scale:number, side:number, yaw:number, pitch:number, height:number, lateral:number, compression=0){
 const q=new Q().setFromEuler(new Euler(pitch,yaw*side,0,'YXZ'))
 let reach=0
 for(const point of points){
   const v=point.clone().multiplyScalar(scale).applyQuaternion(q)
   const r2=R*R-((v.x+side*lateral)/(1+compression*.58))**2-(v.y+height-R)**2
   if(r2>=0)reach=Math.max(reach,v.z+Math.sqrt(r2)*(1-compression))
 }
 return -reach
}
export const finishCrush=crush(0)
export function finishPose(t:number, contactX:number, sole:number) {
 // Offsets in pitch coordinates, measured from the shot point.
 // Pelvis X, Z, height, opening, chest turn, forward flexion, side lean.
 const [x,z,h,hips,chest,bend,bank]=pose(t,[
   [-.68,-3.44,.25,.82,0,0,.23,0],
   [-.45,-2.46,.20,.79,-.1,.14,.21,-.04],
   [-.29,-1.78,.12,.75,-.17,.26,.26,.04],
   [-.19,-1.28,.16,.81,.18,.38,.22,.08],
   [-.12,-.94,.19,.78,.42,.53,.23,.13],
   [-.055,-.747,.18,.708,.23,.49,.33,.18],
   [0,-.56,.155,.764,-.18,.30,.43,.17],
   [.055,-.328,.165,.775,-.53,.02,.42,.12],
   [.12,-.058,.195,.80,-.68,-.34,.34,.02],
   [.24,.46,.24,.782,-.32,-.44,.22,-.08],
   [.35,.88,.41,.735,.04,-.22,.27,-.08],
   [.54,1.55,.65,.82,.14,.14,.21,.04],
 ])
 const [lx,lz,ly,lp,open]=pose(t,[
   [-.68,-3.51,.09,.22,.64,0],[-.45,-2.59,.02,.31,.75,.02],
   [-.335,-1.73,.045,sole,0,0],[-.245,-1.73,.045,sole,0,0],
   [-.185,-1.71,.017,.28,.99,.155],[-.12,-1.53,-.045,.616,1.36,.28],
   [-.09,-1.36,-.068,.655,1.33,.32],[-.055,-1.04,-.06,.434,.89,.37],
   [-.023,contactX-.36,-.015,.215,.22,.4],
   [0,contactX,.045,.143,-.09,.4],[.024,contactX+.367,.109,.178,-.16,.31],
   [.065,.276,.221,.37,-.25,.12],[.12,.59,.30,.65,-.21,-.19],
   [.18,.787,.242,.518,.05,-.23],[.285,.94,.198,sole,0,-.06],
   [.36,.94,.198,sole,0,-.06],[.48,1.025,.322,.427,1.17,0],[.55,1.2,.55,.49,1.17,0],
 ])
 const [rx,rz,ry,rp]=pose(t,[
   [-.68,-3.52,.29,.32,.38],[-.5,-2.53,.297,sole,0],[-.415,-2.53,.297,sole,0],
   [-.31,-2.285,.29,.42,1.08],[-.25,-1.697,.32,.334,.61],
   [-.12,-.645,.277,.235,-.24],[-.062,-.353,.25,sole,0],
   [.064,-.353,.25,sole,0],[.166,-.259,.263,.268,.78],
   [.26,.06,.427,.491,1.35],[.35,.531,.61,.395,.85],
   [.48,1.53,.727,sole,0],[.55,1.53,.727,sole,0]
 ])
 // Upper arm drive, elbow lift and forearm recovery alternate on the approach.
 const [drive,lift,curl]=pose(t,[
   [-.65,.54,.2,.4],[-.46,-.59,.08,.86],[-.295,.67,.18,.76],
   [-.18,.89,.48,.22],[-.08,.86,.69,.08],[0,.72,.55,.18],
   [.105,-.28,.31,.29],[.21,-.87,.14,.8],[.36,-.48,.06,.87],[.53,.54,.2,.4]
 ])
 const point=(a:number,b:number,c:number)=>new V(strike.x+a,c,strike.z+b)
 return {
   weight:smooth((t+.65)/.18)*(1-smooth((t-.35)/.18)),
   root:point(x,z,0),h,hips,chest,bend:bend+.11,bank,drive,lift,curl,
   feet:[{goal:point(lx,lz,ly),pitch:lp,yaw:open},{goal:point(rx,rz,ry),pitch:rp,yaw:.12}],
   release:smooth((t+.016)/.26), spread:smooth((t+.36)/.19)*(1-smooth((t-.12)/.24))
 }
}
