import { test } from 'node:test'
import assert from 'node:assert/strict'
import { crc32 } from 'node:zlib'
import { clipHeaders, describeCurve, unpack, members, sequence } from '../scripts/animation-data.ts'

// A small AAMP with two clips and a control node. Made entirely in memory.
function example(kind: number) {
  const bytes = Buffer.alloc(320)
  const word = (p: number, v: number) => bytes.writeUInt32LE(v, p)
  const link = (from: number, to: number, count: number) => (to - from) / 4 + count * 65536
  bytes.write('AAMP')
  word(4, 2)
  word(8, 3)
  word(12, bytes.length)
  word(20, 4)
  word(24, 5)
  word(28, 4)
  word(32, 7)
  bytes.write('xml', 48)
  word(52, crc32('param_root'))
  word(56, link(52, 64, 1))
  word(64, crc32('Elements'))
  word(68, link(64, 76, 3))
  for (let i = 0; i < 3; i++) {
    const at = 76 + 12 * i
    word(at, crc32('Element' + i))
    word(at + 8, link(at, [112, 128, 136][i], i === 0 ? 2 : 1))
  }
  for (const [i, at] of [112, 120, 128, 136].entries()) {
    word(at, crc32(i === 1 ? 'Children' : 'Parameters'))
    word(at + 4, link(at, [144, 152, 168, 184][i], i === 0 ? 1 : 2))
  }
  for (const [i, key] of [
    'TypeIndex',
    'Child0',
    'Child1',
    'TypeIndex',
    'FileName',
    'TypeIndex',
    'FileName',
  ].entries()) {
    const at = 144 + i * 8
    word(at, crc32(key))
    word(at + 4, (200 + i * 12 - at) / 4 + (key === 'FileName' ? 8 : 2) * 0x1000000)
  }
  word(200, kind)
  word(212, 1)
  word(224, 2)
  word(236, 67)
  bytes.write('TestWalk', 248)
  word(260, 67)
  bytes.write('TestRun', 272)
  return bytes
}

test('the sequence reader distinguishes a blend from a selector with the same clips', () => {
  for (const [index, kind] of [
    [68, 'SpeedBlender'],
    [69, 'SpeedSelector'],
    [72, 'StickValueBlender'],
  ] as const) {
    const nodes = sequence(example(index))
    assert.equal(nodes[0].kind, kind)
    assert.deepEqual(
      nodes[0].children.map((id) => nodes[id].params.FileName),
      ['TestWalk', 'TestRun'],
    )
  }
  const invalid = example(68)
  invalid.writeUInt32LE(99, 212)
  assert.throws(() => sequence(invalid), /child element/)
})

test('archive members decode in memory and invalid compression runs fail', () => {
  const data = Buffer.alloc(84)
  data.write('SARC')
  data.writeUInt16BE(20, 4)
  data.writeUInt16BE(0xfeff, 6)
  data.writeUInt32BE(data.length, 8)
  data.writeUInt32BE(68, 12)
  data.write('SFAT', 20)
  data.writeUInt16BE(12, 24)
  data.writeUInt16BE(1, 26)
  data.writeUInt32BE(0x1000000, 36)
  data.writeUInt32BE(20, 44)
  data.write('SFNT', 48)
  data.writeUInt16BE(8, 52)
  data.write('test.bas', 56)
  data.write('Yaz0', 68)
  data.writeUInt32BE(8, 72)
  // Use enough storage for two literals and a six-byte overlapping run.
  const pack = Buffer.concat([data, Buffer.from([192, 65, 66, 64, 1])])
  pack.writeUInt32BE(pack.length, 8)
  pack.writeUInt32BE(pack.length - 68, 44)
  const [entry] = Array.from(members(pack))
  assert.equal(entry.name, 'test.bas')
  assert.equal(unpack(entry.bytes).toString(), 'ABABABAB')
  pack[88] = 55
  assert.throws(() => unpack(entry.bytes), /Yaz0 run/)
})

test('the Wii U skeletal dictionary follows relative pointers and ignores stray signatures', () => {
  const data = Buffer.alloc(260)
  data.write('FRES')
  data.writeUInt32BE(0x04050003, 4)
  data.writeUInt16BE(0xfeff, 8)
  data.writeUInt32BE(100 - 40, 40)
  data.write('FSKA', 72)
  data.writeUInt32BE(1, 104)
  data.writeUInt32BE(164 - 136, 136)
  data.write('FSKA', 164)
  data.writeInt32BE(144 - 168, 168)
  data.write('TestWalk', 144)
  data.writeUInt32BE(4, 176)
  data.writeUInt32BE(32, 180)
  data.writeUInt16BE(11, 184)
  data.writeUInt32BE(17, 188)
  assert.deepEqual(clipHeaders(data), [
    { name: 'TestWalk', loop: true, frames: 32, bones: 11, curves: 17, header: 164 },
  ])
})

test('curve analysis includes extrema between keys and handles signed quantized values', () => {
  // y = 10 + 2*(4t - 4t²) has equal endpoints and a two-unit peak.
  const data = Buffer.alloc(60)
  data.writeUInt16BE(10, 0)
  data.writeUInt16BE(2, 2)
  data.writeFloatBE(2, 16)
  data.writeFloatBE(10, 20)
  data.writeInt32BE(40 - 28, 28)
  data.writeInt32BE(44 - 32, 32)
  data[41] = 4
  data[45] = 4
  data.writeInt8(-4, 46)
  assert.deepEqual(describeCurve(data, 0), { extent: 2, delta: 0 })
  data.writeUInt16BE(0x1a, 0)
  assert.throws(() => describeCurve(data, 0), /cubic/)
})
