import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { canvas, detail, matchNight, renderer, scene } from './stage'
import { stadiumUniforms } from './stadiumAtmosphere'

type RimFn = (i: number, d: number, y: number) => T.Vector3

export type StadiumDetailLayer = {
  update: () => void
}

function makeRng(initialSeed: number) {
  let s = initialSeed >>> 0
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0
    return s / 4294967296
  }
}

function tagGeometry(
  raw: T.BufferGeometry,
  hex: number,
  clubTag = 0,
  emissiveBoost = 0,
): T.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw
  if (raw.index) raw.dispose()
  if (!g.getAttribute('normal')) g.computeVertexNormals()
  g.deleteAttribute('uv')
  const count = g.getAttribute('position').count
  const col = new T.Color(hex)
  const colors = new Float32Array(count * 3)
  const meta = new Float32Array(count * 2)
  for (let i = 0; i < count; i++) {
    colors[i * 3] = col.r
    colors[i * 3 + 1] = col.g
    colors[i * 3 + 2] = col.b
    meta[i * 2] = clubTag
    meta[i * 2 + 1] = emissiveBoost
  }
  g.setAttribute('color', new T.BufferAttribute(colors, 3))
  g.setAttribute('aMeta', new T.BufferAttribute(meta, 2))
  return g
}

function segmentBetween(a: T.Vector3, b: T.Vector3, radius: number, radialSegments = 5) {
  const dir = b.clone().sub(a)
  const len = dir.length()
  const mid = a.clone().add(b).multiplyScalar(0.5)
  const geo = new T.CylinderGeometry(radius, radius, len, radialSegments)
  const quat = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize())
  geo.applyMatrix4(new T.Matrix4().compose(mid, quat, new T.Vector3(1, 1, 1)))
  return geo
}

