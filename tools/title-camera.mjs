// A thin-lens camera for the title still. Only the offline art tool takes
// multiple samples. There is no depth-of-field pass during a match.
export async function cover({
  angles=[.393], frames=[-5], width=1920, height=Math.round(width*9/16),
  focus=.712, centre=.819, span=2.36, eye=.47, reach=3.08, aperture=.026, samples=58,
  start=75, z=-9, style='normal', quality=.89, roll=.016, side=1, tint=1, clear=false,
  kit=0, visitor=1, run=.6, power=20, zoom=1.5, orientation:print=1.05, tilt=true, chase=2.9, pack=true,
}={}) {
  const sources=performance.getEntriesByType('resource').map(r=>r.name)
  const module=name=>import(sources.find(path=>path.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
  const [view,stage,arena,{Match,neutral},{football,panels},batch]=
    await Promise.all(['matchView','stage','arena','match','equipment','playerBatch'].map(module))
  const {camera,renderer,scene,lights,skylight}=stage
  arena.setKits(kit,visitor,false)
  await arena.featuredReady()
  const material=panels.children.find(o=>o.material?.map).material
  for(let j=0;j<250 && !material.map?.image?.width;j++) await new Promise(r=>setTimeout(r,20))
  if (!material.map?.image?.width) throw Error('The material is still loading')
  const m=new Match(4,1,'4-3-3',false,false,1)
  const p=m.players[9]
  if(side===-1) m.half=2
  const d=m.dir(0)
  m.time=5
  m.phase='play'
  m.held=1
  m.lastTouch=m.owner=m.control=p.i
  m.possession=0
  const field=x=>d>0?x:105-x
  m.players.forEach((q,i)=>{
    q.pos.set(field(15+((i*13)%53)),0,Math.sin(i*7.8)*23)
    if(i===0||i===11) q.pos.set(field(i===0?5:100),0,0)
    if(i===5) q.pos.set(field(start-12),0,z+6)
    if(i===15) q.pos.set(field(start-4),0,z+chase*d)
    if(i===18) q.pos.set(field(start-7),0,z-5.4*d)
    if(i===13) q.pos.set(field(start-10),0,z+6.5*d)
    q.vel.set(0,0,0)
    q.stun=0
    q.slide=q.fall=q.trap=q.dive=q.tackle=0
    q.height=1
    q.recovery=-1
    q.kick=q.distribute=q.throwing=q.header=-9
  })
  p.pos.set(field(start),0,z)
  p.vel.set(3.4*d,0,run)
  p.face.copy(p.vel).normalize()
  m.ball.p.set(p.pos.x+p.face.x*.5-p.face.z*.1,.11,p.pos.z+p.face.z*.5+p.face.x*.1)
  m.ball.v.copy(p.vel)
  const vector=(x=0,y=0,z=0)=>p.pos.clone().set(x,y,z)
  const photos={}
  batch.lodBias.value=.35
  camera.near=.035
  renderer.setPixelRatio(1)
  renderer.setSize(width*zoom,height*zoom,false)
  renderer.shadowMap.enabled=true
  const sun=lights[0].shadow
  Object.assign(sun.camera,{left:-7,right:7,top:7,bottom:-7})
  sun.camera.updateProjectionMatrix()
  sun.normalBias=.0018
  sun.radius=2.6
  const ctx=document.createElement('canvas').getContext('2d',{alpha:false})
  ctx.canvas.width=width
  ctx.canvas.height=height
  ctx.imageSmoothingQuality='high'
  function expose(angle,idx) {
    const target=p.pos.clone().setY(centre)
    const origin=target.clone().add(vector(d*reach*Math.cos(angle),eye-centre,d*reach*Math.sin(angle)))
    camera.clearViewOffset()
    camera.position.copy(origin)
    camera.lookAt(target)
    camera.rotateZ(roll)
    const focalDistance=target.distanceTo(origin)
    camera.fov=360/Math.PI*Math.atan(.5*span/focalDistance)
    camera.aspect=width/height
    camera.updateProjectionMatrix()
    const right=vector(1,0,0).applyQuaternion(camera.quaternion)
    const up=vector(0,1,0).applyQuaternion(camera.quaternion)
    camera.updateMatrixWorld(true)
    const head=arena.byNumber.get(10).group.getObjectByName('_Head').getWorldPosition(vector())
    const high=camera.worldToLocal(head),low=camera.worldToLocal(m.ball.p.clone())
    // Tilt the focal plane through his eye and the front of the ball.
    // In camera space, inverse depth on a plane varies linearly with
    // screen height. Apply the slope to the two rows of the projection.
    const top=1/(-high.z-.065), bottom=1/(-low.z-.065)
    const slope=tilt?(bottom-top)/(bottom*low.y-top*high.y):0
    const plane=tilt?top*(1-slope*high.y):1/focalDistance
    const correction=plane*focalDistance*height/span
    // Sample the iris on a sunflower spiral. Each ray passes through
    // the same focal plane, keeping the shirt, face and boot in focus.
    for(let i=0;i<samples;i++) {
      const radius=samples===1?0:Math.sqrt((i+.5)/samples)*aperture
      const dx=Math.cos(i*2.399963)*radius, dy=Math.sin(i*2.399963)*radius
      camera.position.copy(origin).addScaledVector(right,dx).addScaledVector(up,dy)
      camera.setViewOffset(width,height,(.5-focus)*width-dx*correction,dy*correction,width,height)
      const e=camera.projectionMatrix.elements
      e[4]+=e[0]*dx*slope
      e[5]+=e[5]*dy*slope
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      camera.updateMatrixWorld(true)
      renderer.shadowMap.needsUpdate=i===0
      renderer.render(scene,camera)
      ctx.globalAlpha=1/(1+i)
      ctx.drawImage(renderer.domElement,0,0,width,height)
    }
    ctx.globalAlpha=1
    if(pack) {
      photos.hero=ctx.canvas.toDataURL('image/webp',quality)
      for(const [w,name,q] of [[1600,'boot',.76],[1100,'boot-s',.73]]) {
        const copy=document.createElement('canvas')
        copy.width=w
        copy.height=Math.round(w*9/16)
        const painter=copy.getContext('2d')
        painter.imageSmoothingQuality='high'
        painter.drawImage(ctx.canvas,0,0,w,copy.height)
        photos[name]=copy.toDataURL('image/webp',q)
      }
    } else photos[`strike-${idx}-${angle}`]=ctx.canvas.toDataURL('image/webp',quality)
  }
  for(let i=0;i<100;i++) {
    if(i===6) {
      m.press('shot',{...neutral,x:d})
      if(m.charge>=0) m.pendingStyle=style
    }
    if(i===6+power&&m.charge>=0) m.release(style)
    m.tick(1/60,{...neutral,x:i<4+power ? .6*d : 0})
    camera.clearViewOffset()
    camera.aspect=width/height
    camera.fov=41
    camera.position.set(p.pos.x+3.1*d,.82,p.pos.z+.45)
    camera.lookAt(p.pos.x,.93,p.pos.z)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    view.drawMatch(m,view.capture(m),'Broadcast',neutral,false)
    const idx=Math.round((m.time-p.kick)*60)
    if(p.kick<0||idx>100)continue
    if(frames.includes(idx)){
      const a=arena.byNumber.get(10)
      for (const actor of arena.squad) if (actor!==a&&clear) actor.group.visible=false
      a.group.visible=true
      arena.referee.group.visible=false
      scene.traverse(o=>{
        const u=o.material?.uniforms
        if ((u&&(u.uStrokeBoost||u.uTrail||u.uHead))||(o.renderOrder>=2&&o.material?.transparent&&o.material?.depthWrite===false&&!o.material?.map)) o.visible=false
      })
      stage.moveLights(p.pos)
      arena.gameBall(m.ball.p,football.quaternion.clone().setFromAxisAngle(vector(0,1,0),print),-1)
      if(tint) {
        skylight.intensity=.74
        skylight.groundColor.set(0xffdab2)
        for(const [j,l] of lights.entries()){
          const [x,y,b,c,energy]=[
            [-56,25,45,0xffe3ba,2.7],[6,3,-5,0xc2e6ff,.64],
            [3,2,6,0xe4f3ff,1.4],[4,3,-2,0xfff0d7,.91],
          ][j]
          l.target.position.copy(p.pos)
          l.position.copy(p.pos).add(vector(x*d,y,b*d))
          l.color.set(c)
          l.intensity=energy
        }
      }
      for(const angle of angles) expose(angle,idx)
    }
    if(idx>=Math.max(...frames))break
  }
  if(!Object.keys(photos).length) throw Error('Shot not struck')
  return photos
}
