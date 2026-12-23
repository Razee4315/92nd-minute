// Real play from the match cameras: consecutive frames of a running match.
import { mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
const [out, look, camera='Broadcast', phone='', frames='8', gap='110'] = process.argv.slice(2)
mkdirSync(out,{recursive:true})
const server = await createServer({ cacheDir: process.env.CACHE, server:{host:'127.0.0.1',port:4397,strictPort:false,hmr:false,watch:null}, logLevel:'error' })
await server.listen()
const b = await chromium.launch({channel:'chrome',args:['--enable-gpu','--use-angle=d3d11']})
try {
  const c = await b.newContext(phone ? {viewport:{width:667,height:375},hasTouch:true,isMobile:true,deviceScaleFactor:2} : {viewport:{width:1280,height:720}})
  const p = await c.newPage(); const errors=[]
  p.on('pageerror',e=>errors.push(e.message)); p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,900))})
  await p.route('**/src/matchGame.ts*',async r=>{const x=await r.fetch();await r.fulfill({response:x,body:(await x.text())+'\nwindow.fixture=()=>m;\n'})})
  await p.addInitScript(()=>{localStorage.setItem('92.sound','off')})
  await p.goto(server.resolvedUrls.local[0]+'?debug'); const [g,w]=look.split(':')
  await p.click('#playMatch'); await p.selectOption('#ground',g); await p.selectOption('#weather',w); await p.click('#next'); await p.click('#start')
  await p.locator('#skip').waitFor({timeout:60000}); if(camera==='Walkout'){await p.waitForTimeout(3500)} else {await p.click('#skip')
  await p.evaluate((a)=>{const s=document.querySelector('#angle');s.value=a;s.dispatchEvent(new Event('change'));fixture().auto=true},camera)
  await p.waitForTimeout(6500)}
  for(let i=0;i<+frames;i++){await p.screenshot({path:`${out}/${g}-${w}-${camera}${phone}-${String(i).padStart(2,'0')}.png`});await p.waitForTimeout(+gap)}
  const lost=await p.evaluate(async()=>{const {renderer}=await import('/src/stage.ts');return [renderer.getContext().isContextLost(),renderer.info.render.calls,renderer.info.memory.textures,renderer.info.programs.length]})
  console.log(look,camera,phone,'lost/calls/textures/programs',lost.join(' '),errors.length?errors.join('\n').slice(0,1500):'no errors')
} finally { await b.close(); await server.close() }
