import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

// Pose the same skinned meshes that are drawn in a match. A wrist joint alone
// cannot tell us whether the back of the hand or the palm is on the grass.
const browser = await chromium.launch({ channel: 'chrome', args: gpu })
try {
  const page = await browser.newPage()
  await page.route('**/pose-check', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<body></body>' }),
  )
  await page.goto(new URL('pose-check', process.env.MATCH_URL ?? 'http://localhost:4339/').href)
  const report = await page.evaluate(async () => {
    const { athlete } = await import('/src/athlete.ts')
    const { players, throwCenter, throwLoad } = await import('/src/play.ts')
    const { Vector3: V } = await import('/node_modules/three/build/three.module.js')
    const result = {
      frames: 0,
      lowest: Infinity,
      palmGap: 0,
      kneeGap: 0,
      braceGap: 0,
      palmDrift: 0,
      elbow: Infinity,
    }
    for (const id of [-6, 9]) {
      const actor = await athlete(
        players.find((p) => p.id === id),
        'm019',
      )
      const rig = actor.group
      const body = rig.getObjectByName('kit-' + id)
      const vertices = body.geometry.attributes.position
      const bone = (name) => rig.getObjectByName('_' + name)
      const pos = (name) => bone(name).getWorldPosition(new V())
      const hands = [[], []],
        boots = []
      for (let i = 0; i < vertices.count; i++) {
        const x = vertices.getX(i)
        if (Math.abs(x) > 0.59) hands[Number(x < 0)].push(i)
        if (vertices.getY(i) < 0.15) boots.push(i)
      }
      const point = new V()
      function minY(indices) {
        let y = Infinity
        for (const i of indices) {
          point.fromBufferAttribute(vertices, i)
          body.applyBoneTransform(i, point).applyMatrix4(body.matrixWorld)
          y = Math.min(y, point.y)
        }
        return y
      }
      for (const heading of [-Math.PI / 2, 0.78]) {
        const at = new V(37, 0, 6)
        function sample(pose) {
          actor(-1.3, { at, heading, idle: 1, pace: 0, ...pose })
          rig.updateMatrixWorld(true)
          body.skeleton.update()
          for (const b of body.skeleton.bones) {
            if (!Number.isFinite(b.matrixWorld.elements[13]))
              throw Error('Invalid transform ' + b.name)
          }
          result.frames++
          const heights = hands.map(minY)
          if (Math.min(...heights, minY(boots)) < result.lowest)
            result.worst = { id, pose, heights, boot: minY(boots) }
          result.lowest = Math.min(result.lowest, ...heights, minY(boots))
          return heights
        }
        const anchors = []
        for (let i = 0; i <= 90; i++) {
          const fall = i / 90,
            clock = fall * 2.25
          const heights = sample({ fall, clock, reaction: 'hurt', reactionTime: clock - 0.2 })
          if (fall < 0.25 || fall > 0.42) continue
          result.palmGap = Math.max(result.palmGap, ...heights)
          for (const [index, side] of ['L_', 'R_'].entries()) {
            for (const joint of ['Calf', 'Forearm']) {
              const q = bone(side + joint).quaternion
              // The forearm can rotate around X to turn the palm down.
              const segment = new V(1,0,0).applyQuaternion(q)
              if (Math.abs(segment.z)>0.02 || segment.y>0.02 || (joint==='Calf' && Math.abs(q.x)>0.02))
                throw Error('Off-axis bend in ' + side + joint)
            }
            const hand = pos(side + 'Hand')
            anchors[index] ??= hand
            result.palmDrift = Math.max(result.palmDrift, hand.distanceTo(anchors[index]))
            const arm = pos(side + 'UpperArm'),
              elbow = pos(side + 'Forearm')
            result.elbow = Math.min(
              result.elbow,
              arm.clone().sub(elbow).angleTo(hand.clone().sub(elbow)),
            )
            result.kneeGap = Math.max(result.kneeGap, pos(side + 'Calf').y)
            const facing = new V(0, 1, 0).transformDirection(bone(side + 'Hand').matrixWorld)
            if (facing.y > -0.94) throw Error('Palm turned away from turf at ' + fall)
          }
        }
        for (let i = 58; i >= 0; i--) {
          const slide = i / 100
          const heights = sample({ slide, clock: 4 - slide })
          if (slide >= 0.31 && slide <= 0.39)
            // He may lean on either hand, as in motion-test.ts.
            result.braceGap = Math.max(result.braceGap, Math.min(...heights))
        }
        const forward = new V(Math.sin(heading), 0, Math.cos(heading))
        for (const [index, pose] of [
          { reaction: 'disbelief', reactionTime: 1 },
          { reaction: 'hurt', reactionTime: 0.6 },
          // The picture stays on the net for a second first, so the hand is at his ear a second later. See cheerLater.
          { celebrate: 3.1, celebrationStyle: 1, lead: true, pace: 5.5, cycle: 0.3 },
          { anthem: 1 },
          { wall: true },
          { throwing: -0.3 },
          { throwing: 0 },
          { reaction: 'warn', signal: 1, reactionTime: 1 },
        ].entries()) {
          sample({ ...pose, clock: 6 + index })
          const wrists = ['L_', 'R_'].map((side) => pos(side + 'Hand'))
          if (pose.wall && wrists[0].distanceTo(wrists[1]) < 0.11)
            throw Error('Wall wrists overlap')
          if (pose.reaction === 'disbelief' && wrists.some((h) => h.distanceTo(pos('Head')) < 0.18))
            throw Error('Hands in head')
          if (pose.celebrate) {
            const side = id % 2 ? 'R_' : 'L_'
            if (pos(side + 'Forearm').y > pos(side + 'Hand').y) throw Error('Inverted elbow at ear')
          }
          if (pose.throwing !== undefined) {
            // Loading up, the ball waits behind his head.
            const scale = players.find((p) => p.id === id).height / 1.821
            const center = throwLoad(throwCenter(new V(), at, forward, scale, pose.throwing), forward, scale, pose.throwing)
            if (wrists.some((h) => h.distanceTo(center) > 0.215))
              throw Error('Throw-in out of reach')
          }
        }
      }
    }
    const keeper = await athlete(players.find((p) => p.id === -1), 'm019')
    const pelvis = keeper.group.getObjectByName('kit--1').skeleton.bones[0]
    const restX = pelvis.position.x
    const pose = { at: new V(), heading: 0, idle: 1, pace: 0, goalkeeping: { dive: 0, height: 1 } }
    let peak = 0
    for (const fps of [30, 60, 120]) {
      for (let frame = 0; frame < 5 * fps; frame++) {
        keeper(-1.3, { ...pose, clock: frame / fps })
        peak = Math.max(peak, Math.abs(pelvis.position.x - restX))
      }
    }
    if (!(peak > 0.01 && peak <= 0.02901)) throw Error('Keeper sway out of range ' + peak)
    // Relaxed players sway with their own capture, so compare with one who never kept goal.
    const plain = { at: pose.at, heading: 0, idle: 1, pace: 0, clock: 6 }
    const outfield = await athlete(
      players.find((p) => p.id === -1),
      'm019',
    )
    keeper(-1.3, plain)
    outfield(-1.3, plain)
    const still = outfield.group.getObjectByName('kit--1').skeleton.bones[0].position.x
    if (Math.abs(pelvis.position.x - still) > 1e-9) throw Error('Keeper sway carried over to outfield pose')
    return { ...result, keeperFrames: 1050, peakSway: peak }
  })
  console.log(report)
  assert.ok(report.lowest > -0.008, 'hand or boot penetrated turf')
  assert.ok(report.palmGap < 0.008, 'floating palm')
  // The captured slide may keep its hand just off the grass; the coded one leant on it.
  assert.ok(report.braceGap < 0.14, 'floating palm in a slide')
  assert.ok(report.kneeGap < 0.12, 'floating knee')
  assert.ok(report.palmDrift < 0.01, 'planted hand moved during landing')
  assert.ok(report.elbow > 0.72, 'elbow folded too tightly')
} finally {
  await browser.close()
}
