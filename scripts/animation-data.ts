// Offline metadata only. No dependency on the renderer and no asset export.
import { crc32 } from 'node:zlib'

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

function nameAt(data: Buffer, p: number) {
  check(p >= 0 && p < data.length, 'String pointer outside file')
  const bytes = data.subarray(p, p + 1024)
  const n = bytes.indexOf(0)
  check(n >= 0, 'Unterminated name')
  return bytes.toString('utf8', 0, n)
}

// Some members of a Wii U SARC archive have a second layer of Yaz0 compression.
export function unpack(data: Buffer) {
  if (data.toString('ascii', 0, 4) !== 'Yaz0') return data
  const size = data.readUInt32BE(4)
  check(size <= 256 * 1024 * 1024 && size <= data.length * 90, 'Unexpected Yaz0 size')
  const out = Buffer.alloc(size)
  let i = 16,
    j = 0
  while (j < size) {
    const flags = data.readUInt8(i++)
    for (let bit = 128; bit && j < size; bit >>= 1) {
      if (flags & bit) {
        out[j++] = data.readUInt8(i++)
        continue
      }
      const word = data.readUInt16BE(i)
      i += 2
      const distance = (word & 0xfff) + 1
      const length = word >> 12 ? (word >> 12) + 2 : data.readUInt8(i++) + 18
      check(distance <= j && j + length <= size, 'Invalid Yaz0 run')
      for (let n = 0; n < length; n++) {
        out[j] = out[j - distance]
        j++
      }
    }
  }
  return out
}

export function* members(data: Buffer) {
  check(data.toString('ascii', 0, 4) === 'SARC', 'Expected SARC')
  const bom = data.readUInt16BE(6)
  check(bom === 0xfeff || bom === 0xfffe, 'Unknown SARC byte order')
  const u16 = (p: number) => (bom === 0xfeff ? data.readUInt16BE(p) : data.readUInt16LE(p))
  const u32 = (p: number) => (bom === 0xfeff ? data.readUInt32BE(p) : data.readUInt32LE(p))
  const table = u16(4),
    start = u32(12)
  const count = u16(table + 6)
  const nodes = table + u16(table + 4)
  const names = nodes + 16 * count
  check(
    data.toString('ascii', table, table + 4) === 'SFAT' &&
      data.toString('ascii', names, names + 4) === 'SFNT',
    'Bad SARC tables',
  )
  for (let i = 0; i < count; i++) {
    const at = nodes + i * 16
    const ref = u32(at + 4)
    if (!(ref >>> 24)) continue
    const name = nameAt(data, names + u16(names + 4) + (ref & 0xffffff) * 4)
    const from = start + u32(at + 8),
      to = start + u32(at + 12)
    check(from <= to && to <= data.length, 'SARC member outside file')
    yield { name, bytes: data.subarray(from, to) }
  }
}

export type Clip = {
  header: number
  name: string
  frames: number
  loop: boolean
  bones: number
  curves: number
}

// Wii U BFRES stores signed relative pointers. Follow the skeletal animation
// dictionary so a coincidental FSKA string in a data block cannot become a clip.
export function clipHeaders(data: Buffer): Clip[] {
  check(
    data.toString('ascii', 0, 4) === 'FRES' && data.readUInt16BE(8) === 0xfeff,
    'Expected a Wii U BFRES',
  )
  const version = data.readUInt32BE(4)
  check(version >= 0x03040000 && version < 0x05000000, 'Expected Wii U BFRES 3.4–4.x')
  const rel = (p: number) => p + data.readInt32BE(p)
  if (!data.readInt32BE(0x28)) return []
  const dict = rel(0x28)
  const count = data.readUInt32BE(dict + 4)
  check(
    count <= 65535 && dict + 24 + count * 16 <= data.length,
    'Bad skeletal animation dictionary',
  )
  const clips: Clip[] = []
  for (let i = 0; i < count; i++) {
    const p = rel(dict + 24 + 16 * i + 12)
    check(p >= 0 && data.toString('ascii', p, p + 4) === 'FSKA', 'Invalid animation entry')
    clips.push({
      header: p,
      name: nameAt(data, rel(p + 4)),
      loop: !!(data.readUInt32BE(p + 12) & 4),
      frames: data.readUInt32BE(p + 16),
      bones: data.readUInt16BE(p + 20),
      curves: data.readUInt32BE(p + 24),
    })
  }
  return clips
}

