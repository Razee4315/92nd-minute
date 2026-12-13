import * as T from 'three'
import { canvas } from './stage'
import type { Player } from './play'
type Ring = [number, number, number, number?, number?]
const TAU = Math.PI * 2
function outfit(id: number) {
  const { ctx: c, tex } = canvas(768, 384)
  const home = id < 0,
    keeper = Math.abs(id) === 1
  const base = keeper ? (home ? '#ffab13' : '#20dbaf') : home ? '#fafaff' : '#12368c'
  const ink = keeper ? '#111521' : home ? '#352462' : '#ffde46'
  c.fillStyle = base
  c.fillRect(0, 0, 768, 384)
  if (!home && !keeper) {
    c.fillStyle = '#a10b35'
    for (let x = 0; x <= 768; x += 128) c.fillRect(x - 32, 0, 64, 384)
  }
  c.fillStyle = ink
  c.fillRect(0, 4, 768, 8)
  c.textAlign = 'center'
  c.font = 'bold 211px Arial'
  c.save()
  c.translate(384, 287)
  c.scale(0.74, 1.07)
  c.fillText(String(Math.abs(id)), 0, 0)
  c.restore()
  for (let i = 0; i < 36; i++) {
    c.strokeStyle = i % 2 ? '#00000012' : '#ffffff10'
    c.lineWidth = 1 + (i % 3)
    c.beginPath()
    c.moveTo(i * 23, 383)
    c.quadraticCurveTo(i * 23 - 22, 325, i * 23 + 3, 176 + ((i * 17) % 144))
    c.stroke()
  }
  c.fillStyle = 'white'
  c.fillRect(0, 0, 20, 20)
  tex.anisotropy = 4
  return { base, ink, tex }
}
// Parametric anatomical sections in the local rest space of each bone.
// All joints are solved in model space, with a shared identity bind pose.
export function model({ id, height }: Player) {
  const pos: number[] = [],
    col: number[] = [],
    uv: number[] = [],
    indices: number[] = [],
    skin: number[] = [],
    weight: number[] = []
  const bones = Array.from({ length: 14 }, () => new T.Bone())
  const { base, ink, tex } = outfit(id)
  const keeper = Math.abs(id) === 1,
    home = id < 0
  const skinTone = [-12, 23, -1].includes(id)
    ? '#935435'
    : [18, 9, -16, 21, 3].includes(id)
      ? '#d28e64'
      : '#e2a57d'
  const shorts = keeper ? '#262939' : home ? '#f6f6ff' : '#112968'
  const sock = keeper ? base : home ? '#f1f2ff' : '#103a9a'
  const hair = [-8, 4].includes(id) ? '#8a5836' : id === 10 ? '#462a1c' : '#201818'
  const boot = ['#f8fc71', '#ff591e', '#121525', '#fafafd', '#fb3253'][Math.abs(id) % 5]
  function rings(b: number, color: string, rows: Ring[], n = 12, shirt = false) {
    const rgb = new T.Color(color)
    for (let j = 0; j < rows.length; j++) {
      const [y, rx, rz, z = 0, x = 0] = rows[j]
      for (let i = 0; i <= n; i++) {
        const a = (TAU * i) / n,
          k = pos.length / 3
        pos.push(x + rx * Math.sin(a), y, z + rz * Math.cos(a))
        col.push(rgb.r, rgb.g, rgb.b)
        uv.push(...(shirt ? [i / n, (y + 0.07) / 0.67] : [0.009, 0.98]))
        skin.push(b, 0, 0, 0)
        weight.push(1, 0, 0, 0)
        if (j && i) indices.push(k - n - 2, k - n - 1, k, k - n - 2, k, k - 1)
      }
    }
  }
  function oval(
    b: number,
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    n = 10,
  ) {
    const rows: Ring[] = []
    for (let i = 0; i <= 6; i++) {
      const a = Math.PI * (i / 6 - 0.5)
      rows.push([y + Math.sin(a) * h, w * Math.cos(a), d * Math.cos(a), z, x])
    }
    rings(b, color, rows, n)
  }
  oval(0, shorts, 0, -0.034, -0.017, 0.176, 0.136, 0.126)
  rings(
    0,
    'white',
    [
      [-0.07, 0.167, 0.13],
      [-0.042, 0.187, 0.14],
      [0.023, 0.167, 0.131],
      [0.07, 0.18, 0.132],
      [0.16, 0.157, 0.119],
      [0.28, 0.172, 0.13],
      [0.4, 0.201, 0.139],
      [0.482, 0.222, 0.119],
      [0.52, 0.188, 0.101],
      [0.572, 0.079, 0.074],
      [0.575, 0, 0],
    ],
    24,
    true,
  )
  rings(0, skinTone, [
    [0.51, 0.08, 0.084],
    [0.66, 0.061, 0.067, 0.027],
  ])
  rings(0, ink, [
    [0.558, 0.105, 0.085],
    [0.574, 0.084, 0.081],
    [0.574, 0.065, 0.066],
  ])
  // Head, ears, brows, nose, mouth and layered hair silhouettes
  rings(
    1,
    skinTone,
    [
      [-0.121, 0.034, 0.039, 0.054],
      [-0.096, 0.063, 0.071, 0.028],
      [-0.044, 0.082, 0.09, 0.014],
      [0.021, 0.089, 0.104],
      [0.085, 0.081, 0.093, -0.004],
      [0.123, 0.052, 0.07, -0.01],
      [0.14, 0, 0],
    ],
    18,
  )
  for (const s of [-1, 1]) {
    oval(1, skinTone, s * 0.087, -0.011, -0.012, 0.016, 0.034, 0.019)
    oval(1, '#754832', s * 0.036, 0.002, 0.093, 0.022, 0.007, 0.006)
    oval(1, '#272029', s * 0.035, 0.002, 0.098, 0.009, 0.005, 0.004)
    oval(1, hair, s * 0.036, 0.021, 0.094, 0.026, 0.005, 0.005)
  }
  oval(1, skinTone, 0, -0.027, 0.102, 0.016, 0.032, 0.021)
  oval(1, '#844838', 0, -0.065, 0.095, 0.025, 0.004, 0.005)
  oval(1, hair, 0, 0.079, -0.018, 0.095, 0.078, 0.108)
  oval(1, hair, 0, 0.032, -0.065, 0.087, 0.094, 0.058)
  if (id === 10 || id === 21 || id === 3 || id === -2)
    rings(1, '#563024', [
      [-0.128, 0.027, 0.047, 0.048],
      [-0.108, 0.064, 0.075, 0.024],
      [-0.084, 0.07, 0.083, 0.018],
      [-0.063, 0.078, 0.076, 0.011],
    ])
  for (let i = 0; i < (id === -12 ? 42 : 12); i++) {
    const a = i * 2.4,
      r = id === -12 ? 0.095 : 0.06,
      k = id === -12 ? 0.049 : 0.031
    oval(1, hair, r * Math.sin(a), 0.113 + Math.sin(i * 8) * 0.014, r * Math.cos(a), k, k, k * 1.45, 7)
  }
  const remove = new Set<number>()
  for (const s of [0, 1]) {
    const leg = 2 + s * 6,
      arm = leg + 3
    rings(leg, skinTone, [
      [-0.47, 0.049, 0.048],
      [-0.427, 0.065, 0.073],
      [-0.35, 0.071, 0.08],
      [-0.22, 0.091, 0.096],
      [-0.08, 0.098, 0.104],
    ])
    rings(leg, shorts, [
      [-0.3, 0.09, 0.097],
      [-0.294, 0.105, 0.114],
      [-0.195, 0.103, 0.117],
      [-0.084, 0.108, 0.121],
      [0, 0.091, 0.106],
      [0.042, 0.05, 0.076],
    ])
    oval(leg, skinTone, 0, -0.417, 0.018, 0.064, 0.068, 0.067)
    rings(leg + 1, skinTone, [
      [-0.18, 0.063, 0.065],
      [-0.05, 0.062, 0.064],
      [0.012, 0.064, 0.062],
    ])
    const first = indices.length
    rings(leg + 1, sock, [
      [-0.45, 0.042, 0.046],
      [-0.37, 0.037, 0.04],
      [-0.27, 0.05, 0.061, -0.009],
      [-0.19, 0.061, 0.074, -0.015],
      [-0.119, 0.065, 0.07, -0.009],
      [-0.1, 0.069, 0.071, -0.009],
    ])
    rings(leg + 1, ink, [
      [-0.14, 0.066, 0.073, -0.009],
      [-0.126, 0.066, 0.073, -0.009],
    ])
    rings(leg + 2, boot, [
      [-0.072, 0.054, 0.134, 0.059],
      [-0.039, 0.058, 0.142, 0.067],
      [-0.004, 0.053, 0.111, 0.04],
      [0.025, 0.047, 0.064, 0.005],
      [0.04, 0.038, 0.044],
    ])
    oval(leg + 2, '#17171c', 0, -0.073, 0.063, 0.055, 0.138 * 0.087, 0.139)
    for (let j = 0; j < 4; j++)
      oval(leg + 2, '#dddddd', 0, 0.013 - j * 0.008, 0.056 + j * 0.018, 0.039, 0.003, 0.005, 6)
    if (id === 10) for (let i = first; i < indices.length; i++) remove.add(i)
    rings(arm, skinTone, [
      [-0.334, 0.038, 0.041],
      [-0.303, 0.044, 0.049],
      [-0.2, 0.054, 0.059],
      [-0.105, 0.058, 0.06],
    ])
    rings(arm, base, [
      [-0.208, 0.066, 0.068],
      [-0.19, 0.07, 0.07],
      [-0.071, 0.081, 0.083],
      [0.011, 0.076, 0.073],
      [0.052, 0.047, 0.043],
      [0.061, 0, 0],
    ])
    rings(arm, ink, [
      [-0.21, 0.067, 0.069],
      [-0.201, 0.068, 0.07],
    ])
    oval(arm + 1, skinTone, 0, 0, 0, 0.043, 0.05, 0.049)
    rings(arm + 1, skinTone, [
      [-0.278, 0.03, 0.031],
      [-0.223, 0.031, 0.034],
      [-0.1, 0.046, 0.049],
      [-0.05, 0.047, 0.05],
      [0, 0.04, 0.043],
    ])
    const glove = keeper ? '#e9ff70' : skinTone
    oval(arm + 2, glove, 0, -0.036, 0, keeper ? 0.05 : 0.028, 0.068, 0.045)
    for (let j = 0; j < 4; j++)
      oval(
        arm + 2,
        glove,
        0,
        -0.105,
        -0.031 + j * 0.02,
        keeper ? 0.026 : 0.012,
        0.039 - j * 0.002,
        keeper ? 0.018 : 0.011,
        6,
      )
    oval(arm + 2, glove, 0.014, -0.058, 0.044, 0.015, 0.036, 0.015)
  }
  const g = new T.BufferGeometry()
  for (const [key, arr, size] of [
    ['position', pos, 3],
    ['color', col, 3],
    ['uv', uv, 2],
    ['skinWeight', weight, 4],
  ] as const)
    g.setAttribute(key, new T.Float32BufferAttribute(arr, size))
  g.setAttribute('skinIndex', new T.Uint16BufferAttribute(skin, 4))
  g.setIndex(indices)
  g.computeVertexNormals()
  const root = new T.SkinnedMesh(
    g,
    new T.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.8 }),
  )
  root.add(...bones)
  root.bind(new T.Skeleton(bones)) // Include the keeper's full reach without recomputing skinned bounds every frame.
  root.boundingSphere = new T.Sphere(new T.Vector3(0, 0.78, 0), 1.72)
  root.scale.setScalar(height / 1.78)
  const regular = g.index!,
    detail =
      id === 10
        ? new T.Uint16BufferAttribute(
            indices.filter((_, i) => !remove.has(i)),
            1,
          )
        : regular
  const tick = { value: 0 }
  root.material.onBeforeCompile = (shader) => {
    shader.uniforms.tick = tick
    shader.vertexShader =
      'uniform float tick;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      float b=skinIndex.x;
      float wave=sin(tick*29.+position.x*27.+position.y*31.);
      if(b==0. && position.y<.48)transformed.z+=.006*wave;
      if((b==2.||b==8.)&&position.y>-.31)transformed.x+=.005*wave;
      if(b==1.&&position.y>.08)transformed.z+=.037*(position.y-.08)*wave;
      if((b==7.||b==13.)&&position.y<-.06)transformed.x+=.13*(position.y+.06)*sin(tick*17.+position.z*42.);
    `,
      )
  }
  const animate = (t: number, close: boolean) => {
    tick.value = t + id * 1.1
    if (id === 10) g.setIndex(close ? detail : regular)
  }
  return { root, bones, animate }
}
