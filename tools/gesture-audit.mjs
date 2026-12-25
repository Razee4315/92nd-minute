// The same pose function used by the officials, walkout and match. Exercise
// entry and release as well as the instant the gesture is most pronounced.
export async function auditGestures(performances) {
  const source = performance.getEntriesByType('resource').map(r=>r.name)
  const load = name=>import(source.find(url=>url.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
  const [arena, stage, equipment] = await Promise.all(['arena','stage','equipment'].map(load))
  const { squad, referee, byNumber, featuredReady, setKits } = arena
  const { scene, renderer, camera } = stage
  const pos = camera.position.clone().set(53,0,3), target = pos.clone().add({x:3,y:1.4,z:2})
  const names = [...performances, 'appeal','protest','calm','hurt','warn','disbelief','dismiss',
    'celebrate0','celebrate1','celebrate2','celebrate3','celebrate4','defeat','signal','anthem','wall','stagger']
  const size = 176, cols = 9, sheet = document.createElement('canvas')
  const ctx = sheet.getContext('2d')
  sheet.width = size * cols
  sheet.height = size * Math.ceil(names.length/cols)
  renderer.setPixelRatio(1)
  renderer.setSize(size,size,false)
  camera.fov=38
  camera.position.copy(pos).add({x:2.74,y:1.36,z:2.38})
  camera.lookAt(pos.clone().setY(1.05))
  camera.updateProjectionMatrix()
  squad.forEach(q=>q.group.visible=false)
  referee.group.visible=false
  equipment.football.visible=false
  setKits(0,1,false)
  await featuredReady()
  const actors = [byNumber.get(10),byNumber.get(-20),referee]
  const results = []
  let start = 300
  for (const [index,act] of names.entries()) {
    const goal = act.startsWith('celebrate')
    const official = ['signal','spot','armup','armout','flagup','flagout','flagdown','write','warn','dismiss'].includes(act)
    const actor = actors[official?2:index%2]
    const probe = actor.group.getObjectByName('kit-'+(official?0:index%2?-20:10))
    if (!probe) throw Error('Missing body for '+act)
    const bones = probe.skeleton.bones
    const watched = bones.filter(b=>/^_(?:[LR]_(?:Thigh|Calf|Foot|UpperArm|Forearm|Hand)|Head|Pelvis|Neck|Spine[12]?)$/.test(b.name))
    const last = watched.map(b=>b.quaternion.clone())
    const record = { act, role:official?'referee':'player', maxStep:0, largest:0, frames:0, jumps:0 }
    const first = 18, end = goal?330:137
    const shot = first+(goal?134:65)
    const partner = ['lift','hug','circle','shake','help','helped','pat','pull','reach'].includes(act)
    const touch = pos.clone().add({x:.5,y:act==='shake'?1.05:1.43,z:.08})
    const touch2 = pos.clone().add({x:.5,y:1.43,z:-.18})
    actor.group.visible=true
    for(let frame=0;frame<end+46;frame++){
      const t=(frame-first)/60
      const live={at:pos,clock:start+t,heading:1.46,pace:0,idle:1,watch:target,cycle:.25,lead:true,seed:1.26,zeal:1,relaxed:!goal}
      if (frame>=first && frame<end) {
        const w = Math.min(t*4,(end-frame)/12,1)
        if (performances.includes(act)) Object.assign(live,{perform:act,performTime:t})
        else if (goal) Object.assign(live,{celebrate:t,celebrationStyle:Number(act.slice(-1))})
        else if (['defeat','signal','anthem'].includes(act)) live[act]=w
        else if (act==='wall') live.wall=true
        else if (act==='stagger') live.stagger=Math.max(0,.34-t)
        else Object.assign(live,{reaction:act,reactionTime:t})
        if(partner)Object.assign(live,{touch,touch2})
      }
      actor(-1.3,live)
      for (let i=0;i<watched.length;i++) {
        const b=watched[i], deg=last[i].angleTo(b.quaternion)*180/Math.PI
        if (!Number.isFinite(deg+b.matrixWorld.elements[13])) throw Error('Unstable joint '+act+' '+b.name+'@'+frame)
        if(frame && deg>record.maxStep) Object.assign(record,{maxStep:deg,bone:b.name,frame})
        if(frame && deg>40)record.jumps++
        if (frame>first+3 && frame<end-4) record.largest=Math.max(record.largest,deg)
        last[i].copy(b.quaternion)
      }
      if(frame===shot) {
        if(act==='signal')arena.showCard('yellow')
        renderer.render(scene,camera)
        const x=index%cols*size,y=Math.floor(index/cols)*size
        ctx.drawImage(renderer.domElement,x,y,size,size)
        ctx.fillStyle='#03111fcd'
        ctx.fillRect(x,y,size,17)
        ctx.fillStyle='white'
        ctx.font='bold 12px sans-serif'
        ctx.fillText(act,x+5,y+13)
        if(act==='signal')arena.showCard(null)
      }
      record.frames++
    }
    actor.group.visible=false
    results.push(record)
    start+=9
  }
  return {results,sheet:sheet.toDataURL('image/jpeg',.95).split(',')[1]}
}
