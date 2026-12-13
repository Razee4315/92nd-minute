import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome',args:['--enable-gpu','--use-angle=d3d11']})
const errors=[]
try{
const page=await browser.newPage({viewport:{width:1120,height:680}})
page.on('pageerror',e=>errors.push(e.message))
await page.goto('http://localhost:4339/',{waitUntil:'networkidle'})
const el=id=>page.locator('#'+id)
const snap=async name=>{if(process.env.REVIEW)await page.screenshot({path:'.capture/'+name+'.png'})}
await el('shoot').waitFor()
await el('pause').click()
await el('controls').click()
assert.ok(await el('instructions').isVisible())
await el('resume').click()
await el('audio').click()
assert.equal(await el('audio').getAttribute('aria-pressed'),'false')
await el('audio').click()
await page.keyboard.press('q')
assert.equal(await page.locator('[aria-label="Bend left"]').getAttribute('aria-pressed'),'true')
await page.keyboard.press('e')
for(let i=0;i<5;i++){
 await el('shoot').waitFor()
 if(i===2)await page.getByRole('button',{name:'Bend right'}).click()
 await page.waitForTimeout(200)
 await snap('round'+i)
 const bonus=await el('bonus').boundingBox()
 await page.mouse.click(bonus.x+bonus.width/2,bonus.y+bonus.height/2)
 if(i%2===0)await page.keyboard.down('Space')
 else{await el('shoot').hover();await page.mouse.down()}
 await page.waitForTimeout(660)
 if(i%2===0)await page.keyboard.up('Space')
 else await page.mouse.up()
 await el('result').waitFor({timeout:12000})
 await snap('result'+i)
 const score=await el('score').innerText()
 console.log(i,await el('title').innerText(),score,await el('detail').innerText())
 if(i===0){
  await el('replay').click()
  await el('skip').waitFor()
  await page.waitForTimeout(1150)
  await snap('replay')
  await el('skip').click()
  assert.equal(await el('score').innerText(),score)
 }
 await el('next').click()
}
assert.equal(await el('score').innerText(),'0')
assert.ok(+await el('best').innerText()>=100)
assert.deepEqual(errors,[])
console.log('Five shots, aim, curve, pause, replay, audio and restart passed.')
}finally{await browser.close()}
