import * as T from 'three'
import {
  matchNight,
  nightStands,
  scene,
  mesh,
  canvas,
  loader,
  camera,
  box,
  detail,
  renderer,
  mobileGpu,
} from './stage'
import { clamp } from './play'
import {
  stadiumUniforms,
  stepAtmosphere,
  setLateDrama,
  setScoringClub,
  type MoodNetHit,
} from './stadiumAtmosphere'
import { buildStadiumDetails, updateJumbotron } from './stadiumDetails'

export { updateJumbotron, setLateDrama, setScoringClub }

let seed = 74731
const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
const TAU = 2 * Math.PI
const maxAniso = Math.min(mobileGpu ? 2 : 4, renderer.capabilities.getMaxAnisotropy())
const crowd = loader.load('./crowd.webp')
crowd.colorSpace = T.SRGBColorSpace
crowd.wrapS = T.MirroredRepeatWrapping
crowd.anisotropy = Math.min(mobileGpu ? 1 : 2, maxAniso)
const reduced =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }

function stands(material: T.MeshBasicMaterial) {
  material.customProgramCacheKey = () => 'stadium-stands-v4'
  material.onBeforeCompile = (shader) => {
    shader.uniforms.seconds = stadiumUniforms.time
    shader.uniforms.roar = stadiumUniforms.roar
    shader.uniforms.motion = stadiumUniforms.motion
    shader.uniforms.tension = stadiumUniforms.tension
    shader.uniforms.surge = stadiumUniforms.surge
    shader.uniforms.focusAngle = stadiumUniforms.focusAngle
    shader.uniforms.goalWave = stadiumUniforms.goalWave
    shader.uniforms.scoringClubSide = stadiumUniforms.scoringClubSide
    shader.uniforms.lateDrama = stadiumUniforms.lateDrama
    shader.uniforms.ledGoal = stadiumUniforms.ledGoal
    shader.uniforms.homePrimary = stadiumUniforms.homePrimary
    shader.uniforms.homeSecondary = stadiumUniforms.homeSecondary
    shader.uniforms.awayPrimary = stadiumUniforms.awayPrimary
    shader.uniforms.awaySecondary = stadiumUniforms.awaySecondary
    shader.uniforms.scoringPrimary = stadiumUniforms.scoringPrimary
    shader.uniforms.scoringSecondary = stadiumUniforms.scoringSecondary
    shader.uniforms.matchNight = matchNight
    shader.uniforms.uDetail = detail
    shader.uniforms.uMobile = { value: mobileGpu ? 1 : 0 }
    shader.vertexShader =
      `uniform float seconds, roar, motion, tension, surge, focusAngle, goalWave, scoringClubSide, lateDrama;
       uniform bool matchNight;
       attribute vec2 rowData;
       varying vec3 vWorld;
       varying vec2 vRow;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vWorld = position;
        vRow = rowData;
        float rowPhase = rowData.x * 2.37;
        if (matchNight) {
          float ang = atan(position.z, position.x - 52.5);
          float top = rowData.y;
          float angDiff = abs(atan(sin(ang - focusAngle), cos(ang - focusAngle)));
          float localFocus = smoothstep(2.05, 0.12, angDiff);
          float isAway = step(0.5, step(cos(ang), -0.52) * step(sin(ang), 0.48));
          float teamCelebrate = (scoringClubSide > 0.0) ? (1.0 - isAway) : isAway;
          float waveArrive = smoothstep(0.0, 0.42, goalWave - angDiff * 0.42);

          float bay = floor(ang * 5.0 + rowData.x * 0.18);
          float energy = 0.65 + 0.35 * sin(bay * 2.13 + rowPhase * 0.35);
          float wave = sin(seconds * (1.8 + 0.35 * energy + 0.55 * tension + 0.35 * lateDrama) + ang * 4.0 + rowPhase * 0.45);
          float swell = smoothstep(0.2, 0.92, sin(seconds * 0.42 + ang * 2.0 + floor(rowData.x / 12.0) * 1.1));
          float chant = 0.5 + 0.5 * sin(seconds * (4.1 + 1.1 * tension + 0.9 * lateDrama) + rowPhase * 0.8 + ang * 2.0);
          float ambient = motion * top * energy * (0.028 * wave + (0.026 + 0.016 * lateDrama) * chant * swell);

          // Fans lean/rise forward during box danger & shots toward their end.
          float standRise = motion * top * localFocus * (0.078 * tension + 0.095 * surge * (0.65 + 0.35 * sin(seconds * 7.8 + rowPhase)));
          // Goal eruption travels around the bowl from the scoring end, with scoring supporters jumping hardest.
          float goalPower = roar * waveArrive * mix(0.2, 1.05, teamCelebrate);
          float goalJump = goalPower * mix(0.22, 1.0, top) * (0.18 + 0.16 * sin(10.6 * seconds + rowPhase + ang * 3.0));
          transformed.y += ambient + standRise + goalJump;

          float sway = motion * top * (0.016 + 0.014 * tension + 0.028 * goalPower) * cos(seconds * 1.75 + rowPhase * 0.6 + ang * 6.0);
          transformed.x -= sin(ang) * sway;
          transformed.z += cos(ang) * sway;
        } else {
          transformed.y += roar * (0.2 + 0.12 * sin(11.0 * seconds + rowPhase));
        }
      `,
      )
    shader.fragmentShader =
      `uniform bool matchNight;
       uniform float seconds, roar, motion, tension, surge, focusAngle, goalWave, scoringClubSide, lateDrama, ledGoal, uDetail, uMobile;
       uniform vec3 homePrimary, homeSecondary, awayPrimary, awaySecondary, scoringPrimary, scoringSecondary;
       varying vec3 vWorld;
       varying vec2 vRow;\n` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      vec2 seat = vMapUv;
      float depth = gl_FragCoord.z / gl_FragCoord.w;
      if (matchNight) {
        float rowId = floor(vRow.x + 0.5);
        float tier = floor(rowId / 12.0);
        float inTier = mod(rowId, 12.0) / 11.0;
        float rowSlice = mod(rowId, 6.0) / 6.0;
        float top = vRow.y;
        float ang = atan(vWorld.z, vWorld.x - 52.5);

        // Architectural radial stair aisles (24 around the bowl).
        float secCoord = fract((ang + 3.14159265) / 6.2831853 * 24.0);
        float aisleDist = min(secCoord, 1.0 - secCoord);
        float aisleMask = 1.0 - smoothstep(0.022, 0.042, aisleDist);

        if (uDetail < 0.5 || (uMobile > 0.5 && uDetail < 1.5)) {
          // Streamlined crowd LOD: avoids dFdx/dFdy + exp2 + textureGrad and secondary trig/hash passes.
          vec2 dir = normalize(vec2(vWorld.x - 52.5, vWorld.z));
          float isAway = step(0.5, step(dir.x, -0.52) * step(dir.y, 0.48));
          float teamCelebrate = (scoringClubSide > 0.0) ? (1.0 - isAway) : isAway;
          float localRoar = roar * mix(0.22, 1.0, teamCelebrate);
          float uCell = floor(seat.x * 24.0 + rowId * 3.17);
          float fanId = fract(sin(uCell * 91.61 + rowId * 17.31) * 1729.69);
          float bobAmp = motion * (0.0024 + 0.0018 * tension + 0.0068 * localRoar);
          seat.y = clamp(
            seat.y + sin(seconds * (2.6 + localRoar) + seat.x * 36.0 + rowId * 1.9) * bobAmp * mix(0.25, 1.0, top),
            rowSlice + 0.004,
            rowSlice + 0.162
          );
          vec4 fans = texture2D(map, seat, 1.35);
          float lum = dot(fans.rgb, vec3(0.299, 0.587, 0.114));

          vec3 crowdRgb = (fans.rgb * 0.85 + vec3(0.035)) / (1.0 + 0.55 * fans.rgb);
          crowdRgb *= mix(vec3(0.78, 0.9, 1.15), vec3(1.04, 1.01, 0.96), smoothstep(0.05, 0.34, lum));

          vec3 homeTint = mix(homePrimary * 1.45 + vec3(0.22), homeSecondary * 1.25 + vec3(0.25), smoothstep(0.62, 0.92, fanId));
          vec3 awayTint = mix(awayPrimary * 1.45 + vec3(0.22), awaySecondary * 1.25 + vec3(0.25), smoothstep(0.58, 0.9, fanId));
          vec3 neutralTint = mix(vec3(0.82, 0.9, 1.12), vec3(1.08, 0.96, 0.86), fanId);
          float homeUltras = smoothstep(0.35, 0.78, dir.x);
          vec3 sectionAccent = mix(homeTint, awayTint, isAway);
          float jerseyDensity = mix(0.46, 0.72, max(homeUltras, isAway));
          float kitMask = smoothstep(1.0 - jerseyDensity, 0.88, fanId) * (0.34 + 0.38 * smoothstep(0.06, 0.34, lum));
          crowdRgb *= mix(neutralTint, clamp(sectionAccent, vec3(0.45), vec3(1.52)), kitMask);

          float headLight = mix(0.7, 1.34, top);
          float floodPool = 0.86 + 0.14 * (dir.x * dir.x - dir.y * dir.y);
          float tierBalance = mix(0.92, 1.34, step(0.5, tier)) * mix(0.96, 1.12, tier / 3.0);
          float dim = mix(0.58, 0.38, smoothstep(18.0, 135.0, depth)) * (0.88 + 0.22 * fanId);
          float bounceMask = 0.22 + 1.35 * lum;
          float spillFalloff = max(0.0, 1.0 - inTier * 1.35);
          spillFalloff *= spillFalloff;
          float ledPulse = 0.5 + 0.5 * sin(ang * 8.0 - seconds * 11.0);
          vec3 goalBounce = mix(scoringPrimary, mix(scoringSecondary, vec3(0.95, 0.78, 0.32), 0.35), ledPulse) * 0.38;
          vec3 ledColor = mix(vec3(0.0045, 0.009, 0.019), goalBounce, ledGoal);
          vec3 spill = ledColor * spillFalloff * (0.45 + 0.55 * top) * bounceMask * (1.0 + 1.45 * ledGoal);
          vec3 litCrowd = diffuseColor.rgb * crowdRgb * (dim * headLight * floodPool * tierBalance) + spill;
          vec3 stairRgb = vec3(0.038, 0.052, 0.078) * (0.7 + 0.3 * top) * floodPool;
          diffuseColor.rgb = mix(litCrowd, stairRgb, aisleMask * 0.88);
        } else {
          // Full detail: radial stair aisles, recessed concourse vomitories & dual-hash micro-sway.
          float bayIdx = floor((ang + 3.14159265) / 6.2831853 * 24.0);
          float vomCenter = abs(secCoord - 0.5);
          float hasVom = step(0.5, fract(bayIdx * 0.5 + tier * 0.5));
          float vomMask = hasVom * (1.0 - smoothstep(0.055, 0.082, vomCenter)) * smoothstep(0.12, 0.18, inTier) * (1.0 - smoothstep(0.42, 0.49, inTier));

          float uScaled = seat.x * 24.0 + rowId * 3.17;
          float uCell = floor(uScaled);
          float uFrac = smoothstep(0.18, 0.82, fract(uScaled));
          float h0 = fract(sin(uCell * 91.61 + rowId * 17.31) * 1729.69);
          float h1 = fract(sin((uCell + 1.0) * 91.61 + rowId * 17.31) * 1729.69);
          float fanId = mix(h0, h1, uFrac);
          float j0 = fract(sin(uCell * 43.17 + rowId * 29.53) * 2941.3);
          float j1 = fract(sin((uCell + 1.0) * 43.17 + rowId * 29.53) * 2941.3);
          float fanId2 = mix(j0, j1, uFrac);

          float angDiff = abs(atan(sin(ang - focusAngle), cos(ang - focusAngle)));
          float localFocus = smoothstep(2.0, 0.15, angDiff);
          float waveArrive = smoothstep(0.0, 0.42, goalWave - angDiff * 0.42);
          float isAway = step(0.5, step(cos(ang), -0.52) * step(sin(ang), 0.48));
          float teamCelebrate = (scoringClubSide > 0.0) ? (1.0 - isAway) : isAway;
          float localRoar = roar * waveArrive * mix(0.22, 1.0, teamCelebrate);

          float cluster = 0.5 + 0.5 * sin(seat.x * 3.1 + rowId * 1.7 + sin(ang * 7.0));
          float lively = smoothstep(0.24, 0.82, fanId * 0.65 + cluster * 0.35);
          float phase = fanId * 6.2831 + rowId * 1.9 + ang * 3.0;
          float bobAmp = motion * (0.0028 * lively + 0.0022 * tension * localFocus + 0.0074 * localRoar);
          float swayAmp = motion * (0.0018 * lively + 0.0026 * localRoar);
          seat.y = clamp(
            seat.y + sin(seconds * (2.1 + fanId * 1.9 + 1.2 * localRoar) + phase) * bobAmp * mix(0.25, 1.0, top),
            rowSlice + 0.004,
            rowSlice + 0.162
          );
          seat.x += cos(seconds * (1.5 + fanId2 * 1.1) + phase) * swayAmp * mix(0.3, 1.0, top);
          float bias = 1.2 + 0.55 * smoothstep(26.0, 115.0, depth);
          vec4 fans = textureGrad(map, seat, dFdx(vMapUv) * exp2(bias), dFdy(vMapUv) * exp2(bias));
          float lum = dot(fans.rgb, vec3(0.299, 0.587, 0.114));

          // Lift dark midtones while softly compressing bright coats so pitch players retain focus.
          vec3 crowdRgb = mix(fans.rgb, sqrt(max(fans.rgb, vec3(0.0004))) * 0.48, 0.3);
          crowdRgb /= 1.0 + 0.55 * crowdRgb;
          crowdRgb *= mix(vec3(0.78, 0.9, 1.15), vec3(1.04, 1.01, 0.96), smoothstep(0.05, 0.34, lum));

          // Authentic club-colored home majority + singing ultras end + dedicated away allocation.
          vec3 homeTint = mix(homePrimary * 1.45 + vec3(0.22), homeSecondary * 1.25 + vec3(0.25), smoothstep(0.62, 0.92, fanId2));
          vec3 awayTint = mix(awayPrimary * 1.45 + vec3(0.22), awaySecondary * 1.25 + vec3(0.25), smoothstep(0.58, 0.9, fanId2));
          vec3 neutralTint = mix(vec3(0.82, 0.9, 1.12), vec3(1.08, 0.96, 0.86), fanId);
          float homeUltras = smoothstep(0.35, 0.78, cos(ang));
          vec3 sectionAccent = mix(homeTint, awayTint, isAway);
          float jerseyDensity = mix(0.46, 0.72, max(homeUltras, isAway));
          float kitMask = smoothstep(1.0 - jerseyDensity, 0.88, fanId2 * 0.68 + cluster * 0.32) * (0.34 + 0.38 * smoothstep(0.06, 0.34, lum));
          crowdRgb *= mix(neutralTint, clamp(sectionAccent, vec3(0.45), vec3(1.52)), kitMask);

          float headLight = mix(0.7, 1.34, top);
          float floodPool = 0.85 + 0.15 * cos(ang * 4.0 + 0.55) + 0.06 * cos(ang * 12.0);
          float tierBalance = mix(0.92, 1.34, step(0.5, tier)) * mix(0.96, 1.12, tier / 3.0);
          float dim = mix(0.58, 0.38, smoothstep(18.0, 135.0, depth)) * (0.88 + 0.22 * fanId);
          float bounceMask = 0.22 + 1.35 * lum;

          // Dynamic pitchside LED light bounce onto lower rows of each tier (flashes scoring club primary & secondary on goals!).
          float ledPulse = 0.5 + 0.5 * sin(ang * 8.0 - seconds * 11.0);
          vec3 goalBounce = mix(scoringPrimary, mix(scoringSecondary, vec3(0.95, 0.78, 0.32), 0.35), ledPulse) * 0.38;
          vec3 ledColor = mix(vec3(0.0045, 0.009, 0.019), goalBounce, ledGoal);
          vec3 spill = ledColor * exp(-inTier * 3.4) * (0.45 + 0.55 * top) * bounceMask * (1.0 + 1.45 * ledGoal);
          vec3 rimGlow = vec3(0.0038, 0.0068, 0.0135) * smoothstep(0.55, 1.0, top) * (0.45 + 0.55 * floodPool) * bounceMask;
          vec3 litCrowd = diffuseColor.rgb * crowdRgb * (dim * headLight * floodPool * tierBalance) + spill + rimGlow;

          // Blend radial concrete stair aisles + warm amber step safety lights.
          vec3 stairRgb = vec3(0.038, 0.052, 0.078) * (0.7 + 0.3 * top) * floodPool;
          float stepLight = (1.0 - smoothstep(0.005, 0.016, aisleDist)) * step(0.68, fract(rowId / 3.0)) * smoothstep(0.15, 0.42, top) * (1.0 - smoothstep(0.48, 0.72, top));
          stairRgb += vec3(0.42, 0.24, 0.05) * stepLight * smoothstep(135.0, 22.0, depth);
          litCrowd = mix(litCrowd, stairRgb, aisleMask * 0.88);

          // Blend recessed concourse vomitories with subtle interior depth light.
          vec3 vomRgb = mix(vec3(0.018, 0.028, 0.052), vec3(0.005, 0.008, 0.016), smoothstep(0.16, 0.38, inTier));
          litCrowd = mix(litCrowd, vomRgb, vomMask * 0.94);

          diffuseColor.rgb = litCrowd;
        }
      } else {
        float seed = dot(floor(seat * vec2(33.0, 6.0)), vec2(91.61, 11.713));
        float n = fract(sin(seed) * 1729.69);
        float jump = smoothstep(0.75, 1.2, seconds);
        seat.y += sin(seconds * (2.2 + n * 2.0) + seed) * (0.0018 + 0.006 * jump);
        seat.x += 0.0025 * cos(seconds * 1.8 + seed);
        float bias = 1.55 + smoothstep(20.0, 85.0, depth);
        vec4 fans = textureGrad(map, seat, dFdx(vMapUv) * exp2(bias), dFdy(vMapUv) * exp2(bias));
        float dim = mix(0.45, 0.19, smoothstep(13.0, 86.0, depth)) * (0.86 + n * 0.21);
        diffuseColor.rgb *= fans.rgb * dim * mix(vec3(0.79, 0.9, 1.16), vec3(1.1, 0.9, 0.77), n);
      }
    `,
      )
  }
  return material
}

// Original classic LED texture preserved for Film Mode.
const led = canvas(1024, 64)
const c = led.ctx
c.fillStyle = '#121f4f'
c.fillRect(0, 0, 1024, 64)
for (let i = 0; i < 24; i++) {
  c.fillStyle = ['#173fa7', '#385bc9', '#5f88e5', '#e4ebfc', '#acc5ed', '#264fbf'][i % 6]
  c.beginPath()
  const x = i * 43
  c.moveTo(x, 0)
  c.lineTo(x + 13, 0)
  c.lineTo(x - 23, 64)
  c.lineTo(x - 36, 64)
  c.fill()
}
led.tex.wrapS = T.RepeatWrapping

// High-resolution 2-band 360° Match Night broadcast LED ribbon atlas:
// Top band (y 0..128): normal 92ND MINUTE · MATCH NIGHT broadcast modules.
// Bottom band (y 128..256): high-energy GOAL!   GOAL!   GOAL! takeover band switched via UV offset.
const nightLed = canvas(2048, 256)
const nl = nightLed.ctx
nl.fillStyle = '#091532'
nl.fillRect(0, 0, 2048, 128)
// Top band architectural trim rails
nl.fillStyle = '#1c3e8c'
nl.fillRect(0, 0, 2048, 7)
nl.fillRect(0, 121, 2048, 7)
for (let i = 0; i < 4; i++) {
  const x0 = i * 512
  nl.save()
  nl.translate(x0, 0)
  // Dark cabinet joint seam between LED modules
  nl.fillStyle = '#040918'
  nl.fillRect(0, 0, 4, 128)
  // Crisp stadium wordmark
  nl.fillStyle = '#dce8ff'
  nl.font = 'italic 900 58px Arial'
  nl.textAlign = 'left'
  nl.fillText(i % 2 === 0 ? '92ND MINUTE' : 'MATCH NIGHT', 22, 86)
  // Diagonal European broadcast light chevrons (tinted dynamically in shader)
  for (let j = 0; j < 4; j++) {
    nl.fillStyle = j % 2 === 0 ? '#2b78ff' : '#f02b60'
    nl.beginPath()
    nl.moveTo(418 + j * 22, 8)
    nl.lineTo(432 + j * 22, 8)
    nl.lineTo(392 + j * 22, 120)
    nl.lineTo(378 + j * 22, 120)
    nl.fill()
  }
  nl.restore()
}

// Bottom band (y 128..256): stadium-wide GOAL!   GOAL!   GOAL! takeover strip.
nl.fillStyle = '#090f20'
nl.fillRect(0, 128, 2048, 128)
nl.fillStyle = '#ffcf3d'
nl.fillRect(0, 128, 2048, 8)
nl.fillRect(0, 248, 2048, 8)
for (let i = 0; i < 4; i++) {
  const x0 = i * 512
  nl.save()
  nl.translate(x0, 128)
  nl.fillStyle = '#040710'
  nl.fillRect(0, 0, 4, 128)
  // Bold luminous white GOAL! typography (picked up via letterMask in shader)
  nl.fillStyle = '#ffffff'
  nl.font = 'italic 900 82px Arial'
  nl.textAlign = 'center'
  nl.fillText('GOAL!', 190, 95)
  // Dynamic gold acceleration chevrons between repeating GOAL! marks
  for (let j = 0; j < 3; j++) {
    nl.fillStyle = '#ffcf3d'
    nl.beginPath()
    nl.moveTo(394 + j * 30, 10)
    nl.lineTo(412 + j * 30, 10)
    nl.lineTo(372 + j * 30, 118)
    nl.lineTo(354 + j * 30, 118)
    nl.fill()
  }
  nl.restore()
}
nightLed.tex.wrapS = T.RepeatWrapping
nightLed.tex.anisotropy = maxAniso

function ledRibbon(material: T.MeshBasicMaterial) {
  material.customProgramCacheKey = () => 'stadium-led-ribbon-v4'
  material.onBeforeCompile = (shader) => {
    shader.uniforms.nightMap = { value: nightLed.tex }
    shader.uniforms.matchNight = matchNight
    shader.uniforms.uTime = stadiumUniforms.time
    shader.uniforms.uLedScroll = stadiumUniforms.ledScroll
    shader.uniforms.uLedGoal = stadiumUniforms.ledGoal
    shader.uniforms.uTension = stadiumUniforms.tension
    shader.uniforms.uLateDrama = stadiumUniforms.lateDrama
    shader.uniforms.uWalkoutFlare = stadiumUniforms.walkoutFlare
    shader.uniforms.uHomePrimary = stadiumUniforms.homePrimary
    shader.uniforms.uHomeSecondary = stadiumUniforms.homeSecondary
    shader.uniforms.uAwayPrimary = stadiumUniforms.awayPrimary
    shader.uniforms.uScoringPrimary = stadiumUniforms.scoringPrimary
    shader.uniforms.uScoringSecondary = stadiumUniforms.scoringSecondary
    shader.vertexShader =
      'attribute vec2 rowData; varying vec2 vLedTier; varying vec3 vLedPos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvLedTier = rowData;\nvLedPos = position;',
      )
    shader.fragmentShader =
      `uniform sampler2D nightMap;
       uniform bool matchNight;
       uniform float uTime, uLedScroll, uLedGoal, uTension, uLateDrama, uWalkoutFlare;
       uniform vec3 uHomePrimary, uHomeSecondary, uAwayPrimary, uScoringPrimary, uScoringSecondary;
       varying vec2 vLedTier;
       varying vec3 vLedPos;\n` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        if (matchNight) {
          float isPitchBoard = 1.0 - step(0.5, vLedTier.x);
          float ang = atan(vLedPos.z, vLedPos.x - 52.5);
          float scroll = isPitchBoard > 0.5 ? uLedScroll : -uLedScroll * 0.55;
          float goalBand = step(0.35, uLedGoal);
          float vLocal = 0.03 + vMapUv.y * 0.94;
          float vAtlas = mix(0.5 + vLocal * 0.5, vLocal * 0.5, goalBand);
          // Negate U so typography reads left-to-right from inside the stadium bowl.
          vec2 uvAnim = vec2(-vMapUv.x * mix(0.65, 0.34, isPitchBoard) + scroll, vAtlas);
          vec4 ledTex = texture2D(nightMap, uvAnim);

          // Subtle near-camera LED pixel pitch scanlines without distance aliasing.
          float dist = gl_FragCoord.z / gl_FragCoord.w;
          float pxFade = 1.0 - smoothstep(14.0, 42.0, dist);
          float scan = mix(1.0, 0.86 + 0.14 * sin(vMapUv.y * 96.0), pxFade * isPitchBoard);

          // Synchronized stadium-wide GOAL celebration wave flashing scoring club's primary & secondary colors.
          float sweep = 0.5 + 0.5 * sin(ang * 10.0 - uTime * 12.5 + vLedTier.x * 1.4);
          float strobe = 0.7 + 0.3 * sin(uTime * 16.0);
          vec3 secondaryGold = mix(uScoringSecondary * 1.25, vec3(1.0, 0.84, 0.36), 0.45);

          vec3 finalLed;
          if (goalBand > 0.5) {
            float letterMask = smoothstep(0.55, 0.88, min(ledTex.r, min(ledTex.g, ledTex.b)));
            float railMask = smoothstep(0.35, 0.72, ledTex.r - ledTex.b) * (1.0 - letterMask);
            vec3 goalBg = mix(uScoringPrimary * 0.92, secondaryGold * 0.68, sweep) * (0.95 + 0.32 * strobe);
            vec3 goalText = mix(vec3(1.0, 0.98, 0.92), vec3(1.0, 0.88, 0.46), 0.22 + 0.22 * strobe) * 1.48;
            vec3 goalTakeover = mix(goalBg, secondaryGold * 1.38, railMask);
            goalTakeover = mix(goalTakeover, goalText, letterMask);
            finalLed = goalTakeover * mix(2.1, 1.05, isPitchBoard);
          } else {
            // Blend club identity smoothly into graphic chevrons & tier ribbons.
            float homeSide = smoothstep(-0.4, 0.4, cos(ang));
            vec3 clubA = mix(uAwayPrimary, uHomePrimary, homeSide);
            vec3 clubB = mix(uHomeSecondary, vec3(0.95, 0.78, 0.34), 0.35);
            float accentCue = smoothstep(0.28, 0.75, abs(ledTex.b - ledTex.g) + max(0.0, ledTex.r - ledTex.g));
            vec3 baseCol = mix(ledTex.rgb, mix(clubA, clubB, step(0.45, ledTex.r)) * 1.15, accentCue * 0.58);

            // Upper tier fascias display sleeker rhythmic light bars so they frame the bowl cleanly.
            if (isPitchBoard < 0.5) {
              float barSpeed = uLateDrama * uTime * 2.6;
              float bar = 0.5 + 0.5 * sin(uvAnim.x * 38.0 + vLedTier.x * 1.9 + barSpeed);
              vec3 fasciaCol = mix(vec3(0.04, 0.08, 0.18), clubA * 0.95 + vec3(0.06, 0.12, 0.24), 0.38 + 0.42 * bar);
              baseCol = mix(fasciaCol, baseCol * 0.85, 0.28);
            }

            vec3 goalRgb = mix(uScoringPrimary * 1.38, secondaryGold, sweep) * (1.15 + 0.45 * strobe) * mix(2.1, 1.0, isPitchBoard);
            float latePulse = (0.06 + 0.08 * sin(uTime * 5.2 + ang * 2.0)) * uLateDrama;
            float walkPulse = 0.12 * uWalkoutFlare;
            finalLed = mix(baseCol * (1.0 + 0.12 * uTension + latePulse + walkPulse), goalRgb, uLedGoal * mix(0.72, 0.86, isPitchBoard));
          }
          diffuseColor.rgb *= finalLed * scan;
        } else {
          #include <map_fragment>
        }
        `,
      )
  }
  return material
}