const kinds: Record<number, string> = {
  2: 'ArmorSelector',
  3: 'ArrowSelector',
  4: 'AttentionSelector',
  5: 'BoneBlender',
  7: 'BoolSelector',
  14: 'DirectionAngleBlender',
  15: 'DirectionAngleSelector',
  31: 'GearSelector',
  33: 'GrabTypeSelector',
  34: 'GroundNormalBlender',
  38: 'MaskSelector',
  41: 'NoAnimation',
  42: 'NoLoopStickAngleBlender',
  44: 'NodePosSelector',
  47: 'PreASSelector',
  48: 'PreExclusionRandomSelector',
  61: 'Sequence',
  67: 'Clip',
  68: 'SpeedBlender',
  69: 'SpeedSelector',
  70: 'StickAngleBlender',
  71: 'StickAngleSelector',
  72: 'StickValueBlender',
  73: 'StickValueSelector',
  80: 'SyncPlay',
  84: 'TimeSelector',
  98: 'WeaponSelector',
  100: 'WeightBlender',
  101: 'WeightSelector',
  92: 'UserSpeedBlender',
  93: 'UserSpeedSelector',
  103: 'YSpeedBlender',
  104: 'YSpeedSelector',
}
const fields = new Map(
  [
    'TypeIndex',
    'FileName',
    'Morph',
    'ResetMorph',
    'Rate',
    'StartFrame',
    'EndFrame',
    'NoSync',
    'InputLimit',
    'SequenceLoop',
    'JudgeOnce',
    'Start',
    'End',
    'AnmLoop',
    'UseGlobalFrame',
  ].map((k) => [crc32(k), k]),
)
type Value = string | number | boolean
export type Element = {
  id: number
  kind: string
  children: number[]
  params: Record<string, Value>
  ranges: Record<string, Value>[]
}

// AAMP v2 is little endian on both platforms. Offsets are in 4-byte units
// relative to the beginning of the record containing the offset.
export function sequence(data: Buffer): Element[] {
  const u32 = (p: number) => data.readUInt32LE(p)
  const u16 = (p: number) => data.readUInt16LE(p)
  check(
    data.toString('ascii', 0, 4) === 'AAMP' && u32(4) === 2 && u32(8) & 1,
    'Expected little-endian AAMP v2',
  )
  const seen = new Set<number>()
  function children(p: number, field: number, stride: number) {
    const offset = p + u16(p + field) * 4,
      count = u16(p + field + 2)
    check(offset + count * stride <= data.length, 'AAMP table outside file')
    return Array.from({ length: count }, (_, i) => offset + i * stride)
  }
  function value(p: number): Value | undefined {
    const descriptor = u32(p + 4)
    const pos = p + (descriptor & 0xffffff) * 4
    switch (descriptor >>> 24) {
      case 0:
        return Boolean(u32(pos))
      case 1:
        return data.readFloatLE(pos)
      case 2:
        return data.readInt32LE(pos)
      case 17:
        return u32(pos)
      case 7:
      case 8:
      case 15:
      case 20:
        return nameAt(data, pos)
    }
  }
  const root = 0x30 + u32(0x14)
  const elements = children(root, 4, 12).find((p) => u32(p) === crc32('Elements'))
  check(elements !== undefined, 'No Elements list in this sequence')
  const list = children(elements, 4, 12)
  return list.map((p, id) => {
    const params: Record<string, Value> = {}
    const links: number[] = []
    const ranges: Record<string, Value>[] = []
    const visit = (at: number, depth: number) => {
      check(depth < 16 && !seen.has(at), 'Invalid nested parameter lists')
      seen.add(at)
      for (const obj of children(at, 8, 8)) {
        const edges = u32(obj) === crc32('Children')
        const range: Record<string, Value> = {}
        for (const item of children(obj, 4, 8)) {
          const key = fields.get(u32(item))
          if (!key && !edges) continue
          const v = value(item)
          if (edges) {
            check(
              typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < list.length,
              'Invalid child element',
            )
            links.push(v)
          } else if (key && v !== undefined) {
            if (key === 'Start' || key === 'End') range[key] = v
            else if (depth === 0 || key !== 'TypeIndex') params[key] = v
          }
        }
        if (Object.keys(range).length) ranges.push(range)
      }
      for (const sub of children(at, 4, 12)) visit(sub, depth + 1)
    }
    visit(p, 0)
    const index = params.TypeIndex
    check(typeof index === 'number', 'Missing TypeIndex at element ' + id)
    delete params.TypeIndex
    return { id, kind: kinds[index] ?? 'Type ' + index, children: links, params, ranges }
  })
}

