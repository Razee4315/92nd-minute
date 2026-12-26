#!/usr/bin/env node
// Validate the same eleven difficult receives in the browser or on the Node rig.
//   node tools/check-receptions.mjs evidence/contacts/contacts.json
//   node tools/pose-lab.mjs tools/fixtures/receiving --json | node tools/check-receptions.mjs -
import { readFileSync } from 'node:fs'

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/receiving/cases-receiving.json', import.meta.url), 'utf8'))
const key = c => [c.seed, c.at, c.n, c.name].join('/')
const expected = new Map(fixtures.map(c => [key(c), c]))
if (fixtures.length !== 11 || expected.size !== 11) throw Error('Expected 11 distinct reception fixtures')

// Labels are the strongest bone on a nearby skin vertex, including seam
// triangles. A knee can be labelled Calf, and the shorts can read Pelvis.
// Keep the exact label visible even when a shared seam is permitted.
const parts = {
  Thigh: /^(?:[LR]_)?(?:Thigh|Knee|Calf|Pelvis|Shorts)$/i,
  Control: /^(?:[LR]_)?(?:Foot|Toe\d*|Ankle|Calf|Shin|Boot)$/i,
}
const maxGap = 15, maxStep = 44
const soleFloor = -7 // mm, same ground tolerance as movement-test.mjs
const signed = n => Number.isFinite(n) ? (n > 0 ? '+' : '') + n.toFixed(3) : 'invalid'
const near = (a,b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) <= .000501
const word = s => typeof s === 'string' && s.trim().length > 0
const validJoint = (joint, angle) => word(joint) || (angle === 0 && joint === '')

export function checkReceptions(rows, log = console.log) {
  if (!Array.isArray(rows)) throw Error('Expected a contacts.json array')
  const seen = new Set(), failures = []
  let passed = 0, frames = 0, overlaps = 0, deepest = 0, peak = 0, largest = 0, lowest = Infinity
  for (const r of rows) {
    if (!r || typeof r !== 'object') { failures.push('Invalid result row'); continue }
    const id = key(r), fixture = expected.get(id)
    if (!fixture || !['seed','at','n','name'].every(k => r[k] === fixture[k])) {
      failures.push('Unexpected event ' + id)
      continue
    }
    if (seen.has(id)) { failures.push('Duplicate event ' + id); continue }
    seen.add(id)
    const errors = []
    const samples = r.samples
    if (!Array.isArray(samples) || samples.length < 6 || samples.length > fixture.tape.length) {
      failures.push(id + ' requires at least six consecutive final samples from its tape')
      continue
    }
    if (!near(r.prev, fixture.mm)) errors.push('wrong source gap')
    const earlier = []
    const input = fixture.tape.slice(-samples.length)
    let worst = 0
    for (const [i,s] of samples.entries()) {
      const p = input[i]
      if (!s || ![s.t, s.gap, s.turf, s.height, s.ahead, s.claiming, s.step].every(Number.isFinite) ||
          s.step < 0 || !word(s.part) || !validJoint(s.joint, s.step)) {
        errors.push('invalid sample ' + (i+1))
        continue
      }
      frames++
      const ahead = ['x','y','z'].reduce((a,k) => a + (p.watch[k] - p.at[k]) * p.face[k], 0)
      if (!near(s.t, p.clock) || !near(s.height, p.watch.y) || !near(s.ahead, ahead) ||
          !near(s.claiming, p.claiming) || s.claim !== p.claim)
        errors.push('sample ' + (i+1) + ' differs from recorded input')
      worst = Math.max(worst, s.step)
      if (i < samples.length-1 && s.gap < 0) {
        earlier.push(s.t + 's ' + s.part + ' ' + signed(s.gap) + 'mm')
        deepest = Math.min(deepest, s.gap)
        overlaps++
      }
    }
    peak = Math.max(peak, worst)
    if (worst > maxStep) errors.push('joint step ' + worst + '° exceeds 44° per 1/60 s')
    if (!near(r.max, worst) || !validJoint(r.joint, r.max)) errors.push('invalid peak joint measurement')
    const hit = samples.at(-1)
    if (!hit || !near(hit.t, r.at) || !near(r.gap, hit.gap) || hit.part !== r.part)
      errors.push('contact does not match final sample')
    if (!Number.isFinite(r.gap) || Math.abs(r.gap) > maxGap) errors.push('outside ±15 mm')
    if (!word(r.part) || !parts[r.name]?.test(r.part.replace(/^_/, '')))
      errors.push('unexpected ' + r.name + ' contact region ' + r.part)
    if (!Number.isFinite(hit?.turf) || hit.turf <= soleFloor) errors.push('sole at or below −7 mm')
    if (Number.isFinite(r.gap)) largest = Math.max(largest, Math.abs(r.gap))
    if (Number.isFinite(hit?.turf)) lowest = Math.min(lowest, hit.turf)
    log(`${errors.length ? 'FAIL' : 'PASS'} ${id}  ${r.part} ${signed(r.gap)}mm  sole ${signed(hit?.turf)}mm  peak ${worst.toFixed(3)}°  ${r.joint}`)
    if (earlier.length) log('  Earlier overlap ' + earlier.join(', '))
    if (errors.length) failures.push(id + ' ' + errors.join(', '))
    else passed++
  }
  for (const id of expected.keys()) if (!seen.has(id)) failures.push('Missing event ' + id)
  log(`${passed}/11 valid contacts, ${rows.length} rows, ${frames} measured frames. Largest absolute gap ${largest.toFixed(3)} mm. ` +
    `Peak step ${peak.toFixed(3)}° per 1/60 s. Lowest contact sole ${signed(lowest)} mm. ` +
    `Earlier overlaps ${overlaps}, deepest ${signed(deepest)} mm.`)
  if (failures.length) throw Error(failures.join('\n'))
}

if (import.meta.main) {
  try {
    const file = process.argv[2]
    if (!file) throw Error('Usage: node tools/check-receptions.mjs contacts.json')
    checkReceptions(JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8')))
  } catch (error) {
    console.error('Reception check failed\n' + error.message)
    process.exitCode = 1
  }
}
