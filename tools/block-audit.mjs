// A shot arriving at the defender from a range of angles. The same
// skinned-surface query as the game and goalkeeping contact audits.
export async function auditBlocks(rates) {
  const paths=performance.getEntriesByType('resource').map(x=>x.name)
  const load=name=>import(paths.find(path=>path.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
  const [{byNumber},{scene},{Match,neutral},view,{stepPicture},{surfaceProbe}]=await Promise.all([
    ...['arena','stage','match','matchView','matchStep'].map(load),import('/tools/surface-probe.mjs')])
  const rnd=x=>Math.round(x*1000)/1000
  const rows=[]
  const timings=[]
  let epoch=5,probe
  for(const hz of rates)for(const vx of [18,29])for(const angle of [0,-.76,1.57,3.14])
    for (const y of [.15,.33,.55,.75,.95,1.22,1.46,1.66])for (const z of [-.25,-.12,0,.15,.28]) {
    const m=new Match(4,1,'4-3-3',false,false,1)
    const distance=6, d=m.dir(0)
    const x=52, t=distance/vx
    m.phase='play'
    m.time=epoch
    m.players.forEach((p,i)=>{p.pos.set(30+i%11*3,0,p.team?-26:26);p.stun=9})
    m.owner=m.target=-1
    m.possession=m.kickerTeam=0
    m.lastTouch=9
    m.flight=.12
    m.shot=true
    m.ball.p.set(x-d*distance,y,z)
    m.ball.v.set(d*vx,4.905*t,0)
    m.shotOrigin.copy(m.ball.p)
    const p=m.players[14]
    p.stun=0
    const actor=byNumber.get(p.number)
    actor.group.visible=true
    probe??=surfaceProbe(actor,p.number,scene)
    let f,owed=0,peak=0,joint='',prev
    const row={hz,vx,angle,y,z,frames:0}
    const surface=actor.deflector
    const timed={
      normal:surface.normal,
      sweep(...args) {
        const then=performance.now(), intersection=surface.sweep(...args)
        timings.push(performance.now()-then)
        return intersection
      },
      stop(t) { surface.stop(t) }
    }
    while (m.phase==='play' && m.time-epoch<t+.24) {
      if(row.mm==null) {
        p.vel.setScalar(0)
        p.pos.set(x,0,0)
        p.face.set(-d*Math.cos(angle),0,Math.sin(angle))
      }
      m.tickSounds.length=0
      const old=m.time
      const prior=m.ball.v.clone()
      owed=stepPicture(m,owed,1/hz,neutral,()=>{})
      f=view.capture(m,f)
      const r=f.runners[p.i]
      actor(-1.3,{...r,clock:f.time,watch:f.ball,idle:1-Math.min(1,r.pace/2.9),
        lead:m.owner===p.i,seed:f.seed,load:r.tackle})
      surface.track(f.time,r.at)
      m.deflectors[p.i]=timed
      row.frames++
      if (prev) actor.pose.bones.forEach((b,i)=>{
        if(/UpperArm|Forearm|Hand|Head|Spine|Calf|Foot|Thigh/.test(b.name)){
          const step=prev[i].angleTo(b.quaternion)*180/Math.PI/((m.time-old)*60)
          if(step>peak){peak=step;joint=b.name;row.peakAt=rnd(m.time-epoch)}
        }
        prev[i].copy(b.quaternion)
      })
      else prev=actor.pose.bones.map(b=>b.quaternion.clone())
      if(row.mm==null&&m.lastTouch===p.i) {
        const skin=probe(f.ball,p.face,r.at)
        const rel=f.ball.clone().sub(r.at)
        Object.assign(row,{mm:rnd(skin.gap*1000),part:skin.nearest,side:r.blockSide,at:rnd(m.time-epoch),
          speedIn:rnd(prior.length()),speedOut:rnd(f.velocity.length()),alongNormal:rnd(f.velocity.clone().sub(r.vel).dot(surface.normal)),
          offset:[rel.dot(p.face),rel.x*p.face.z-rel.z*p.face.x,rel.y].map(rnd)})
      }
    }
    rows.push({...row,peak:rnd(peak),joint})
    epoch+=1.5
  }
  timings.sort((a,b)=>a-b)
  return {rows, calls:timings.length, median:timings[Math.floor(.5*timings.length)],
    p95:timings[Math.floor(.95*timings.length)], p99:timings[Math.floor(.99*timings.length)],
    longest:timings.at(-1)}
}