// Rounded four-sided bowl, with UV distance measured along each tier.
// One indexed mesh per surface type, including all 48 moving rows.
function batch() {
  return {
    pts: [] as number[],
    uv: [] as number[],
    ids: [] as number[],
    col: [] as number[],
    phase: [] as number[],
  }
}
const masonry = batch(),
  ribbon = batch(),
  fans = batch()
let rowIndex = 0
const N = 240
function rim(i: number, d: number, y: number) {
  const a = (TAU * i) / N,
    dx = Math.sin(a),
    dz = Math.cos(a)
  const r = (Math.abs(dx) ** 6 + Math.abs(dz) ** 6) ** (-1 / 6)
  return new T.Vector3(52.5 + (63 + d) * dx * r, y, (44 + d) * dz * r)
}
function band(
  d: number,
  y: number,
  d2: number,
  y2: number,
  color: number,
  map?: T.Texture,
  tile = 20,
  offset = 0,
  v0 = 0,
  v1 = 1,
  ribbonTier = 0,
) {
  const { pts, uv, ids, col, phase } = map === crowd ? fans : map ? ribbon : masonry
  const tint = new T.Color(color)
  const rowId = map === crowd ? rowIndex++ : ribbonTier
  const first = pts.length / 3
  let u = offset
  for (let i = 0; i <= N; i++) {
    const a = rim(i, d, y),
      b = rim(i, d2, y2)
    if (i) u += a.distanceTo(rim(i - 1, d, y)) / tile
    pts.push(...a.toArray(), ...b.toArray())
    uv.push(u, v0, u, v1)
    const f = map === crowd ? 0.68 + 0.24 * Math.cos(i * 0.46) + 0.08 * Math.cos(i * 1.3) : 1
    col.push(tint.r * f, tint.g * f, tint.b * f, tint.r * f * 0.78, tint.g * f * 0.81, tint.b * f * 0.83)
    if (map) phase.push(rowId, 0, rowId, 1)
    const k = first + i * 2
    if (i) ids.push(k - 2, k - 1, k, k - 1, k + 1, k)
  }
}
function finish({ pts, uv, ids, col, phase }: ReturnType<typeof batch>, map?: T.Texture) {
  const g = new T.BufferGeometry()
  if (phase.length) g.setAttribute('rowData', new T.Float32BufferAttribute(phase, 2))
  g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3))
  g.setIndex(ids)
  const material = new T.MeshBasicMaterial({
    map: map ?? null,
    vertexColors: true,
    side: T.DoubleSide,
  })
  mesh(g, map === crowd ? stands(material) : map ? ledRibbon(material) : material, 0, 0, 0, nightStands)
  pts.length = uv.length = ids.length = col.length = phase.length = 0
}