function createApronAndTechAreas(rim: RimFn, N: number) {
  const pts: number[] = []
  const cols: number[] = []
  const ledProx: number[] = []
  const ids: number[] = []

  const turfEdge = new T.Color(0x162b22)
  const curbCol = new T.Color(0x1f2836)
  const trackCol = new T.Color(0x141b28)
  const wallEdgeCol = new T.Color(0x0d131f)

  const pushStrip = (
    ringA: T.Vector3[],
    ringB: T.Vector3[],
    colA: T.Color,
    colB: T.Color,
    proxA: number,
    proxB: number,
  ) => {
    const base = pts.length / 3
    for (let i = 0; i <= N; i++) {
      const a = ringA[i]
      const b = ringB[i]
      pts.push(a.x, a.y, a.z, b.x, b.y, b.z)
      cols.push(colA.r, colA.g, colA.b, colB.r, colB.g, colB.b)
      ledProx.push(proxA, proxB)
      if (i > 0) {
        const k = base + i * 2
        ids.push(k - 2, k - 1, k, k - 1, k + 1, k)
      }
    }
  }

  const grassRing: T.Vector3[] = []
  const ledRing: T.Vector3[] = []
  const curbRing: T.Vector3[] = []
  const wallRing: T.Vector3[] = []
  for (let i = 0; i <= N; i++) {
    const pLed = rim(i, -3.4, 0.004)
    const pCurb = rim(i, -3.15, 0.014)
    const pWall = rim(i, 0.35, 0.018)
    const dx = pLed.x - 52.5
    const dz = pLed.z
    const sx = 59.94 / Math.max(1e-5, Math.abs(dx))
    const sz = 37.44 / Math.max(1e-5, Math.abs(dz))
    const s = Math.min(1, sx, sz)
    const pGrass = new T.Vector3(52.5 + dx * s, 0.002, dz * s)
    grassRing.push(pGrass)
    ledRing.push(pLed)
    curbRing.push(pCurb)
    wallRing.push(pWall)
  }

  pushStrip(grassRing, ledRing, turfEdge, curbCol, 0.0, 1.0)
  pushStrip(ledRing, curbRing, curbCol, trackCol, 1.0, 0.42)
  pushStrip(curbRing, wallRing, trackCol, wallEdgeCol, 0.32, 0.05)

  const apronGeo = new T.BufferGeometry()
  apronGeo.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  apronGeo.setAttribute('color', new T.Float32BufferAttribute(cols, 3))
  apronGeo.setAttribute('aLedProx', new T.Float32BufferAttribute(ledProx, 1))
  apronGeo.setIndex(ids)
  apronGeo.computeVertexNormals()

  const apronMat = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
  apronMat.customProgramCacheKey = () => 'stadium-apron-v1'
  apronMat.onBeforeCompile = (shader) => {
    shader.uniforms.uHomePrimary = stadiumUniforms.homePrimary
    shader.uniforms.uAwayPrimary = stadiumUniforms.awayPrimary
    shader.uniforms.uLedGoal = stadiumUniforms.ledGoal
    shader.uniforms.uTime = stadiumUniforms.time
    shader.vertexShader =
      'attribute float aLedProx; varying float vLedProx; varying vec3 vApronPos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvLedProx = aLedProx;\nvApronPos = position;',
      )
    shader.fragmentShader =
      'uniform vec3 uHomePrimary, uAwayPrimary; uniform float uLedGoal, uTime; varying float vLedProx; varying vec3 vApronPos;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        float ang = atan(vApronPos.z, vApronPos.x - 52.5);
        float homeSide = smoothstep(-0.35, 0.35, cos(ang));
        vec3 clubGlow = mix(uAwayPrimary, uHomePrimary, homeSide);
        vec3 baseLed = mix(vec3(0.11, 0.27, 0.62), clubGlow, 0.45);
        float goalSweep = 0.5 + 0.5 * sin(ang * 8.0 - uTime * 9.0);
        vec3 goalCol = mix(clubGlow, vec3(1.0, 0.84, 0.42), 0.55 * goalSweep);
        vec3 spill = mix(baseLed, goalCol, uLedGoal) * pow(vLedProx, 2.2) * (0.24 + 0.32 * uLedGoal);
        float grit = 0.94 + 0.06 * sin(vApronPos.x * 3.1) * cos(vApronPos.z * 3.7);
        diffuseColor.rgb = diffuseColor.rgb * grit + spill;
        `,
      )
  }
  const apronMesh = new T.Mesh(apronGeo, apronMat)

  // Crisp technical area white boxes on the -Z touchline apron flanking the tunnel.
  const lineParts: T.BufferGeometry[] = []
  const w = 0.08
  const addLine = (cx: number, cz: number, sx: number, sz: number) => {
    lineParts.push(new T.PlaneGeometry(sx, sz).rotateX(-Math.PI / 2).translate(cx, 0.015, cz))
  }
  for (const center of [41.0, 64.0]) {
    const halfW = 4.25
    const zFront = -34.92
    const zBack = -36.92
    const depth = zFront - zBack
    // Solid side borders
    addLine(center - halfW, (zFront + zBack) * 0.5, w, depth)
    addLine(center + halfW, (zFront + zBack) * 0.5, w, depth)
    // Dashed front & back FIFA technical area borders
    const segs = 9
    for (let s = 0; s < segs; s++) {
      if (s % 2 === 1) continue
      const x0 = center - halfW + (s / segs) * (halfW * 2)
      const segW = (halfW * 2) / segs
      addLine(x0 + segW * 0.5, zFront, segW * 0.88, w)
      addLine(x0 + segW * 0.5, zBack, segW * 0.88, w)
    }
  }
  const techMesh = new T.Mesh(
    mergeGeometries(lineParts),
    new T.MeshBasicMaterial({
      color: 0xd8e4d4,
      transparent: true,
      opacity: 0.78,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  )
  for (const g of lineParts) g.dispose()

  return { apronMesh, techMesh }
}

function createBatchedArchitecture(rim: RimFn, N: number) {
  const opaqueParts: T.BufferGeometry[] = []
  const glassParts: T.BufferGeometry[] = []

  const addBox = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    hex: number,
    clubTag = 0,
    emissive = 0,
    ry = 0,
  ) => {
    const g = new T.BoxGeometry(w, h, d)
    if (ry) g.rotateY(ry)
    g.translate(x, y, z)
    opaqueParts.push(tagGeometry(g, hex, clubTag, emissive))
  }

  const addCyl = (
    x: number,
    y: number,
    z: number,
    rt: number,
    rb: number,
    h: number,
    hex: number,
    segs = 6,
    clubTag = 0,
    emissive = 0,
  ) => {
    const g = new T.CylinderGeometry(rt, rb, h, segs).translate(x, y, z)
    opaqueParts.push(tagGeometry(g, hex, clubTag, emissive))
  }

  const addCable = (a: T.Vector3, b: T.Vector3, radius: number, hex: number) => {
    opaqueParts.push(tagGeometry(segmentBetween(a, b, radius, 5), hex))
  }

  // 1. Dual-end authentic goal hardware (ground net frame, stanchion collars, tension cables, goal-line cams).
  for (const dir of [1, -1]) {
    const x0 = dir > 0 ? 105 : 0
    const backX = x0 + dir * 1.81
    const stanX = x0 + dir * 2.16
    const pegX = x0 + dir * 2.68

    // Weighted dark-graphite ground net base frame anchoring bottom of net.
    addBox(backX, 0.026, 0, 0.055, 0.052, 7.38, 0x1a2230)
    for (const s of [-1, 1]) {
      const z = s * 3.66
      addBox(x0 + dir * 0.94, 0.026, z, 1.74, 0.052, 0.055, 0x1a2230)
      // Stanchion ground sleeve & top collar cap (wider than 0.055 box so zero Z-fighting).
      addBox(stanX, 0.16, s * 3.74, 0.088, 0.32, 0.088, 0x1e2838)
      addBox(stanX, 2.84, s * 3.74, 0.09, 0.14, 0.09, 0x2a374c)
      // Ground rear tension stake.
      addBox(pegX, 0.035, s * 3.82, 0.09, 0.07, 0.09, 0x1e2838)
      // Tension cables: net top corner -> stanchion top -> ground anchor peg.
      const netCorner = new T.Vector3(x0 + dir * 1.8, 2.44, z)
      const stanTop = new T.Vector3(stanX, 2.85, s * 3.74)
      const groundPeg = new T.Vector3(pegX, 0.04, s * 3.82)
      addCable(netCorner, stanTop, 0.0085, 0xc7d4e6)
      addCable(stanTop, groundPeg, 0.0085, 0x9aa8bd)
      // Rear net upper clip bracket & goal-line mini broadcast camera pod.
      addBox(x0 + dir * 1.8, 2.44, z, 0.045, 0.045, 0.045, 0xd9e3f0)
      addBox(x0 + dir * 2.02, 0.12, s * 3.46, 0.18, 0.14, 0.14, 0x171f2e)
      addBox(x0 + dir * 1.92, 0.12, s * 3.46, 0.04, 0.08, 0.08, 0x455873)
    }
    // Slender rear top support tension cord along top-back of net.
    addCable(
      new T.Vector3(x0 + dir * 1.8, 2.445, -3.66),
      new T.Vector3(x0 + dir * 1.8, 2.445, 3.66),
      0.009,
      0xdde6f2,
    )
  }

  // 2. Two modern European Team Dugouts flanking the walkout tunnel (x=41 Home, x=64 Away, z=-39).
  for (const [idx, centerX] of [41.0, 64.0].entries()) {
    const clubTag = idx === 0 ? 1 : 2
    const zBack = -39.78
    const zFront = -38.18
    const zMid = (zBack + zFront) * 0.5
    // Concrete plinth & rear lower modesty panel.
    addBox(centerX, 0.045, zMid, 8.6, 0.09, 1.76, 0x182132)
    addBox(centerX, 0.48, zBack, 8.4, 0.82, 0.08, 0x1c2840)
    // Slim top horizontal fascia beam & subtle interior LED light bar.
    addBox(centerX, 1.86, zBack + 0.05, 8.46, 0.08, 0.1, 0x2c3b57)
    addBox(centerX, 1.94, zFront + 0.04, 8.46, 0.065, 0.08, 0x3a4d6e)
    addBox(centerX, 1.82, zBack + 0.14, 8.1, 0.032, 0.035, 0xa8d6ff, 0, 0.72)
    // 5 steel structural canopy ribs.
    for (let r = -2; r <= 2; r++) {
      const rx = centerX + r * 2.08
      addBox(rx, 0.96, zBack + 0.03, 0.065, 1.84, 0.08, 0x2e3f5c)
      addCable(
        new T.Vector3(rx, 1.86, zBack + 0.04),
        new T.Vector3(rx, 1.94, zFront + 0.04),
        0.034,
        0x364968,
      )
    }
    // 9 contoured racing-style bucket seats with club-colored bolsters.
    for (let s = -4; s <= 4; s++) {
      const sx = centerX + s * 0.85
      addBox(sx, 0.25, zBack + 0.44, 0.36, 0.34, 0.36, 0x151c29)
      addBox(sx, 0.45, zBack + 0.5, 0.52, 0.1, 0.48, 0x1d2638)
      addBox(sx, 0.86, zBack + 0.28, 0.48, 0.76, 0.12, 0x202a3d)
      // Dynamic club-colored shoulder bolsters & headrest stripe.
      addBox(sx, 0.94, zBack + 0.34, 0.42, 0.54, 0.055, 0xffffff, clubTag, 0.08)
    }
    // Translucent tinted glass canopy + upper back pane + side windshields.
    glassParts.push(new T.BoxGeometry(8.42, 0.03, 1.62).translate(centerX, 1.92, zMid))
    glassParts.push(new T.BoxGeometry(8.38, 0.96, 0.03).translate(centerX, 1.36, zBack + 0.03))
    for (const side of [-4.2, 4.2]) {
      glassParts.push(new T.BoxGeometry(0.03, 1.82, 1.56).translate(centerX + side, 0.98, zMid))
    }
  }

  // 3. Fourth official desk & illuminated substitution board rim (cleanly between tunnel 55.25 and Away dugout 59.8).
  addBox(57.4, 0.54, -39.15, 1.16, 1.0, 0.62, 0x1b263b)
  addBox(57.4, 1.06, -39.15, 1.24, 0.06, 0.7, 0x334460)
  addBox(57.4, 1.24, -39.32, 0.62, 0.28, 0.06, 0x121926)
  addBox(57.4, 1.24, -39.28, 0.52, 0.19, 0.02, 0x76e2a2, 0, 0.78)

  // 4. Behind-goal photographers, pitchside TV broadcast tripods, directional mics & ball plinths.
  for (const dir of [1, -1]) {
    const pitX = dir > 0 ? 113.25 : -8.25
    for (const z of [-14.2, -10.2, -6.4, 6.4, 10.2, 14.2]) {
      // Stool + seated photographer silhouette + monopod + telephoto white lens barrel.
      addBox(pitX + dir * 0.22, 0.24, z, 0.34, 0.44, 0.34, 0x192130)
      addBox(pitX + dir * 0.18, 0.72, z, 0.36, 0.58, 0.42, 0x253349)
      addCyl(pitX + dir * 0.16, 1.12, z, 0.11, 0.11, 0.22, 0x2d323e, 6)
      addCyl(pitX - dir * 0.18, 0.46, z, 0.018, 0.018, 0.92, 0x1e2532, 5)
      addBox(pitX - dir * 0.28, 0.92, z, 0.48, 0.12, 0.12, 0xd8e2ee)
      addBox(pitX - dir * 0.54, 0.92, z, 0.14, 0.14, 0.14, 0x191f2a)
    }
    // Two behind-goal broadcast TV cameras near corners with red tally lights.
    for (const z of [-18.5, 18.5]) {
      addCyl(pitX, 0.68, z, 0.03, 0.24, 1.36, 0x1d2636, 6)
      addBox(pitX - dir * 0.08, 1.44, z, 0.62, 0.28, 0.28, 0x222d40)
      addBox(pitX - dir * 0.44, 1.44, z, 0.22, 0.18, 0.18, 0x141924)
      addBox(pitX - dir * 0.36, 1.61, z, 0.06, 0.05, 0.05, 0xff2838, 0, 1.25)
    }
    // Behind-goal parabolic mics & spare ball plinths.
    for (const z of [-9.5, 9.5]) {
      const mx = dir > 0 ? 109.1 : -4.1
      addCyl(mx, 0.26, z, 0.016, 0.016, 0.52, 0x243044, 5)
      addCyl(mx - dir * 0.06, 0.55, z, 0.15, 0.04, 0.12, 0x3b4a62, 7)
    }
    for (const z of [-13.8, 13.8]) {
      const bx = dir > 0 ? 109.7 : -4.7
      addCyl(bx, 0.24, z, 0.045, 0.08, 0.48, 0x1b2434, 6)
      const ballSphere = new T.IcosahedronGeometry(0.11, 1).translate(bx, 0.58, z)
      opaqueParts.push(tagGeometry(ballSphere, 0xe8edf5))
    }
  }

  // Touchline broadcast rail cameras, directional mics & spare ball plinths along -Z.
  for (const x of [19.5, 85.5]) {
    addCyl(x, 0.62, -39.55, 0.03, 0.22, 1.24, 0x1d2636, 6)
    addBox(x, 1.32, -39.46, 0.32, 0.26, 0.56, 0x222d40)
    addBox(x, 1.48, -39.18, 0.06, 0.05, 0.05, 0xff2838, 0, 1.25)
  }
  for (const x of [24.5, 80.5]) {
    addCyl(x, 0.24, -37.28, 0.045, 0.08, 0.48, 0x1b2434, 6)
    const ballSphere = new T.IcosahedronGeometry(0.11, 1).translate(x, 0.58, -37.28)
    opaqueParts.push(tagGeometry(ballSphere, 0xe8edf5))
  }
  for (const x of [15, 31, 74, 90]) {
    addCyl(x, 0.24, -37.18, 0.015, 0.015, 0.48, 0x243044, 5)
    addBox(x, 0.5, -37.1, 0.08, 0.08, 0.26, 0x394860)
  }

  // 5. Roof floodlight gantry housings (aligned with the 40 floodlight clusters in stadium.ts).
  for (let i = 0; i < N; i += 6) {
    const p = rim(i, 6.25, 39.32)
    const next = rim((i + 1) % N, 6.25, 39.32)
    const ry = Math.atan2(next.x - p.x, next.z - p.z)
    addBox(p.x, p.y, p.z, 0.72, 1.85, 4.4, 0x1b2538, 0, 0, ry)
    addBox(p.x, p.y - 0.96, p.z, 0.84, 0.14, 4.65, 0x314362, 0, 0, ry)
  }

  // 6. Two giant corner Jumbotron steel frames + roof suspension struts (far-right & near-left corners).
  const screenMeta: { pos: T.Vector3; yaw: number }[] = []
  for (const i of [90, 210]) {
    const pos = rim(i, 10.6, 35.6)
    const yaw = Math.atan2(52.5 - pos.x, -pos.z)
    screenMeta.push({ pos, yaw })
    addBox(pos.x, pos.y, pos.z, 15.2, 5.8, 0.65, 0x121a2b, 0, 0, yaw)
    addBox(pos.x, pos.y + 2.98, pos.z, 15.5, 0.26, 0.85, 0x2c3c5a, 0, 0, yaw)
    addBox(pos.x, pos.y - 2.98, pos.z, 15.5, 0.26, 0.85, 0x2c3c5a, 0, 0, yaw)
    const right = new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))
    for (const s of [-5.2, 5.2]) {
      const topAnchor = pos.clone().addScaledVector(right, s)
      topAnchor.y = 40.2
      const botAnchor = pos.clone().addScaledVector(right, s)
      botAnchor.y = pos.y + 2.95
      addCable(botAnchor, topAnchor, 0.11, 0x2c3b54)
    }
  }

  const opaqueGeo = mergeGeometries(opaqueParts)
  for (const g of opaqueParts) g.dispose()

  const opaqueMat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.22,
  })
  opaqueMat.customProgramCacheKey = () => 'stadium-arch-props-v1'
  opaqueMat.onBeforeCompile = (shader) => {
    shader.uniforms.uHomePrimary = stadiumUniforms.homePrimary
    shader.uniforms.uAwayPrimary = stadiumUniforms.awayPrimary
    shader.vertexShader =
      'attribute vec2 aMeta; varying vec2 vMeta;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvMeta = aMeta;')
    shader.fragmentShader =
      'uniform vec3 uHomePrimary, uAwayPrimary; varying vec2 vMeta;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
          #include <color_fragment>
          if (vMeta.x > 0.5 && vMeta.x < 1.5) diffuseColor.rgb *= uHomePrimary;
          else if (vMeta.x > 1.5 && vMeta.x < 2.5) diffuseColor.rgb *= uAwayPrimary;
          `,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `
          #include <emissivemap_fragment>
          if (vMeta.y > 0.01) totalEmissiveRadiance += diffuseColor.rgb * vMeta.y;
          `,
        )
  }
  const archMesh = new T.Mesh(opaqueGeo, opaqueMat)

  const glassGeo = mergeGeometries(glassParts)
  for (const g of glassParts) g.dispose()
  const glassMesh = new T.Mesh(
    glassGeo,
    new T.MeshStandardMaterial({
      color: 0x7cb4e8,
      roughness: 0.14,
      metalness: 0.35,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  )

  return { archMesh, glassMesh, screenMeta }
}

function createScreensAndBanners(
  rim: RimFn,
  N: number,
  screenMeta: { pos: T.Vector3; yaw: number }[],
) {
  // Single 1024x256 canvas atlas: top half = Jumbotron display, bottom half = club parapet banners.
  const { ctx, tex } = canvas(1024, 256)
  // Top half (y: 0..128 -> UV v: 0.5..1.0): Jumbotron screen
  const bg = ctx.createLinearGradient(0, 0, 1024, 128)
  bg.addColorStop(0, '#091533')
  bg.addColorStop(0.5, '#132756')
  bg.addColorStop(1, '#091533')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, 1024, 128)
  ctx.fillStyle = '#2558c4'
  ctx.fillRect(0, 0, 1024, 8)
  ctx.fillRect(0, 120, 1024, 8)
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 ? '#e8295b' : '#327aff'
    ctx.beginPath()
    ctx.moveTo(42 + i * 24, 14)
    ctx.lineTo(56 + i * 24, 14)
    ctx.lineTo(36 + i * 24, 114)
    ctx.lineTo(22 + i * 24, 114)
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(980 - i * 24, 14)
    ctx.lineTo(966 - i * 24, 14)
    ctx.lineTo(946 - i * 24, 114)
    ctx.lineTo(960 - i * 24, 114)
    ctx.fill()
  }
  ctx.fillStyle = '#f2f7ff'
  ctx.font = 'italic 900 54px Arial'
  ctx.textAlign = 'center'
  ctx.fillText('92ND MINUTE', 512, 66)
  ctx.fillStyle = '#ffd159'
  ctx.font = '700 22px Arial'
  ctx.fillText('MATCH NIGHT  ·  LIVE', 512, 102)

  // Bottom half (y: 128..256 -> UV v: 0.0..0.5): Supporter parapet banners (monochrome luminance for club tinting)
  ctx.fillStyle = '#1b202d'
  ctx.fillRect(0, 128, 1024, 128)
  for (let b = 0; b < 4; b++) {
    const x0 = b * 256
    ctx.fillStyle = b % 2 ? '#d8dde8' : '#8592ad'
    ctx.fillRect(x0 + 8, 138, 240, 108)
    ctx.fillStyle = '#1f293d'
    ctx.fillRect(x0 + 8, 178, 240, 28)
    ctx.fillStyle = '#f4f7ff'
    ctx.font = 'italic 900 24px Arial'
    ctx.fillText(b % 2 ? '92ND MINUTE' : 'MATCH NIGHT', x0 + 128, 200)
    // Diagonal trim accents
    ctx.fillStyle = '#ffffff'
    for (let s = 0; s < 3; s++) {
      ctx.fillRect(x0 + 16 + s * 10, 144, 5, 28)
      ctx.fillRect(x0 + 214 + s * 10, 212, 5, 28)
    }
  }
  tex.wrapS = T.RepeatWrapping
  tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())

  const pts: number[] = []
  const uvs: number[] = []
  const kinds: number[] = [] // x: 0=jumbotron, 1=home banner, 2=away banner; y: phase/angle
  const ids: number[] = []

  const addQuad = (
    bl: T.Vector3,
    br: T.Vector3,
    tr: T.Vector3,
    tl: T.Vector3,
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    kind: number,
    ang: number,
  ) => {
    const base = pts.length / 3
    pts.push(bl.x, bl.y, bl.z, br.x, br.y, br.z, tr.x, tr.y, tr.z, tl.x, tl.y, tl.z)
    uvs.push(u0, v0, u1, v0, u1, v1, u0, v1)
    kinds.push(kind, ang, kind, ang, kind, ang, kind, ang)
    ids.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  // Two Jumbotron screen quads offset slightly inward from their frames (viewer-aligned left-to-right).
  for (const { pos, yaw } of screenMeta) {
    const fwd = new T.Vector3(Math.sin(yaw), 0, Math.cos(yaw))
    const viewerRight = new T.Vector3(-Math.cos(yaw), 0, Math.sin(yaw))
    const c = pos.clone().addScaledVector(fwd, 0.38)
    const hw = 7.2
    const hh = 2.6
    const bl = c.clone().addScaledVector(viewerRight, -hw).add(new T.Vector3(0, -hh, 0))
    const br = c.clone().addScaledVector(viewerRight, hw).add(new T.Vector3(0, -hh, 0))
    const tr = c.clone().addScaledVector(viewerRight, hw).add(new T.Vector3(0, hh, 0))
    const tl = c.clone().addScaledVector(viewerRight, -hw).add(new T.Vector3(0, hh, 0))
    addQuad(bl, br, tr, tl, 0, 1, 0.51, 0.99, 0, Math.atan2(pos.z, pos.x - 52.5))
  }

  // Parapet supporter banners draped cleanly along the front wall behind both goals & Tier-2 front slope.
  const addBannerArc = (
    iStart: number,
    iEnd: number,
    d0: number,
    y0: number,
    d1: number,
    y1: number,
    teamKind: number,
  ) => {
    for (let i = iStart; i < iEnd; i += 2) {
      const i0 = ((i % N) + N) % N
      const i1 = ((i + 2) % N + N) % N
      const bl = rim(i0, d0, y0)
      const br = rim(i1, d0, y0)
      const tr = rim(i1, d1, y1)
      const tl = rim(i0, d1, y1)
      const u0 = (iEnd - i) * 0.25
      const u1 = u0 - 0.5
      const ang = Math.atan2(bl.z, bl.x - 52.5)
      addQuad(bl, br, tr, tl, u0, u1, 0.02, 0.48, teamKind, ang)
    }
  }
  // Right goal Home Ultras lower parapet + Tier-2 front balcony slope (around i=60 where dx=+1, dz=0).
  addBannerArc(36, 84, -0.07, 1.08, -0.07, 2.02, 1)
  addBannerArc(42, 78, 8.2, 13.18, 10.2, 14.22, 1)
  // Left goal Away section lower parapet + Tier-2 front balcony slope (around i=180 where dx=-1, dz=0).
  addBannerArc(156, 204, -0.07, 1.08, -0.07, 2.02, 2)
  addBannerArc(162, 198, 8.2, 13.18, 10.2, 14.22, 2)

  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geo.setAttribute('aKind', new T.Float32BufferAttribute(kinds, 2))
  geo.setIndex(ids)

  const mat = new T.MeshBasicMaterial({ map: tex, side: T.DoubleSide })
  mat.customProgramCacheKey = () => 'stadium-screens-banners-v1'
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = stadiumUniforms.time
    shader.uniforms.uLedGoal = stadiumUniforms.ledGoal
    shader.uniforms.uHomePrimary = stadiumUniforms.homePrimary
    shader.uniforms.uHomeSecondary = stadiumUniforms.homeSecondary
    shader.uniforms.uAwayPrimary = stadiumUniforms.awayPrimary
    shader.uniforms.uAwaySecondary = stadiumUniforms.awaySecondary
    shader.uniforms.uCelebrationEnd = stadiumUniforms.celebrationEnd
    shader.vertexShader =
      'attribute vec2 aKind; varying vec2 vKind;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind = aKind;')
    shader.fragmentShader =
      `uniform float uTime, uLedGoal, uCelebrationEnd;
       uniform vec3 uHomePrimary, uHomeSecondary, uAwayPrimary, uAwaySecondary;
       varying vec2 vKind;\n` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        #include <map_fragment>
        if (vKind.x < 0.5) {
          // Jumbotron screen: subtle scanlines + synchronized goal celebration glow.
          float scan = 0.92 + 0.08 * sin(vMapUv.y * 180.0);
          vec3 scoringCol = uCelebrationEnd > 0.0 ? uHomePrimary : uAwayPrimary;
          float pulse = 0.5 + 0.5 * sin(uTime * 11.0 + vMapUv.x * 8.0);
          vec3 goalGlow = mix(scoringCol, vec3(1.0, 0.85, 0.36), 0.55 * pulse);
          diffuseColor.rgb = mix(diffuseColor.rgb * scan, goalGlow * (1.15 + 0.45 * pulse), uLedGoal * 0.68);
        } else {
          // Supporter parapet banners tinted by Home or Away club palette, seated naturally in night floodlights.
          vec3 pCol = vKind.x < 1.5 ? uHomePrimary : uAwayPrimary;
          vec3 sCol = vKind.x < 1.5 ? uHomeSecondary : uAwaySecondary;
          float band = smoothstep(0.18, 0.82, diffuseColor.r);
          vec3 fabric = mix(pCol * 0.65, mix(pCol, sCol, 0.55) * 1.05, band);
          float fold = 0.88 + 0.12 * sin(vMapUv.x * 18.0 + vKind.y * 5.0);
          diffuseColor.rgb = fabric * fold * 0.58;
        }
        `,
      )
  }

  return new T.Mesh(geo, mat)
}

function createCornerFlags() {
  // 1 merged pole mesh + 1 merged animated subdivided cloth flag mesh (replaces 8 separate Box meshes).
  const poleParts: T.BufferGeometry[] = []
  const clothPts: number[] = []
  const clothUvs: number[] = []
  const clothMeta: number[] = [] // x: poleX, y: poleZ, z: cornerIndex
  const clothIds: number[] = []

  const segX = 7
  const segY = 2
  const flagW = 0.36
  const flagH = 0.24
  let cornerIdx = 0

  for (const x of [0, 105]) {
    for (const z of [-34, 34]) {
      // Ground rubber socket + flexible white cylindrical pole + gold finial cap.
      poleParts.push(tagGeometry(new T.CylinderGeometry(0.026, 0.03, 0.08, 6).translate(x, 0.04, z), 0x161b24))
      poleParts.push(tagGeometry(new T.CylinderGeometry(0.015, 0.017, 1.54, 8).translate(x, 0.77, z), 0xf4f7fc))
      poleParts.push(tagGeometry(new T.SphereGeometry(0.023, 6, 5).translate(x, 1.55, z), 0xffcb4c))

      const base = clothPts.length / 3
      for (let iy = 0; iy <= segY; iy++) {
        const v = iy / segY
        for (let ix = 0; ix <= segX; ix++) {
          const u = ix / segX
          // Store local flag coordinates (u*flagW along +X, v*flagH along Y from 1.29m) plus corner pole origin in aCorner.
          clothPts.push(u * flagW, 1.29 + v * flagH, 0)
          clothUvs.push(u, v)
          clothMeta.push(x, z, cornerIdx)
        }
      }
      const stride = segX + 1
      for (let iy = 0; iy < segY; iy++) {
        for (let ix = 0; ix < segX; ix++) {
          const a = base + iy * stride + ix
          const b = a + 1
          const c = a + stride
          const d = c + 1
          clothIds.push(a, b, c, b, d, c)
        }
      }
      cornerIdx++
    }
  }

  const poleGeo = mergeGeometries(poleParts)
  for (const g of poleParts) g.dispose()
  const poleMesh = new T.Mesh(
    poleGeo,
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 }),
  )

  const clothGeo = new T.BufferGeometry()
  clothGeo.setAttribute('position', new T.Float32BufferAttribute(clothPts, 3))
  clothGeo.setAttribute('uv', new T.Float32BufferAttribute(clothUvs, 2))
  clothGeo.setAttribute('aCorner', new T.Float32BufferAttribute(clothMeta, 3))
  clothGeo.setIndex(clothIds)

  const clothMat = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      uTime: stadiumUniforms.time,
      uMotion: stadiumUniforms.motion,
      uWindDir: stadiumUniforms.windDir,
      uWindStrength: stadiumUniforms.windStrength,
      uRoar: stadiumUniforms.roar,
      uMatchNight: matchNight,
    },
    vertexShader: `
      uniform float uTime, uMotion, uWindStrength, uRoar;
      uniform vec2 uWindDir;
      uniform bool uMatchNight;
      attribute vec3 aCorner;
      varying vec2 vUv;
      varying float vFold, vDist;
      void main() {
        vUv = uv;
        float u = uv.x;
        vec2 dir = uMatchNight ? normalize(uWindDir) : vec2(1.0, 0.0);
        vec2 perp = vec2(-dir.y, dir.x);
        float phase = aCorner.z * 1.73;
        float speed = 7.4 + 3.4 * uWindStrength + 4.2 * uRoar;
        float wave = uMatchNight
          ? (sin(u * 7.2 - uTime * speed + phase) * 0.042 + sin(u * 13.5 - uTime * (speed * 1.45) + phase) * 0.014) * u * (0.45 + 0.55 * uWindStrength) * uMotion
          : 0.0;
        float droop = uMatchNight ? -0.022 * u * u * (1.0 - 0.55 * uWindStrength) : 0.0;
        float sway = uMatchNight ? sin(uTime * 2.1 + phase) * 0.012 * u * uMotion : 0.0;
        vec2 xz = aCorner.xy + dir * position.x + perp * (wave + sway);
        vec3 world = vec3(xz.x, position.y + droop, xz.y);
        vFold = uMatchNight ? cos(u * 7.2 - uTime * speed + phase) * u : 0.0;
        vec4 mv = viewMatrix * vec4(world, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform bool uMatchNight;
      varying vec2 vUv;
      varying float vFold, vDist;
      void main() {
        vec3 base = vec3(0.984, 0.776, 0.271);
        if (uMatchNight) {
          // Classic UEFA diagonal match-night pennant pattern (golden amber + crisp orange-gold).
          float checker = step(0.5, fract(vUv.x * 2.0)) * (1.0 - step(0.5, vUv.y)) + (1.0 - step(0.5, fract(vUv.x * 2.0))) * step(0.5, vUv.y);
          base = mix(vec3(0.96, 0.64, 0.14), vec3(1.0, 0.84, 0.34), checker);
          base *= 0.88 + 0.22 * vFold;
          float fogFactor = 1.0 - exp(-0.00003025 * vDist * vDist);
          base = mix(base, vec3(0.016, 0.035, 0.099), clamp(fogFactor, 0.0, 0.72));
        }
        gl_FragColor = vec4(base, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const clothMesh = new T.Mesh(clothGeo, clothMat)
  clothMesh.frustumCulled = false

  return { poleMesh, clothMesh }
}

function createSkyDomeAndMistBeams(rim: RimFn, N: number) {
  // 1. Subtle night-sky glow dome sitting above the open stadium oculus.
  const skyGeo = new T.SphereGeometry(158, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.52)
  skyGeo.translate(52.5, 22, 0)
  const skyMat = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: stadiumUniforms.time,
      uRoar: stadiumUniforms.roar,
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position - vec3(52.5, 22.0, 0.0));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime, uRoar;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        // Deep stadium floodlight horizon glow rising into velvet midnight sky.
        vec3 horizon = vec3(0.048, 0.088, 0.175) * (1.0 + 0.16 * uRoar);
        vec3 mid = vec3(0.015, 0.028, 0.068);
        vec3 zenith = vec3(0.004, 0.007, 0.018);
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.38, h));
        col = mix(col, zenith, smoothstep(0.28, 0.88, h));
        // Soft radial floodlight scatter near the roof rim.
        float rimGlow = exp(-h * 6.5) * (0.85 + 0.15 * cos(atan(vDir.z, vDir.x) * 4.0 + 0.5));
        col += vec3(0.032, 0.055, 0.105) * rimGlow;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const skyMesh = new T.Mesh(skyGeo, skyMat)

  // 2. Soft volumetric night-mist floodlight shafts descending gently into the upper bowl.
  const beamPts: number[] = []
  const beamUvs: number[] = []
  const beamIds: number[] = []
  const center = new T.Vector3(52.5, 13.5, 0)
  const beamStep = Math.floor(N / 16)
  for (let b = 0; b < 16; b++) {
    const i = b * beamStep
    const top = rim(i, 6.2, 39.2)
    const inward = center.clone().sub(top).normalize()
    const bot = top.clone().addScaledVector(inward, 34)
    const side = new T.Vector3(-inward.z, 0, inward.x).normalize()
    const wTop = 3.2
    const wBot = 12.5
    const base = beamPts.length / 3
    const p0 = top.clone().addScaledVector(side, -wTop)
    const p1 = top.clone().addScaledVector(side, wTop)
    const p2 = bot.clone().addScaledVector(side, wBot)
    const p3 = bot.clone().addScaledVector(side, -wBot)
    beamPts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, p3.x, p3.y, p3.z)
    beamUvs.push(0, 0, 1, 0, 1, 1, 0, 1)
    beamIds.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  const beamGeo = new T.BufferGeometry()
  beamGeo.setAttribute('position', new T.Float32BufferAttribute(beamPts, 3))
  beamGeo.setAttribute('uv', new T.Float32BufferAttribute(beamUvs, 2))
  beamGeo.setIndex(beamIds)

  const beamMat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    fog: false,
    uniforms: {
      uTime: stadiumUniforms.time,
      uMotion: stadiumUniforms.motion,
      uRoar: stadiumUniforms.roar,
      uTension: stadiumUniforms.tension,
    },
    vertexShader: `
      varying vec2 vUv;
      varying float vViewFade;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewFade = smoothstep(14.0, 42.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime, uMotion, uRoar, uTension;
      varying vec2 vUv;
      varying float vViewFade;
      void main() {
        float across = sin(vUv.x * 3.14159265);
        across = pow(max(0.0, across), 2.3);
        float along = smoothstep(0.0, 0.14, vUv.y) * pow(1.0 - vUv.y, 1.85);
        float mist = 0.86 + 0.14 * sin(vUv.y * 7.0 - uTime * 0.45 * uMotion + vUv.x * 4.0);
        float intensity = across * along * mist * vViewFade * (0.048 + 0.018 * uTension + 0.028 * uRoar);
        vec3 col = mix(vec3(0.46, 0.69, 1.0), vec3(0.75, 0.88, 1.0), 1.0 - vUv.y);
        gl_FragColor = vec4(col * intensity, intensity);
      }
    `,
  })
  const mistMesh = new T.Mesh(beamGeo, beamMat)
  return { skyMesh, mistMesh }
}

