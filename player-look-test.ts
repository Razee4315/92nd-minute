import assert from 'node:assert/strict'
import { decodeMotion } from './src/motionLibrary'
import fs from 'node:fs'
import * as T from 'three'
import { Vector3 as V } from 'three'
import { chooseOfficialKit, unlike } from './src/officialKit'
import { teams } from './src/clubs'
import { names, reserves } from './src/match'
import { expression, sculpt } from './src/expressions'
import {
  ALL_HEADS,
  AWAY_NUMBERS,
  HEAD_CALIBRATION,
  HOME_NUMBERS,
  RESERVE_NUMBERS,
  clubReserves,
  clubRosters,
  clubStarterNames,
  featuredPlayers,
  headToneHex,
  identityForRosterSlot,
  kitNameForRosterSlot,
  officialIdentity,
  rosterHead,
} from './src/rosterIdentities'

// 1. Club kit metadata completeness & uniqueness
assert.equal(teams.length, 6)
assert.equal(new Set(teams.map((t) => t.name)).size, 6)
assert.equal(new Set(teams.map((t) => t.code)).size, 6)
assert.equal(new Set(teams.map((t) => t.kitStyle)).size, 6)
assert.equal(new Set(teams.map((t) => t.kitName)).size, 6)
for (const club of teams) {
  assert.match(club.primary, /^#[0-9a-f]{6}$/i)
  assert.match(club.secondary, /^#[0-9a-f]{6}$/i)
  assert.match(club.keeperPrimary, /^#[0-9a-f]{6}$/i)
  assert.match(club.keeperSecondary, /^#[0-9a-f]{6}$/i)
  assert.ok(club.kitName.trim().length >= 5)
}

// 2. 96 unique club players + 1 unique match official (zero duplicate names)
assert.equal(clubRosters.length, teams.length)
const allNames = new Set<string>()
const allFullNames = new Set<string>()
const allKitNames = new Set<string>()

for (const [clubIndex, roster] of clubRosters.entries()) {
  assert.equal(roster.club, clubIndex)
  assert.equal(roster.starters.length, 11)
  assert.equal(roster.reserves.length, 5)
  assert.equal(roster.starters.filter((p) => p.look.captain).length, 1, `Club ${clubIndex} needs 1 captain`)
  assert.equal(roster.reserves.filter((p) => p.look.captain).length, 0)

  for (const player of [...roster.starters, ...roster.reserves]) {
    assert.ok(!allNames.has(player.name), `Duplicate surname: ${player.name}`)
    assert.ok(!allFullNames.has(player.fullName), `Duplicate fullName: ${player.fullName}`)
    assert.ok(!allKitNames.has(player.kitName), `Duplicate kitName: ${player.kitName}`)
    allNames.add(player.name)
    allFullNames.add(player.fullName)
    allKitNames.add(player.kitName)
    assert.equal(player.kitName, player.name.toUpperCase())
    if (player.position === 'GK') assert.equal(player.look.wristTape, 0)
  }
}
assert.ok(!allNames.has(officialIdentity.name))
assert.ok(!allFullNames.has(officialIdentity.fullName))
assert.equal(allNames.size, 96)
assert.equal(officialIdentity.look.wristTape, 0)
assert.equal(officialIdentity.look.captain, false)
assert.equal(new Set(featuredPlayers.map(f=>f.mesh)).size, teams.length)
for (const [club, star] of featuredPlayers.entries()) {
  assert.equal(clubRosters[club].starters.filter(p=>p.featured).length,1)
  for (const num of [HOME_NUMBERS[9], AWAY_NUMBERS[9]]) {
    const ident = identityForRosterSlot(club,num)
    assert.equal(ident.featured,star)
    assert.equal(ident.fullName,star.name)
    assert.equal(ident.position,'CF')
    assert.ok(fs.existsSync('public/players/'+star.mesh+'_head.webp'))
  }
}

// 3. Consistency with match.ts and league-test.mjs expectations
assert.deepEqual(clubStarterNames(0), names[0])
assert.deepEqual(clubStarterNames(1), names[1])
assert.deepEqual(
  clubReserves(0).map((r) => ({ number: r.number, name: r.name })),
  reserves,
)
assert.equal(clubStarterNames(3)[0], 'Baig')

// 4. Deterministic head assignments & adjacency/mode variety
for (const line of [HOME_NUMBERS, AWAY_NUMBERS]) {
  const lineHeads = line.map((id) => rosterHead(id))
  for (let i = 1; i < lineHeads.length; i++) {
    assert.notEqual(lineHeads[i], lineHeads[i - 1], `Adjacent duplicate head at index ${i}`)
  }
  assert.ok(new Set(lineHeads).size >= 7, 'Each starting XI should showcase wide head variety')
}
const fkHeads = [10, -1, -8, -6, -2, -16, -19].map((id) => rosterHead(id))
assert.equal(new Set(fkHeads).size, 7, 'Free-kick striker, keeper and 5-man wall must have 7 unique heads')
const breakHeads = [10, -1, -8, -6, 20, 21].map((id) => rosterHead(id))
assert.equal(new Set(breakHeads).size, 6, 'Counterattack actors must have 6 unique heads')
assert.notEqual(rosterHead(0), rosterHead(1))
assert.notEqual(rosterHead(0), rosterHead(-1))

// 5. Calibrated skin profiles & club-specific kit name resolution
for (const head of ALL_HEADS) {
  const cal = HEAD_CALIBRATION[head]
  assert.equal(headToneHex(head), cal.toneHex)
  assert.ok(cal.melanin > 0 && cal.melanin < 1)
  assert.ok(cal.hairGate > 0.04 && cal.hairGate < 0.7)
  assert.ok(cal.normalScale >= 0.2 && cal.normalScale <= 0.6)
  for (const ch of cal.bodyResidual) assert.ok(ch >= 0.9 && ch <= 1.35)
}

const strikerKitNames = new Set<string>()
for (let club = 0; club < teams.length; club++) {
  strikerKitNames.add(kitNameForRosterSlot(club, 10))
  for (const id of [...HOME_NUMBERS, ...AWAY_NUMBERS, ...RESERVE_NUMBERS]) {
    const ident = identityForRosterSlot(club, id)
    const cal = HEAD_CALIBRATION[ident.look.head]
    assert.equal(ident.look.head, rosterHead(id))
    for (let k = 0; k < 3; k++) {
      const expected = cal.bodyResidual[k] * ident.look.skinShift[k]
      assert.ok(
        Math.abs(ident.look.bodySkinMul[k] - expected) < 0.001,
        `Body/face calibration mismatch on club ${club} id ${id} ch ${k}`,
      )
      assert.ok(ident.look.skinShift[k] >= 0.7 && ident.look.skinShift[k] <= 1.2)
      assert.ok(ident.look.sssTint[k] > 0.01 && ident.look.sssTint[k] < 0.35)
      assert.ok(ident.look.hairTint[k] >= 0.5 && ident.look.hairTint[k] <= 1.35)
    }
  }
}
assert.equal(strikerKitNames.size, teams.length)

// 6. Facial sculpt geometry & expression checks across all 8 heads
const packed = fs.readFileSync('public/players/motion.bin')
const motion = decodeMotion(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength) as ArrayBuffer)
const upperLipIndex = motion.rig.findIndex(([name]) => name === '_MUpperLip')
assert.ok(upperLipIndex >= 0)

function loadHeadGeo(head: string) {
  const raw = fs.readFileSync(`public/players/${head}_head.bin`)
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)
  const [count, indexCount] = new Uint32Array(buf, 0, 2)
  const g = new T.BufferGeometry()
  let offset = 8
  for (const [key, n, Type] of [
    ['position', 3, Float32Array],
    ['normal', 3, Float32Array],
    ['uv', 2, Float32Array],
    ['skinIndex', 4, Uint16Array],
    ['skinWeight', 4, Float32Array],
  ] as const) {
    const a = new Type(buf, offset, count * n)
    offset += a.byteLength
    g.setAttribute(key, new T.BufferAttribute(a, n))
  }
  g.setIndex(new T.BufferAttribute(new Uint16Array(buf, offset, indexCount), 1))
  return g
}

for (const head of [...ALL_HEADS,...featuredPlayers.map(f=>f.mesh)]) {
  const geo = sculpt(loadHeadGeo(head), upperLipIndex)
  const [open, smile, brow, blink] = geo.morphAttributes.position as T.BufferAttribute[]
  const pos = geo.getAttribute('position')
  let maxUpperDrop = 0
  let maxLowerRise = 0
  let eyeSmileVerts = 0
  for (let i = 0; i < pos.count; i++) {
    for (const target of [open, smile, brow, blink]) {
      assert.ok(
        Number.isFinite(target.getX(i)) &&
          Number.isFinite(target.getY(i)) &&
          Number.isFinite(target.getZ(i)),
      )
    }
    const y = pos.getY(i)
    const dy = blink.getY(i)
    if (y >= 1.682) maxUpperDrop = Math.max(maxUpperDrop, -dy)
    else if (y > 1.66) maxLowerRise = Math.max(maxLowerRise, dy)
    if (y > 1.662 && y < 1.69 && smile.getY(i) > 0.0005) eyeSmileVerts++
  }
  assert.ok(maxUpperDrop > maxLowerRise * 1.4, `${head} blink should close mainly with upper lid`)
  assert.ok(eyeSmileVerts >= 2, `${head} smile should engage outer eye/cheek`)
}

// Verify individualized anthem cadence & light-mode fast-path
const wA = [0, 0, 0, 0]
const wB = [0, 0, 0, 0]
expression(wA, 10, 0, { at: new V(), heading: 0, clock: 9.2, idle: 1, pace: 0, anthem: 1 })
expression(wB, 9, 0, { at: new V(), heading: 0, clock: 9.2, idle: 1, pace: 0, anthem: 1 })
assert.ok(Math.abs(wA[0] - wB[0]) > 0.01 || Math.abs(wA[1] - wB[1]) > 0.01)
const wLight = [0.5, 0.5, 0.5, 0.5]
expression(wLight, 10, 0, { at: new V(), heading: 0, clock: 3, idle: 0, pace: 6, light: true })
assert.deepEqual(wLight, [0, 0, 0, 0])

// 7. The pieces of three.js that stage.ts and playerShaders.ts rewrite. A newer version may word
// them differently, and then the whole picture would quietly be wrong.
const pieces = T.ShaderChunk
assert.equal(pieces.tonemapping_pars_fragment.split('vec3 CustomToneMapping( vec3 color ) { return color; }').length, 2)
assert.ok(pieces.shadowmap_pars_fragment.includes('interleavedGradientNoise( gl_FragCoord.xy ) * PI2'))
assert.ok(pieces.shadowmap_pars_fragment.includes('return mix( 1.0, shadow, shadowIntensity );'))
assert.equal(pieces.normal_fragment_maps.split('mapN.xy *= normalScale;').length, 2)

// The officials never look like either team or a goalkeeper, whoever plays, and always the same way.
for (const home of teams)
  for (const away of teams) {
    if (home === away) continue
    const kit = chooseOfficialKit(home, away)
    for (const club of [home, away])
      for (const worn of [club.primary, club.keeperPrimary])
        assert.ok(unlike(kit.shirt, worn) > 22, `The referee looks like ${club.name} in ${home.name} against ${away.name}`)
    assert.equal(chooseOfficialKit(away, home), kit)
  }

console.log('Player identities (96 club + 1 official), skin calibration, head variety and facial sculpts passed')