band(-4, -0.35, 0, 1.6, 0x101721)
band(-3.4, 0, -3.4, 0.97, 0xffffff, led.tex, 19, 0, 0, 1, 0)
band(-3.4, 0.97, -3.38, 1.06, 0xe6edff)
band(0, 1, 0, 2.1, 0x334254)
for (const [i, h] of [2, 12.8, 24.5, 37].entries()) {
  const d = i * 10
  for (let row = 0; row < 12; row++) {
    const r = d + row * 1.08,
      y = h + row * 0.725
    const v = row % 6
    band(
      r,
      y - 0.32,
      r + 0.42,
      y + 1.12,
      i === 0 ? 0xcaccd7 : 0x9fa6b5,
      crowd,
      20 + i * 1.5,
      0.37 * i + 0.287 * row + 0.11 * Math.sin(row * 8),
      v / 6,
      (v + 1) / 6,
    )
    band(r + 0.42, y + 1.12, r + 1.09, y + 0.39, 0x111827)
  }
  band(d + 13, h + 8.7, d + 13, h + 13.5, 0x0e1625)
  band(d + 13, h + 9.6, d + 8, h + 9.9, 0x223147)
  band(d + 8, h + 9.9, d + 8, h + 10.85, 0x546498, led.tex, 17, 0, 0, 1, i + 1)
  band(d + 8, h + 10.85, d + 8, h + 11, 0xd6e2ff)
  band(d + 8, h + 11, d + 11, h + 12.55, 0x243147)
}
band(43, 46, 6, 40, 0x182034)
band(6, 40, 6, 41, 0x94a3b9)
// Recessed fascia, roof lip and a thin amber trim beneath the floodlights.
band(6, 39.72, 6, 40, 0x32435e)
band(6, 39.62, 6, 39.72, 0xffca72)
for (const [i, h] of [2, 12.8, 24.5, 37].entries()) {
  band(i * 10 + 7.96, h + 9.76, i * 10 + 7.96, h + 9.9, 0x8baee8)
}
finish(masonry)
finish(ribbon, led.tex)
finish(fans, crowd)

