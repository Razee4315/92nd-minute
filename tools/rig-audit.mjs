// Invoked in the running WebGL match by lookbook.mjs. Only the time and
// action inputs are scripted. The rig, CPU probe and GPU buffers are real.
export async function auditPlayers() {
  const source = performance.getEntriesByType('resource').map(r=>r.name)
  const load = name=>import(source.find(url=>url.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
  const [arena,batch,stage,roster,weather] = await Promise.all(['arena','playerBatch','stage','rosterIdentities','weatherView'].map(load))
  const {squad,byNumber,featuredReady,setKits}=arena
  const {scene,renderer,camera}=stage
  const ok=(value,msg)=>{if (!value) throw Error(msg)}
  const vec=()=>camera.position.clone().set(0,0,0)
  const testAt=vec().set(51,0,-7), gaze=vec(), a=vec(), b=vec()
  const probeBody=scene.getObjectByName('players-body-0').geometry
  const names=['_Neck','_Head','_MJaw','_REye','_Spine','_Spine1','_Spine2','_Pelvis',
    ...['L_','R_'].flatMap(s=>['Thigh','Calf','Foot','Toe0','Clavicle','UpperArm','Forearm','Hand'].map(n=>'_'+s+n))]
  const results=[]
  const max=(p,val,key)=>{p[key]=Math.max(p[key]??0,val)}
  const read=(geo,i)=>a.fromBufferAttribute(geo.attributes.position,i).toArray().join('/')
  const indices=new Map()
  const sole=[]
  for(let i=0;i<probeBody.attributes.position.count;i++){
    const p=probeBody.attributes.position
    if(p.getY(i)>1.48) indices.set(read(probeBody,i),i)
    if(p.getY(i)<.115)sole.push(i)
  }
  function skinned(g,i,matrices,dest){
    const {position:p,skinIndex:j,skinWeight:w}=g.attributes
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    dest.set(0,0,0)
    let sum=0
    for(let k=0;k<4;k++){
      const weight=w.getComponent(i,k),at=j.getComponent(i,k)*16
      if(!weight) continue
      sum+=weight
      const r=matrices
      dest.x+=(r[at]*x+r[at+4]*y+r[at+8]*z+r[at+12])*weight
      dest.y+=(r[at+1]*x+r[at+5]*y+r[at+9]*z+r[at+13])*weight
      dest.z+=(r[at+2]*x+r[at+6]*y+r[at+10]*z+r[at+14])*weight
    }
    return dest.multiplyScalar(1/sum)
  }
  camera.fov=36
  camera.position.copy(testAt).add(vec().set(1.7,1.37,3.5))
  camera.lookAt(testAt.clone().setY(1))
  camera.updateProjectionMatrix()
  renderer.setPixelRatio(1)
  renderer.setSize(320,320,false)
  squad.forEach(o=>o.group.visible=false)
  arena.referee.group.visible=false
  let baseTime=100
  // Multiple queued loads can complete in either order. Only the last
  // selected pairing is allowed to own a shirt.
  for(let i=5;i>=0;i--)setKits(i,(i+1)%6,false)
  await featuredReady()
  for(const id of [10,-20])for(let i=0;i<6;i++){
    setKits(id>0?i:(i+1)%6,id>0?(i+1)%6:i,id<0)
    await featuredReady()
    const {name,mesh}=roster.featuredPlayers[i]
    const actor=byNumber.get(id)
    actor.group.visible=true
    const probe=actor.group.getObjectByName('kit-'+id)
    const sk=probe.skeleton, bones=sk.bones
    ok(bones.length===81,name+' incomplete rig')
    const joints=new Map(bones.map((b,k)=>[b.name,k]))
    for(const key of names)ok(joints.has(key),name+' missing '+key)
    const head=scene.getObjectByName('players-'+mesh+'-0').geometry
    const rim=[]
    for(let k=0;k<head.attributes.position.count;k++){
      const q=indices.get(read(head,k))
      if(q!==undefined)rim.push([q,k])
    }
    ok(new Set(rim.map(r=>r[0])).size===22,name+' does not share the neck ring')
    const stats={name,id,bones:bones.length,frames:0,worstSeamMM:0,segmentDriftMM:0,maxStepDegrees:0,worstFloorMM:0,detailSwitches:0}
    const lengths=[],last=bones.map(b=>b.quaternion.clone())
    const bonePos=bones.map(vec)
    const motion=new Set()
    weather.clearPrints()
    const prints=scene.getObjectByName('Footprints').geometry.getAttribute('spot')
    let stamped=0
    const zero=vec()
    const at=testAt.clone()
    const dt=1/60
    let phase=.3
    for(let f=0;f<480;f++) {
      const t=f*dt, heading=1.3*Math.sin(1.84*t)
      const pace=t<.6?0:t<1.4?(t-.6)*8.7:t<2.4?7.1:t<3?7.1-(t-2.4)*8:t<6?2.3:t<6.6?2.3*(6.6-t)/.6:0
      phase+=dt*(.57+.52*Math.sqrt(pace))
      at.x+=Math.sin(heading)*pace*dt
      at.z+=Math.cos(heading)*pace*dt
      gaze.copy(at).add(zero.set(2*Math.sin(3*t),.11,3*Math.cos(t)))
      const action=t>6.68?{perform:'pump',performTime:t-6.68,zeal:1}:
        t>5.1?{header:t-5.65}:t>4.27?{claim:'foot',claiming:t-4.68,approach:1}:
        t>3.18?{kicking:t-3.82,kickFoot:0,kickStyle:1,strikeHeight:.11}:
        t>2.31?{kicking:t-2.93,kickFoot:1,kickStyle:0,strikeHeight:.11}:{}
      const light=(f>=64 && f<93)||(f>=121 && f<=150)||(f>212 && f<252)
      actor(-1.3,{at,clock:baseTime+t,cycle:phase,heading,pace,watch:gaze,bank:Math.sin(2.7*t)*.24,
        idle:Math.max(0,1-pace/2.9),light,far:light,seed:1.2,lead:!action.header,...action})
      actor.group.updateMatrixWorld(true)
      sk.update()
      for(let k=0;k<bones.length;k++){
        const bone=bones[k],pos=bonePos[k].setFromMatrixPosition(bone.matrixWorld)
        ok(Number.isFinite(pos.lengthSq())&&Math.abs(bone.quaternion.lengthSq()-1)<.002,name+' unstable '+bone.name+' frame '+f)
        const parent=joints.get(bone.parent.name)
        if(k>1 && parent!==undefined){
          const length=pos.distanceTo(bonePos[parent])
          if(!f)lengths[k]=length
          max(stats,Math.abs(lengths[k]-length)*1000,'segmentDriftMM')
        }
        if(f && names.includes(bone.name)){
          const deg=bone.quaternion.angleTo(last[k])*180/Math.PI
          const part=f<139?'run':f<193?'pass':f<256?'shot':f<306?'receive':f<401?'header':'cheer'
          const peak=part+'Degrees'
          if(deg>(stats[peak]??0)){
            stats[peak]=deg
            stats[part+'Step']=bone.name+'@'+f
          }
          if(deg>stats.maxStepDegrees){
            stats.maxStepDegrees=deg
            stats.maxStepBone=bone.name
            stats.maxStepFrame=f
          }
          if(deg>.07)motion.add(bone.name)
        }
        last[k].copy(bone.quaternion)
      }
      for(const [bi,hi] of rim) {
        skinned(probeBody,bi,sk.boneMatrices,a)
        skinned(head,hi,sk.boneMatrices,b)
        max(stats,1000*a.distanceTo(b),'worstSeamMM')
      }
      const floors=[1,1]
      for(const v of sole) {
        const side=probeBody.attributes.position.getX(v)>0?0:1
        floors[side]=Math.min(floors[side],skinned(probeBody,v,sk.boneMatrices,a).y)
      }
      const floor=Math.min(...floors)
      weather.tread(0,at,heading,actor.pose.feet,pace,false,baseTime+t)
      for(let j=0;j<2;j++) {
        const part=j?'_R_':'_L_',ankle=bonePos[joints.get(part+'Foot')],toe=bonePos[joints.get(part+'Toe0')]
        const {print,occlusion}=actor.pose.feet[j]
        const along=.065*actor.pose.root.scale.x/Math.max(.01,Math.hypot(toe.x-ankle.x,toe.z-ankle.z))
        const dist=Math.hypot(ankle.x+(toe.x-ankle.x)*along-occlusion.position.x,ankle.z+(toe.z-ankle.z)*along-occlusion.position.z)
        max(stats,dist*1000,'shadowMM')
        if(Math.min(floors[j],print.clearance)<.015)max(stats,Math.abs(floors[j]-print.clearance)*1000,'soleErrorMM')
      }
      while(Math.abs(prints.getW(stamped)-(baseTime+t))<.001){
        let nearest=Infinity
        for(let j=0;j<2;j++){
          const {x,z}=actor.pose.feet[j].occlusion.position
          if(Math.hypot(prints.getX(stamped)-x,prints.getY(stamped)-z)<.001)nearest=Math.min(nearest,floors[j])
        }
        ok(Number.isFinite(nearest),name+' stamp missed boot '+f)
        max(stats,nearest*1000,'stampHeightMM')
        stamped++
      }
      max(stats,-floor*1000,light?'lightFloorMM':'fullFloorMM')
      if(-floor*1000>stats.worstFloorMM){
        stats.worstFloorMM=-floor*1000
        stats.floorFrame=f
      }
      if(f%60===0) {
        camera.position.copy(at).add(zero.set(1.7,1.37,3.5))
        camera.lookAt(at.clone().setY(1))
        batch.lodBias.value=[.36,1.25,4][f/60%3]
        renderer.render(scene,camera)
        const drawn=[0,1,2].filter(k=>scene.getObjectByName('players-'+mesh+'-'+k)?.visible)
        ok(drawn.length===1,name+' incorrect active mesh or multiple heads')
        ok(drawn[0]===f/60%3,name+' expected LOD '+f/60%3+' saw '+drawn)
        stats.detailSwitches++
      }
      stats.frames++
    }
    ok(motion.size>=18,name+' unanimated limbs')
    stats.stamps=stamped
    ok(stamped>5 && stats.shadowMM<1 && stats.stampHeightMM<9,name+' detached boot shadow or airborne tread '+JSON.stringify(stats))
    ok(stats.worstSeamMM<.01 && stats.segmentDriftMM<.1,name+' unstable skeleton: '+JSON.stringify(stats))
    ok(stats.bones===81 && stats.detailSwitches===8 && stats.worstFloorMM<1 && stats.maxStepDegrees<40,
      name+' missing bones, unstable movement or foot below turf: '+JSON.stringify(stats))
    results.push(stats)
    actor.group.visible=false
    baseTime+=20
  }
  return results
}
