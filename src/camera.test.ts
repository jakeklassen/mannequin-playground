import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { createChaseCamera, createOrbit } from './camera.ts'
import { hillFloor } from './hills.ts'
import { spawn, step, tuningFor } from './motion.ts'

const smooth = { smooth: true, sensitivity: 1 },
  neutral = { x: 0, y: 0 }
test('60 Hz pointer packets advance on every 120 Hz refresh and preserve total travel', () => {
  const orbit = createOrbit()
  let last = 0
  for (let i = 0; i < 240; i++) {
    orbit.move(1 / 120, neutral, i % 2 === 0 ? 4 : 0, 0, smooth)
    const move = last - orbit.view.yaw
    if (i >= 36) assert.ok(Math.abs(move - 0.01) < 0.0003)
    last = orbit.view.yaw
  }
  for (let i = 0; i < 90; i++) orbit.move(1 / 120, neutral, 0, 0, smooth)
  assert.ok(Math.abs(orbit.view.yaw + 2.4) < 1e-7)
})

test('a steady stick pan stays even with millisecond timestamps and crosses the yaw wrap', () => {
  const orbit = createOrbit()
  let last = 0
  for (let i = 1; i <= 360; i++) {
    const dt = (Math.round((i * 1000) / 120) - Math.round(((i - 1) * 1000) / 120)) / 1000
    orbit.move(dt, { x: 0.65, y: 0 }, 0, 0, smooth)
    if (i > 60) assert.ok(Math.abs(last - orbit.view.yaw - 1.95 / 120) < 0.0003)
    last = orbit.view.yaw
  }
  assert.ok(orbit.view.yaw < -Math.PI)
  orbit.recenter(1.6)
  orbit.move(1 / 120, neutral, 0, 0, smooth)
  assert.equal(orbit.view.yaw, 1.6)
})
test('Direct preserves immediate input and the original full stick speed', () => {
  const orbit = createOrbit()
  const direct = { smooth: false, sensitivity: 0.75 }
  orbit.move(1 / 60, { x: 1, y: 0 }, 10, 0, direct)
  assert.equal(orbit.view.yaw, -0.1)
  orbit.move(1 / 60, neutral, 0, 0, smooth)
  assert.equal(orbit.view.yaw, -0.1)
})

test('a crest behind the player does not snap the camera forward or hide the target', () => {
  for (const pitch of [0.08, 0.27]) {
    const camera = new PerspectiveCamera()
    const chase = createChaseCamera()
    const b = Object.assign(spawn('Trail', true), { x: 0, z: -3 })
    b.y = hillFloor(b.x, b.z)
    const tune = tuningFor('Balanced', 'Trail')
    const view = { yaw: Math.PI / 2, pitch, distance: 5.1 }
    const prev = new Vector3()
    let raised = false
    for (let i = 0; i < 410; i++) {
      step(b, -5.556, 0, tune, 1 / 120)
      chase.follow(camera, b, view, 1 / 120, true, [])
      if (i > 0) assert.ok(camera.position.distanceTo(prev) < 0.09)
      prev.copy(camera.position)
      const line = camera.getWorldDirection(new Vector3())
      raised ||= line.y < -Math.sin(pitch + 0.01)
      for (let d = 0; d < 5.1; d += 0.04) {
        const pos = camera.position.clone().addScaledVector(line, d)
        assert.ok(pos.y > hillFloor(pos.x, pos.z) + 0.09)
      }
    }
    assert.ok(raised)
  }
})