const rails: number[] = [],
  railColors: number[] = []
const aisleCol = new T.Color(0x334157),
  trussCol = new T.Color(0x708095)
for (let i = 0; i < N; i += 4) {
  for (let j = 0; j < 4; j++) {
    const h = [2, 12.8, 24.5, 37][j]
    rails.push(...rim(i, j * 10 - 0.1, h).toArray(), ...rim(i, j * 10 + 12.9, h + 8.8).toArray())
    railColors.push(aisleCol.r, aisleCol.g, aisleCol.b, aisleCol.r, aisleCol.g, aisleCol.b)
  }
  rails.push(
    ...rim(i, 6, 40).toArray(),
    ...rim(i + 2, 42, 45).toArray(),
    ...rim(i + 2, 42, 45).toArray(),
    ...rim(i + 4, 6, 40).toArray(),
  )
  for (let k = 0; k < 4; k++) railColors.push(trussCol.r, trussCol.g, trussCol.b)
}
const rg = new T.BufferGeometry()
rg.setAttribute('position', new T.Float32BufferAttribute(rails, 3))
rg.setAttribute('color', new T.Float32BufferAttribute(railColors, 3))
nightStands.add(new T.LineSegments(rg, new T.LineBasicMaterial({ vertexColors: true })))

const glow = canvas(128, 128),
  gradient = glow.ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
