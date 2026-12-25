// Isolated shots through both ends, using live outfield physics and actual
// keeper skins. No mocked decisions, target snaps or post-impact posing.
export async function auditKeepers(rates) {
  const paths=performance.getEntriesByType('resource').map(x=>x.name)
  const load=name=>import(paths.find(path=>path.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
  const [{byNumber},{scene},{Match,neutral},view,{stepPicture},{surfaceProbe}]=await Promise.all([
    ...['arena','stage','match','matchView','matchStep'].map(load),import('/tools/surface-probe.mjs')])
  const rows=[], probes=new Map()
  let epoch=1
  const rnd=x=>Math.round(x*1000)/1000
  for(const hz of rates)for(const side of [1,0])for(const vx of [16,22,29])
    for(const up of [.15,.75,1.34,2.1])for(const across of [-3.2,-2.45,-1.3,-.38,0,.6,1.7,2.65,3.35]){
    const m=new Match(4,1,'4-3-3',false,false,1)
    m.time=epoch
    m.phase='play'
    m.players.forEach((p,i)=>{p.pos.set(30+i%11*3,0,p.team?-26:26);p.stun=9})
    const d=m.dir(1-side), goal=d>0?105:0, keeper=m.players[side*11], number=keeper.number
    keeper.stun=0
    keeper.pos.set(goal-d*1.2,0,0)
    keeper.vel.setScalar(0)
    keeper.face.set(-d,0,0)
    m.owner=-1
    m.lastTouch=(1-side)*11+9
    m.possession=m.kickerTeam=1-side
    m.flight=.4
    m.shot=true
    m.ball.p.set(goal-d*17.4,.3,0)
    m.shotOrigin.copy(m.ball.p)
    const flight=16/vx
    m.ball.v.set(d*vx,(up-.3)/flight+4.905*flight,across/flight)
    const actor=byNumber.get(number)
    actor.group.visible=true
    if(!probes.has(number)) probes.set(number,surfaceProbe(actor,number,scene))
    const probe=probes.get(number)
    let prev, owed=0, peak=0, f, joint='', touch=-9
    const row={hz,side,vx,up,across,frames:0}
    const hist=[]
    while(m.time-epoch<2.4 && m.phase==='play' && (touch<0||m.time-touch<.37)){
      m.tickSounds.length=0
      const old=m.time
      owed=stepPicture(m,owed,1/hz,neutral,()=>{})
      f=view.capture(m,f)
      const r=f.runners[keeper.i]
      actor(-1.3,{...r,clock:f.time,watch:f.ball,idle:1-Math.min(1,r.pace/2.9),
        lead:m.owner===keeper.i,seed:f.seed,load:r.tackle,ballTarget:r.holding?f.ball:undefined,
        goalkeeping:{dive:r.dive,height:r.height,recovery:r.recovery,due:r.diveDue,full:r.diveFull}})
      if(prev) actor.pose.bones.forEach((b,i)=>{
        if(/Clavicle|Shoulder|UpperArm|Forearm|Hand|Head|Spine|Calf|Foot|Thigh/.test(b.name)){
          const step=prev[i].angleTo(b.quaternion)*180/Math.PI/((m.time-old)*60)
          if(step>peak){peak=step;joint=b.name;row.peakAt=rnd(m.time-epoch)}
        }
        prev[i].copy(b.quaternion)
      })
      else prev=actor.pose.bones.map(b=>b.quaternion.clone())
      row.frames++
      if(touch<0){
        const ball=f.ball.clone().sub(r.at), rel=p=>p.clone().sub(f.ball).toArray().map(rnd)
        const at=name=>actor.group.getObjectByName('_'+name).getWorldPosition(ball.clone())
        const rec=[m.time-epoch,-d*ball.x,ball.z,f.ball.y,r.dive,r.diveDue,r.diveFull,r.height,r.recovery]
        hist.push([...rec.map(rnd),...rel(at('L_Hand')),...rel(at('R_Hand'))])
        if(hist.length>6)hist.shift()
        if(m.lastTouch===keeper.i || m.owner===keeper.i){
          touch=m.time
          const skin=probe(f.ball,keeper.face,r.at)
          Object.assign(row,{kind:m.saveKind,mm:rnd(skin.gap*1000),part:skin.nearest,hit:rnd(touch-epoch),
            dive:rnd(r.dive),full:rnd(r.diveFull),offset:[-d*ball.x,ball.z,f.ball.y].map(rnd),hist})
        }
      }
    }
    row.peak=rnd(peak)
    row.joint=joint
    row.end=m.phase
    rows.push(row)
    epoch+=3.5
  }
  return rows
}

// Use actual release commands, a falling ball and the normal camera
// staging. Facing down the other end must give the same quality of fit.
export async function auditPunts(rates) {
  const paths=performance.getEntriesByType('resource').map(x=>x.name)
  const load=name=>import(paths.find(path=>path.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
  const [{byNumber},{scene,camera,renderer},{Match,neutral},view,{stepPicture},{crush},{surfaceProbe}]=await Promise.all([
    ...['arena','stage','match','matchView','matchStep','strike'].map(load),import('/tools/surface-probe.mjs')])
  const rows=[], actor=byNumber.get(1), probe=surfaceProbe(actor,1,scene)
  const round=v=>+v.toFixed(3)
  let epoch=1
  // The action sheets already render the punt. Only measure the pose
  // here, without rasterizing ten thousand identical empty pitches.
  const render=renderer.render
  renderer.render=()=>{}
  try {
  for(const hz of rates)for(const half of [1,2])for(const power of [.19,.65,.95])
    for(const yaw of [-1.05,-.48,0,.48,1.05]){
      const m=new Match(4,1,'4-3-3',false,false,1)
      m.phase='play'
      m.half=half
      m.time=epoch
      m.owner=m.control=m.lastTouch=m.manualKeeper=0
      m.possession=0
      m.keeperAI=false
      m.held=1
      const keeper=m.players[0],d=m.dir(0)
      m.players.forEach((p,i)=>{
        p.pos.set(d>0?30+3*(i%11):75-3*(i%11),0,p.team?-26:26)
        p.stun=p.team?9:0
        p.vel.setScalar(0)
        p.recovery=-1
        p.throwing=p.kick=p.distribute=-9
      })
      keeper.pos.set(d>0?7:98,0,0)
      keeper.face.set(d,0,0)
      keeper.holding=true
      m.ball.p.copy(keeper.pos).addScaledVector(keeper.face,.36).setY(1.14)
      m.ball.v.setScalar(0)
      const row={hz,half,power,yaw,frames:0,peak:0}
      let owed=0,f,started=false
      while (m.time-epoch<1.7) {
        if(!started && m.time-epoch>=.31) {
          m.press('lob',{...neutral,x:d*Math.cos(yaw),z:d*Math.sin(yaw)},'normal',power)
          started=true
        }
        const old=m.time
        m.tickSounds.length=0
        owed=stepPicture(m,owed,1/hz,neutral,()=>{})
        f=view.capture(m,f)
        camera.position.copy(keeper.pos).setY(1.2).addScaledVector(keeper.face,3)
        camera.lookAt(keeper.pos.x,.9,keeper.pos.z)
        camera.updateMatrixWorld(true)
        view.drawMatch(m,f,'Broadcast',neutral,false)
        const k=f.runners[0].kicking
        const speed=f.velocity.length()
        const hit=probe(f.ball,keeper.face,keeper.pos,f.velocity,crush(k)*Math.min(1,Math.max(.18,speed/24)))
        if(m.time-epoch>.15) row.peak=round(Math.max(row.peak,...Object.values(hit.step).map(v=>v/((m.time-old)*60))))
        row.frames++
        if(Math.abs(k)<.00001 && m.lastDelivery==='punt'){
          Object.assign(row,{mm:round(hit.gap*1000),part:hit.nearest,speed:round(speed),
            up:round(f.velocity.y/speed),spot:f.ball.clone().sub(keeper.pos).toArray().map(round)})
        }
        if(row.mm!=null && k>.26)break
      }
      rows.push(row)
      epoch+=4
    }
  } finally {
    renderer.render=render
  }
  return rows
}
