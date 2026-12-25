// Exercise a match pass, shot or volley from a range of existing strides.
// Match chooses the foot, velocity, strike time and target. Measure the
// detailed mesh in the running game independently of the contact solver.
export async function auditStrikes({rates=[60],clubs=6}) {
  const files=performance.getEntriesByType('resource').map(x=>x.name)
  const mod=(name)=>import(files.find(file=>file.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
  const [arena,stage,{Match,neutral},{surfaceProbe},roster,{crush}] = await Promise.all([
    mod('arena'),mod('stage'),mod('match'),import('/tools/surface-probe.mjs'),mod('rosterIdentities'),mod('strike')
  ])
  const {squad,byNumber,setKits,featuredReady}=arena
  const {scene,camera}=stage
  const v=(x=0,y=0,z=0)=>camera.position.clone().set(x,y,z)
  const rows=[]
  squad.forEach(a=>a.group.visible=false)
  let startTime=20
  for(let club=0;club<clubs;club++) {
    const away=(club+3)%6
    setKits(club,away,false)
    await featuredReady()
    const actor=byNumber.get(10)
    actor.group.visible=true
    const skin=surfaceProbe(actor,10,scene)
    const name=roster.featuredPlayers[club].name
    for(const hz of rates) for(const kind of ['pass','through','lob','normal','driven','finesse','chip','low','waist','high']) {
      const high={low:.52,waist:.86,high:1.16}[kind]
      for(const degrees of high?[-54,54]:[-165,-88,-35,0,31,92,167]) {
        const step=1/hz
        const m=new Match(4,1)
        m.phase='play'
        m.time=2
        m.surface=club%2?'grass':'soil'
        m.owner=m.control=m.lastTouch=9
        m.possession=0
        m.held=.65
        const shot=!['pass','through','lob'].includes(kind)
        const power=[.28,.47,.76,.94][(club+Math.abs(degrees))%4]
        const speed=high?1.6:[0,3.3,6.7][club%3]
        const angle=degrees*Math.PI/180
        const d=m.dir(0)
        const sign=club<3?1:-1
        const f=v(d*Math.cos(angle),0,-d*Math.sin(angle)),l=v(f.z,0,-f.x)
        for(const p of m.players) {
          p.pos.set(p.team?d>0?101:4:d>0?4:101,0,3+p.i)
          if (p.role) p.stun=99
        }
        const p=m.holder,r=m.players[8]
        p.stun=r.stun=0
        p.pos.set(d>0?69:36,0,0)
        p.face.copy(f)
        p.vel.copy(f).multiplyScalar(speed)
        r.pos.copy(p.pos).add(v(d*17))
        m.ball.p.copy(p.pos).addScaledVector(f,.51+.027*speed).addScaledVector(l,.123*sign).setY(.11)
        m.ball.v.copy(p.vel).multiplyScalar(1.19)
        const span=high ? .2 : 0
        if(high) {
          const from=v(d*.68,high,-sign*.14*d).add(p.pos)
          m.ball.v.set(d*1.8, -.2, sign*d*5.5)
          m.ball.p.copy(from).addScaledVector(m.ball.v,-span)
          m.ball.p.y+=4.905*span*span
        }
        const q=actor.group.getObjectByName('kit-10')
        const joints=q.skeleton.bones.filter(b=>/_(L|R)_(Thigh|Calf|Foot|UpperArm)|_(Spine2|Head|Pelvis)$/.test(b.name))
        const prev=joints.map(b=>b.quaternion.clone())
        const measurements={name,kind,angle:degrees,power,speed,hz,rootMax:0,maxStep:0,foot:0,frames:0}
        const observe=(time,playerPos,ballPos,pre=false)=>{
          const pace=p.vel.length()
          const k=pre?9:m.time-p.kick
          actor(-1.3,{at:playerPos,clock:startTime+time,heading:Math.atan2(p.face.x,p.face.z),idle:1-Math.min(1,pace/2.9),
            cycle:pre?p.cycle+(time-2)*(.62+.536*Math.sqrt(pace)):p.cycle,pace,watch:ballPos,
            kicking:k,kickStyle:p.kickStyle,kickFoot:p.kickFoot,strikeHeight:p.strikeHeight,strikePlan:p.strikePlan,
            lead:true,seed:.83,shotLoad:pre&&shot ? .3 : 0})
          if (!pre) {
            for(let i=0;i<joints.length;i++){
              const deg=joints[i].quaternion.angleTo(prev[i])*180/Math.PI
              if (deg>measurements.maxStep) {
                measurements.maxStep=deg
                measurements.joint=joints[i].name
                measurements.when=k
              }
            }
          }
          joints.forEach((b,i)=>prev[i].copy(b.quaternion))
          measurements.frames++
        }
        for(let i=Math.ceil(.4*hz);i>=0;i--)observe(2-i*step,p.pos.clone().addScaledVector(p.vel,-i*step),
          m.ball.p.clone().addScaledVector(m.ball.v,-i*step),true)
        m.kick(shot?'shot':kind,v(d),power,false,shot?-1:8,high?'normal':shot?kind:'normal',false,true,high?8:0,false,span)
        const id=p.kickFoot, support=1-id
        measurements.foot=id
        const ankle=actor.group.getObjectByName(id?'_L_Foot':'_R_Foot')
        const before=v()
        let last, planted
        for(let i=0;i<hz;i++) {
          before.copy(p.pos)
          m.tick(step,neutral)
          const k=m.time-p.kick
          if (k<.01)measurements.rootMax=Math.max(measurements.rootMax,p.pos.distanceTo(before)/step)
          observe(m.time,p.pos,m.ball.p)
          const spot=v().setFromMatrixPosition(ankle.matrixWorld)
          if(Math.abs(k)<1e-6){
            const r=skin(m.ball.p,p.face,p.pos)
            const compressed=skin(m.ball.p,p.face,p.pos,m.ball.v,crush(0)*Math.min(1,Math.max(.18,m.ball.v.length()/24)))
            measurements.meshGap=compressed.clearance[id]*1000
            measurements.pelvisY=r['LR'[id]].hip[1]
            measurements.exitYaw=Math.atan2(m.ball.v.x,m.ball.v.z)
            measurements.impactYaw=Math.atan2(p.face.x,p.face.z)
            measurements.style=p.kickStyle
            measurements.height=m.ball.p.y
            measurements.gap=r.clearance[id]*1000
            measurements.second=r.clearance[support]*1000
            measurements.low=r.low[support]*1000
            measurements.touchGround=r.low[id]*1000
            measurements.bend=r['LR'[id]].flex
            measurements.plan=p.strikePlan
            measurements.driftBefore=last?spot.distanceTo(last)*1000:0
            planted=spot
          }else if(planted && measurements.driftAfter===undefined)measurements.driftAfter=spot.distanceTo(planted)*1000
          last=spot
          if(k>.4)break
        }
        if (!Number.isFinite(measurements.gap))throw Error('Missed '+JSON.stringify(measurements))
        if (Math.abs(measurements.meshGap)>3 || Math.abs(measurements.low)>2 || measurements.driftBefore>2 ||
            measurements.touchGround < -2 || measurements.rootMax>10.5) {
          throw Error('Check boot contact and balance '+JSON.stringify(measurements))
        }
        rows.push(measurements)
        startTime+=3
      }
    }
    actor.group.visible=false
  }
  return rows
}
