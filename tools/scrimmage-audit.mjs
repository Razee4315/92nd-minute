// Test the same collisions repeatedly with the other 21 players present.
// Poses are computed for the people near the ball, without rasterising
// thousands of identical distant shirts. live-audit checks the rendered game.
export async function auditScrimmage({seed,hz,spacing,cadence,capture=false,followAt}) {
  const paths=performance.getEntriesByType('resource').map(x=>x.name)
  const load=name=>import(paths.find(path=>path.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
  const [{byNumber},{scene},{Match,neutral},view,{stepPicture},{reviewCue},{crush},{surfaceProbe}]=await Promise.all([
    ...['arena','stage','match','matchView','matchStep','review','strike'].map(load),import('/tools/surface-probe.mjs')])
  const probes=new Map(),history=new Map()
  const {smooth}=await load('play')
  const rates=cadence??[hz]
  if(!rates.length||rates.some(r=>!Number.isFinite(r)||r<15||r>144))throw Error('Invalid frame rate')
  const stats={seed,hz,cadence,spacing,frames:0,samples:0,touches:[],jumps:[],peaks:{},
    chestRecovery:{frames:0,overlaps:[]}}
  const m=new Match(2,1,'4-3-3',true,false,seed)
  m.scenes=true
  m.surface=seed%2===0?'soil':'grass'
  const v=()=>m.ball.p.clone()
  const round=n=>Math.round(n*1000)/1000
  const at=v()
  let owed=0,s
  while(m.phase!=='full' && stats.frames<360*hz) {
    if(m.phase==='interval')m.secondHalf()
    if(m.phase==='goal' && m.timer>3.12)m.resumeGoal()
    m.tickSounds.length=0
    owed=stepPicture(m,owed,1/rates[stats.frames%rates.length],neutral,()=>{})
    const cue=reviewCue(m,s)
    s=view.capture(m,s)
    const {drawAt,rivals}=packPlay(s,spacing && !m.incident && s.goal<0?1:0)
    stats.frames++
    if(m.phase==='goal'||m.incident||m.dead)continue
    for(let i=0;i<22;i++) {
      const r=s.runners[i],p=m.players[i],n=r.number,dist=r.at.distanceToSquared(s.ball)
      const hit=i===cue?.by && ['play','touch','shot','save'].includes(cue?.kind)
      // A keeper can read height and set the feet well before a shot
      // reaches the last six metres. Include the full approach in his pose.
      if(!hit && dist>(p.role?36:441) && Math.abs(r.kicking)>.45 && Math.abs(r.claiming)>.4){
        m.deflectors[i]=undefined
        continue
      }
      const actor=byNumber.get(n)
      actor.group.visible=true
      const prev=history.get(n)
      const dt=s.time-(prev?.time??-1)
      // One picture on a slow phone may span four physics ticks, plus
      // time carried over from preserving the exact previous impact.
      const nearby=prev?.step===stats.frames-1 && dt>0.001 && dt<=1.22/15+1e-6 && prev.at.distanceTo(r.at)<.8
      const pose={...r,at:drawAt[i],clock:s.time,watch:s.ball,idle:1-smooth(r.pace/2.9),
        velocity:s.owner<0?s.velocity:undefined,
        lead:m.owner===i,seed:s.seed,load:r.tackle,approach:s.owner<0&&(m.target===i||i===m.control&&m.receiving)?1:0,
        shotLoad:m.owner===i&&m.charge>=0?m.power:0,
        ballTarget:r.holding?s.ball:undefined,rival:rivals[i]<0||dist>=30?undefined:drawAt[rivals[i]],
        goalkeeping:p.role||(!r.holding&&i===m.owner)?undefined:{dive:r.dive,height:r.height,recovery:r.recovery,due:r.diveDue,full:r.diveFull}}
      actor(-1.3,pose)
      m.deflectors[i]=p.role && dist<36 && (m.shot || m.pending) ? actor.deflector.track(s.time, r.at) : undefined
      const bones=actor.pose.bones
      const track=prev??{at:v(),values:bones.map(b=>b.quaternion.clone()),row:[],tape:[]}
      if(capture){
        if(!nearby)track.tape.length=0
        const frame={...pose,at:pose.at.clone(),vel:pose.vel.clone(),watch:s.ball.clone(),velocity:s.velocity.clone(),carried:s.owner>=0,
          face:p.face.clone(),rival:pose.rival?.clone(),ballTarget:pose.ballTarget?.clone()}
        track.tape.push(frame)
        if(track.tape.length>Math.ceil(hz*1.2))track.tape.shift()
      }
      let peak=0,joint=''
      for(let j=0;j<bones.length;j++) {
        const q=bones[j].quaternion,name=bones[j].name
        if(nearby&& /Thigh|Calf|Foot|Toe|UpperArm|Forearm|Hand|Spine|Neck|Head|Pelvis/.test(name)){
          const a=track.values[j].angleTo(q)*180/Math.PI/(dt*60)
          if(a>peak){peak=a;joint=name}
          if(a>(stats.peaks[name]??0))stats.peaks[name]=round(a)
        }
        track.values[j].copy(q)
      }
      stats.samples++
      track.time=s.time
      track.step=stats.frames
      track.at.copy(r.at)
      const d=at.copy(s.ball).sub(r.at)
      const ahead=d.dot(p.face),side=d.x*p.face.z-d.z*p.face.x
      const aside=drawAt[i].distanceTo(r.at)
      const motion=[
        s.time,r.pace,r.heading,ahead,side,d.y,aside,r.kicking,r.claiming,peak,
        p.face.dot(p.vel),r.slide,r.tackle,r.trap,r.blocking,r.header,r.dive
      ].map(round)
      if(!nearby)track.row.length=0
      const arms=p.role?undefined:['L_Hand','R_Hand','L_UpperArm','R_UpperArm'].flatMap(joint=>
        actor.group.getObjectByName('_'+joint).getWorldPosition(v()).sub(s.ball).toArray().map(round))
      track.row.push([...motion,r.claim,s.owner===i,joint,...(arms?[r.saveContact,r.recovery,r.diveDue,r.diveFull,...arms]:[])])
      if(track.row.length>7)track.row.shift()
      history.set(n,track)
      // A good first frame can still lead to a face clipping the ball
      // as the player accelerates. Keep these frames out of touch counts.
      if(capture && !hit && i===s.owner && r.claim==='chest' && r.claiming>.001 && r.claiming<.26 && r.kicking>.25){
        if(!probes.has(n))probes.set(n,surfaceProbe(actor,n,scene))
        const skin=probes.get(n)(s.ball,p.face,r.at)
        const check=stats.chestRecovery
        check.frames++
        if (followAt !== undefined && Math.abs(followAt-s.time) < .0005) {
          stats.follow={seed,at:round(s.time),i,n,name:'Recovery',mm:round(1000*skin.gap),tape:[...track.tape]}
        }
        if(skin.gap<-.015)check.overlaps.push({at:round(s.time),i,n,age:round(r.claiming),
          mm:round(1000*skin.gap),part:skin.nearest,tape:[...track.tape]})
      }
      if(!hit && peak<44)continue
      const entry={at:round(s.time),i,n,aside:round(aside),rival:rivals[i],joint,peak:round(peak),
        k:round(r.kicking),claim:round(r.claiming),type:r.claim,owner:s.owner,held:m.held,
        offset:[ahead,side,s.ball.y].map(round),speed:round(s.velocity.length()),row:[...track.row]}
      if(peak>=44)stats.jumps.push({...entry,tape:capture?[...track.tape]:undefined})
      if(!hit)continue
      if(!probes.has(n))probes.set(n,surfaceProbe(actor,n,scene,{gloves:!p.role}))
      const power=Math.max(.18,Math.min(1,s.velocity.length()/24))
      const skin=probes.get(n)(s.ball,p.face,r.at,s.velocity,crush(Math.abs(r.kicking))*power)
      const strike=r.strikePlan
      stats.touches.push({...entry,name:cue.name,mm:round(skin.gap*1000),part:skin.nearest,plan:strike,
        gloves:skin.gloves?.map(d=>round(1000*d)),
        tape:capture&&(peak>=40||Math.abs(skin.gap)>.006||['Thigh','Chest','Slide','Block'].includes(cue.name))?[...track.tape]:undefined,
        place:r.at.toArray().map(round),direction:r.heading,boot:r.kickFoot,style:r.kickStyle,
        legs:[skin.L,skin.R].map(k=>[...k.ankle,...k.toe].map(round))})
    }
  }
  if(m.phase!=='full')throw Error('Match stuck at '+m.time)
  return {...stats,stats:m.stats}
}
