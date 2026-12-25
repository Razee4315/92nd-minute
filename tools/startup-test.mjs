// Time a cold launch through the real menu and kick-off. The second
// context keeps the boot screen still for framing checks at each size.
import {mkdirSync,writeFileSync} from 'node:fs'
import {chromium} from 'playwright-core'
import {gpu} from './chrome.mjs'
import assert from 'node:assert/strict'

const folder=process.env.REVIEW_DIR??'.capture/verification/load'
const url=process.env.MATCH_URL??'http://127.0.0.1:4339/'
mkdirSync(folder,{recursive:true})
const browser=await chromium.launch({channel:'chrome',args:[...gpu,'--mute-audio']})
const screens=[[1366,768],[1920,1080],[390,844],[844,390],[320,568],[768,1024],[1280,720]]
try{
  const errors=[]
  const page=await browser.newPage({viewport:{width:1366,height:768}})
  page.setDefaultTimeout(120000)
  page.on('pageerror',err=>errors.push(err.message))
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,300))})
  page.on('response',r=>{if(r.status()>=400)errors.push([r.status(),r.url()])})
  await page.addInitScript(()=>{
    performance.setResourceTimingBufferSize(3000)
    window.stalls=[]
    new PerformanceObserver(entries=>{
      for(const entry of entries.getEntries())window.stalls.push([Math.round(entry.startTime),Math.round(entry.duration)])
    }).observe({type:'longtask',buffered:true})
  })
  const now=()=>page.evaluate(()=>Math.round(performance.now()))
  await page.goto(url,{waitUntil:'domcontentloaded'})
  await page.locator('#playMatch').waitFor()
  const open=await now()
  await page.locator('#boot').waitFor({state:'detached'})
  const ready=await now()
  const shot=(p,name)=>p.screenshot({path:folder+'/'+name+'.jpg',quality:94})
  await shot(page,'menu-1366')
  const begin=await now()
  await page.click('#playMatch')
  for(let i=0;i<5&&!await page.locator('#start').isVisible();i++)
    await page.evaluate(()=>document.querySelector('#next')?.click())
  const kick=await now()
  await page.click('#start')
  await page.locator('#skip').waitFor()
  const started=await now()
  await page.locator('#skip').click()
  await page.locator('#scorebug').waitFor()
  await page.keyboard.press('s')
  await page.waitForTimeout(1100)
  await shot(page,'kickoff')
  const load=await page.evaluate(()=>{
    const ms=v=>Math.round(v)
    const resources=performance.getEntriesByType('resource')
    const count=prefix=>resources.filter(r=>new URL(r.name).pathname.startsWith(prefix)).length
    const nav=performance.getEntriesByType('navigation')[0]
    return {
      firstByte:ms(nav.responseStart),htmlEnd:ms(nav.responseEnd),dom:ms(nav.domContentLoadedEventEnd),
      slowest:resources.sort((a,b)=>b.duration-a.duration).slice(0,6).map(r=>[new URL(r.name).pathname,ms(r.duration)]),
      paint:performance.getEntriesByType('paint').map(p=>[p.name,ms(p.startTime)]),
      bytes:resources.reduce((n,r)=>n+r.transferSize,0),files:resources.length,
      phone:count('/looks/phone'),hd:count('/looks/hd'),
      lights:resources.filter(r=>r.name.includes('/light/')).map(r=>new URL(r.name).pathname),
      bootLongest:window.stalls.sort((a,b)=>b[1]-a[1]).slice(0,5)
    }
  })
  const result={menuOpenMs:open,menuReadyMs:ready,selectionMs:kick-begin,walkoutWaitMs:started-kick,...load,errors}
  console.log(JSON.stringify(result))
  writeFileSync(folder+'/startup.json',JSON.stringify(result,null,2))
  await page.close()
  assert.deepEqual(errors,[])
  if(!process.env.TIMING_ONLY){
    for(const boot of [true,false]){
      const p=await browser.newPage({javaScriptEnabled:!boot,reducedMotion:'reduce'})
      p.setDefaultTimeout(90000)
      await p.goto(url)
      if(!boot)await p.locator('#boot').waitFor({state:'detached'})
      for(const [width,height] of screens){
        await p.setViewportSize({width,height})
        if(boot)await p.locator('#boot picture img').evaluate(el=>el.decode())
        await p.waitForTimeout(150)
        await shot(p,(boot?'loading-':'menu-')+width)
      }
      await p.close()
    }
  }
}finally{
  await browser.close()
}