function createInstancedSupporterFlags(rim: RimFn, N: number) {
  const maxFlags = 48
  const rng = makeRng(92017)

  // Build one small flag-on-pole geometry (pole + 5x2 subdivided cloth quad).
  const pts: number[] = []
  const uvs: number[] = []
  const isCloth: number[] = []
  const ids: number[] = []

  // Pole: slender 2-quad crossed strip (4 tris) from y=0..2.15m
  const pw = 0.022
  const addRect = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    cloth: number,
  ) => {
    const b = pts.length / 3
    pts.push(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0)
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1)
    isCloth.push(cloth, cloth, cloth, cloth)
    ids.push(b, b + 1, b + 2, b, b + 2, b + 3)
  }
  addRect(-pw, 0, 0, pw, 2.15, 0, 0)
  addRect(0, 0, -pw, 0, 2.15, pw, 0)

  // Cloth: 5x2 subdivided rectangle attached at top of pole (y=1.18..2.08, x=0..1.35)
  const sx = 5
  const sy = 2
  const base = pts.length / 3
  for (let iy = 0; iy <= sy; iy++) {
    const v = iy / sy
    for (let ix = 0; ix <= sx; ix++) {
      const u = ix / sx
      pts.push(u * 1.35, 1.18 + v * 0.9, 0)
      uvs.push(u, v)
      isCloth.push(1)
    }
  }
  const stride = sx + 1
  for (let iy = 0; iy < sy; iy++) {
    for (let ix = 0; ix < sx; ix++) {
      const a = base + iy * stride + ix
      ids.push(a, a + 1, a + stride, a + 1, a + stride + 1, a + stride)
    }
  }

  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geo.setAttribute('aCloth', new T.Float32BufferAttribute(isCloth, 1))
  geo.setIndex(ids)

  const flagMeta = new Float32Array(maxFlags * 4) // phase, teamSide(0=home,1=away), pattern(0..3), ang
  const flagMat = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      uTime: stadiumUniforms.time,
      uMotion: stadiumUniforms.motion,
      uRoar: stadiumUniforms.roar,
      uTension: stadiumUniforms.tension,
      uSurge: stadiumUniforms.surge,
      uFocusAngle: stadiumUniforms.focusAngle,
      uGoalWave: stadiumUniforms.goalWave,
      uCelebrationEnd: stadiumUniforms.celebrationEnd,
      uWindStrength: stadiumUniforms.windStrength,
      uHomePrimary: stadiumUniforms.homePrimary,
      uHomeSecondary: stadiumUniforms.homeSecondary,
      uAwayPrimary: stadiumUniforms.awayPrimary,
      uAwaySecondary: stadiumUniforms.awaySecondary,
    },
    vertexShader: `
      uniform float uTime, uMotion, uRoar, uTension, uSurge, uFocusAngle, uGoalWave, uCelebrationEnd, uWindStrength;
      attribute float aCloth;
      attribute vec4 aFlagMeta;
      varying vec2 vUv;
      varying float vCloth, vTeam, vPattern, vFold, vDist;
      void main() {
        vUv = uv;
        vCloth = aCloth;
        vTeam = aFlagMeta.y;
        vPattern = aFlagMeta.z;
        float phase = aFlagMeta.x;
        float ang = aFlagMeta.w;

        float angDiff = abs(atan(sin(ang - uFocusAngle), cos(ang - uFocusAngle)));
        float localFocus = smoothstep(1.9, 0.1, angDiff);
        float goalWave = smoothstep(0.0, 0.45, uGoalWave - angDiff * 0.42);
        float teamMatch = (uCelebrationEnd > 0.0) ? (1.0 - vTeam) : vTeam;
        float celebrate = uRoar * goalWave * mix(0.22, 1.0, teamMatch);
        float excitement = clamp(0.28 + 0.42 * uTension * localFocus + 0.45 * uSurge * localFocus + 0.95 * celebrate, 0.18, 1.6);

        vec3 p = position;
        float waveRate = 2.6 + 2.4 * excitement;
        // Figure-8 supporter pole waving
        float pivot = p.y * 0.46;
        float swayX = sin(uTime * waveRate + phase) * 0.34 * excitement * pivot * uMotion;
        float swayZ = cos(uTime * waveRate * 0.5 + phase) * 0.18 * excitement * pivot * uMotion;
        p.x += swayX;
        p.z += swayZ;

        // Cloth wave propagation along flag length
        float fold = 0.0;
        if (aCloth > 0.5) {
          float rippleSpeed = 6.2 + 4.8 * excitement;
          float ripple = sin(uv.x * 5.8 - uTime * rippleSpeed + phase) * (0.09 + 0.11 * uWindStrength + 0.08 * excitement) * uv.x * uMotion;
          p.z += ripple;
          p.y += sin(uv.x * 3.5 - uTime * (rippleSpeed * 0.7) + phase) * 0.06 * uv.x * uMotion;
          fold = cos(uv.x * 5.8 - uTime * rippleSpeed + phase) * uv.x;
        }
        vFold = fold;

        vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uHomePrimary, uHomeSecondary, uAwayPrimary, uAwaySecondary;
      varying vec2 vUv;
      varying float vCloth, vTeam, vPattern, vFold, vDist;
      void main() {
        float fogFactor = clamp(1.0 - exp(-0.00003025 * vDist * vDist), 0.0, 0.78);
        vec3 fogCol = vec3(0.016, 0.035, 0.099);
        if (vCloth < 0.5) {
          gl_FragColor = vec4(mix(vec3(0.18, 0.22, 0.28), fogCol, fogFactor), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return;
        }
        vec3 pCol = vTeam < 0.5 ? uHomePrimary : uAwayPrimary;
        vec3 sCol = vTeam < 0.5 ? uHomeSecondary : uAwaySecondary;
        float mixMask = 0.0;
        if (vPattern < 0.5) {
          // Horizontal hoops
          mixMask = step(0.5, fract(vUv.y * 2.5));
        } else if (vPattern < 1.5) {
          // Vertical stripes
          mixMask = step(0.5, fract(vUv.x * 2.5));
        } else if (vPattern < 2.5) {
          // Diagonal sash
          mixMask = smoothstep(0.16, 0.24, abs(vUv.x - vUv.y));
        } else {
          // Quartered pennant
          float qx = step(0.5, vUv.x);
          float qy = step(0.5, vUv.y);
          mixMask = abs(qx - qy);
        }
        vec3 col = mix(pCol, sCol, mixMask);
        // Seat in night stadium floodlights with crisp cloth fold contrast.
        col *= (0.58 + 0.24 * vUv.y + 0.18 * vFold);
        col = mix(col, fogCol, fogFactor);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })

  const flags = new T.InstancedMesh(geo, flagMat, maxFlags)
  flags.frustumCulled = false
  const dummy = new T.Object3D()
  const tierHeights = [2, 12.8]
  for (let idx = 0; idx < maxFlags; idx++) {
    // Concentrate flags in Home Ultras end (i ~ 32..88), Away allocation (i ~ 156..204), and outer wings.
    const isAway = idx >= 34
    let iPos: number
    let tier: number
    if (isAway) {
      iPos = 158 + rng() * 44
      tier = rng() < 0.75 ? 0 : 1
    } else if (idx < 24) {
      iPos = 34 + rng() * 52
      tier = rng() < 0.68 ? 0 : 1
    } else {
      // Side stands away from central walkout tunnel (-Z around i=120)
      iPos = rng() < 0.5 ? 215 + rng() * 45 : 92 + rng() * 20
      tier = rng() < 0.6 ? 0 : 1
    }
    iPos = ((iPos % N) + N) % N
    const row = 4 + Math.floor(rng() * 7)
    const d = tier * 10 + row * 1.08 + 0.15
    const y = tierHeights[tier] + row * 0.725 + 0.2
    const p = rim(iPos, d, y)
    const ang = Math.atan2(p.z, p.x - 52.5)
    dummy.position.copy(p)
    dummy.rotation.set(0, Math.atan2(52.5 - p.x, -p.z) + (rng() - 0.5) * 0.5, 0)
    const sc = 0.86 + rng() * 0.42
    dummy.scale.setScalar(sc)
    dummy.updateMatrix()
    flags.setMatrixAt(idx, dummy.matrix)
    flagMeta[idx * 4] = rng() * Math.PI * 2
    flagMeta[idx * 4 + 1] = isAway ? 1 : 0
    flagMeta[idx * 4 + 2] = Math.floor(rng() * 4)
    flagMeta[idx * 4 + 3] = ang
  }
  geo.setAttribute('aFlagMeta', new T.InstancedBufferAttribute(flagMeta, 4))
  flags.instanceMatrix.needsUpdate = true

  return { flags, maxFlags }
}

function createInstancedRaisedScarves(rim: RimFn, N: number) {
  const maxScarves = 240
  const rng = makeRng(92409)

  // Gently arched 4-segment horizontal scarf ribbon held overhead.
  const segs = 4
  const pts: number[] = []
  const uvs: number[] = []
  const ids: number[] = []
  for (let iy = 0; iy <= 1; iy++) {
    const v = iy
    for (let ix = 0; ix <= segs; ix++) {
      const u = ix / segs
      const lx = (u - 0.5) * 1.02
      const arch = Math.sin(u * Math.PI) * 0.08
      pts.push(lx, arch + (v - 0.5) * 0.145, 0)
      uvs.push(u, v)
    }
  }
  const stride = segs + 1
  for (let ix = 0; ix < segs; ix++) {
    ids.push(ix, ix + 1, ix + stride, ix + 1, ix + stride + 1, ix + stride)
  }

  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geo.setIndex(ids)

  const scarfMeta = new Float32Array(maxScarves * 4) // phase, teamSide(0/1), threshold(0..1), ang
  const scarfMat = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      uTime: stadiumUniforms.time,
      uMotion: stadiumUniforms.motion,
      uRoar: stadiumUniforms.roar,
      uTension: stadiumUniforms.tension,
      uSurge: stadiumUniforms.surge,
      uFocusAngle: stadiumUniforms.focusAngle,
      uGoalWave: stadiumUniforms.goalWave,
      uCelebrationEnd: stadiumUniforms.celebrationEnd,
      uHomePrimary: stadiumUniforms.homePrimary,
      uHomeSecondary: stadiumUniforms.homeSecondary,
      uAwayPrimary: stadiumUniforms.awayPrimary,
      uAwaySecondary: stadiumUniforms.awaySecondary,
    },
    vertexShader: `
      uniform float uTime, uMotion, uRoar, uTension, uSurge, uFocusAngle, uGoalWave, uCelebrationEnd;
      attribute vec4 aScarfMeta;
      varying vec2 vUv;
      varying float vTeam, vLift, vDist;
      void main() {
        vUv = uv;
        float phase = aScarfMeta.x;
        vTeam = aScarfMeta.y;
        float threshold = aScarfMeta.z;
        float ang = aScarfMeta.w;

        float angDiff = abs(atan(sin(ang - uFocusAngle), cos(ang - uFocusAngle)));
        float localFocus = smoothstep(2.1, 0.15, angDiff);
        float goalWave = smoothstep(0.0, 0.4, uGoalWave - angDiff * 0.42);
        float teamMatch = (uCelebrationEnd > 0.0) ? (1.0 - vTeam) : vTeam;
        float celebrate = uRoar * goalWave * mix(0.16, 1.0, teamMatch);

        // Fans lift scarves progressively as tension/surge rises and erupt together on goals.
        float energy = 0.18 + 0.48 * uTension * localFocus + 0.36 * uSurge * localFocus + 1.05 * celebrate;
        float lift = smoothstep(threshold - 0.14, threshold + 0.18, energy);
        vLift = lift;

        vec3 p = position * lift;
        float bounceFreq = 3.2 + 5.8 * celebrate + 1.8 * uTension;
        float bounce = (0.065 + 0.16 * celebrate) * sin(uTime * bounceFreq + phase) * uMotion;
        float flutter = 0.045 * sin(uv.x * 6.28 - uTime * 7.5 + phase) * uMotion;
        p.y += bounce * lift + (lift - 1.0) * 0.35;
        p.z += flutter * lift;

        vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uHomePrimary, uHomeSecondary, uAwayPrimary, uAwaySecondary;
      varying vec2 vUv;
      varying float vTeam, vLift, vDist;
      void main() {
        if (vLift < 0.04) discard;
        vec3 pCol = vTeam < 0.5 ? uHomePrimary : uAwayPrimary;
        vec3 sCol = vTeam < 0.5 ? uHomeSecondary : uAwaySecondary;
        float stripe = step(0.5, fract(vUv.x * 5.0));
        float trim = smoothstep(0.38, 0.45, abs(vUv.y - 0.5));
        vec3 col = mix(pCol, sCol, stripe);
        col = mix(col, vec3(0.95, 0.84, 0.46), trim * 0.55);
        col *= 0.62 + 0.24 * vUv.y;
        float fogFactor = clamp(1.0 - exp(-0.00003025 * vDist * vDist), 0.0, 0.78);
        col = mix(col, vec3(0.016, 0.035, 0.099), fogFactor);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })

  const scarves = new T.InstancedMesh(geo, scarfMat, maxScarves)
  scarves.frustumCulled = false
  const dummy = new T.Object3D()
  let count = 0
  let guard = 0
  while (count < maxScarves && guard < 2000) {
    guard++
    // Place densely behind both goals and along +Z / outer -Z wings, keeping central -Z tunnel walkout zone clear.
    const slot = rng()
    let iPos: number
    if (slot < 0.44) iPos = 26 + rng() * 68 // Home end (+X)
    else if (slot < 0.72) iPos = 148 + rng() * 64 // Away end (-X)
    else iPos = rng() * N
    iPos = ((iPos % N) + N) % N
    const row = Math.floor(rng() * 7)
    const d = row * 1.08 + 0.08
    const y = 2.0 + row * 0.725 + 0.92
    const p = rim(iPos, d, y)
    // Keep central -Z walkout procession rows (x in 30..75, z < -38) completely clear of processional.ts!
    if (p.z < -38 && p.x > 28 && p.x < 77) continue

    const ang = Math.atan2(p.z, p.x - 52.5)
    const isAway = Math.cos(ang) < -0.52 && Math.sin(ang) < 0.45
    dummy.position.copy(p)
    dummy.rotation.set(0, Math.atan2(52.5 - p.x, -p.z), (rng() - 0.5) * 0.22)
    dummy.scale.setScalar(0.88 + rng() * 0.28)
    dummy.updateMatrix()
    scarves.setMatrixAt(count, dummy.matrix)
    scarfMeta[count * 4] = rng() * Math.PI * 2
    scarfMeta[count * 4 + 1] = isAway ? 1 : 0
    // Spread thresholds so ~20% hold scarves during calm play, ~55% during box attacks, ~95% on goals.
    scarfMeta[count * 4 + 2] = 0.08 + rng() * 0.88
    scarfMeta[count * 4 + 3] = ang
    count++
  }
  geo.setAttribute('aScarfMeta', new T.InstancedBufferAttribute(scarfMeta, 4))
  scarves.instanceMatrix.needsUpdate = true

  return { scarves, maxScarves: count }
}

