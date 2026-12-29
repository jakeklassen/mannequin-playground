// Rebuild the project GLB from the original Blender export. All distances in metres.
// The source positions are already in model space. Keep the faceted normals and UV
// islands, but give all copies of each seam vertex a single set of skin weights.
import { readFileSync, writeFileSync } from 'node:fs'
import { Matrix4 } from 'three'

const input = readFileSync(new URL('../../assets/low-poly-man.glb', import.meta.url))
const end = 20 + input.readUInt32LE(12)
const source = JSON.parse(input.subarray(20, end))
const bytes = input.subarray(end + 8)
const nodes = [],
  meshes = [],
  accessors = [],
  bufferViews = [],
  chunks = []
const positions = [],
  ids = {}
function bone(name, parent, x, y, z) {
  const id = nodes.length
  ids[name] = id
  const p = (positions[id] = [x, y, z])
  nodes.push({
    name: 'QuickRigCharacter_' + name,
    translation: parent ? p.map((c, i) => c - positions[ids[parent]][i]) : p,
  })
  if (parent) (nodes[ids[parent]].children ??= []).push(id)
}
bone('Root', null, 0, 0, 0)
bone('Hips', 'Root', 0, 0.845, -0.026)
bone('Spine', 'Hips', 0, 0.943, -0.02)
bone('Spine1', 'Spine', 0, 1.05, -0.015)
bone('Spine2', 'Spine1', 0, 1.155, -0.023)
bone('Neck', 'Spine2', 0, 1.44, -0.03)
bone('Head', 'Neck', 0, 1.53, -0.02)
for (const [side, s] of [
  ['Left', 1],
  ['Right', -1],
]) {
  bone(side + 'UpLeg', 'Hips', s * 0.096, 0.845, -0.026)
  bone(side + 'Leg', side + 'UpLeg', s * 0.108, 0.435, -0.026)
  bone(side + 'Foot', side + 'Leg', s * 0.115, 0.09, -0.026)
  bone(side + 'ToeBase', side + 'Foot', s * 0.115, 0.025, 0.077)
  bone(side + 'Shoulder', 'Spine2', s * 0.082, 1.36, -0.043)
  bone(side + 'Arm', side + 'Shoulder', s * 0.21, 1.36, -0.043)
  bone(side + 'ForeArm', side + 'Arm', s * 0.54, 1.35, -0.047)
  bone(side + 'Hand', side + 'ForeArm', s * 0.795, 1.35, -0.035)
}

function smooth(x, lo, hi) {
  const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}
function weights(name, x, y) {
  const side = x > 0 ? 'Left' : 'Right'
  const a = Math.abs(x)
  const mix = (from, to, f) => [ids[from], ids[to], f]
  if (name === 'Hips' || name.endsWith('_Leg')) {
    if (y < 0.27) return mix(side + 'Foot', side + 'Leg', smooth(y, 0.046, 0.173))
    if (y < 0.7) return mix(side + 'Leg', side + 'UpLeg', smooth(y, 0.394, 0.474))
    return mix(side + 'UpLeg', 'Hips', smooth(y, 0.718, 0.88))
  }
  if (name === 'Torso' && y < 1.25) {
    if (y < 0.98) return mix('Hips', 'Spine', smooth(y, 0.917, 0.98))
    if (y < 1.09) return mix('Spine', 'Spine1', smooth(y, 0.98, 1.09))
    return mix('Spine1', 'Spine2', smooth(y, 1.09, 1.19))
  }
  if (name.includes('Arm') || name.endsWith('Hand') || (name === 'Torso' && a > 0.155)) {
    if (a < 0.184) return mix('Spine2', side + 'Shoulder', smooth(a, 0.108, 0.184))
    if (a < 0.42) return mix(side + 'Shoulder', side + 'Arm', smooth(a, 0.17, 0.302))
    if (a < 0.7) return mix(side + 'Arm', side + 'ForeArm', smooth(a, 0.505, 0.568))
    return mix(side + 'ForeArm', side + 'Hand', smooth(a, 0.758, 0.834))
  }
  if (y < 1.49) return mix('Spine2', 'Neck', smooth(y, 1.405, 1.49))
  return mix('Neck', 'Head', smooth(y, 1.49, 1.56))
}

