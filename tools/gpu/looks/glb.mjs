// The smallest GLB writer that does the job: one node per named mesh.
export function writeGlb(meshes) {
  const parts = [], bufferViews = [], accessors = [], json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], bufferViews, accessors, materials: [{ name: 'paint', doubleSided: false }] }
  let at = 0
  const shared = new Map()
  const add = (array, componentType, type, size, extra = {}) => {
    if (shared.has(array)) return shared.get(array)
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength)
    const pad = (4 - (bytes.length % 4)) % 4
    parts.push(bytes, Buffer.alloc(pad))
    bufferViews.push({ buffer: 0, byteOffset: at, byteLength: bytes.length })
    at += bytes.length + pad
    accessors.push({ bufferView: bufferViews.length - 1, componentType, type, count: array.length / size, ...extra })
    shared.set(array, accessors.length - 1)
    return accessors.length - 1
  }
  const range = (p) => {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < p.length; i++) { min[i % 3] = Math.min(min[i % 3], p[i]); max[i % 3] = Math.max(max[i % 3], p[i]) }
    return { min, max }
  }
  const typed = new Map()
  const as = (Type, a) => {
    if (a instanceof Type) return a
    if (!typed.has(a)) typed.set(a, Type.from(a))
    return typed.get(a)
  }
  for (const [name, m] of Object.entries(meshes)) {
    if (!m.index.length) continue
    const position = as(Float32Array, m.position)
    const attributes = {
      POSITION: shared.get(position) ?? add(position, 5126, 'VEC3', 3, range(position)),
      NORMAL: add(as(Float32Array, m.normal), 5126, 'VEC3', 3),
      COLOR_0: add(as(Uint8Array, m.color), 5121, 'VEC4', 4, { normalized: true }),
    }
    if (m.uv) attributes.TEXCOORD_0 = add(as(Float32Array, m.uv), 5126, 'VEC2', 2)
    const indices = add(Uint32Array.from(m.index), 5125, 'SCALAR', 1)
    json.meshes.push({ name, primitives: [{ attributes, indices, material: 0 }] })
    json.nodes.push({ name, mesh: json.meshes.length - 1 })
    json.scenes[0].nodes.push(json.nodes.length - 1)
  }
  json.buffers = [{ byteLength: at }]
  let text = Buffer.from(JSON.stringify(json))
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)])
  const header = Buffer.alloc(20), body = Buffer.alloc(8)
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + text.length + at, 8)
  header.writeUInt32LE(text.length, 12); header.writeUInt32LE(0x4e4f534a, 16)
  body.writeUInt32LE(at, 0); body.writeUInt32LE(0x004e4942, 4)
  return Buffer.concat([header, text, body, ...parts])
}

/** Reads back what writeGlb wrote: { name: { position, normal, color, uv, index } }. */
export function readGlb(file) {
  const length = file.readUInt32LE(12), json = JSON.parse(file.subarray(20, 20 + length)), body = 28 + length
  const take = (id) => {
    const a = json.accessors[id], v = json.bufferViews[a.bufferView]
    const bytes = Uint8Array.from(file.subarray(body + v.byteOffset, body + v.byteOffset + v.byteLength))
    return new ({ 5126: Float32Array, 5125: Uint32Array, 5121: Uint8Array })[a.componentType](bytes.buffer)
  }
  return Object.fromEntries(json.nodes.map((n) => {
    const { attributes: a, indices } = json.meshes[n.mesh].primitives[0]
    return [n.name, { position: take(a.POSITION), normal: take(a.NORMAL), color: take(a.COLOR_0), uv: a.TEXCOORD_0 === undefined ? null : take(a.TEXCOORD_0), index: take(indices) }]
  }))
}
