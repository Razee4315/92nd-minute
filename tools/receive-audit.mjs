// Measure the skinned receiving foot at the actual match change of possession.
// Include release of the stick and carrying the old pass direction through it.
export async function auditReceipts({rates,angles,actions}) {
  const paths=performance.getEntriesByType('resource').map(x=>x.name)
  const load=name=>import(paths.find(path=>path.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
  const [{byNumber},{scene},{Match,neutral},view,{stepPicture},{surfaceProbe}]=await Promise.all([
    ...['arena','stage','match','matchView','matchStep'].map(load),import('/tools/surface-probe.mjs')])
  const rows=[]
  const actor=byNumber.get(10), probe=surfaceProbe(actor,10,scene)
  actor.group.visible=true
  let epoch=2
  for(const hz of rates)for(const type of actions)for(const [initial,sideways] of [[0,0],[5,0],[0,5],[-3,0]])for(const keep of [false,true])for(let index=0;index<angles;index++){
    const m=new Match(4,1)
    const angle=index*Math.PI*2/angles
    const dist=[6,12,19,29][index%4], power=[.35,.65,.95][index%3]
    m.phase='play'
    m.surface=index%2?'grass':'soil'
    m.time=epoch
    m.owner=m.control=m.lastTouch=6
    m.possession=0
    const dir=m.holder.face.clone().set(Math.cos(angle),0,Math.sin(angle))
    const perp=dir.clone().set(-dir.z,0,dir.x)
    for(const p of m.players) {
      p.pos.set(p.team?100:4,0,p.i*2.6-28)
      if(p.role) p.stun=100
    }
    const r=m.players[9], p=m.holder
    r.stun=p.stun=0
    p.pos.set(51,0,0).addScaledVector(dir,-dist/2)
    r.pos.copy(p.pos).addScaledVector(dir,dist)
    p.face.copy(dir)
    r.vel.copy(dir).multiplyScalar(initial).addScaledVector(perp,sideways)
    r.face.copy(r.vel.lengthSq()>.01?r.vel:dir).normalize()
    m.ball.p.copy(p.pos).addScaledVector(dir,.5).setY(.11)
    const input={...neutral,x:dir.x,z:dir.z}
    if (type==='marked') {
      const marker=m.players[15]
      marker.stun=0
      marker.face.copy(dir).negate()
      marker.pos.copy(r.pos).addScaledVector(dir,1.48).addScaledVector(perp,index%2?-.45:.45)
      if(initial>0)marker.vel.copy(dir).multiplyScalar(initial*.71)
      const duration=dist<10?.035:dist<14?.12:.24
      for(let n=0;n<Math.max(1,Math.round(duration*hz));n++)m.tick(1/hz,{...input,offer:r.i})
    }
    m.press(type==='marked'?'pass':type,input,'normal',power)
    if(m.target!==r.i) throw Error('wrong target!')
    const row={hz,type,initial,sideways,keep,index,dist,power,frames:0,peak:0,history:[]}
    let f,owed=0,impact=0,prev,peakAt=0
    while(m.time-epoch<5&&m.phase==='play'&&(!impact||m.time-impact<.21)) {
      owed=stepPicture(m,owed,1/hz,keep||m.owner===6?input:neutral,()=>{})
      row.frames++
      f=view.capture(m,f)
      const runner=f.runners[r.i]
      actor(-1.3,{...runner,clock:f.time,watch:f.ball,idle:1-Math.min(1,runner.pace/2.9),
        lead:m.owner===r.i,seed:f.seed,load:runner.tackle,approach:m.target===r.i?1:0})
      const close=m.ball.p.distanceTo(r.pos)<3.5||impact
      let peak=0
      if (prev) {
        actor.pose.bones.forEach((b,i)=>{
          if(close && /Thigh|Calf|Foot/.test(b.name)) {
            const step=prev[i].angleTo(b.quaternion)*180/Math.PI
            peak=Math.max(peak,step)
            if(step>row.peak){row.peak=step;peakAt=m.time;row.bone=b.name}
          }
          prev[i].copy(b.quaternion)
        })
      } else prev=actor.pose.bones.map(b=>b.quaternion.clone())
      if(close&&!impact) {
        const rel=m.ball.p.clone().sub(r.pos)
        row.history.push([m.time,runner.claim,runner.claiming,rel.dot(r.face),rel.x*r.face.z-rel.z*r.face.x,rel.y,peak])
      }
      if(!impact&&m.owner===r.i) {
        impact=m.time
        const scan=probe(m.ball.p,r.face,r.pos)
        row.mm=scan.gap*1000
        row.clear=scan.clearance.map(x=>1000*x)
        row.part=r.claim
        row.boneAt=scan.nearest
        const rel=m.ball.p.clone().sub(r.pos)
        row.h=rel.y
        row.rel=[rel.dot(r.face), rel.x*r.face.z-rel.z*r.face.x]
        row.pos=scan.pos
        row.face=scan.face
        row.ball=m.ball.p.toArray()
        row.left=scan.L.ankle
        row.right=scan.R.ankle
        row.spine=scan.spine
        row.knees=[scan.L.knee,scan.R.knee]
      }
    }
    if(!impact&&type==='marked'&&m.owner>=11) {
      rows.push({...row,intercepted:true})
      epoch+=7
      continue
    }
    if(!impact)throw Error('Incoming ball lost '+JSON.stringify(row))
    row.at=peakAt-impact
    row.history=row.history.slice(-Math.ceil(.27*hz)).map(([now,part,...v])=>[Math.round((now-impact)*1000),part,...v.map(x=>Math.round(x*1000))])
    rows.push(row)
    epoch+=7
  }
  return rows
}
