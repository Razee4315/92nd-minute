import { Vector3 as V } from 'three'
import { position, smooth, type Player } from './play'
import { pose } from './finish'

// Facing downfield (-X), the keeper dives to his right (-Z).
export function keeperPose(p:Player,t:number){
 const load=smooth((t+1.6)/1.6)
 const [z,y,roll,lean]=pose(t,[
   [.14,-1.146,.735,.01,.35],[.23,-1.119,.657,.09,.39],
   [.305,-1.196,.614,.26,.31],[.39,-1.35,.676,.52,.21],
   [.465,-1.48,.749,.82,.14],[.56,-1.617,.8,1.13,.08],
   [.64,-1.754,.754,1.35,.05],[.75,-1.95,.592,1.56,.02],
   [.86,-2.143,.323,1.713,.01],[.93,-2.262,.203,1.6,.05],
   [1.055,-2.406,.234,1.5,.12],[1.28,-2.49,.205,1.49,.15],
   [1.8,-2.56,.194,1.41,.23]
 ])
 const center=position(p,t)
 if(t>.14)center.z=z+.097*smooth((t-.37)/.23)*(1-smooth((t-.69)/.34))
 const reach=smooth((t-.27)/.302),land=smooth((t-.68)/.28)
 const settle=smooth((t+.55)/.7)
 const height=y+(.078+.015*Math.sin(12*t))*(1-load)+.009*Math.sin(t*14)*(1-settle)
 function ankle(side:number,sole:number){
   const step=t*2.18+(side>0?.5:0),age=step-Math.round(step)
   const lift=smooth((Math.abs(age)-.25)/.25)
   const foot=position(p,t-age*(1-lift)/2.18)
   foot.z+=side*(.26+.078*load)
   foot.y=sole+.074*lift
   const [x,h,z,angle]=side<0?pose(t,[
     [.1,104.24,sole,-1.48,0],[.235,104.24,sole,-1.48,0],
     [.31,104.17,.169,-1.615,.07],[.37,104.14,sole,-1.69,0],
     [.446,104.14,sole,-1.69,0],[.54,104.32,.285,-1.26,.51],
     [.65,104.49,.398,-1.11,1.08],[.78,104.87,.28,-1.326,1.43],
     [.91,104.96,.1,-1.61,1.57],[1.28,105,.093,-1.82,1.57]
   ]):pose(t,[
     [.1,104.25,sole,-.809,0],[.333,104.25,sole,-.809,0],
     [.418,104.32,.18,-.75,.38],[.57,104.55,.582,-.944,1.13],
     [.745,104.72,.844,-1.296,1.48],[.932,104.86,.581,-1.567,1.73],
     [1.21,104.83,.104,-1.699,1.6],[1.8,104.72,.096,-1.79,1.5]
   ])
   return {goal:foot.lerp(new V(x,h,z),settle), angle}
 }
 function arms(side:number){
   const high=side>0
   const ready=new V(-.31,-1,side*.38)
   const hands=new V(-.76,-.68,side*.24)
   const shoulder=ready.lerp(new V(high?-.24:-.17,high?.46:.21,-1),reach)
   const elbow=hands.lerp(new V(high?-.17:-.04,high?-.42:.18,-1),reach)
   shoulder.lerp(new V(-.6,high?-.4:.06,-.72),land)
   elbow.lerp(new V(-.75,high?-.6:.1,high?.38:-.63),land)
   return {shoulder,elbow}
 }
 return {center,height,roll,lean,ankle,arms,reach}
}
