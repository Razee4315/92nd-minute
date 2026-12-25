#!/usr/bin/env node
/**
 * Fast CPU check for an already captured run, using the live match rig.
 *
 *   node tools/pose-lab.mjs touchBefore --compare touchD
 *   node tools/pose-lab.mjs touchBefore --at 162.15,58.667 --samples
 *   node tools/pose-lab.mjs touchAfter --seed 100 --at 81.483 --tail 14 --details --json
 *
 * Node 24, with normal game dependencies installed. No server, Vite or WebGL.
 * Read-only. JSON output follows tools/touch-cases.mjs, with optional detail.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { performance } from 'node:perf_hooks'
import { loadRig } from './pose-lab-rig.mjs'
import { replayCases } from './pose-lab-replay.mjs'

const help = `node tools/pose-lab.mjs [touchAfter | touchBefore | folder | cases-*.json] [options]
  --at 39.3,81.483    Match timestamps in seconds, rounded to 1 ms
  --seed 100          Filter match seed(s), comma-separated
  --name Slide,Thigh  Filter event type(s)
  --shirt=-1          Filter shirt number(s), signed
  --threshold 15      Replay cases whose original gap magnitude was at least this many mm
  --clubs 0,1         Home and away clubs, zero-based
  --source ./project  Alternate trusted game checkout for reproducing an earlier run
  --tail 6            Poses to measure at the end of each tape, or "all"
  --samples           Print each measured frame
  --details           Add ankle, toe, knee, hand, spine, sole and ball data to each sample
  --summary           Print just the totals
  --json              Write rows to stdout. Summaries go to stderr
  --compare touchD    Compare to browser contacts.json (folder, label or file)
  --strict            Fail above 0.01 mm or degrees, label changes except ties, or missing rows
  --help              Show usage
Distances and boot clearances use mm. Positive gaps mean separation and negative values
mean overlap. Positions and height use metres. Joint steps use degrees per 1/60 s.`

const fields = (names, type) => Object.fromEntries(names.split(' ').map(name => [name, { type }]))
const { values: v, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    ...fields('at seed name shirt threshold clubs tail compare source', 'string'),
    ...fields('samples details summary json strict help', 'boolean'),
  },
})
if (v.help) { console.log(help); process.exit(0) }
if (positionals.length > 1) throw Error('Supply one tape source per run')
if (v.strict && !v.compare) throw Error('--strict requires --compare')
const fieldwork = fileURLToPath(new URL('../.capture/fieldwork/', import.meta.url))
function locate(input) {
  const name = fs.existsSync(input) ? path.resolve(input) : path.join(fieldwork, input)
  if (!fs.existsSync(name)) throw Error('No such tape or report: ' + input)
  return name
}
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const round = x => Math.round(1000*x)/1000
const numbers = text => {
  if (text == null) return null
  const list = text.split(',').map(s => s.trim() === '' ? NaN : Number(s))
  if (!list.every(Number.isFinite)) throw Error('Invalid numeric list: ' + text)
  return list
}
const at = numbers(v.at)?.map(round)
const seeds = numbers(v.seed), shirts = numbers(v.shirt)
const names = v.name?.toLowerCase().split(',').map(s => s.trim())
const clubs = numbers(v.clubs ?? '0,1')
const threshold = Number(v.threshold ?? 0)
const tail = v.tail === 'all' ? Infinity : Number(v.tail ?? 6)
if (clubs.length !== 2 || !clubs.every(Number.isInteger)) throw Error('Specify two club indices')
if (tail !== Infinity && (!Number.isInteger(tail) || tail < 1)) throw Error('Expected a positive --tail or "all"')
if (!Number.isFinite(threshold) || threshold < 0) throw Error('Invalid --threshold')
const source = locate(positionals[0] ?? 'touchAfter')
const cases = []
const files = fs.statSync(source).isDirectory()
  ? fs.readdirSync(source).filter(file => /^cases-.*\.json$/.test(file)).sort().map(file => path.join(source, file))
  : [source]
for (const file of files) {
  // An aggregate fixture such as cases-receiving.json can carry several seeds.
  const numbered = /^cases-(-?\d+(?:\.\d+)?)\.json$/.exec(path.basename(file))
  if (seeds && numbered && !seeds.includes(Number(numbered[1]))) continue
  for (const c of read(file)) {
    if (at && !at.includes(round(c.at))) continue
    if (seeds && !seeds.includes(c.seed)) continue
    if (shirts && !shirts.includes(c.n)) continue
    if (names && !names.includes(c.name.toLowerCase())) continue
    if (Math.abs(c.mm) < threshold) continue
    if (!Array.isArray(c.tape) || !c.tape.length) throw Error('Expected captured tapes in ' + file)
    cases.push(c)
  }
}
if (!cases.length) throw Error('No recorded contacts matched in ' + source)
if (at) {
  const missing = at.filter(t => !cases.some(c => round(c.at) === t))
  if (missing.length) throw Error('Missing requested timestamps: ' + missing.join(', '))
}

const start = performance.now()
const rig = await loadRig(cases.map(c => c.n), clubs, v.source)
const ready = performance.now()
const rows = replayCases(rig, cases, { tail, details: v.details })
const finish = performance.now()
const out = v.json ? console.error : console.log
const fixed = n => n.toFixed(3)
if (v.json) console.log(JSON.stringify(rows))
else if (!v.summary) {
  console.log('Seed            At (s)  No.   Event        Old mm     Gap mm  Nearest       Turf mm  Peak °/60Hz  Joint')
  const left = (x, w) => String(x ?? '-').padEnd(w)
  const right = (x, w) => String(x ?? '-').padStart(w)
  for (const r of rows) {
    const sample = r.samples.at(-1)
    console.log(left(round(r.seed),11),right(fixed(r.at),10),right(r.n,4),left(r.name,11),right(fixed(r.prev),9),
      right(fixed(r.gap),10),left(r.part,13),right(fixed(sample.turf),8),right(fixed(r.max),11),r.joint)
    if (v.samples || v.details) for (const s of r.samples) console.log('  ', JSON.stringify(s))
  }
}
const samples = rows.flatMap(r => r.samples)
const high = (list, f) => list.reduce((m,x) => Math.max(f(x), m), 0)
out(`${rows.length} contacts, ${cases.reduce((n,c) => n+c.tape.length,0)} poses, ${samples.length} sampled frames. ` +
  `Contacts beyond 15 mm: ${rows.filter(r => Math.abs(r.gap)>15).length}. ` +
  `Largest absolute gap: ${fixed(high(rows, r => Math.abs(r.gap)))} mm. ` +
  `Peak joint step: ${fixed(high(rows,r => r.max))}°. Lowest sole: ${fixed(samples.reduce((m,s)=>Math.min(s.turf,m),Infinity))} mm. ` +
  `Setup ${Math.round(ready-start)} ms, replay ${Math.round(finish-ready)} ms.`)

if (v.compare) {
  const input = locate(v.compare)
  const reference = read(fs.statSync(input).isDirectory() ? path.join(input, 'contacts.json') : input)
  const key = r => [r.seed,r.at,r.n,r.name].join('/')
  const expected = new Map(reference.map(r => [key(r), r]))
  const differences = []
  let comparisons=0, maxGap=0, maxStep=0, maxTurf=0, ties=0, missing=0
  for (const row of rows) {
    const r = expected.get(key(row))
    if (!r) { missing++; differences.push(key(row)+' missing in reference'); continue }
    let delta=0, angle=0, ground=0, different=''
    const end = Math.min(r.samples.length, row.samples.length)
    for (let j=1; j<=end; j++) {
      const a=row.samples.at(-j), b=r.samples.at(-j)
      delta=Math.max(delta, Math.abs(a.gap-b.gap))
      angle=Math.max(angle, Math.abs(a.step-b.step))
      ground=Math.max(ground, Math.abs(a.turf-b.turf))
      if (!different) for (const attr of ['t','part','joint']) if (a[attr] !== b[attr]) {
        if (attr === 'joint' && a.step === b.step && a.jointTies?.includes(b.joint)) { ties++; continue }
        different = ', ' + attr + ' at ' + a.t + ' ' + b[attr] + ' -> ' + a[attr]
        break
      }
      comparisons++
    }
    maxGap=Math.max(maxGap,delta)
    maxStep=Math.max(maxStep,angle)
    maxTurf=Math.max(maxTurf,ground)
    if (different || Math.max(delta,angle,ground)>.010001)
      differences.push(key(row)+' gap Δ'+fixed(delta)+' mm, joint Δ'+fixed(angle)+'°, turf Δ'+fixed(ground)+' mm'+different)
  }
  if (!v.summary) for (const d of differences) out('  '+d)
  out(`Compared ${comparisons} frames against ${v.compare}. ${differences.length} differing or missing cases. ` +
    `Max absolute deltas: ${fixed(maxGap)} mm gap, ${fixed(maxTurf)} mm sole, ${fixed(maxStep)}° joint.`)
  if (ties) out(`${ties} frames had equal joint maxima with a different tie-break at 0.001° precision.`)
  if (missing) out(`${missing} inputs had no matching event. Check that the reference uses the same capture.`)
  if (v.strict && differences.length) process.exitCode=1
}
