// Start actual fixtures in one tab. Repeatedly changing clubs catches stale
// materials and stale asynchronous head downloads across consecutive games.
import {chromium} from 'playwright-core'
import {gpu} from './chrome.mjs'
import {choose} from './choose.mjs'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'

const folder=process.env.REVIEW_DIR
if(folder)mkdirSync(folder,{recursive:true})
const expected=['Saqlain','Saqib','Khurram','Anas','Sami','Ali']
const teams=['Skardu','Shigar','Khaplu','Hunza','Olding','Sundus']
const browser=await chromium.launch({channel:'chrome',args:gpu})
const errors=[],fixtures=[]
try {
  const p=await browser.newPage({viewport:{width:1366,height:768}})
  p.setDefaultTimeout(120000)
  const el=id=>p.locator('#'+id)
  const click=id=>el(id).click()
  const snap=async id=>{if(folder)await p.screenshot({path:folder+'/'+id+'.jpg',quality:94})}
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack?.slice(0,400))})
  p.on('console',m=>{if(m.type()==='error'||m.text().includes('Using the base head'))errors.push(m.text().slice(0,200))})
  await p.route('**/src/matchGame.ts*',async route=>{
    const response=await route.fetch()
    await route.fulfill({response,body:(await response.text())+
      '\nwindow.getTeams=()=>({m,setup,pitch,clubs,matchKits});\n'})
  })
  await p.addInitScript(()=>{
    localStorage.setItem('92.sound','off')
    localStorage.setItem('92.quality','1')
  })
  await p.goto(process.env.MATCH_URL??'http://127.0.0.1:4339/',{waitUntil:'domcontentloaded'})
  await el('playMatch').waitFor()
  await p.evaluate(()=>document.fonts.ready)
  await snap('home')
  for(const home of [0,2,4,1,3,5]) {
    const away=(home+1)%6
    if(await el('playMatch').isVisible())await click('playMatch')
    await el('teams').waitFor()
    if(home===0) {
      for(const [width,height] of [[320,568],[390,844],[568,320],[844,390],[768,1024],[1024,576],[1920,1080],[1366,768]]) {
        await p.setViewportSize({width,height})
        await p.waitForTimeout(330)
        await snap('select-'+width)
        const missed=await p.evaluate(()=>{
          const root=document.querySelector('#teams')
          const visible=[...root.querySelectorAll('button,.crest,.headliner,.clubRole,.scorer')]
          return visible.flatMap(b=>{
            const rect=b.getBoundingClientRect()
            if(!rect.width)return []
            return rect.left<-.1||rect.right>innerWidth+.1||rect.top<-.1||rect.bottom>innerHeight+1?[b.id||b.className||b.ariaLabel]:[]
          })
        })
        console.log(width,'beyond first screen',JSON.stringify(missed))
        if(!process.env.CLUB_CAPTURE)assert.deepEqual(missed,[])
      }
    }
    await choose(p,'club0',String(home))
    await choose(p,'club1',String(away))
    if(home%2===0)await choose(p,'ground',home===2?'night':'skardu')
    await p.waitForTimeout(360)
    const preview=await p.evaluate(()=>[...document.querySelectorAll('#teams .club')].map(el=>({
      club:el.querySelector('strong')?.textContent,name:el.querySelector('.scorer b')?.textContent,
      photo:getComputedStyle(el.querySelector('.headliner')).backgroundImage.split('/').at(-1).split('.').at(0),
    })))
    await snap('fixture-'+home)
    assert.deepEqual(preview,[home,away].map(i=>({club:teams[i],name:expected[i],photo:'v'+i+'_press'})))
    if(process.env.CLUB_CAPTURE)break
    if(!home){
      await click('next')
      await snap('lineup')
      await click('start')
    } else await click('kickNow')
    await click('skip')
    await el('scorebug').waitFor()
    await p.evaluate(async()=>{
      const files=performance.getEntriesByType('resource').map(r=>r.name)
      window.actors=await import(files.find(f=>f.includes('/src/arena.ts'))??'/src/arena.ts')
      await actors.featuredReady()
      window.readStar=()=>{
        const {m,matchKits}=getTeams()
        return [10,-20].map((id,k)=>{
          const player=m.players.find(p=>p.number===id)
          const a=actors.byNumber.get(id)
          const hip=a.pose.bones.find(b=>b.name==='_Pelvis')
          const head=a.pose.bones.find(b=>b.name==='_Head')
          const at=b=>b.getWorldPosition(player.pos.clone()).toArray()
          a.group.updateMatrixWorld(true)
          return {club:matchKits[k],number:id,name:player.name,team:player.team,pose:a.headId(),
            bones:a.pose.bones.length,hips:at(hip),head:at(head),show:a.group.visible}
        })
      }
    })
    const start=await p.evaluate(()=>readStar())
    await snap('kickoff-'+home)
    await p.keyboard.press('s')
    await p.waitForFunction(()=>getTeams().m.phase==='play')
    const t=await p.evaluate(()=>getTeams().m.time)
    await p.waitForFunction(v=>getTeams().m.time>v+.5,t)
    const moving=await p.evaluate(()=>readStar())
    for(const [k,club] of [home,away].entries()){
      const x=start[k],y=moving[k]
      assert.equal(x.name,expected[club])
      assert.equal(x.club,club)
      assert.equal(x.team,k)
      assert.equal(x.bones,81)
      assert.equal(x.pose,'v'+club)
      assert.equal(y.pose,x.pose)
      assert(x.show&&y.show)
      assert(Math.abs(y.head[1]-y.hips[1])>.38)
      assert(Math.hypot(...x.head.map((n,i)=>y.head[i]-n))>.0001,'Stationary '+x.name)
    }
    console.log('Fixture',home,away,'passed',moving.map(y=>y.name).join(' and '))
    fixtures.push({preview,start,moving})
    await click('pause')
    await click('quit')
    await el('leave').waitFor()
    await click('quit')
    await el('playMatch').waitFor()
  }
  assert.deepEqual(errors,[])
  if(folder)writeFileSync(folder+'/fixtures.json',JSON.stringify(fixtures,null,2))
}finally{await browser.close()}
