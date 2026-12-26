import * as T from 'three'
import { air, airGlsl, still } from './skarduKit'
import { canvas, mobileGpu, modestGpu } from './stage'

export const storeName = 'Hussain General Store Nangsoq'

/** One design in a 2048 by 128 strip. Fit the lettering to the print area
 * after the bundled variable font has loaded, including on WebView. */
export function paintStore(c: CanvasRenderingContext2D, print = false) {
  const paper = print ? '#fff3d7' : '#fffbea'
  const ink = print ? '#063c3b' : '#003a39'
  const amber = print ? '#ffba43' : '#ffb733'
  c.save()
  c.fillStyle = ink
  c.fillRect(0, 0, 2048, 128)
  const shape = (color: string, points: number[]) => {
    c.fillStyle = color
    c.beginPath()
    c.moveTo(points[0], points[1])
    for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i+1])
    c.closePath()
    c.fill()
  }
  // A pair of ridgelines and the rising sun.
  c.fillStyle = amber
  c.beginPath()
  c.arc(132, 45, 24, 0, 2 * Math.PI)
  c.fill()
  shape(ink, [112,69, 143,40, 189,99, 98,99])
  shape('#56baa1', [77,104, 143,52, 186,104])
  shape(paper, [28,104, 91,24, 133,75, 117,86, 89,54, 66,90, 98,77, 83,104])
  shape(amber, [1464,0, 2034,0, 2034,128, 1403,128])
  shape('#55b9a2', [1417,0, 1438,0, 1377,128, 1356,128])
  c.textBaseline = 'alphabetic'
  c.textAlign = 'left'
  const line = (word: string, x: number, width: number, color: string, weight: number) => {
    c.save()
    c.font = weight + " 108px Archivo, 'Segoe UI', sans-serif"
    const size = c.measureText(word)
    const high = size.actualBoundingBoxAscent || 78
    c.translate(x, 65)
    c.scale(width / Math.max(1, size.width), 81 / high)
    c.fillStyle = color
    c.fillText(word, 0, high * 0.5)
    c.restore()
  }
  const [shop, general, store, place] = storeName.toUpperCase().split(' ')
  line(shop, 204, 399, paper, 900)
  line(general + ' ' + store, 636, 716, paper, 800)
  line(place, 1491, 501, ink, 900)
  if (print) {
    const shade = c.createLinearGradient(0, 0, 0, 128)
    shade.addColorStop(0, 'rgba(255,254,220,.15)')
    shade.addColorStop(.14, 'rgba(255,250,218,.025)')
    shade.addColorStop(.65, 'rgba(99,68,27,.02)')
    shade.addColorStop(1, 'rgba(75,45,19,.22)')
    c.fillStyle = shade
    c.fillRect(0, 0, 2048, 128)
    for (const x of [12, 410, 818, 1226, 1634, 2036]) for (const y of [9, 119]) {
      c.fillStyle = '#233333'
      c.fillRect(x-3, y-3, 6, 6)
      c.fillStyle = '#94a8a2'
      c.fillRect(x-2, y-2, 4, 3)
    }
  }
  c.restore()
}

/** Two printed panels on the existing limewashed wall between the
 * stewards, keeping the tunnel, the flags and the ground lettering clear. */
export function addStoreBoards(group: T.Group, wall: number) {
  const w = mobileGpu || modestGpu ? 1024 : 2048
  const { ctx, tex } = canvas(w, w / 16)
  tex.name = storeName
  tex.anisotropy = 4
  const draw = () => {
    ctx.setTransform(w / 2048, 0, 0, w / 2048, 0, 0)
    paintStore(ctx, true)
    tex.needsUpdate = true
  }
  draw()
  if (!document.fonts.check('900 108px Archivo')) void document.fonts.load('900 108px Archivo').then(draw, draw)
  const xyz: number[] = [], uv: number[] = [], indices: number[] = []
  for (const [l, r] of [[14.85,30.22], [76.84,91.18]]) {
    const z = wall + .061, i = xyz.length / 3
    xyz.push(l,.43,z, r,.43,z, r,1.64,z, l,1.64,z)
    uv.push(0,0, 1,0, 1,1, 0,1)
    indices.push(i,i+1,i+2, i,i+2,i+3)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  const art = new T.ShaderMaterial({
    uniforms: { ...air, art: { value: tex } },
    vertexShader: `
      varying vec2 vUv; varying float vAway;
      void main() {
        vUv = uv;
        vec4 view = viewMatrix * vec4(position, 1.);
        vAway = length(view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      varying vec2 vUv; varying float vAway;
      uniform sampler2D art;
      uniform vec3 sun, sky, bounce;
      ${airGlsl}
      void main() {
        vec3 ink = texture2D(art, vUv).rgb;
        vec3 light = clamp(.47 * sun + .61 * sky + .36 * bounce, vec3(.42), vec3(1.05));
        float edge = smoothstep(.0, .026, min(vUv.y, 1. - vUv.y));
        gl_FragColor = vec4(throughAir(ink * light * mix(.5, 1., edge), vAway), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  still(new T.Mesh(geometry, art), group).name = storeName
}
