import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
for (const name of process.env.ACTIONS.split(',')) {
  const d=JSON.parse(readFileSync('evidence/'+name+'.json','utf8'))
  assert.deepEqual(d.sheetFrames,Array.from({length:48},(_,i)=>d.contact-16+i))
  assert.equal(d.views.length,3)
  const hit=d.trace[d.contact]
  assert.ok(Math.abs(d.trace[0].gameTime-51/60)<1e-6,'unexpected ticks during setup')
  for(const [i,t] of d.trace.entries())assert.ok(Math.abs(t.gameTime-(i+51)/60)<1e-5,'missing or extra tick')
  assert.match(hit.nearest,name==='header'?/Head/:/Foot|Toe/)
  if(name==='volley'){
    assert.equal(hit.style,4)
    assert.ok(hit.ball[1]>.36 && hit.ball[1]<1.45)
  }
  assert.ok(Math.abs(hit.gap)<.003)
  assert.ok(readFileSync('evidence/'+name+'.jpg').length>50000)
  console.log(name,d.views.length,d.sheetFrames.length,hit.nearest,hit.gap*1000)
}