gradient.addColorStop(0, '#ffffff')
gradient.addColorStop(0.11, '#ecfaffb0')
gradient.addColorStop(0.4, '#99baff2e')
gradient.addColorStop(1, '#769fff00')
glow.ctx.fillStyle = gradient
glow.ctx.fillRect(0, 0, 128, 128)
const haloMaterial = new T.MeshBasicMaterial({
  map: glow.tex,
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
  fog: false,
})
haloMaterial.customProgramCacheKey = () => 'stadium-halos-v2'
// All floodlight halos face the camera in one additive draw.
haloMaterial.onBeforeCompile = (shader) => {
  shader.uniforms.uWalkoutFlare = stadiumUniforms.walkoutFlare
  shader.vertexShader =
    'uniform float uWalkoutFlare;\n' +
    shader.vertexShader.replace(
      '#include <project_vertex>',
      `
    vec4 mvPosition = modelViewMatrix * instanceMatrix[3];
    mvPosition.xy += position.xy * (1.0 + 0.24 * uWalkoutFlare);
    gl_Position = projectionMatrix * mvPosition;
  `,
    )
  shader.fragmentShader =
    'uniform float uWalkoutFlare;\n' +
    shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      #include <map_fragment>
      diffuseColor.rgb *= 1.0 + 0.34 * uWalkoutFlare;
    `,
    )
}
const halos = new T.InstancedMesh(new T.PlaneGeometry(31, 19), haloMaterial, N / 6)
nightStands.add(halos)
const bulbs: number[] = [],
  flashes: number[] = []
for (let i = 0; i < N; i += 6) {
  const pos = rim(i, 6, 39.4)
  halos.setMatrixAt(i / 6, new T.Matrix4().makeTranslation(pos))
  for (let z = 0; z < 3; z++)
    for (let k = -5; k <= 5; k++) bulbs.push(...rim(i + k * 0.22, 6, 38.7 + z * 0.62).toArray())
}

const flashCount = 1450
const flashColors: number[] = [],
  flashKind: number[] = []
const flashTint = new T.Color()
for (let i = 0; i < flashCount; i++) {
  const j = Math.floor(rnd() * 4),
    f = rnd(),
    angle = rnd() * N
  const p = rim(angle, j * 10 + f * 12.6 - 0.15, [2, 12.8, 24.5, 37][j] + 8.7 * f + 0.28)
  flashes.push(...p.toArray())
  const kind = rnd()
  flashKind.push(kind)
  if (kind < 0.48) {
    flashTint.setHex([0xffe5b8, 0xfff2d8, 0xffd9a0][Math.floor(rnd() * 3)])
  } else if (kind < 0.85) {
    flashTint.setHex(rnd() < 0.5 ? 0xf2f7ff : 0xd6e8ff)
  } else {
    const home = p.x > 52.5
    flashTint.setHex(home ? (rnd() < 0.55 ? 0x8bc2ff : 0xffd786) : rnd() < 0.55 ? 0xffa992 : 0xffd786)
  }
  flashColors.push(flashTint.r, flashTint.g, flashTint.b)
}
const twinkle = new T.PointsMaterial({
  color: 0xffffff,
  vertexColors: true,
  map: glow.tex,
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
})
twinkle.customProgramCacheKey = () => 'stadium-flashes-v4'
twinkle.onBeforeCompile = (shader) => {
  shader.uniforms.seconds = stadiumUniforms.time
  shader.uniforms.roar = stadiumUniforms.roar
  shader.uniforms.motion = stadiumUniforms.motion
  shader.uniforms.flashBurst = stadiumUniforms.flashBurst
  shader.uniforms.focusAngle = stadiumUniforms.focusAngle
  shader.uniforms.goalWave = stadiumUniforms.goalWave
  shader.uniforms.celebrationEnd = stadiumUniforms.celebrationEnd
  shader.uniforms.lateDrama = stadiumUniforms.lateDrama
  shader.uniforms.walkoutFlare = stadiumUniforms.walkoutFlare
  shader.uniforms.matchNight = matchNight
  shader.vertexShader =
    `uniform float seconds, roar, motion, flashBurst, focusAngle, goalWave, celebrationEnd, lateDrama, walkoutFlare;
     uniform bool matchNight;
     attribute float kind;
     varying float vGlow;\n` +
    shader.vertexShader
      .replace(
        '#include <project_vertex>',
        `
    float phase = dot(position, vec3(3.1, 7.3, 2.8));
    if (matchNight) {
      transformed.y += motion * (0.055 + 0.08 * roar + 0.025 * lateDrama) * sin(seconds * (2.2 + 0.6 * kind + 0.45 * lateDrama) + phase);
    } else {
      transformed.y += 0.085 * sin(seconds * 3.0 + phase);
    }
    #include <project_vertex>`,
      )
      .replace(
        '#include <fog_vertex>',
        `
    if (matchNight) {
      float t = seconds * motion;
      float farFade = smoothstep(24.0, 56.0, -mvPosition.z);
      float ang = atan(position.z, position.x - 52.5);
      float angDiff = abs(atan(sin(ang - focusAngle), cos(ang - focusAngle)));
      float localSpark = 0.65 + 0.65 * smoothstep(2.1, 0.2, angDiff);
      // Camera-flash wave radiating outward around the bowl from the scoring goal end.
      float goalEndAng = celebrationEnd > 0.0 ? 0.0 : 3.14159265;
      float goalAngDiff = abs(atan(sin(ang - goalEndAng), cos(ang - goalEndAng)));
      float waveDist = goalWave - goalAngDiff * 0.85;
      float flashRipple = step(0.001, goalWave) * roar * exp(-waveDist * waveDist * 4.5) * exp(-goalWave * 0.22);
      float burst = flashBurst * localSpark + 0.34 * lateDrama + 0.28 * walkoutFlare + 0.85 * flashRipple;
      if (kind < 0.48) {
        float breath = pow(0.5 + 0.5 * cos(t * (0.75 + 0.45 * sin(phase) + 0.32 * lateDrama) + phase), 3.0);
        gl_PointSize *= 0.82 + 0.58 * breath + 0.34 * burst;
        vGlow = (0.6 + 0.48 * breath + 0.38 * burst) * mix(0.38, 1.0, farFade);
      } else if (kind < 0.85) {
        float pop = pow(0.5 + 0.5 * cos(t * (1.35 + 0.85 * sin(phase) + 0.45 * burst) + phase), mix(16.0, 8.8, clamp(burst, 0.0, 1.0)));
        gl_PointSize *= 0.38 + 2.35 * pop * (1.0 + 0.55 * burst) + 0.85 * flashRipple;
        vGlow = (0.1 + 1.75 * pop * (1.0 + 0.5 * burst) + 0.75 * flashRipple) * mix(0.45, 1.0, farFade);
      } else {
        float shimmer = pow(0.5 + 0.5 * cos(t * (1.05 + 0.5 * cos(phase) + 0.45 * lateDrama) + phase), mix(5.0, 3.6, lateDrama));
        gl_PointSize *= 0.76 + 0.68 * shimmer + 0.34 * roar + 0.28 * lateDrama + 0.35 * flashRipple;
        vGlow = (0.48 + 0.52 * shimmer + 0.32 * roar + 0.34 * lateDrama + 0.4 * flashRipple) * mix(0.38, 1.0, farFade);
      }
    } else {
      gl_PointSize *= 0.34 + 1.91 * pow(0.5 + 0.5 * cos(seconds * (1.7 + 0.73 * sin(phase)) + phase), 7.0);
      vGlow = 1.0;
    }
    #include <fog_vertex>`,
      )
  shader.fragmentShader =
    'uniform bool matchNight; varying float vGlow;\n' +
    shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      if (matchNight) {
        diffuseColor.rgb *= vGlow;
      } else {
        diffuseColor.rgb = vec3(0.546, 0.738, 1.0);
      }
    `,
    )
}
let flashGeo!: T.BufferGeometry
for (const a of [bulbs, flashes]) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(a, 3))
  if (a === flashes) {
    g.setAttribute('color', new T.Float32BufferAttribute(flashColors, 3))
    g.setAttribute('kind', new T.Float32BufferAttribute(flashKind, 1))
    flashGeo = g
  }
  nightStands.add(
    new T.Points(
      g,
      a === flashes
        ? twinkle
        : new T.PointsMaterial({
            map: glow.tex,
            size: a === bulbs ? 2.95 : 0.43,
            depthWrite: false,
            blending: T.AdditiveBlending,
            transparent: true,
            fog: false,
          }),
    ),
  )
}

const bladeCount = mobileGpu ? 24000 : 42000
const blades = new Float32Array(bladeCount * 9)
const colors = new Uint8Array(bladeCount * 9)
for (let i = 0; i < bladeCount; i++) {
  const x = rnd() * 24 - 12,
    z = rnd() * 24 - 12,
    y = 0.012 + rnd() * 0.024
  const lean = 0.42 - y * 19
  blades.set([x, 0, z, x + 0.006, 0, z + 0.004, x + lean * 0.04, y, z - 0.005], 9 * i)
  colors.set([9, 23, 4, 10, 27, 5, 18, 39 + rnd() * 21, 11], 9 * i)
}
const bg = new T.BufferGeometry()
bg.setAttribute('position', new T.BufferAttribute(blades, 3))
bg.setAttribute('color', new T.BufferAttribute(colors, 3, true))
const lawnMat = new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true })
lawnMat.customProgramCacheKey = () => 'stadium-lawn-v2'
lawnMat.onBeforeCompile = (shader) => {
  shader.uniforms.matchNight = matchNight
  shader.uniforms.uTime = stadiumUniforms.time
  shader.uniforms.uMotion = stadiumUniforms.motion
  shader.uniforms.uWindDir = stadiumUniforms.windDir
  shader.uniforms.uWindStrength = stadiumUniforms.windStrength
  shader.vertexShader =
    'uniform bool matchNight; uniform float uTime, uMotion, uWindStrength; uniform vec2 uWindDir;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      if (matchNight) {
        vec4 wPos = modelMatrix * vec4(transformed, 1.0);
        // Keep blades strictly inside the playable turf so they never poke through the walkout tunnel floor.
        float inPitch = step(-1.0, wPos.x) * step(wPos.x, 106.0) * step(abs(wPos.z), 34.35);
        float tip = smoothstep(0.001, 0.012, transformed.y);
        float gust = sin(uTime * 1.65 + dot(wPos.xz, uWindDir) * 0.38) * 0.0085 * uWindStrength * uMotion * tip;
        transformed.x += uWindDir.x * gust;
        transformed.z += uWindDir.y * gust;
        transformed.y *= inPitch;
      }
      `,
    )
}
export const lawn = mesh(bg, lawnMat, 0, 0, 0, nightStands)

