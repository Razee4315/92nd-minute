// Fail on missed contacts or a discontinuity at a short impact frame.
// These are replay and motion checks. A score is never a test predicate.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2] ?? 'evidence'
const read = name => JSON.parse(readFileSync(join(dir,name),'utf8'))
const files = readdirSync(dir)
const problems = []
const measure = (gap,step,label) => {
  if (!Number.isFinite(gap) || Math.abs(gap)>15) problems.push([label,'distance (mm)',gap])
  if (!Number.isFinite(step) || step>=44) problems.push([label,'degrees per 1/60 s',step])
}
if (files.includes('contacts.json')) {
  const cases=JSON.parse(readFileSync('tools/fixtures/cadence/cases-cadence.json','utf8'))
  const rows=read('contacts.json')
  assert.equal(cases.length,12)
  assert.equal(rows.length,cases.length)
  for(const c of cases) {
    const label=[c.name,c.seed,c.n,c.at].join('/')
    const row=rows.find(r=>r.seed===c.seed && r.n===c.n && r.at===c.at && r.name===c.name)
    assert.ok(row,label)
    assert.equal(row.samples.length,6)
    assert.equal(row.prev,c.mm)
    assert.equal(row.samples.at(-1).t,c.at)
    assert.ok(files.includes('at-'+c.seed+'-'+c.at+'.jpg'))
    measure(row.gap,row.max,label)
    if(['Save','Throw','Catch'].includes(c.name) && !/Hand|Finger|Thumb|Pinky|Index|Middle|Ring/.test(row.part)) problems.push([label,'expected a glove',row.part])
    if(['Volley','Shot','Slide'].includes(c.name) && !/Foot|Toe/.test(row.part)) problems.push([label,'expected a boot',row.part])
    console.log(label, row.part, row.gap, row.max)
  }
} else {
  const reports=files.filter(name=>/^play-.*\.json$/.test(name)).map(read)
  const expected = Number(process.argv[3] ?? 8)
  assert.ok(Number.isInteger(expected) && expected > 0)
  assert.equal(reports.length,expected)
  assert.equal(new Set(reports.map(r=>r.seed)).size,expected)
  for(const report of reports){
    assert.ok(report.frames>1000 && report.touches.length>10)
    assert.ok(Number.isInteger(report.chestRecovery.frames))
    for(const miss of report.chestRecovery.overlaps)
      problems.push([report.seed,'after chest reception',miss.n,miss.at,miss.part,miss.mm])
    for(const touch of report.touches) {
      measure(touch.mm,touch.peak,[report.seed,touch.name,touch.at,touch.n,touch.part].join('/'))
      if(['Catch','Save','Throw','Keeper claim'].includes(touch.name) &&
          !touch.gloves?.some(mm=>Number.isFinite(mm) && Math.abs(mm)<=15))
        problems.push([report.seed,'glove distance',touch.name,touch.at,touch.gloves])
    }
    for(const jump of report.jumps)problems.push([report.seed,jump.at,jump.joint,jump.peak])
  }
  console.log(reports.length,'matches',reports.reduce((s,r)=>s+r.touches.length,0),'contacts checked',
    reports.reduce((s,r)=>s+r.chestRecovery.frames,0),'chest recovery frames')
}
assert.deepEqual(problems,[])
