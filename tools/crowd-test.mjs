// Sample real crowd motion without camera occlusion or wall-clock jitter.
// venue-test exercises the corresponding rendered match views.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { gpu } from './chrome.mjs'

// Keep both venues' actual team, phase, nerve, pose and reduced-motion logic.
// Stop just before projection, lighting and atlas sampling.
function crowdVertex(file) {
  const src = readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8')
  const shared = src.indexOf('${livingGlsl}')
  const start = src.lastIndexOf('vertexShader:', shared)
  const end = src.indexOf('float sway =', shared)
  assert(start >= 0 && shared > start && end > shared, 'Locate crowd vertex shader in ' + file)
  return src.slice(src.indexOf('`', start) + 1, src.indexOf(';', end) + 1)
}

const sources = { skardu: crowdVertex('skarduCrowd'), night: crowdVertex('nightStadium') }
const folder = process.env.REVIEW_DIR
if (folder) mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: gpu })
try {
  const page = await browser.newPage()
  // Use Vite's origin without loading a match or any stadium textures.
  const url = new URL('/__crowd-test.html', process.env.MATCH_URL ?? 'http://127.0.0.1:4339/').href
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Crowd test</title>' }))
  await page.goto(url)
  const report = await page.evaluate(async sources => {
    const { livingGlsl } = await import('/src/livingCrowd.ts')
    const { stadiumMood: mood, stadiumUniforms: u, stepAtmosphere, setWalkoutAtmosphere, gasp } =
      await import('/src/stadiumAtmosphere.ts')
    const initial = { ...mood }
    const fps = 60, frames = 4 * fps + 1, fans = 256, perSide = fans / 2
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const gl = canvas.getContext('webgl2', { antialias: false })
    if (!gl) throw Error('Crowd test requires WebGL2. Check the Chrome graphics backend in tools/chrome.mjs')
    function shader(type, src) {
      const s = gl.createShader(type)
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s))
      return s
    }

    // One point per fan per frame. Change input bindings only. The GLSL
    // functions and venue calculations run against real atmosphere snapshots.
    function program(ground) {
      const src = sources[ground].replace('${livingGlsl}', () => livingGlsl)
        .replace(/\b(attribute|uniform|varying)\s+/g, '')
      const setup = `
        int seat = gl_VertexID % ${fans};
        int frame = gl_VertexID / ${fans};
        bool visitor = seat >= ${perSide};
        int i = seat % ${perSide};
        float x = 4. + .8 * float(i % 32);
        float seed = float((i * 73 + (visitor ? 43 : 7)) % 256);
        spot = vec4(visitor ? x : 105. - x, 0., -40. - float(i / 32), 1.);
        ${ground === 'skardu'
          ? 'pose = vec4(0., 0., 0., seed); dye = vec4(0.);'
          : 'fan = vec4(0., visitor ? 2. : 1., seed, 1.);'}
        vec4 a = texelFetch(timeline, ivec2(0, frame), 0);
        vec4 b = texelFetch(timeline, ivec2(1, frame), 0);
        vec4 c = texelFetch(timeline, ivec2(2, frame), 0);
        time = a.x; roar = a.y; surge = a.z; tension = a.w;
        motion = b.x; goalWave = b.y; celebrationEnd = b.z; scoringClubSide = b.w;
        walkoutScarf = c.x; lateDrama = c.y; ballSpot = c.zw;
      `
      const vertex = `#version 300 es
        precision highp float;
        precision highp int;
        #define POSED 1
        uniform highp sampler2D timeline;
        const vec3 cameraPosition = vec3(52.5, 7., 0.);
        const vec3 position = vec3(0., 1., 0.);
        out vec4 response, displacement;
        ${src.replace('void main() {', () => 'void main() {' + setup)}
          response = reaction;
          displacement = vec4(lift, sway, rise, row);
          gl_Position = vec4(0., 0., 0., 1.);
          gl_PointSize = 1.;
        }
      `
      const p = gl.createProgram()
      gl.attachShader(p, shader(gl.VERTEX_SHADER, vertex))
      gl.attachShader(p, shader(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float; out vec4 color; void main(){color=vec4(1.);}'))
      gl.transformFeedbackVaryings(p, ['response', 'displacement'], gl.INTERLEAVED_ATTRIBS)
      gl.linkProgram(p)
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(ground + ' ' + gl.getProgramInfoLog(p))
      gl.useProgram(p)
      gl.uniform1i(gl.getUniformLocation(p, 'timeline'), 0)
    }

    const timeline = new Float32Array(frames * 12)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    const data = new Float32Array(frames * fans * 8)
    const output = gl.createBuffer()
    gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, output)
    gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, data.byteLength, gl.STREAM_READ)
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, gl.createTransformFeedback())
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, output)
    gl.enable(gl.RASTERIZER_DISCARD)

    function sample(name, team, end) {
      Object.assign(mood, initial)
      u.ballSpot.value.set(52.5, 0)
      if (name === 'miss') gasp(.95, 102)
      for (let f = 0; f < frames; f++) {
        const age = f / fps
        const hit = team === undefined ? undefined : { y: 1, z: 0, depth: .2, age, end, scoringTeam: team }
        if (name === 'scarf') setWalkoutAtmosphere(.7, 1, 1)
        stepAtmosphere(18 + age, hit, false, name === 'reduced', { x: 52, y: 7, z: 0 })
        timeline.set([u.time.value, u.roar.value, u.surge.value, u.tension.value,
          u.motion.value, u.goalWave.value, u.celebrationEnd.value, u.scoringClubSide.value,
          u.walkoutScarf.value, u.lateDrama.value, u.ballSpot.value.x, u.ballSpot.value.y], f * 12)
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 3, frames, 0, gl.RGBA, gl.FLOAT, timeline)
      gl.beginTransformFeedback(gl.POINTS)
      gl.drawArrays(gl.POINTS, 0, frames * fans)
      gl.endTransformFeedback()
      gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, data)
      const error = gl.getError()
      if (error || gl.isContextLost() || !data.every(Number.isFinite))
        throw Error(name + ' crowd transform failed, WebGL error ' + error)
      return { home: section(0), away: section(perSide) }
    }

    // A millimetre of clearance distinguishes a jump from the feet settling.
    // Count complete flights, recording when the same fan first leaves the
    // ground, how long they hang and how long they rest before a second jump.
    function section(first) {
      const m = { fans: perSide, jumps: 0, jumpers: 0, repeats: 0, maxJumps: 0,
        maxLiftM: 0, maxStepM: 0, maxSway: 0, peakCheer: 0, peakLoss: 0, peakStanding: 0,
        peakAirborne: 0, minStandingInAir: 1, longestFlightS: 0, minRestS: null, lastLandingS: 0 }
      const starts = [], airborne = new Uint16Array(frames), standing = new Uint16Array(frames)
      const cheer = new Float64Array(frames), loss = new Float64Array(frames)
      for (let i = first; i < first + perSide; i++) {
        let takeoff = -1, landed = -1, jumps = 0, last = 0
        for (let f = 0; f < frames; f++) {
          const k = 8 * (f * fans + i), up = data[k], y = data[k + 4]
          if (y < -.0001 || up < 0 || up > 1.0001) throw Error('Invalid height or posture for fan ' + i + ' frame ' + f)
          standing[f] += Number(up > .38)
          cheer[f] += data[k + 1]
          loss[f] += data[k + 2]
          m.maxSway = Math.max(m.maxSway, Math.abs(data[k + 5]))
          m.maxStepM = Math.max(m.maxStepM, Math.abs(y - last))
          m.maxLiftM = Math.max(m.maxLiftM, y)
          last = y
          if (y > .001) {
            airborne[f]++
            m.minStandingInAir = Math.min(m.minStandingInAir, up)
            if (takeoff < 0) {
              if (!jumps) starts.push(f / fps)
              else m.minRestS = Math.min(m.minRestS ?? Infinity, (f - landed) / fps)
              takeoff = f
              jumps++
            }
          } else if (takeoff >= 0) {
            landed = f
            m.longestFlightS = Math.max(m.longestFlightS, (landed - takeoff) / fps)
            m.lastLandingS = Math.max(m.lastLandingS, landed / fps)
            takeoff = -1
          }
        }
        if (takeoff >= 0) throw Error('Crowd still airborne at 4s, fan ' + i)
        m.jumps += jumps
        m.jumpers += Number(jumps > 0)
        m.repeats += Number(jumps > 1)
        m.maxJumps = Math.max(m.maxJumps, jumps)
      }
      starts.sort((a, b) => a - b)
      m.firstJumpS = starts[0] ?? null
      m.medianFirstJumpS = starts[Math.floor(starts.length / 2)] ?? null
      m.peakStanding = Math.max(...standing)
      m.peakAirborne = Math.max(...airborne)
      m.peakCheer = Math.max(...cheer) / perSide
      m.peakLoss = Math.max(...loss) / perSide
      m.endCheer = cheer[frames - 1] / perSide
      return m
    }

    const grounds = {}
    for (const ground of Object.keys(sources)) {
      program(ground)
      grounds[ground] = {
        quiet: sample('quiet'), miss: sample('miss'), scarf: sample('scarf'),
        home: sample('home', 0, 1), away: sample('away', 1, 1),
        reverse: sample('reverse', 0, -1), reduced: sample('reduced', 0, 1),
      }
    }
    return { fps, frames, fans, grounds }
  }, sources)

  // Persist evidence even when a threshold fails on the runner.
  const json = JSON.stringify(report, (_, x) => typeof x === 'number' ? +x.toFixed(5) : x, 2)
  if (folder) writeFileSync(join(folder, 'crowd.json'), json + '\n')
  for (const [ground, s] of Object.entries(report.grounds)) {
    for (const team of ['home', 'away']) {
      const label = ground + '/' + team
      const quiet = s.quiet[team], scarf = s.scarf[team], miss = s.miss[team]
      assert(quiet.peakStanding < 10 && !quiet.jumps && quiet.peakCheer < .01, label + ' quiet crowd erupts')
      assert(quiet.maxSway > .001 && quiet.maxSway < .25, label + ' check idle sway')
      assert(!miss.jumps && miss.peakStanding > 20 && miss.peakCheer < .01, label + ' near miss should bring fans to their feet')
      assert(!scarf.jumps && scarf.peakStanding > 30 && scarf.peakCheer > .4, label + ' walkout scarf response missing')
      assert(s.reduced[team].maxLiftM < .00001 && s.reduced[team].maxSway < .00001, label + ' reduced motion left lift or sway')
    }
    for (const [scenario, team] of [['home', 'home'], ['away', 'away'], ['reverse', 'home']]) {
      const winner = s[scenario][team], other = s[scenario][team === 'home' ? 'away' : 'home']
      const label = ground + '/' + scenario
      console.log(label, JSON.stringify(winner))
      assert(winner.peakCheer > .95 && winner.endCheer < .4 && winner.peakLoss < .01, label + ' cheer did not rise and decay')
      assert(other.peakLoss > .95 && other.peakCheer < .01 && !other.jumps, label + ' opponent celebrated or failed to react')
      assert(winner.jumpers > 50 && winner.jumpers < 104 && winner.peakAirborne < winner.jumpers,
        label + ' check staggered takeoffs and seated fans')
      assert(winner.repeats > 12 && winner.repeats < winner.jumpers && winner.maxJumps === 2,
        label + ' check one or two jumps per participating fan')
      assert(winner.maxLiftM > .11 && winner.maxLiftM <= .20 && winner.maxStepM < .036,
        label + ' check jump height and frame-to-frame displacement')
      assert(winner.firstJumpS > .4 && winner.minStandingInAir > .8, label + ' jumping before standing')
      assert(winner.longestFlightS <= .42 && winner.minRestS > .55 && winner.lastLandingS < 3.6,
        label + ' check hang time, recovery and final landing')
    }
    assert(s.reverse.home.medianFirstJumpS - s.home.home.medianFirstJumpS > .25,
      ground + ' wave should start at the scoring end after changing ends')
    assert(s.reduced.home.peakCheer > .95, ground + ' reduced motion erased the goal reaction')
  }
} finally {
  await browser.close()
}
