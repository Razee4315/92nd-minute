// The scenes after a foul: long enough to enjoy, everyone in them, nobody walking through anybody,
// and nothing about the match changed by watching or skipping them.
import assert from 'node:assert/strict'
import { Vector3 as V } from 'three'
import { Match, neutral } from './src/match'
import { casting, castFoul, foulCues, foulShot, foulShotStart, foulShotKind, gazeOf, type Card } from './src/foulScene'

function foul(card: Card, seed = 0) {
  const m = new Match(4, 1, '4-3-3', false, false, seed)
  m.phase = 'play'
  for (let i = 0; i < 40; i++) m.tick(1 / 60, neutral)
  const v = m.players[8], o = m.players[17]
  const x = 30 + ((seed * 13) % 45), z = -20 + ((seed * 7) % 40)
  v.pos.set(x, 0, z)
  o.pos.set(x - 0.9, 0, z + 0.2)
  m.referee.pos.set(x - 9, 0, z * 0.4)
  // Two others are caught in the middle of something when the whistle goes.
  m.players[14].slide = 0.5
  m.players[5].fall = 0.3
  m.players[6].stun = 0.4
  o.sentOff = card === 'red' || card === 'second'
  v.fall = 0.001
  m.pending = null
  m.restart = 'Free kick'
  m.incident = castFoul({ players: m.players, referee: m.referee, offender: 17, victim: 8, card, seed: seed * 3.7 + 1, late: (seed % 5) / 4, margin: seed % 3 })
  return m
}

const bands = { plain: [4, 5.2], yellow: [8, 10], second: [12, 15], red: [12, 15] } as const
const told = new Set<string>()
let quickest = 0
let closest = 9
for (const card of [null, 'yellow', 'second', 'red'] as const) {
  const { end } = foulCues(card)
  const [least, most] = bands[card ?? 'plain']
  assert.ok(end >= least && end <= most, `${card} scene lasts ${end} s`)
  for (let seed = 0; seed < 24; seed++) {
    const m = foul(card, seed)
    const scene = m.incident!
    const before = m.players.map((p) => p.pos.clone())
    const label = `${card} #${seed}`
    told.add(scene.parts.flatMap((p) => p.acts.map((a) => a.v)).join())
    const gaze = new V()
    let away = 0, seen = 0
    const acted = new Set<number>()
    let steps = 0
    const crowd = new Set<number>()
    while (m.incident) {
      const was = m.players.map((p) => p.pos.clone())
      m.tick(1 / 60, neutral)
      steps++
      assert.ok(steps < end * 60 + 5, `${label} never ends`)
      if (!m.incident) break
      if (scene.age > 1.8) assert.ok(!m.players[14].slide && !m.players[5].fall && !m.players[6].stun, `${label}: somebody is frozen in his fall`)
      m.players.forEach((p, i) => {
        if (p.sentOff && i !== scene.offender) return
        const step = p.pos.distanceTo(was[i])
        // Only at the first cut of a card scene, when the picture changes, may somebody be nearer than he was.
        if (step > 0.09 && i !== scene.victim && i !== scene.offender && scene.age > 0.3) assert.ok(card && Math.abs(scene.age - foulShotStart(card, 1, scene.version)) < 0.02, `${label}: player ${i} jumps at ${scene.age.toFixed(2)} s`)
        else if (scene.age > 1.2 && !(card && Math.abs(scene.age - foulShotStart(card, 1, scene.version)) < 0.02) && i !== scene.offender && i !== scene.victim) quickest = Math.max(quickest, p.vel.length())
        if (Math.hypot(p.pos.x - m.referee.pos.x, p.pos.z - m.referee.pos.z) < 3.2 && i !== scene.offender && p.team === 1 && scene.age < Math.min(foulCues(card).card, foulCues(card).red)) crowd.add(i)
        const { now } = scene.parts[i]
        if (now.act) acted.add(i)
        gazeOf(scene, now.look, m.players, m.referee.pos, p.pos, gaze)
        assert.ok(Number.isFinite(gaze.x + gaze.y + gaze.z), `${label} player ${i} looks at nothing`)
        // Turned towards what he watches, unless he is walking or has just changed his mind.
        if (p.vel.length() < 0.3 && scene.age > 1.5 && i !== scene.victim) {
          gaze.sub(p.pos).setY(0)
          seen++
          if (gaze.lengthSq() > 0.05 && p.face.angleTo(gaze) > 1.5) away++
        }
        for (const q of m.players) if (q.i > i && !q.sentOff && scene.age > 1.6 && q.i !== scene.victim && i !== scene.victim) closest = Math.min(closest, Math.hypot(p.pos.x - q.pos.x, p.pos.z - q.pos.z))
      })
    }
    assert.ok(away / Math.max(1, seen) < 0.15, `${label}: ${((100 * away) / seen).toFixed(0)}% stand with their back to it`)
    assert.ok(acted.size >= 19, `${label}: only ${acted.size} players do anything`)
    if (card) assert.ok(crowd.size >= 2, `${label}: only ${crowd.size} team-mates plead with the referee before the card`)
    assert.equal(m.phase, 'restart')
    // Skipped at any moment, the match goes on from exactly the same places.
    const early = foul(card, seed)
    for (let i = 0; i < 70 + seed * 6 && early.incident; i++) early.tick(1 / 60, neutral)
    early.skipIncident()
    assert.equal(early.incident, null)
    for (const p of m.players) {
      const q = early.players[p.i]
      if (p.i !== 17 && p.i !== 8) assert.ok(p.pos.distanceTo(q.pos) < 1e-6, `${label}: skipping moved player ${p.i}`)
    }
    assert.ok(before.length === 22)
  }
}
assert.ok(quickest < 4.6, `Someone rushes at ${quickest.toFixed(1)} m/s`)
assert.ok(closest > 0.38, `Players walk through each other: ${closest.toFixed(2)} m`)
assert.ok(told.size > 90, `Only ${told.size} different scenes`)
for (const card of [null, 'yellow', 'second', 'red'] as const) for (let v = 0; v < 6; v++) {
  const last = foulShot(card, 99, v)
  assert.ok(last >= 1 && last <= 4)
  if (card) assert.ok(Array.from({ length: last + 1 }, (_, i) => foulShotKind(card, i, v)).includes('card'), 'the card is never shown')
}
assert.ok(Object.values(casting).every((list) => list.length > 3))
console.log(`Foul scenes passed: ${told.size} different, fastest walk ${quickest.toFixed(1)} m/s, closest ${closest.toFixed(2)} m`)

// Time runs out while a foul is being shown. Skipping the scene must land on half-time, not on a frozen pitch.
{
  const m = foul('yellow') as any
  m.minutes = 2
  m.elapsed = 59.9
  assert.ok(m.incident, 'the foul is shown')
  m.elapsed = 61
  m.skipIncident()
  assert.equal(m.incident, null)
  for (let i = 0; i < 120 && m.phase !== 'interval'; i++) m.tick(1 / 60)
  assert.equal(m.phase, 'interval')
  m.secondHalf()
  m.tick(1 / 60)
  assert.equal(m.half, 2)
  assert.notEqual(m.phase, 'interval')
}