// Build Match Night living stadium architecture, apron, dugouts, goal hardware, animated corner flags,
// sky dome, mist beams and instanced 3D waving supporter flags & raised pitch-front scarves.
const details = buildStadiumDetails(rim, N)

// Subdivide all four net panels, allowing tension to spread from the impact.
// Exact vertex layout is preserved for film mode and effects.ts.
const strands: number[] = []
function grid(o: number[], a: number[], b: number[], m: number, n: number) {
  const push = (i: number, j: number) =>
    strands.push(...o.map((x, k) => x + (a[k] * i) / m + (b[k] * j) / n))
  for (let i = 0; i <= m; i++)
    for (let j = 0; j <= n; j++) {
      if (i < m) {
        push(i, j)
        push(i + 1, j)
      }
      if (j < n) {
        push(i, j)
        push(i, j + 1)
      }
    }
}
grid([106.8, 0, -3.66], [0, 2.44, 0], [0, 0, 7.32], 19, 55)
for (const z of [-3.66, 3.66]) grid([105, 0, z], [1.8, 0, 0], [0, 2.44, 0], 14, 19)
grid([105, 2.44, -3.66], [1.8, 0, 0], [0, 0, 7.32], 14, 55)
const ng = new T.BufferGeometry(),
  attr = new T.Float32BufferAttribute(strands, 3)
