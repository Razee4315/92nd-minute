// Run via npm run test:rig. The browser harness provides the Vite server.
// Set MOTION_STILLS=1 to keep the three-angle contact sheets too.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'

const folder=process.env.MOTION_DIR??'.capture/verification/motion'
mkdirSync(folder,{recursive:true})
const report=name=>JSON.parse(readFileSync(folder+'/'+name+'.json','utf8'))
async function run(tool,args,env={}) {
  const start=Date.now()
  console.log('Starting',tool,args[0])
  const child=spawn(process.execPath,['tools/'+tool+'.mjs',folder,...args],{
    stdio:'inherit',env:{...process.env,...env}
  })
  const [status]=await once(child,'exit')
  console.log(tool,'elapsed seconds',((Date.now()-start)/1000).toFixed(1))
  assert.equal(status,0,tool+' failed')
}

const stills=process.env.MOTION_STILLS==='1'
const rates=process.env.HZ??'30,60,90'
const keeperRates='15,24,30,45,60,90'
await run('lookbook',['rig,gestures,kicks,restart,receipts,saves,blocks,punts'],{HZ:rates,SAVE_HZ:keeperRates,BLOCK_HZ:'30,60',PUNT_HZ:keeperRates,RECEIVE_HZ:keeperRates,DELIVERIES:'pass,lob,through,marked'})
const rig=report('rig'), gestures=report('gestures'), strikes=report('kicks')
const restarts=report('restart'), incoming=report('receipts')
const attempts=report('saves'), saves=attempts.filter(r=>r.mm!=null)
const gaps=saves.map(r=>Math.abs(r.mm)).sort((a,b)=>a-b)
for(const hz of keeperRates.split(',').map(Number)) {
  const batch=attempts.filter(row=>row.hz===hz)
  assert.equal(batch.length,216)
  const contacts=batch.filter(row=>row.mm!=null)
  assert.ok(contacts.length>=170 && contacts.length<batch.length,'Missing saves or overpowered keeper at '+hz+' Hz')
  for(const row of contacts)assert.ok(Math.abs(row.mm)<10,'Keeper misplaced '+JSON.stringify(row))
}
assert.ok(gaps[Math.floor(.95*gaps.length)]<3,'Keeper too far from the impact point')
assert.ok(attempts.every(r=>r.peak<45),'Abrupt keeper motion')
const aimed=report('blocks'), blocks=aimed.filter(r=>r.mm!=null)
const blockGaps=blocks.map(r=>Math.abs(r.mm)).sort((a,b)=>a-b)
assert.equal(aimed.length,640)
assert.ok(blocks.length>=400 && blocks.length<aimed.length,'Missing blocks or all shots blocked')
assert.ok(blocks.every(r=>r.speedOut<r.speedIn && r.peak<45),'Energy gained or abrupt block motion')
assert.ok(blockGaps.at(-1)<5 && blockGaps[Math.floor(.95*blocks.length)]<3,'Poorly placed block')
const punts=report('punts')
assert.equal(punts.length,180)
for(const row of punts) {
  assert.ok(/Foot|Toe/.test(row.part) && Math.abs(row.mm)<3 && row.peak<45,'Punt misplaced '+JSON.stringify(row))
}
const receipts=incoming.filter(r=>!r.intercepted)
assert.ok(receipts.length>=1490,'Missing receptions or too many interceptions')
for(const row of restarts) {
  assert.ok(!row.snap && row.angle < .01 && Math.abs(row.mm) < 5 && row.mask, 'Restart misplaced '+JSON.stringify(row))
  if(row.kind==='Kick-off') assert.ok(Math.abs(row.receiver)<10, 'Uncontrolled kick-off '+JSON.stringify(row))
}
for(const row of receipts) {
  assert.ok(Math.abs(row.mm)<10, 'Control misplaced '+JSON.stringify(row))
  assert.ok(row.hz!==60||row.peak<48, 'Unstable reception '+JSON.stringify(row))
}
assert.equal(rig.length,12)
assert.ok(gestures.length>=69)
assert.ok(strikes.length>=330*rates.split(',').length)
for(const row of strikes)assert.ok(Math.abs(row.meshGap)<3,'Missed strike '+JSON.stringify(row))
for (const g of gestures) {
  assert.ok(g.maxStep<42,'Abrupt turn in '+JSON.stringify(g))
}
const contacts={
  pass:'Foot|Toe',through:'Foot|Toe',cross:'Foot|Toe',shot:'Foot|Toe',driven:'Foot|Toe',
  finesse:'Foot|Toe',chip:'Foot|Toe',volley:'Foot|Toe',firsttime:'Foot|Toe',punt:'Foot|Toe',
  tackle:'Foot|Toe',slide:'Foot|Toe',block:'Thigh|Calf',intercept:'Foot|Toe',receive:'Foot|Toe',
  thigh:'Thigh',chest:'Spine',header:'Head',headerrun:'Head',headerlow:'Head',headerduel:'Head',
  dive:'Hand|Finger',divelow:'Hand|Finger',divehigh:'Hand|Finger',catch:'Hand|Finger',
  throw:'Hand|Finger',throwin:'Hand|Finger',roll:'Hand|Finger'
}
const moves=['idle','walk','run','brake','sprintturn','shield','jockey','fall','rise','handsidle','handsrun','handshold']
const names=[...Object.keys(contacts),...moves]
await run('action-strips',[names.join(',')],{
  PROBE:'1', NUMERIC_FRAMES:stills?'0':'1', VIEWS:stills?'side,front,back':'none', CELL:process.env.CELL??'210',
  AT:process.env.AT??'-12,-10,-8,-7,-6,-5,-4,-3,-2,-1,0,1,2,3,4,5,6,7,8,10,12,15,18,22,27,32,36',
})
const actions=[]
for(const name of names) {
  const {trace,contact}=report(name)
  const hit=trace[contact]
  assert.ok(hit && Number.isFinite(hit.gap),name+' missing frame')
  if(contacts[name]) {
    assert.match(hit.nearest, new RegExp(contacts[name]),name+' hit '+hit.nearest)
    assert.ok(Math.abs(hit.gap)<.01,name+' clearance '+hit.gap)
  }
  const low=Math.min(...trace.flatMap(f=>f.low))
  assert.ok(low>-.007,name+' sole below pitch '+low)
  const changes=trace.slice(5).flatMap(f=>Object.values(f.step))
  const peak=Math.max(...changes)
  assert.ok(peak<48,name+' unstable transition '+peak)
  if(name==='jockey'||name==='shield')assert.ok(Math.max(...trace.map(f=>f[name==='jockey'?'jockey':'faceShield']))>.5,name+' never started')
  actions.push({name,frames:trace.length,peak,lowMM:low*1000,...(contacts[name]?{contact,part:hit.nearest,gapMM:hit.gap*1000}:{})})
}
const possession=['carry','fullpace','curve','sprintturn','brake','walk','shield']
const carries=[]
if (!process.env.SKIP_CARRIES) {
  // Put these longer tests in their own subfolder to preserve the stills.
  const path=folder+'/carries'
  const child=spawn(process.execPath,['tools/action-strips.mjs',path,possession.join(',')],{
    stdio:'inherit',env:{...process.env,PROBE:'1',NUMERIC_FRAMES:'1',VIEWS:'none',AT:'-12,0,40,86'}
  })
  const [code]=await once(child,'exit')
  assert.equal(code,0,'Long carries failed')
  for (const name of possession) {
    const {trace}=report('carries/'+name)
    const taps=trace.flatMap((p,i)=> i && trace[i-1].touchAt!==p.touchAt ? [Math.round(p.gap*1000)] : [])
    const minimum=Math.min(...trace.map(f=>f.gap))
    assert.ok(taps.every(mm=>Math.abs(mm)<30),name+' dribble clearance '+taps)
    assert.ok(minimum>-.01,name+' lost boot clearance '+minimum)
    assert.ok(trace.every(p=>p.owner===9),name+' lost possession')
    carries.push({name,frames:trace.length,taps,minimumMM:minimum*1000})
  }
}
const total=results=>results.reduce((n,a)=>n+a.frames,0)
const summary={
  punts:{attempts:punts.length,frames:total(punts),maxStep:Math.max(...punts.map(r=>r.peak)),
    maxGapMM:Math.max(...punts.map(r=>Math.abs(r.mm)))},
  blocks:{attempts:aimed.length,contacts:blocks.length,frames:total(aimed),maxStep:Math.max(...aimed.map(r=>r.peak)),
    within15MM:blockGaps.filter(x=>x<=15).length,p95MM:blockGaps[Math.floor(.95*blockGaps.length)],maxGapMM:blockGaps.at(-1),timing:report('block-cost')},
  goalkeeping:{rates:keeperRates,attempts:attempts.length,contacts:saves.length,frames:total(attempts),maxStep:Math.max(...attempts.map(r=>r.peak)),
    within15MM:gaps.filter(x=>x<=15).length,p95MM:gaps[Math.floor(.95*gaps.length)],maxGapMM:gaps.at(-1)},
  rig:{players:rig.length,frames:total(rig),maxSeamMM:Math.max(...rig.map(r=>r.worstSeamMM)),
    stamps:rig.reduce((n,a)=>n+a.stamps,0),maxPrintMM:Math.max(...rig.map(r=>r.stampHeightMM)),maxShadowMM:Math.max(...rig.map(r=>r.shadowMM)),
    maxPenetrationMM:Math.max(...rig.map(r=>r.worstFloorMM)),maxStep:Math.max(...rig.map(r=>r.maxStepDegrees))},
  gestures:{tested:gestures.length,frames:total(gestures),maxStep:Math.max(...gestures.map(g=>g.maxStep))},
  strikes:{rates,shotsAndPasses:strikes.length,frames:total(strikes),maxGapMM:Math.max(...strikes.map(r=>Math.abs(r.meshGap)))},
  restarts:{deliveries:restarts.length,frames:total(restarts),maxGapMM:Math.max(...restarts.map(r=>Math.abs(r.mm))),
    kickoffReceiptMM:Math.max(...restarts.map(r=>Math.abs(r.receiver??0)))},
  receptions:{touches:receipts.length,frames:total(receipts),maxGapMM:Math.max(...receipts.map(r=>Math.abs(r.mm))),
    marked:receipts.filter(r=>r.type==='marked').length,intercepted:incoming.length-receipts.length,
    maxStep60:Math.max(...receipts.filter(r=>r.hz===60).map(r=>r.peak))},
  actions,carries
}
writeFileSync(folder+'/summary.json', JSON.stringify(summary,null,2)+'\n')
console.log('Verified',names.length,'match actions,',gestures.length,'gestures,',strikes.length,'strikes,',total(rig),'rig frames. See',folder+'/summary.json')
