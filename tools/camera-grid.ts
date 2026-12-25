/** Check actual projected coordinates, not just a pan offset. */
import { PerspectiveCamera, Vector3 as V } from 'three'
import { createCameraRig, updateCameraRig, type CameraInput } from '../src/cameraRig'
import { createEmptyFrame } from '../src/replayMotion'

export function framingGrid() {
  const camera = new PerspectiveCamera()
  const aim = new V(), proj = new V()
  const f = createEmptyFrame(22)
  f.goal=-1
  f.owner=9
  const view:CameraInput={frame:f,angle:'Broadcast',aspect:16/9,replay:false,reducedMotion:false,phase:'play',
    restart:'Kick-off',live:true,control:9,charge:-1,aim:0,keeperAI:false,held:2,pendingPunt:false,attackDir0:1,
    ownerTeamDir:1,celebrationRun:new V(),incident:null}
  const result=[]
  for (const aspect of [390/844,3/4,4/3,16/9,844/390]) for (const angle of ['Close','Broadcast','Wide'] as const)
    for (const open of [true,false]) for (const d of [1,-1]) for (const depth of [7,13,19,25,30])
      for(const wing of [-18,-8,0,8,18]) for(const post of [-3.1,3.1]){
        const goal=d>0?105:0
        const rig=createCameraRig()
        f.ball.set(goal-d*depth,.11,wing)
        f.runners[9].at.copy(f.ball).setY(0).x-=d*.53
        f.runners[9].vel.set(d*4,0,-Math.sign(wing)*2.5)
        aim.set(goal,2.22,post)
        Object.assign(view,{aspect,angle,open,aim:post,attackDir0:d,ownerTeamDir:d,small:aspect<1||aspect>2})
        let maxStep=0, speed=0, peakFov=0, player=0
        let early=0, full=0, px=0, py=0, old=0, oldFov=0, actorStep=0, actorX=0, actorY=0, visibleStep=0
        for(let i=-3;i<=36;i++) {
          f.time=3+i/60
          view.charge=i>=0?3:-1
          const out=updateCameraRig(rig,view)
          camera.fov=out.fov
          camera.aspect=aspect
          camera.position.copy(out.eye)
          camera.lookAt(out.focus)
          camera.updateProjectionMatrix()
          camera.updateMatrixWorld()
          proj.copy(f.runners[9].at).project(camera)
          if(i>=1)actorStep=Math.max(actorStep,Math.hypot(proj.x-actorX,proj.y-actorY))
          actorX=proj.x
          actorY=proj.y
          player=Math.max(player,Math.abs(proj.x),Math.abs(proj.y))
          proj.copy(aim).project(camera)
          const score=Math.max(Math.abs(proj.x),Math.abs(proj.y))
          if(i>=1) {
            maxStep=Math.max(maxStep,Math.abs(out.fov-oldFov))
            speed=Math.max(speed,Math.abs(proj.x-old))
            visibleStep=Math.max(visibleStep,Math.abs(Math.max(-1,Math.min(1,proj.x))-Math.max(-1,Math.min(1,old))))
          }
          if(i===18)early=score
          if(i===36){full=score;px=proj.x;py=proj.y}
          peakFov=Math.max(peakFov,out.fov)
          old=proj.x;oldFov=out.fov
        }
        result.push({aspect,angle,open,d,depth,wing,post,early,full,player,px,py,maxStep,speed,peakFov,actorStep,visibleStep})
      }
  return result
}

if (process.argv[1]?.endsWith('camera-grid.ts')) {
  const r=framingGrid()
  for(const aspect of new Set(r.map(a=>a.aspect))){
    const a=r.filter(a=>a.aspect===aspect)
    const p=(v:number[])=>Math.round(Math.max(...v)*100)/100
    console.log(aspect.toFixed(2),a.length,'off early',a.filter(x=>x.early>.9).length,'full',a.filter(x=>x.full>.9).length,
      'player',a.filter(x=>x.player>.9).length,'worst',p(a.map(x=>x.full)),p(a.map(x=>x.player)),'fov',p(a.map(x=>x.peakFov)),'jump',p(a.map(x=>x.actorStep)),p(a.map(x=>x.visibleStep)),p(a.map(x=>x.maxStep)))
  }
  console.log('movement',r.sort((a,b)=>b.actorStep-a.actorStep)[0],'goal pan',r.sort((a,b)=>b.visibleStep-a.visibleStep)[0])
}