// Summarize motion only. Check the cubic segments at ten samples per source
// frame. A channel can have more keys than frames, especially near contacts.
export function describeCurve(data: Buffer, at: number) {
  const ptr = (pos: number) => pos + data.readInt32BE(pos)
  const format = data.readUInt16BE(at),
    keys = data.readUInt16BE(at + 2)
  const timeCode = format & 3,
    valueCode = (format >> 2) & 3
  check(
    keys > 0 && timeCode < 3 && valueCode < 3 && (format & 112) === 0,
    'Expected cubic animation data',
  )
  const times = ptr(at + 28),
    values = ptr(at + 32)
  const scale = data.readFloatBE(at + 16),
    bias = data.readFloatBE(at + 20)
  const get = (base: number, type: number, i: number) =>
    type === 0
      ? data.readFloatBE(base + i * 4)
      : type === 1
        ? data.readInt16BE(base + i * 2)
        : data.readInt8(base + i)
  const frame = (i: number) =>
    timeCode === 2 ? data.readUInt8(times + i) : get(times, timeCode, i) / (timeCode === 1 ? 32 : 1)
  const coeff = (j: number) => get(values, valueCode, j) * scale
  const first = coeff(0) + bias,
    last = coeff(4 * (keys - 1)) + bias
  let low = Math.min(first, last),
    high = Math.max(first, last)
  for (let i = 0; i < keys - 1; i++) {
    const h = frame(i + 1) - frame(i)
    check(h > 0 && h <= 256, 'Unexpected segment length')
    const a = coeff(4 * i) + bias,
      b = coeff(4 * i + 1),
      c = coeff(4 * i + 2),
      d = coeff(4 * i + 3)
    const steps = Math.ceil(10 * h)
    for (let j = 0; j < steps; j++) {
      const x = j / steps
      const y = a + x * (b + x * (c + x * d))
      low = Math.min(low, y)
      high = Math.max(high, y)
    }
  }
  check(Number.isFinite(low + high), 'Non-finite motion data')
  return { delta: last - first, extent: high - low }
}

export function measureLoop(data: Buffer, clip: Clip, rate: number) {
  check(clip.loop && clip.frames > 0 && rate > 0, 'Expected a loop with a positive playback rate')
  const rel = (p: number) => p + data.readInt32BE(p)
  const table = rel(clip.header + 32)
  check((data.readUInt32BE(clip.header + 12) & 0x7000) === 0x1000, 'Expected XYZ rotation channels')
  const channels = new Map<string, number>()
  let count = 0
  for (let i = 0; i < clip.bones; i++) {
    const bone = table + i * 24
    const name = nameAt(data, rel(bone + 4))
    const curves = rel(bone + 16)
    for (let c = 0; c < data.readUInt8(bone + 10); c++) {
      const at = curves + 36 * c
      channels.set(name + '/' + data.readUInt32BE(at + 4), at)
      count++
    }
  }
  check(count === clip.curves, 'Inconsistent curve count for ' + clip.name)
  const motion = (key: string) => {
    const p = channels.get(key)
    check(p !== undefined, 'Missing channel ' + key + ' in ' + clip.name)
    return describeCurve(data, p)
  }
  const seconds = clip.frames / (30 * rate)
  const travel = motion('Root/24').delta
  const hinge = (name: string) => (motion(name + '/40').extent * 180) / Math.PI
  return {
    seconds,
    travel,
    speed: travel / seconds,
    vertical: motion('Skl_Root/20').extent,
    shank: hinge('Leg_2_L'),
    forearm: hinge('Arm_2_L'),
  }
}
