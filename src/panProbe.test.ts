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
