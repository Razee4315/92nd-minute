import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
for (const name of process.env.ACTIONS.split(',')) {
  const d=JSON.parse(readFileSync('evidence/'+name+'.json','utf8'))
  assert.deepEqual(d.sheetFrames,Array.from({length:48},(_,i)=>d.contact-16+i))
  assert.equal(d.views.length,3)
  const hit=d.trace[d.contact]
  assert.match(hit.nearest,/Foot|Toe/)
  assert.ok(Math.abs(hit.gap)<.003)
  assert.ok(readFileSync('evidence/'+name+'.jpg').length>50000)
  console.log(name,d.views.length,d.sheetFrames.length,hit.nearest,hit.gap*1000)
}
