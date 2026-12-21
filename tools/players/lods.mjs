// Builds public/players/lods.bin: two lighter index lists for the shared body and each head.
// They reuse the full vertex buffers, so skinning, UVs and the kit shader stay identical.
// Run: node tools/players/lods.mjs
import fs from 'node:fs'
import { MeshoptSimplifier as S } from 'three/addons/libs/meshopt_simplifier.module.js'

await S.ready
const dir = 'public/players/'
// The runtime reads the lists in this order (src/playerBatch.ts).
const meshes = ['m301_body', 'm001_head', 'm007_head', 'm010_head', 'm019_head', 'm021_head', 'm026_head', 'm300_head', 'm301_head']
const targets = { body: [0.4, 0.15], head: [0.34, 0.1] }
const header = [], lists = []
for (const name of meshes) {
  const raw = fs.readFileSync(dir + name + '.bin')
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
  for (const ratio of targets[name.endsWith('body') ? 'body' : 'head']) {
    const want = Math.floor((m * ratio) / 3) * 3
    const [out, error] = S.simplifyWithAttributes(index, pos, 3, attr, 5, [0.35, 0.35, 0.35, 0.6, 0.6], null, want, 0.09, [])
    header.push(out.length)
    lists.push(Uint16Array.from(out))
    row.push(out.length / 3, 'error ' + error.toFixed(4))
  }
  console.log(...row)
}
const file = Buffer.concat([Buffer.from(Uint32Array.from(header).buffer), ...lists.map((l) => Buffer.from(l.buffer))])
fs.writeFileSync(dir + 'lods.bin', file)
console.log('lods.bin', file.length, 'bytes')
