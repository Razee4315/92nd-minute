// Compare full matches up to the first disputed aerial control. Replaying
// the same ball coordinates would hide whether the rebound itself changed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const sample = version => {
  const read = file => JSON.parse(readFileSync('evidence/'+version+'/'+file, 'utf8'))[0]
  const contact = read('contacts.json')
  const trace = read('follow/cases-release.json').tape.slice(-6)
  assert.equal(contact.samples.length,6)
  assert.equal(contact.n,-21)
  assert.ok(Math.abs(trace[0].claiming)<.0001 && trace[0].claim==='chest')
  for (const [i,t] of trace.entries()) {
    assert.ok(t.lead && Math.abs(i/30-t.claiming)<.0002)
    assert.ok(Math.abs(contact.samples[i].t-t.clock)<.001)
    assert.ok(Math.abs(contact.samples[i].height-t.watch.y)<.001)
  }
  console.log(version,contact.samples.map(s=>[s.t,s.gap,s.part]))
  return {trace,contact}
}
const before = sample('original')
const updated = sample('current')
for (const field of ['watch','at','velocity']) {
  const a = before.trace[0][field], b = updated.trace[0][field]
  assert.ok(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z) < .001, field+' at reception')
}
assert.ok(before.contact.samples.some(s=>s.gap < -15))
assert.ok(updated.contact.samples.every(s=>s.gap >= -15 && s.step < 44))
assert.ok(Math.abs(updated.contact.samples[0].gap) <= 15)
assert.ok(updated.contact.samples.at(-1).gap > 0)