attr.setUsage(T.DynamicDrawUsage)
ng.setAttribute('position', attr)
let netMoving = false
const forward = new T.Vector3()

const netMat = new T.LineBasicMaterial({
  color: 0xf7fcff,
  opacity: 0.44,
  transparent: true,
  depthWrite: false,
})
netMat.customProgramCacheKey = () => 'stadium-net-v3'
netMat.onBeforeCompile = (shader) => {
  shader.uniforms.matchNight = matchNight
  shader.uniforms.uTime = stadiumUniforms.time
  shader.uniforms.uMotion = stadiumUniforms.motion
  shader.uniforms.uWindDir = stadiumUniforms.windDir
  shader.uniforms.uWindStrength = stadiumUniforms.windStrength
  shader.uniforms.uNetHit = stadiumUniforms.netHit
  shader.uniforms.uNetHitEnd = stadiumUniforms.netHitEnd
  shader.vertexShader =
    `uniform bool matchNight;
     uniform float uTime, uMotion, uWindStrength, uNetHitEnd;
     uniform vec2 uWindDir;
     uniform vec4 uNetHit;
     varying float vNetSheen;\n` +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vNetSheen = 0.0;
      if (matchNight) {
        // Local net coordinates run x in [105, 106.8], y in [0, 2.44], z in [-3.66, 3.66]
        // (automatically mirrors outward on the opposite cloned goal in 11v11!).
        vec4 netWorld = modelMatrix * vec4(position, 1.0);
        float thisEnd = netWorld.x >= 52.5 ? 1.0 : -1.0;
        float hitThisGoal = step(0.0, thisEnd * uNetHitEnd);

        float backPin = clamp((position.x - 105.0) / 1.8, 0.0, 1.0);
        float groundPin = clamp(position.y * 2.8, 0.0, 1.0);
        float sideEdge = clamp((3.66 - abs(position.z)) * 2.1, 0.0, 1.0);
        float isRoof = smoothstep(2.40, 2.44, position.y);
        float isBack = smoothstep(106.74, 106.80, position.x);
        float isSide = smoothstep(3.62, 3.66, abs(position.z));

        // Subtle gravity catenary drape so the woven mesh sits naturally instead of rigid wireframe.
        float roofSag = -0.036 * isRoof * sin(backPin * 3.14159) * (0.45 + 0.55 * sideEdge);
        float backBelly = 0.022 * isBack * sin(clamp(position.y / 2.44, 0.0, 1.0) * 3.14159) * sideEdge;
        transformed.y += roofSag;
        transformed.x += backBelly;

        // Gentle night breeze coherent with corner flags and pitch grass.
        float windFlex = backPin * groundPin * (0.35 + 0.65 * max(isBack, max(isRoof, isSide)));
        float breezeWave = sin(uTime * 2.35 + position.z * 0.95 + position.y * 1.25) * 0.017
                         + cos(uTime * 3.9 - position.z * 1.65) * 0.007;
        float breeze = breezeWave * uWindStrength * uMotion * windFlex;
        transformed.x += breeze * (0.85 * isBack + 0.25 * isSide);
        transformed.y += breeze * 0.55 * isRoof;
        transformed.z += breeze * 0.55 * isSide * sign(position.z);

        // Per-goal isolated multi-axis elastic impact pocket + harmonic stanchion wave + realistic damping.
        float strain = 0.0;
        if (hitThisGoal > 0.5 && uNetHit.x >= 0.0 && (uNetHit.x < 2.8 || abs(uNetHit.w) > 0.0001)) {
          float age = uNetHit.x;
          float hitY = uNetHit.y;
          float hitZ = uNetHit.z;
          float depth = uNetHit.w;
          float dx = 106.8 - position.x;
          float dy = position.y - hitY;
          float dz = position.z - hitZ;
          float r2d = length(vec2(dy, dz));
          float r = r2d + dx * 0.72;

          // Primary impact pocket + high-frequency cord flutter + heavy low-frequency mesh recoil.
          float pulse = max(0.0, age - 0.068 * r);
          float pocket = depth * exp(-1.38 * r * r);
          float fastRipple = 0.148 * sin(pulse * 34.0) * exp(-3.2 * pulse - 0.78 * r);
          float heavyRecoil = 0.078 * sin(pulse * 13.5) * exp(-1.75 * pulse - 0.48 * r);

          // Secondary harmonic ripple traveling across the stanchion frame + edge reflection echo.
          float frameWave = max(0.0, age - 0.105 * r);
          float stanchionHarmonic =
            0.044 * sin(frameWave * 21.0 - r * 3.1) * cos(position.z * 0.85 + position.y * 1.15) *
            exp(-1.55 * frameWave - 0.28 * r) * smoothstep(0.18, 0.95, r);
          float edgeDist = min(abs(3.66 - abs(position.z)), abs(2.44 - position.y));
          float echoPulse = max(0.0, age - 0.13 * max(0.0, 2.6 - edgeDist));
          float frameEcho = 0.026 * sin(echoPulse * 19.0) * exp(-2.1 * echoPulse - 0.45 * edgeDist);

          float mask = backPin * clamp(min(position.y, 3.66 - abs(position.z) + 0.35 * isSide) * 3.4, 0.0, 1.0);
          float pushX = mask * (pocket + fastRipple + heavyRecoil + stanchionHarmonic + frameEcho);
          transformed.x += pushX;

          // Inward elastic tension pull on neighboring cords as the pocket stretches backward.
          float pull = clamp(pocket * 0.24 + abs(fastRipple) * 0.18 + abs(stanchionHarmonic) * 0.15, 0.0, 0.15)
                     * mask * smoothstep(0.06, 0.45, r) * exp(-0.85 * r);
          vec2 toHit = vec2(-dy, -dz) / max(0.18, r2d);
          transformed.y += toHit.x * pull * groundPin;
          transformed.z += toHit.y * pull * sideEdge;

          // Coupled roof droop & side-panel billow flex during net recoil.
          transformed.y -= isRoof * clamp(abs(pushX) * 0.24, 0.0, 0.10);
          transformed.z += isSide * sign(position.z) * clamp(pushX * 0.18, -0.06, 0.08);
          strain = clamp(abs(pushX) * 2.8 + abs(stanchionHarmonic) * 3.5, 0.0, 1.0);
        }
        vNetSheen = clamp(position.y / 2.44, 0.0, 1.0) * 0.45 + strain * 0.55;
      }
      `,
    )
  shader.fragmentShader =
    'uniform bool matchNight; varying float vNetSheen;\n' +
    shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      if (matchNight) {
        diffuseColor.rgb *= 0.88 + 0.24 * vNetSheen;
        diffuseColor.a = clamp(diffuseColor.a * (0.86 + 0.34 * vNetSheen), 0.0, 0.62);
      }
      `,
    )
}
export const net = new T.LineSegments(ng, netMat)
scene.add(net)
for (const z of [3.74, -3.74]) box(107.16, 1.44, z, 0.055, 2.88, 0.055, 0x8b99ad)