let offset = 0
function add(data, type, componentType, count, extra = {}) {
  const bufferView = bufferViews.length
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.byteLength })
  const pad = Buffer.alloc((4 - (data.byteLength % 4)) % 4)
  chunks.push(data, pad)
  offset += data.byteLength + pad.length
  return accessors.push({ bufferView, componentType, count, type, ...extra }) - 1
}
function read(i) {
  const v = source.bufferViews[source.accessors[i].bufferView]
  return bytes.subarray(v.byteOffset, v.byteOffset + v.byteLength)
}
function copy(i) {
  const { type, componentType, count, min, max } = source.accessors[i]
  return add(read(i), type, componentType, count, { min, max })
}
// Model a relaxed grip as a relative shape key. The source has no finger bones.
// The palm stays in place while the fingers curl under it around the knuckles.
function grip(p, count) {
  const data = Buffer.alloc(count * 12),
    min = [0, 0, 0],
    max = [0, 0, 0]
  for (let i = 0; i < count; i++) {
    const x = p.readFloatLE(i * 12),
      y = p.readFloatLE(i * 12 + 4),
      z = p.readFloatLE(i * 12 + 8)
    const a = Math.abs(x)
    if (a <= 0.804) continue
    const thumb = z > 0.03 && a < 0.945
    const curl = smooth(a, 0.805, 0.94)
    const angle = Math.max(0, a - 0.89) / 0.044
    const r = 0.041 + (y - 1.342) * 0.62
    const dx = angle === 0 ? 0 : 0.89 + Math.sin(angle) * r - a
    const delta = thumb
      ? [-0.01 * curl, 0.01 * curl, -0.064 * curl]
      : [dx, -r * (1 - Math.cos(angle)), -(z + 0.035) * 0.26 * curl]
    delta[0] *= Math.sign(x)
    delta.forEach((v, j) => {
      min[j] = Math.min(min[j], v)
      max[j] = Math.max(max[j], v)
      data.writeFloatLE(v, i * 12 + 4 * j)
    })
  }
  return add(data, 'VEC3', 5126, count, { min, max })
}

const seams = new Map()
const sceneNodes = [0]
for (const { name, mesh } of source.nodes) {
  if (mesh === undefined) continue
  const { attributes: a, indices } = source.meshes[mesh].primitives[0]
  const p = read(a.POSITION)
  const count = source.accessors[a.POSITION].count
  const joints = Buffer.alloc(count * 4),
    skin = Buffer.alloc(count * 16)
  for (let i = 0; i < count; i++) {
    const x = p.readFloatLE(i * 12),
      y = p.readFloatLE(i * 12 + 4),
      z = p.readFloatLE(i * 12 + 8)
    const key = [x, y, z].map((c) => Math.round(c * 10000)).join()
    if (!seams.has(key)) seams.set(key, weights(name, x, y))
    const [a, b, t] = seams.get(key)
    joints.set([a, b], i * 4)
    skin.writeFloatLE(1 - t, i * 16)
    skin.writeFloatLE(t, i * 16 + 4)
  }
  const attributes = {
    POSITION: copy(a.POSITION),
    NORMAL: copy(a.NORMAL),
    TEXCOORD_0: copy(a.TEXCOORD_0),
    JOINTS_0: add(joints, 'VEC4', 5121, count),
    WEIGHTS_0: add(skin, 'VEC4', 5126, count),
  }
  sceneNodes.push(nodes.length)
  nodes.push({ name, mesh: meshes.length, skin: 0 })
  const primitive = { attributes, indices: copy(indices) }
  if (name.endsWith('_Hand')) primitive.targets = [{ POSITION: grip(p, count) }]
  meshes.push({ name, primitives: [primitive] })
}
const matrices = new Float32Array(positions.length * 16)
positions.forEach(([x, y, z], i) =>
  new Matrix4().makeTranslation(-x, -y, -z).toArray(matrices, i * 16),
)
const inverseBindMatrices = add(Buffer.from(matrices.buffer), 'MAT4', 5126, positions.length)
const skins = [{ skeleton: 0, joints: positions.map((_, i) => i), inverseBindMatrices }]
const model = {
  asset: { version: '2.0' },
  scene: 0,
  scenes: [{ nodes: sceneNodes }],
  nodes,
  skins,
  meshes,
  accessors,
  bufferViews,
  buffers: [{ byteLength: offset }],
}
const json = Buffer.from(JSON.stringify(model))
const padded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)])
const size = 28 + padded.length + offset
const header = Buffer.alloc(20),
  bin = Buffer.alloc(8)
header.write('glTF')
header.writeUInt32LE(2, 4)
header.writeUInt32LE(size, 8)
header.writeUInt32LE(padded.length, 12)
header.write('JSON', 16)
bin.writeUInt32LE(offset)
bin.write('BIN', 4)
writeFileSync(
  new URL('../public/mannequin.glb', import.meta.url),
  Buffer.concat([header, padded, bin, ...chunks]),
)
