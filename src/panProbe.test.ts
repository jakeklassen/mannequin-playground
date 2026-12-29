import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPanProbe } from './panProbe.ts'

const neutral = { x: 0, y: 0 }

test('the reference pan ends after four seconds and yields to manual input', () => {
  const probe = createPanProbe()
  probe.enabled = true
  probe.toggle()
  for (let i = 0; i < 480; i++) {
    assert.deepEqual(probe.input(neutral, false), { x: 1, y: 0 })
    probe.record(1 / 120, 0, 0, 0.01, 0)
  }
  assert.deepEqual(probe.input(neutral, false), neutral)
  probe.toggle()
  const left = { x: -0.5, y: 0 }
  assert.equal(probe.input(left, false), left)
  assert.equal(probe.testing, false)
  probe.toggle()
  assert.equal(probe.input(neutral, true), neutral)
  assert.equal(probe.testing, false)
})

test('the local trace keeps the latest four seconds in time order and clears on reset', () => {
  const probe = createPanProbe()
  probe.record(0.01, 1, 0, 0, 0)
  assert.equal(probe.read(), undefined)
  probe.enabled = true
  for (let i = 0; i < 1600; i++) probe.record(0.01, i / 2000, 0, Math.PI / 180, 0)
  const rows = probe.csv().split('\n')
  assert.equal(rows.length, 401)
  assert.equal(rows[1], '10,0.6,0,1,0,0')
  assert.equal(rows.at(-1), '10,0.7995,0,1,0,0')
  probe.reset()
  assert.equal(probe.read(), undefined)
})

test('both match buttons get the same speed on release and clear on reset', () => {
  const probe = createPanProbe()
  probe.enabled = true
  const panel: number[] = [],
    tuning: number[] = []
  const unsubscribe = probe.subscribe(() => panel.push(probe.sampledSpeed()))
  probe.subscribe(() => tuning.push(probe.sampledSpeed()))
  for (let i = 0; i < 120; i++) probe.record(1 / 120, 0, 0, Math.PI / 360, 0, true)
  assert.equal(probe.sampledSpeed(), 0)
  probe.record(1 / 120, 0, 0, 0, 0)
  assert.deepEqual(panel, [60])
  assert.deepEqual(tuning, [60])
  unsubscribe()
  probe.reset()
  assert.deepEqual(panel, [60])
  assert.deepEqual(tuning, [60, 0])
})

test('match the sustained mouse rate despite uneven input, settling and subsequent stick motion', () => {
  for (const hz of [60, 120, 144]) {
    const probe = createPanProbe()
    probe.enabled = true
    for (let i = 0; i < hz; i++) {
      const yaw = i < hz / 2 && i % 2 === 0 ? (((-2 * 72) / hz) * Math.PI) / 180 : 0
      probe.record(1 / hz, 0, 0, yaw, 0, true)
    }
    assert.equal(probe.read()!.mouseSpeed, 72)
    assert.equal(probe.read()!.speed, 0)
    for (let i = 0; i < hz; i++) probe.record(1 / hz, 1, 0, ((100 / hz) * Math.PI) / 180, 0)
    assert.equal(probe.read()!.speed, 100)
    assert.equal(probe.read()!.mouseSpeed, 72)
    for (let i = 0; i < hz; i++) probe.record(1 / hz, 0, 0, ((46 / hz) * Math.PI) / 180, 0, true)
    assert.equal(probe.read()!.mouseSpeed, 46)
  }
})