const response = new Float32Array(strands.length / 3)
for (let i = 0; i < response.length; i++) {
  const x = attr.getX(i),
    y = attr.getY(i),
    z = attr.getZ(i)
  response[i] =
    clamp((x - 105) / 1.8) *
    Math.exp(-1.55 * ((y - 0.91) ** 2 + (z + 3.05) ** 2)) *
    Math.min(1, 1.9 * y, 1.8 * (3.66 + z))
}

export type NetHit = MoodNetHit
export function stadium(t: number, hit?: NetHit, lateDrama?: number) {
  const filmMode = !matchNight.value
  const roar = stepAtmosphere(t, hit, filmMode, reduced.matches, camera.position, lateDrama)

  twinkle.size = (filmMode ? 0.51 : 0.56) + roar * 0.34 + (filmMode ? 0 : stadiumUniforms.flashBurst.value * 0.18)
  const q = detail.value
  flashGeo.setDrawRange(
    0,
    mobileGpu
      ? q === 0
        ? 450
        : q === 1
          ? 820
          : flashCount
      : q === 0
        ? 720
        : q === 1
          ? 1100
          : flashCount,
  )
  details.update()

  // Preserve exact CPU net deformation for Film Mode; Match Night runs multi-axis net physics on the GPU.
  if (filmMode) {
    const h = Math.max(0, t - 0.758),
      deflect = 0.98 * Math.sin(h * 15) * Math.exp(-h * 5.7)
    const moving = hit ? hit.age >= 0 && (hit.age < 2 || Math.abs(hit.depth) > 0.0001) : h > 0 && h < 2
    if (moving || netMoving) {
      netMoving = moving
      for (let i = 0; i < response.length; i++) {
        const x = strands[i * 3],
          y = strands[i * 3 + 1],
          z = strands[i * 3 + 2]
        if (hit && moving) {
          const r = Math.hypot(y - hit.y, z - hit.z)
          const pulse = Math.max(0, hit.age - 0.075 * r)
          const ripple = 0.145 * Math.sin(pulse * 32) * Math.exp(-3.6 * pulse - 0.92 * r)
          attr.setX(
            i,
            x +
              clamp((x - 105) / 1.8) *
                clamp(Math.min(y, 3.66 - Math.abs(z)) * 4) *
                (hit.depth * Math.exp(-1.6 * r * r) + ripple),
          )
        } else attr.setX(i, x + (hit || !moving ? 0 : response[i] * deflect))
      }
      attr.needsUpdate = true
    }
  } else if (netMoving) {
    netMoving = false
    for (let i = 0; i < response.length; i++) attr.setX(i, strands[i * 3])
    attr.needsUpdate = true
  }

  const showLawn = !hit && camera.position.y < 6 && (mobileGpu ? q >= 2 : q > 0)
  lawn.visible = showLawn
  if (showLawn) {
    camera.getWorldDirection(forward)
    lawn.position.set(
      Math.round((camera.position.x + forward.x * 7) / 24) * 24,
      0,
      Math.round((camera.position.z + forward.z * 7) / 24) * 24,
    )
    bg.setDrawRange(0, (q === 2 ? bladeCount : 20000) * 3)
  }
  const behindNet = camera.position.x > 105 || camera.position.x < 0
  net.material.opacity = behindNet ? 0.12 : 0.3
}