export function buildStadiumDetails(rim: RimFn, N: number): StadiumDetailLayer {
  const matchNightGroup = new T.Group()
  matchNightGroup.name = 'stadium-night-details'
  scene.add(matchNightGroup)

  const { apronMesh, techMesh } = createApronAndTechAreas(rim, N)
  const { archMesh, glassMesh, screenMeta } = createBatchedArchitecture(rim, N)
  const screensMesh = createScreensAndBanners(rim, N, screenMeta)
  const { poleMesh, clothMesh } = createCornerFlags()
  const { skyMesh, mistMesh } = createSkyDomeAndMistBeams(rim, N)
  const { flags, maxFlags } = createInstancedSupporterFlags(rim, N)
  const { scarves, maxScarves } = createInstancedRaisedScarves(rim, N)

  // Corner flags appear in both film mode and Match Night (with classic static gold look in film mode).
  scene.add(poleMesh, clothMesh)

  // All Match Night architectural, atmosphere & living crowd layers live under matchNightGroup.
  matchNightGroup.add(apronMesh, techMesh, archMesh, glassMesh, screensMesh, skyMesh, mistMesh, flags, scarves)

  return {
    update() {
      const night = matchNight.value
      matchNightGroup.visible = night
      if (!night) return
      const q = detail.value
      mistMesh.visible = q >= 1
      flags.count = q === 0 ? Math.min(14, maxFlags) : q === 1 ? Math.min(28, maxFlags) : maxFlags
      scarves.count =
        q === 0 ? Math.min(64, maxScarves) : q === 1 ? Math.min(140, maxScarves) : maxScarves
    },
  }
}
