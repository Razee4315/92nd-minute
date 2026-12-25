import assert from 'node:assert/strict'
import fs from 'node:fs'

// Compare actual rendered edges, not just vertices in the source buffer.
// A UV seam may duplicate a vertex. Its position and all four influences
// still have to match, even when a distant body shares a close-up head.
const names = JSON.parse(fs.readFileSync('src/playerMeshes.json','utf8'))
function read(name) {
  const b = fs.readFileSync('public/players/' + name + '.bin')
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
}
const lod = read('lods')
const counts = new Uint32Array(lod, 0, names.length * 2)
let at = counts.byteLength
const all = names.map((name, i) => {
  const raw = read(name)
  const [n, m] = new Uint32Array(raw, 0, 2)
  const pos = new Float32Array(raw, 8, 3*n)
  const indices = new Uint16Array(raw, 8+32*n, 4*n)
  const weights = new Float32Array(raw, 8+40*n, 4*n)
  const full = new Uint16Array(raw, 8+56*n, m)
  const levels = [full]
  for (const size of counts.subarray(2*i, 2*i+2)) {
    levels.push(new Uint16Array(lod, at, size))
    at += 2*size
  }
  const keys = Array.from({length:n}, (_, j) => {
    const p = pos.subarray(j*3, j*3+3)
    const w = weights.subarray(j*4, j*4+4)
    assert(p.every(Number.isFinite) && w.every(Number.isFinite), name+' has invalid vertices')
    assert(Math.abs(w.reduce((s,k)=>s+k,0)-1) < .001, name+' invalid weight sum')
    return p.join(',')
  })
  const rig = j => indices.subarray(4*j,4*j+4).join(',')+'/' + weights.subarray(4*j,4*j+4).join(',')
  return {keys, rig, levels, name}
})
assert.equal(at, lod.byteLength)
const [body, ...heads] = all
const bodyPoints = new Set(body.keys)
const shared = new Set(heads[0].keys.filter(p => bodyPoints.has(p)))
assert.equal(shared.size, 22)
const reference = new Map()
for(const [i, key] of body.keys.entries()) if(shared.has(key)) reference.set(key, body.rig(i))
let collar
for (const {keys, rig, levels, name} of all) {
  for(const [i, key] of keys.entries()) if(shared.has(key))
    assert.equal(rig(i),reference.get(key),name+' skinning differs at '+key)
  for (const [level, triangles] of levels.entries()) {
    const edges = new Set()
    for(let j=0; j<triangles.length; j+=3) for(let k=0; k<3; k++) {
      const a = keys[triangles[j+k]], b = keys[triangles[j+(k+1)%3]]
      assert(a && b, name+' triangle out of range')
      if (!shared.has(a) || !shared.has(b) || a===b) continue
      // Interior edges cancel. The head and shirt have opposite winding.
      const edge = name===body.name ? a+'/'+b : b+'/'+a
      const reverse = name===body.name ? b+'/'+a : a+'/'+b
      if (!edges.delete(reverse)) edges.add(edge)
    }
    collar ??= edges
    assert.equal(edges.size,22,name+' LOD '+level)
    assert.deepEqual(edges,collar,name+' mismatched collar LOD '+level)
  }
}
console.log('Neck seams match at each of 22 edges across '+heads.length+' heads and all 3 levels of detail.')
