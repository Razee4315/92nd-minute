// Render directly from the match's skinned, lit actors. Run lookbook.mjs
// <folder> photos by itself so that the browser uses a transparent canvas.
export async function pressPhotos() {
  const source=performance.getEntriesByType('resource').map(r=>r.name)
  const load=n=>import(source.find(s=>s.includes('/src/'+n+'.ts'))??'/src/'+n+'.ts')
  const [arena,batch,{scene,camera,renderer,lights,skylight},roster]=await Promise.all(['arena','playerBatch','stage','rosterIdentities'].map(load))
  if (!renderer.getContext().getContextAttributes().alpha) throw Error('Press camera needs an alpha channel')
  const pictures={}
  const {squad,referee,setKits,featuredReady,byNumber}=arena
  referee.group.visible=false
  squad.forEach(a=>a.group.visible=false)
  camera.layers.set(24)
  skylight.layers.enable(24)
  skylight.intensity=.72
  skylight.groundColor.set(0xffdbc0)
  for(const [i,l] of lights.entries()){
    const [x,y,z,tint,intensity]=[
      [-4,5,6,0xffedd5,2.15],[6,4,-5,0xc6e8ff,2.4],
      [3,2,6,0xe5f4ff,.62],[-2,4,-6,0xffdfa5,1.2],
    ][i]
    l.layers.enable(24)
    l.color.set(tint)
    l.intensity=intensity
    l.target.position.set(0,0,0)
    l.position.set(x,y,z)
  }
  renderer.shadowMap.enabled=false
  scene.background=null
  renderer.setClearColor(0,0)
  batch.lodBias.value=.2
  renderer.setPixelRatio(1)
  camera.near=.025
  const vector=(x=0,y=0,z=0)=>camera.position.clone().set(x,y,z)
  const photo=(w,h)=>{
    const c=document.createElement('canvas')
    c.width=w
    c.height=h
    const ctx=c.getContext('2d')
    ctx.imageSmoothingEnabled=true
    ctx.imageSmoothingQuality='high'
    return ctx
  }
  const at=vector(54,0,-8),target=vector()
  let clock=83
  function pose(a,yaw,look,variant=0) {
    a.group.visible=true
    const watch=at.clone().add(vector(6*Math.sin(look),1.64+Math.sin(variant*3),6*Math.cos(look)))
    for(let i=0;i<42;i++){
      clock+=1/60
      a(-1.3,{at,heading:yaw,clock,idle:1,watch,lead:true,pace:0,cycle:0})
    }
    a.group.updateMatrixWorld(true)
  }
  function lens(w,h,focus,y,height,yaw=0,tilt=.06) {
    const d=h===512?4.75:1.75
    renderer.setSize(w,h,false)
    camera.aspect=w/h
    camera.fov=2*Math.atan(height/(2*d))*180/Math.PI
    target.copy(focus).setY(y)
    camera.position.copy(target).add(vector(Math.sin(yaw)*d,tilt,Math.cos(yaw)*d))
    camera.lookAt(target)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    renderer.render(scene,camera)
    return renderer.domElement
  }
  function aim(a,bone,next,x,y,z) {
    const b=a.group.getObjectByName(bone), c=a.group.getObjectByName(next)
    const v=c.getWorldPosition(vector()).sub(b.getWorldPosition(vector())).normalize()
    const desired=vector(x,y,z).normalize()
    const inv=b.parent.getWorldQuaternion(camera.quaternion.clone()).invert()
    const turn=camera.quaternion.clone().setFromUnitVectors(v.applyQuaternion(inv),desired.applyQuaternion(inv))
    b.quaternion.premultiply(turn).normalize()
    a.group.updateMatrixWorld(true)
  }
  function sit(a,which,applause) {
    const lean=.12+(which%3)*.11
    const shift=Math.sin(which*7)*.12
    // Thigh and calf axes in metres, relative to the seat. Hands rest on
    // the knees or meet slightly ahead of the sternum for a clap.
    aim(a,'_Spine','_Spine1',shift,1,lean)
    for(const s of [1,-1]){
      const b=s>0?'_L_':'_R_'
      const joint=(j,n,x,y,z)=>aim(a,b+j,b+n,x,y,z)
      joint('Thigh','Calf',s*.16,.075,.43)
      joint('Calf','Foot',-s*.046,-.43,.06+shift)
      joint('Foot','Toe0',s*.03,-.056,.146)
      if(applause) {
        joint('UpperArm','Forearm',s*.04,-.26,.16)
        joint('Forearm','Hand',-s*.183,.15,.135)
        const hand=a.group.getObjectByName(b+'Hand')
        hand.rotateX(-.8)
      } else {
        joint('UpperArm','Forearm',s*.05,-.29,.095+shift*.35)
        joint('Forearm','Hand',-s*.074,-.115,.21)
      }
    }
    const hip=a.group.getObjectByName('_Pelvis').getWorldPosition(vector())
    a.pose.root.position.y+=.56-hip.y
    a.group.updateMatrixWorld(true)
  }
  const atlas=photo(12*158,6*256)
  for(let club=0;club<6;club++) {
    setKits(club,(club+1)%6)
    await featuredReady()
    scene.traverse(o=>{
      if(/^players-(body|v\d|m\d+)-\d$/.test(o.name))o.layers.enable(24)
    })
    const a=byNumber.get(10)
    const mesh=roster.featuredPlayers[club].mesh
    const press=photo(880,552)
    for(const [slot,sign] of [1,-1].entries()){
      pose(a,sign*.46,sign*.24,0)
      const center=a.group.getObjectByName('_Head').getWorldPosition(vector())
      const canvas=lens(880,1104,center,center.y-.088,.725,0,.04)
      if(!scene.getObjectByName('players-'+mesh+'-0').visible)throw Error('Wrong player '+club)
      press.drawImage(canvas,slot*440,0,440,552)
    }
    const filled=press.getImageData(0,0,880,552).data
    let active=0
    for(let k=3;k<filled.length;k+=4)if(filled[k]>128)active++
    if(active<552*200||active>552*779)throw Error('Unexpected portrait alpha '+active)
    pictures[mesh+'_press']=press.canvas.toDataURL('image/webp',.94)
    a.group.visible=false
    for(let k=0;k<6;k++) {
      const id=[2,6,11,14,17,18][k]
      const actor=byNumber.get(id)
      for(let poseIndex=0;poseIndex<2;poseIndex++){
        pose(actor,0,Math.sin(k*64)*.72,k+1)
        sit(actor,k,poseIndex)
        const canvas=lens(316,512,at,.739,1.76,0,.135)
        atlas.drawImage(canvas,(k+6*poseIndex)*158,club*256,158,256)
      }
      actor.group.visible=false
    }
  }
  pictures.touchline=atlas.canvas.toDataURL('image/webp',.89)
  return pictures
}
