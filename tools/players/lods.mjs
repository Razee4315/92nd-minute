// Builds public/players/lods.bin: two lighter index lists for the shared body and each head.
// They reuse the full vertex buffers, so skinning, UVs and the kit shader stay identical.
// Run: node tools/players/lods.mjs
import fs from 'node:fs'
import { MeshoptSimplifier as S } from 'three/addons/libs/meshopt_simplifier.module.js'

await S.ready
const dir = 'public/players/'
const targetDir = process.env.MODEL_OVERLAY ? process.env.MODEL_OVERLAY+'/' : dir
const meshes = JSON.parse(fs.readFileSync('src/playerMeshes.json','utf8'))
const targets = { body: [0.4, 0.15], head: [0.34, 0.1] }
const header = [], lists = []
// Keep every shared collar edge through simplification, including UV splits.
const seam = new Set()
const bodyPoints = new Set()
const point = (pos, i) => pos[i * 3] + ',' + pos[i * 3 + 1] + ',' + pos[i * 3 + 2]
for (const file of ['m301_body', 'm301_head']) {
  const raw = fs.readFileSync(dir + file + '.bin')
  const pos = new Float32Array(raw.buffer, raw.byteOffset + 8, raw.readUInt32LE(0) * 3)
  for (let i = 0; i < pos.length / 3; i++) {
    const key = point(pos, i)
    if (file.endsWith('body')) bodyPoints.add(key)
    else if (bodyPoints.has(key)) seam.add(key)
  }
}
if (seam.size !== 22) throw Error('Expected the 22-point shirt collar')
for (const name of meshes) {
  const raw = fs.readFileSync((name.startsWith('v') ? targetDir : dir) + name + '.bin')
  const data = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)
  const [n, m] = new Uint32Array(data, 0, 2)
  const pos = new Float32Array(data, 8, n * 3)
  const normal = new Float32Array(data, 8 + n * 12, n * 3)
  const uv = new Float32Array(data, 8 + n * 24, n * 2)
  const index = Uint32Array.from(new Uint16Array(data, 8 + n * (12 + 12 + 8 + 8 + 16), m))
  const attr = new Float32Array(n * 5)
  for (let i = 0; i < n; i++) {
    attr.set(normal.subarray(i * 3, i * 3 + 3), i * 5)
    attr.set(uv.subarray(i * 2, i * 2 + 2), i * 5 + 3)
  }
  const row = [name, m / 3]
  const lock = Uint8Array.from({length: n}, (_, i) => Number(seam.has(point(pos, i))))
  if (lock.reduce((sum, x) => sum+x, 0) < 22) throw Error('Run collars.py first for '+name)
  for (const ratio of targets[name.endsWith('body') ? 'body' : 'head']) {
    function simplify(part, triangles) {
      return S.simplifyWithAttributes(part, pos, 3, attr, 5, [0.35, 0.35, 0.35, 0.6, 0.6], lock, triangles*3, 0.09, [])
    }
    function featured() {
      // Small flying strands must not consume the entire distant face budget.
      // Independently protect face, hairline, and mask / glasses silhouette.
      const face=[], scalp=[], extra=[]
      const mid = ratio>.2
      for(let j=0;j<index.length;j+=3) {
        const id=index[j], u=uv[id*2], v=uv[id*2+1]
        const dest = u>.376 && v<.221 ? scalp : u>.765 && v<.362 ? extra : face
        dest.push(index[j],index[j+1],index[j+2])
        if (dest===scalp && v<.031 && id%4===0) lock[id]=1
      }
      const chunks = [[face, mid?1100:380],[scalp,mid?510:202],[extra,mid?432:170]]
      let worst=0
      const combined = []
      for (const [list,size] of chunks) {
        if(!list.length) continue
        const [sub,error] = simplify(Uint32Array.from(list),size)
        worst=Math.max(worst,error)
        combined.push(...sub)
      }
      return [combined,worst]
    }
    const [out,error] = name.startsWith('v') ? featured() : simplify(index,Math.floor(m * ratio / 3))
    header.push(out.length)
    lists.push(Uint16Array.from(out))
    row.push(out.length / 3, 'error ' + error.toFixed(4))
  }
  console.log(...row)
}
const file = Buffer.concat([Buffer.from(Uint32Array.from(header).buffer), ...lists.map((l) => Buffer.from(l.buffer))])
fs.writeFileSync(targetDir + 'lods.bin', file)
console.log('lods.bin', file.length, 'bytes')
