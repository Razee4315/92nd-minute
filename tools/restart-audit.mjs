// The open-play kick audit cannot cover a stationary ball and all the
// run-ups. Use match clocks and real frame pacing, then measure the actor
// with the same inputs that the match renderer sees.
export async function auditRestarts({rates=[15,24,30,45,60,90]}) {
  const paths=performance.getEntriesByType('resource').map(x=>x.name)
  const load=name=>import(paths.find(path=>path.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
  const [{byNumber},{scene},{Match,neutral},view,{stepPicture},{crush},{surfaceProbe}]=await Promise.all([
    ...['arena','stage','match','matchView','matchStep','strike'].map(load),import('/tools/surface-probe.mjs')])
  const rows=[], probes=new Map()
  const scenarios=[
    ['Kick-off',52.5,0,'pass'],['Corner',104.7,-33.67,'lob'],['Corner',104.7,33.67,'pass'],
    ['Penalty',94,0,'shot'],['Free kick',79,9,'shot'],['Free kick',60,-21,'pass'],
    ['Goal kick',99.5,6,'lob'],['Offside',59,-6,'pass'],
  ]
  let epoch=10
  for(const hz of rates) for(const team of [0,1]) for(const [kind,x,z,action] of scenarios) {
    const m=new Match(4,1,'4-3-3',false,false,1)
    const d=m.dir(team)
    m.time=epoch
    m.scenes=true
    m.resetKick(team)
    if(kind!=='Kick-off') {
      const right=kind==='Goal kick'?d<0:d>0
      m.begin(kind,team,right?x:105-x,z*d)
    }
    const p=m.holder, q=m.players[team*11+6]
    const seen=[p]
    if(kind==='Kick-off' && q!==p)seen.push(q)
    for (const player of seen) {
      const actor=byNumber.get(player.number)
      actor.group.visible=true
      if(!probes.has(player.number))probes.set(player.number,surfaceProbe(actor,player.number,scene))
    }
    const row={hz,team,kind,action,shirt:p.number,peak:0,rootMax:0,frames:0}
    let last=null, f
    const observe=()=>{
      f=view.capture(m,f)
      row.frames++
      for(const player of seen){
        const actor=byNumber.get(player.number)
        const r=f.runners[player.i]
        actor(-1.3,{...r,clock:f.time,watch:f.ball,idle:1-Math.min(1,r.pace/2.9),
          lead:m.owner===player.i,seed:f.seed,load:r.tackle,approach:m.target===player.i?1:0})
        if(player===p) {
          if (last && f.time>=epoch) {
            const step=p.pos.distanceTo(last.pos)/(f.time-last.t)
            row.rootMax=Math.max(row.rootMax,step)
            actor.pose.bones.forEach((b,i)=>{
              const angle=last.q[i].angleTo(b.quaternion)*180/Math.PI
              if(angle>row.peak) {row.peak=angle;row.at=m.time-p.kick;row.joint=b.name}
              last.q[i].copy(b.quaternion)
            })
          }
          if(!last) last={q:actor.pose.bones.map(b=>b.quaternion.clone()),pos:p.pos.clone()}
          last.pos.copy(p.pos)
          last.t=f.time
        }
      }
    }
    for(let i=Math.ceil(.3*hz);i>=0;i--) {m.time=epoch-i/hz;observe()}
    const dir=p.face.clone().set(d,0,0)
    if(kind==='Corner')dir.set(-d*.42,0,-Math.sign(z*d)).normalize()
    m.aim=team?-1.6:1.7
    if(m.duel) m.think(p)
    else m.kick(action,dir,.65,!!team,kind==='Kick-off'?q.i:-1)
    if(!m.pending)throw Error('No delivery '+kind)
    row.wind=m.pending.wind
    const start=p.pos.clone()
    row.snap=start.distanceTo(last.pos)
    let owed=0,follow=-1
    for(let j=0;j<Math.ceil(hz*2);j++) {
      owed=stepPicture(m,owed,1/hz,neutral,()=>{})
      observe()
      if(m.time===m.strikeAt) {
        const probe=probes.get(p.number)
        const comp=crush(0)*Math.min(1,Math.max(.18,m.ball.v.length()/24))
        const scan=probe(m.ball.p,p.face,p.pos,m.ball.v,comp)
        row.mm=scan.clearance[p.kickFoot]*1000
        row.other=scan.clearance[1-p.kickFoot]*1000
        row.body=p.pos.toArray()
        row.mask=!!p.strikePlan
        row.face=p.face.toArray()
        row.ball=m.ball.p.toArray()
        row.angle=p.face.angleTo(m.ball.v.clone().setY(0))*180/Math.PI
        follow=0
      }
      if(follow>=0) {
        follow+=1/hz
        if(kind==='Kick-off' && m.owner===q.i) {
          const r=probes.get(q.number)(m.ball.p,q.face,q.pos)
          row.receiver=r.gap*1000
          row.touch=q.claim
          row.receivedBy=r.nearest
          row.rx=q.pos.toArray()
          row.rf=q.face.toArray()
          row.rb=m.ball.p.toArray()
          break
        }
        if(follow>(kind==='Kick-off'?1:.34))break
      }
    }
    if(row.mm===undefined)throw Error('No contact '+JSON.stringify(row))
    rows.push(row)
    epoch+=5
  }
  return rows
}
