/** Sweep typical passes and touchlines using the same projection as the game. */
import { PerspectiveCamera, Vector3 as V } from 'three'
import { createCameraRig, updateCameraRig, type CameraInput } from '../src/cameraRig'
import { createEmptyFrame } from '../src/replayMotion'

export function passCameraGrid() {
  const camera=new PerspectiveCamera(), probe=new V(), prior=new V()
  const f=createEmptyFrame(22)
  f.goal=-1
  const view:CameraInput={frame:f,angle:'Broadcast',aspect:16/9,replay:false,reducedMotion:false,phase:'play',
    restart:'Kick-off',live:true,control:6,charge:-1,aim:0,keeperAI:false,held:2,pendingPunt:false,attackDir0:1,
    ownerTeamDir:1,celebrationRun:new V(),incident:null}
  const results=[]
  const from=f.runners[6], to=f.runners[9]
  for(const aspect of [390/844,3/4,4/3,16/9,844/390])for(const angle of ['Close','Broadcast','Wide'] as const)
    for(const open of [true,false]) for(const dir of [0,1,2,3,4,5,6,7]) for(const span of [8,15,22,29])
      for(const wing of [-29,0,29])for(const hz of [30,60]) {
        const dx=Math.cos(dir*Math.PI/4), dz=Math.sin(dir*Math.PI/4)
        from.at.set(dx<0?76:29,0,Math.max(-32-dz*span,Math.min(32-dz*span,wing)))
        to.at.set(from.at.x+span*dx,0,from.at.z+span*dz)
        const rig=createCameraRig()
        Object.assign(view,{angle,open,aspect,small:aspect<1||aspect>2})
        let worst=0, star=0, meet=0, foot=0, onRelease=0, when=0, jump=0, lens=0, change=0, old=0
        const speed=10+span*.47, end=span/(speed+2.5)
        for(let i=-Math.round(.75*hz);i<=Math.round((end+.25)*hz);i++) {
          const t=i/hz
          f.time=1+t
          f.owner=t<0?6:t<end?-1:9
          const flight=Math.max(0,Math.min(t,end))
          to.at.set(from.at.x+(span-flight*2.5)*dx,0,from.at.z+(span-flight*2.5)*dz)
          f.ball.set(from.at.x+flight*speed*dx,.11,from.at.z+flight*speed*dz)
          f.velocity.set(dx,0,dz).multiplyScalar(f.owner>=0?0:speed)
          view.control=t<0?6:9
          view.receiver=t<end&&t>=-(span>16?.28:.145)?9:-1
          view.ownerTeamDir=f.owner>=0?1:0
          const out=updateCameraRig(rig,view)
          camera.fov=out.fov
          camera.aspect=aspect
          camera.position.copy(out.eye)
          camera.lookAt(out.focus)
          camera.updateProjectionMatrix()
          camera.updateMatrixWorld()
          const mag=()=>Math.max(Math.abs(probe.x),Math.abs(probe.y))
          probe.copy(f.ball).project(camera)
          if(i>-.5*hz){
            worst=Math.max(worst,mag())
            jump=Math.max(jump,Math.hypot(probe.x-prior.x,probe.y-prior.y)*hz/60)
            change=Math.max(change,Math.abs(old-out.fov)*hz/60)
          }
          prior.copy(probe)
          old=out.fov
          lens=Math.max(lens,out.fov)
          if(i<0)continue
          probe.copy(to.at).project(camera)
          foot=Math.max(foot,mag())
          probe.copy(to.at).setY(2.04).project(camera)
          star=Math.max(star,mag())
          if(i===0)onRelease=mag()
          if(mag()>1)when=t
          if(t>=.2)meet=Math.max(meet,mag())
        }
        results.push({aspect,angle,open,dir,span,wing,hz,worst,star,foot,meet,onRelease,when,lens,jump,change})
      }
  return results
}
if(process.argv[1]?.endsWith('pass-camera.ts')) {
  const r=passCameraGrid()
  for(const aspect of new Set(r.map(x=>x.aspect))) {
    const a=r.filter(x=>x.aspect===aspect)
    const item=(k:'worst'|'star'|'foot'|'meet'|'change'|'lens'|'jump')=>Math.max(...a.map(x=>x[k])).toFixed(2)
    console.log(aspect.toFixed(3),a.length,'out',a.filter(x=>x.worst>1).length,a.filter(x=>x.star>1).length,a.filter(x=>x.foot>1).length,a.filter(x=>x.meet>1).length,
      'peak',item('worst'),item('star'),item('foot'),item('meet'),'jump',item('jump'),item('change'),'fov',item('lens'))
  }
  for(const k of ['worst','star','jump','change'] as const)console.log(k,JSON.stringify(r.sort((a,b)=>b[k]-a[k])[0]))
}
