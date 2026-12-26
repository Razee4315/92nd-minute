// Photography of the game meshes, through the actual scene, instancing and shaders.
// MATCH_URL=http://127.0.0.1:4339/ node tools/lookbook.mjs <directory> ball,generic,home,away
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'
import { auditPlayers } from './rig-audit.mjs'
import { auditStrikes } from './strike-audit.mjs'
import { auditRestarts } from './restart-audit.mjs'
import { auditReceipts } from './receive-audit.mjs'
import { auditGestures } from './gesture-audit.mjs'
import { auditScrimmage } from './scrimmage-audit.mjs'
import { auditKeepers, auditPunts } from './keeper-audit.mjs'
import { auditBlocks } from './block-audit.mjs'
import { pressPhotos } from './player-stills.mjs'

const [folder = process.env.REVIEW_DIR, list = 'ball,generic,home,away'] = process.argv.slice(2)
if (!folder) throw Error('Pass an output folder')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel:'chrome', args:gpu })
const logs = []
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 640 } })
  page.setDefaultTimeout(120000)
  if(list.includes('scrimmage')){
    await page.route('**/src/matchView.ts*',async route=>{
      const response=await route.fetch()
      await route.fulfill({response,body:(await response.text())+
        '\nwindow.packPlay=(s,on)=>{keepApart(s,on);return {drawAt,rivals}};\n'})
    })
  }
  if(list==='photos'){
    await page.route('**/src/stage.ts*',async route=>{
      const response=await route.fetch()
      const body=(await response.text()).replace(/WebGLRenderer\(\{/, 'WebGLRenderer({alpha:true,')
      await route.fulfill({response,body})
    })
  }
  if (process.env.MODEL_OVERLAY) {
    await page.route(/\/players\/(?:v[0-5]_head\.(bin|webp)|lods\.bin)$/, route => route.fulfill({
      path: join(process.env.MODEL_OVERLAY, new URL(route.request().url()).pathname.split('/').at(-1))
    }))
  }
  page.on('pageerror', e=>{console.error(e.stack); logs.push(e.message)})
  page.on('console', msg=>{
    if (msg.type()==='error'||msg.text().includes('Using the base head')) {
      console.error(msg.text().slice(0,1200))
      logs.push(msg.text().slice(0,1200))
    }
  })
  await page.addInitScript(([ground, weather, quality])=>{
    localStorage.setItem('92.ground',ground)
    localStorage.setItem('92.weather',weather)
    localStorage.setItem('92.quality',quality)
  }, [process.env.GROUND??'skardu',process.env.WEATHER??'sunny',process.env.TIER??'2'])
  await page.goto(process.env.MATCH_URL??'http://127.0.0.1:4339/',{waitUntil:'domcontentloaded',timeout:100000})
  await page.locator('#playMatch').click()
  if(list==='photos') {
    for(const [width,height] of [[1366,768],[390,844],[844,390]]) {
      await page.setViewportSize({width,height})
      await page.waitForTimeout(500)
      await page.screenshot({path:folder+'/choose-'+width+'.jpg',quality:95})
    }
    await page.setViewportSize({width:640,height:640})
  }
  for (let i=0;i<5 && !(await page.locator('#start').isVisible());i++) {
    await page.evaluate(()=>document.querySelector('#next')?.click())
    await page.waitForTimeout(450)
  }
  await page.locator('#start').click()
  console.log('Started match')
  // The entrance can finish between Chromium paints on a busy software
  // renderer. Only skip an intro that is still running.
  await page.locator('#skip:visible, #scorebug:visible').first().waitFor()
  if (await page.locator('#skip').isVisible()) await page.evaluate(()=>document.querySelector('#skip')?.click())
  await page.locator('#scorebug').waitFor()
  console.log('Entered live play')
  await page.evaluate(async ()=>{
    const paths=performance.getEntriesByType('resource').map(x=>x.name)
    const mod=(name)=>import(paths.find(file=>file.includes('/src/'+name+'.ts'))??'/src/'+name+'.ts')
    const [arena,stage,equipment,roster,clubs,looks,batch]=await Promise.all(['arena','stage','equipment','rosterIdentities','clubs','looks','playerBatch'].map(mod))
    await looks.artReady(30000)
    window.requestAnimationFrame=()=>0
    window.shootSheet = async (kind,size) => {
      const {camera,scene,renderer}=stage
      const {squad,byNumber,referee,setKits}=arena
      const {football,tintBall,panels}=equipment
      const sheet=document.createElement('canvas'), ctx=sheet.getContext('2d')
      const ball=kind==='ball', stock=kind.startsWith('generic'), away=kind==='away'
      batch.lodBias.value=kind.endsWith('far')?30:kind.endsWith('mid')?7:1
      const ids=stock?[-7,8,20,4,1,3,21,18]:clubs.teams.map(()=>away?-20:10)
      const rows=ball?2:ids.length
      const wide=kind==='running', emotive=kind==='expression'
      const views=ball?[0,.82,1.62,2.35]:[0, .8, 1.58, 3.14, -.64]
      sheet.width=size*views.length
      sheet.height=size*rows
      camera.aspect=1
      renderer.setPixelRatio(1)
      renderer.setSize(Math.max(512,size),Math.max(512,size),false)
      camera.near=.025
      const place=football.position.clone().set(51,0,-7)
      const watch=place.clone()
      const names=[]
      referee.group.visible=false
      squad.forEach(a=>a.group.visible=false)
      scene.traverse(o=>{
        const u=o.material?.uniforms
        if ((u && (u.uStrokeBoost || u.uTrail || u.uHead)) || (o.renderOrder>=2&&o.material?.transparent&&o.material?.depthWrite===false&&!o.material?.map)) o.visible=false
      })
      football.visible=ball
      arena.shade.visible=ball
      const q=football.quaternion.clone().identity()
      let now=15
      const renderedHeads=[]
      for(let i=0;i<rows;i++) {
        const id=ids[i]
        const a=byNumber.get(id)
        const club=stock?1:i
        const tag=ball?['Karakoram','Snow'][i]:stock?roster.rosterHead(id):clubs.teams[i].name+' / '+roster.identityForRosterSlot(i,id).name
        names.push(tag)
        if(ball) {
          tintBall(i?0xff7a1c:0xffffff)
          const map=panels.children.find(o=>o.material?.map).material.map
          for(let j=0;j<200 && !map.image?.width;j++) await new Promise(r=>setTimeout(r,30))
          if (!map.image?.width) throw Error('Panel map did not load')
        } else {
          setKits(away?(i+1)%6:club,away?club:(club+1)%6,away)
          if (arena.featuredReady) await arena.featuredReady()
          a.group.visible=true
        }
        let head
        for(let j=0;j<views.length;j++) {
          const angle=views[j]
          const focus=place.clone()
          if(ball) {
            focus.y=.109
            camera.position.copy(focus).add(place.clone().set(.016,.084,.5))
            camera.fov=31
            arena.gameBall(place.clone().setY(.11),q.setFromAxisAngle(place.clone().set(0,1,0),angle),-1)
          } else {
            const look=j===4?[-2,.1,1]:[0,1.58,7]
            watch.copy(place).add(place.clone().fromArray(look))
            for(let f=0;f<(j===0||j===4?30:2);f++) {
              now+=1/60
              const performance=emotive?{perform:['raise','pump','watchshot','doubled','headsave'][j],performTime:.7,zeal:1}:null
              a(-1.3,{at:place,heading:0,clock:now,idle:wide?0:1,watch,lead:true,pace:wide?6.8:0,cycle:now*2.15,...performance})
            }
            a.group.updateMatrixWorld(true)
            head=a.group.getObjectByName('_Head')??a.group.getObjectByName('Head')
            head.getWorldPosition(focus)
            if (!head || ![focus.x,focus.y,focus.z].every(Number.isFinite)) throw Error('Unstable head pose for '+tag)
            focus.y+=wide?-.56:.046
            const dist=wide?3.05:1.02
            camera.position.copy(focus).add(place.clone().set(Math.sin(angle)*dist,j===4?-.1:.056,Math.cos(angle)*dist))
            camera.fov=wide?41:29
          }
          camera.lookAt(focus)
          camera.updateProjectionMatrix()
          camera.updateMatrixWorld()
          renderer.render(scene,camera)
          if(!j&&!ball) {
            const visible=[]
            scene.traverse(o=>{if(o.visible&&o.name?.startsWith('players-')&&!o.name.includes('body')&&!o.name.includes('shadow'))visible.push(o.name)})
            if(!stock&&!visible.includes('players-'+roster.featuredPlayers[club].mesh+'-'+(kind.endsWith('far')?2:kind.endsWith('mid')?1:0)))
              throw Error('Wrong rendered head for '+tag+': '+JSON.stringify(visible))
            renderedHeads.push(visible)
          }
          ctx.drawImage(renderer.domElement,j*size,i*size,size,size)
          if(!j) {
            ctx.fillStyle='rgba(0,13,28,.84)'
            ctx.fillRect(0,i*size,Math.min(size,14+tag.length*8),22)
            ctx.fillStyle='white'
            ctx.font='bold 13px sans-serif'
            ctx.fillText(tag,6,i*size+16)
          }
        }
        if(!ball) a.group.visible=false
      }
      return {image:sheet.toDataURL('image/jpeg',.96).split(',')[1],names,renderedHeads}
    }
  })
  await page.waitForTimeout(200)
  for (const kind of list.split(',')) {
    if(kind==='contacts'){
      const {playCases}=await import('./touch-cases.mjs')
      const {readdirSync}=await import('node:fs')
      const dir=process.env.FROM_PLAY
      const photo=process.env.CASE_PHOTOS==='1'
      const threshold=Number(process.env.CASE_THRESHOLD??0)
      const found=[]
      for(const file of readdirSync(dir).filter(n=>n.startsWith('cases-'))){
        const cases=JSON.parse(readFileSync(join(dir,file),'utf8')).filter(c=>Math.abs(c.mm)>=threshold)
        if(!cases.length)continue
        const {rows}=await page.evaluate(playCases,{cases,photo,size:Number(process.env.CELL??258)})
        for(const row of rows) {
          if(row.image)writeFileSync(join(folder,'at-'+row.seed+'-'+row.at+'.jpg'),Buffer.from(row.image,'base64'))
          delete row.image
          found.push(row)
        }
      }
      if(!found.length)throw Error('No capture cases loaded')
      writeFileSync(join(folder,'contacts.json'),JSON.stringify(found,null,2))
      console.log(found.length,'contacts replayed,',found.filter(f=>Math.abs(f.gap)>15).length,'above 15mm,',found.filter(f=>f.max>44).length,'fast joints')
      continue
    }
    if(kind==='covers') {
      for (const kit of (process.env.CLUBS??'1,2,3,4,5').split(',').map(Number)) {
        const visitor=(kit+1)%6
        for (const portrait of [false,true]) {
          const options = {kit,visitor,pack:false,angles:[[.393,.19,.46,.31,.49,.28][kit]],frames:[-5],
            width:portrait?1536:1760,quality:.885,zoom:1.35,samples:portrait?26:36,
            ...(portrait?{reach:3.1,centre:1.056,eye:.465,span:2.795,focus:.676}:{})}
          const frames=await page.evaluate(async options=>(await import('/tools/title-camera.mjs')).cover(options),options)
          const name='hero-'+kit+(portrait?'-p':'')
          writeFileSync(join(folder,name+'.webp'),Buffer.from(Object.values(frames)[0].split(',')[1],'base64'))
          console.log(name)
        }
      }
      continue
    }
    if(kind==='title'||kind==='portrait') {
      const frames=await page.evaluate(async options=>(await import('/tools/title-camera.mjs')).cover(options),
        kind==='portrait'?{angles:[.394],frames:[-5],reach:3.1,centre:1.056,eye:.465,span:2.795,width:1728,height:972,
          quality:.87,zoom:1.45,samples:40,focus:.676,pack:false,...JSON.parse(process.env.LENS??'{}')}:JSON.parse(process.env.LENS??'{}'))
      for(const [key,photo] of Object.entries(frames)) writeFileSync(join(folder,(kind==='portrait'?'hero-p':key)+'.webp'),Buffer.from(photo.split(',')[1],'base64'))
      continue
    }
    if(kind==='blocks') {
      const {rows:report,...timings}=await page.evaluate(auditBlocks,(process.env.BLOCK_HZ??process.env.HZ??'60,30').split(',').map(Number))
      writeFileSync(folder+'/blocks.json',JSON.stringify(report))
      writeFileSync(folder+'/block-cost.json',JSON.stringify(timings))
      console.log('Block query times',timings)
      console.log(report.length,'shots',report.filter(s=>s.mm!=null).length,'blocks')
      continue
    }
    if(kind==='punts') {
      const report=await page.evaluate(auditPunts,(process.env.PUNT_HZ??'15,24,30,45,60,90').split(',').map(Number))
      writeFileSync(folder+'/punts.json',JSON.stringify(report))
      console.log(report.length,'punts')
      continue
    }
    if(kind==='saves') {
      const report=await page.evaluate(auditKeepers,(process.env.SAVE_HZ??process.env.HZ??'60,30').split(',').map(Number))
      writeFileSync(folder+'/saves.json',JSON.stringify(report))
      console.log(report.length,'shots',report.filter(s=>s.kind).length,'saves')
      continue
    }
    if(kind==='scrimmage') {
      for(const seed of (process.env.SEEDS??'92,93,94').split(',').map(Number)) {
        const cadence=process.env.FRAME_RATES?.split(',').map(Number)
        const followAt=process.env.FOLLOW_AT === undefined ? undefined : Number(process.env.FOLLOW_AT)
        const stats=await page.evaluate(auditScrimmage,{seed,hz:Number(process.env.HZ??60),cadence,spacing:process.env.SPACING!=='0',capture:process.env.CAPTURE_TOUCH==='1',followAt})
        if(followAt !== undefined){
          if(!stats.follow)throw Error('No chest recovery at '+followAt)
          mkdirSync(join(folder,'follow'),{recursive:true})
          writeFileSync(join(folder,'follow','cases-release.json'),JSON.stringify([stats.follow]))
          delete stats.follow
        }
        const cases=[]
        for(const t of stats.touches)if(t.tape){
          cases.push({seed,at:t.at,name:t.name,mm:t.mm,i:t.i,n:t.n,tape:t.tape})
          delete t.tape
        }
        if(cases.length)writeFileSync(join(folder,'cases-'+seed+'.json'),JSON.stringify(cases))
        const rebounds=stats.chestRecovery.overlaps.map(({at,i,n,mm,tape})=>({seed,at,i,n,mm,tape,name:'Recovery'}))
        const jumps=stats.jumps.filter(j=>j.tape).map(({at,i,n,tape})=>({seed,at,i,n,mm:0,tape,name:'Transition'}))
        if(jumps.length)writeFileSync(join(folder,'jump-'+seed+'.json'),JSON.stringify(jumps))
        for(const jump of stats.jumps)delete jump.tape
        for(const frame of stats.chestRecovery.overlaps)delete frame.tape
        if(rebounds.length)writeFileSync(join(folder,'recovery-'+seed+'.json'),JSON.stringify(rebounds))
        writeFileSync(join(folder,'play-'+seed+'.json'),JSON.stringify(stats,null,2))
        console.log('Match',seed,stats.frames,stats.samples,stats.touches.length,stats.jumps.length)
        if(logs.length)throw Error(logs.slice(0,3).join('\n'))
      }
      continue
    }
    if(kind==='photos') {
      const stills=await page.evaluate(pressPhotos)
      for(const [name,src] of Object.entries(stills)) {
        console.log(name,Math.round(src.length*.75/1024),'KB')
        writeFileSync(join(folder,name+'.webp'),Buffer.from(src.split(',')[1],'base64'))
      }
      if(logs.length)throw Error(logs.slice(0,3).join('\n'))
      continue
    }
    if(kind==='receipts') {
      const report=await page.evaluate(auditReceipts,{
        rates:(process.env.RECEIVE_HZ??'30,60').split(',').map(Number), angles:Number(process.env.ANGLES??8),
        actions:(process.env.DELIVERIES??'pass,lob,through').split(',')})
      writeFileSync(folder+'/receipts.json',JSON.stringify(report,null,2))
      console.log('Receipts',report.length,report.reduce((n,a)=>n+a.frames,0),'frames')
      if(logs.length) throw Error(logs.slice(0,3).join('\n'))
      continue
    }
    if(kind==='restart') {
      const report=await page.evaluate(auditRestarts,{rates:(process.env.RESTART_HZ??'15,24,30,45,60,90').split(',').map(Number)})
      writeFileSync(folder+'/restart.json',JSON.stringify(report,null,2))
      console.log('Restarts',report.length,report.reduce((n,a)=>n+a.frames,0),'frames')
      if(logs.length) throw Error(logs.slice(0,3).join('\n'))
      continue
    }
    if(kind==='gestures') {
      const src=readFileSync(new URL('../src/gestures.ts',import.meta.url),'utf8')
      const names=Array.from(src.split('export type Performance =')[1].split('/**')[0].matchAll(/'([a-z]+)'/g),m=>m[1])
      const {results,sheet}=await page.evaluate(auditGestures,names)
      writeFileSync(folder+'/gestures.json',JSON.stringify(results,null,2))
      writeFileSync(folder+'/gestures.jpg',Buffer.from(sheet,'base64'))
      console.log('Gestures',results.length,results.reduce((n,a)=>n+a.frames,0),'posed frames')
      if(logs.length) throw Error(logs.slice(0,3).join('\n'))
      continue
    }
    if (kind==='kicks') {
      const report=await page.evaluate(auditStrikes,{rates:(process.env.HZ??'60').split(',').map(Number),clubs:Number(process.env.CLUBS??6)})
      writeFileSync(folder+'/kicks.json',JSON.stringify(report,null,2))
      console.log('Strikes',report.length,report.reduce((n,a)=>n+a.frames,0),'posed frames')
      if(logs.length) throw Error(logs.slice(0,3).join('\n'))
      continue
    }
    if (kind==='rig') {
      const report = await page.evaluate(auditPlayers)
      writeFileSync(folder+'/rig.json',JSON.stringify(report,null,2))
      console.log('Rig',report.length,'actors',report.reduce((n,a)=>n+a.frames,0),'posed frames')
      if(logs.length) throw Error(logs.slice(0,3).join('\n'))
      continue
    }
    const {image,names,renderedHeads}=await page.evaluate(([kind,size])=>window.shootSheet(kind,size),[kind,Number(process.env.CELL??320)])
    writeFileSync(folder+'/'+kind+'.jpg',Buffer.from(image,'base64'))
    console.log(kind,names.join(' | '),JSON.stringify(renderedHeads).slice(0,390))
    if(logs.length) throw Error(logs.slice(0,3).join('\n'))
  }
} finally { await browser.close() }
