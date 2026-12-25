// Play captured player and ball inputs back through the live skeleton.
// No ball moves or animation corrections happen in this harness.
export async function playCases({cases,photo,size}) {
  const paths=performance.getEntriesByType('resource').map(x=>x.name)
  const load=name=>import(paths.find(path=>path.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
  const [{squad,byNumber,referee,gameBall},{camera,renderer,scene},{crush},{surfaceProbe}]=await Promise.all([
    ...['arena','stage','strike'].map(load),import('/tools/surface-probe.mjs')])
  const probes=new Map()
  const round=x=>Math.round(1000*x)/1000
  const rows=[]
  const sheet=document.createElement('canvas'),ctx=sheet.getContext('2d')
  if(photo){
    camera.aspect=1
    camera.near=.03
    renderer.setPixelRatio(1)
    renderer.setSize(Math.max(366,size),Math.max(366,size),false)
    referee.group.visible=false
    squad.forEach(actor=>actor.group.visible=false)
    scene.traverse(o=>{
      const u=o.material?.uniforms
      if ((u && (u.uStrokeBoost || u.uTrail || u.uHead)) ||
          (o.renderOrder>=2&&o.material?.transparent&&o.material?.depthWrite===false&&!o.material?.map)) o.visible=false
    })
  }
  const vector=o=>camera.position.clone().copy(o)
  let elapsed=0
  for(const c of cases) {
    const actor=byNumber.get(c.n)
    actor.group.visible=true
    if(!probes.has(c.n))probes.set(c.n,surfaceProbe(actor,c.n,scene))
    const frame=c.tape.at(-1)
    const tag=c.name+'  '+Math.round(c.seed*10)/10+'   '+c.at+' s'
    const tail=Math.min(c.tape.length,6)
    const bones=actor.pose.bones, last=bones.map(b=>b.quaternion.clone())
    let gap,part,turf,joint,maximum=0,image
    const samples=[]
    const angle=frame.heading+Math.sign((frame.watch.x-frame.at.x)*Math.cos(frame.heading)-(frame.watch.z-frame.at.z)*Math.sin(frame.heading)||1)*1.04
    if(photo){
      sheet.width=size*tail
      sheet.height=size*2
    }
    for(const [i,p] of c.tape.entries()) {
      for(const field of ['at','watch','velocity','ballTarget','face','rival'])if(p[field])p[field]=vector(p[field])
      const ballVelocity=p.velocity
      if(p.carried) p.velocity=undefined
      // Make discontinuous test cases start with fresh motion state.
      if(!i)actor(-1.3,{...p,clock:p.clock-1})
      actor(-1.3,p)
      p.velocity=ballVelocity
      const f=i+tail-c.tape.length
      const dt=i?p.clock-c.tape[i-1].clock:0
      let worst=0,which=''
      for(const [k,b] of bones.entries()) {
        if(dt&&/Thigh|Calf|Foot|Toe|UpperArm|Forearm|Hand|Spine|Neck|Head|Pelvis/.test(b.name)){
          const step=last[k].angleTo(b.quaternion)*180/Math.PI/(dt*60)
          if(step>worst){worst=step;which=b.name}
        }
        last[k].copy(b.quaternion)
      }
      if(f<0)continue
      if(worst>maximum){joint=which;maximum=worst}
      const power=Math.max(.18,Math.min(1,p.velocity.length()/24))
      const r=probes.get(c.n)(p.watch,p.face,p.at,p.velocity,crush(Math.abs(p.kicking))*power)
      gap=round(r.gap*1000);part=r.nearest;turf=round(Math.min(...r.low)*1000)
      samples.push({t:round(p.clock),gap,part,turf,joint:which,step:round(worst),
        claim:p.claim,claiming:round(p.claiming),height:round(p.watch.y),ahead:round(p.watch.clone().sub(p.at).dot(p.face))})
      if(!photo)continue
      gameBall(p.watch,camera.quaternion.clone().identity(),-1)
      for(let j=0;j<2;j++) {
        const focus=p.at.clone().lerp(p.watch,j?.98:.3)
        focus.y=j?Math.max(.26,p.watch.y):.87
        const facing=j?angle-.9:angle
        const dist=j?1.32:3.29
        camera.position.set(focus.x+Math.sin(facing)*dist,focus.y+(j?.41:.59),focus.z+Math.cos(facing)*dist)
        camera.fov=j?34:39
        camera.lookAt(focus)
        camera.updateProjectionMatrix()
        camera.updateMatrixWorld()
        renderer.render(scene,camera)
        ctx.drawImage(renderer.domElement,f*size,j*size,size,size)
      }
      const x=f*size
      ctx.fillStyle='rgba(0,17,28,.85)'
      ctx.fillRect(x,0,size,24)
      ctx.fillRect(x,2*size-24,size,24)
      ctx.fillStyle=i===c.tape.length-1?'#8ff5b5':'white'
      ctx.font='bold 13px sans-serif'
      ctx.fillText(f===0?tag:round(p.clock)+' s',x+8,16)
      ctx.fillText(part+'  '+gap.toFixed(1)+' mm',x+8,2*size-7)
    }
    if(photo)image=sheet.toDataURL('image/jpeg',.945).split(',')[1]
    actor.group.visible=false
    elapsed+=c.tape.length
    rows.push({name:c.name,seed:c.seed,at:c.at,prev:c.mm,n:c.n,gap,part,joint,max:round(maximum),samples,image})
  }
  return {rows,elapsed}
}
