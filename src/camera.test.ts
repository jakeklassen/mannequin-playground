import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { stick } from './gamepad.ts'
import {
  createChaseCamera,
  createOrbit,
  defaultStickSpeed,
  initialPitch,
  zoomDistance,
} from './camera.ts'
import { hillFloor } from './hills.ts'
import { spawn, step, tuningFor } from './motion.ts'

const smooth = { smooth: true, sensitivity: 1, stickSpeed: defaultStickSpeed },
  neutral = { x: 0, y: 0 }
test('the default orbit is twice as far back with zoom room in both directions', () => {
  const { distance } = createOrbit().view
  assert.equal(distance, 10.2)
  assert.equal(zoomDistance(distance), distance)
  assert.ok(zoomDistance(distance + 1) > distance)
  assert.ok(zoomDistance(distance - 1) < distance)
})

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

test('mouse drag settles equally over one frame or two uneven frames', () => {
  const single = createOrbit(),
    split = createOrbit()
  single.move(0.017, neutral, 10, -5, smooth)
  split.move(0.008, neutral, 10, -5, smooth)
  split.move(0.009, neutral, 0, 0, smooth)
  assert.ok(Math.abs(single.view.yaw - split.view.yaw) < 1e-12)
  assert.ok(Math.abs(single.view.pitch - split.view.pitch) < 1e-12)
})

test('a held stick follows an equivalent smooth mouse drag frame by frame', () => {
  const settings = { ...smooth, sensitivity: 0.75 }
  for (const hz of [60, 90, 120, 144, 240]) {
    const pad = createOrbit(),
      mouse = createOrbit()
    const angle = (settings.stickSpeed * Math.PI) / (180 * hz)
    const dx = angle / (0.005 * settings.sensitivity)
    for (let i = 0; i < hz; i++) {
      const last = pad.view.yaw
      pad.move(1 / hz, { x: 1, y: 0 }, 0, 0, settings)
      mouse.move(1 / hz, neutral, dx, 0, settings)
      assert.ok(Math.abs(pad.view.yaw - mouse.view.yaw) < 1e-10)
      assert.ok(pad.view.yaw < last)
      if (i > hz / 2) assert.ok(Math.abs(last - pad.view.yaw - angle) < 1e-8)
    }
    const release = pad.view.yaw
    for (let i = 0; i < hz; i++) pad.move(1 / hz, neutral, 0, 0, settings)
    assert.ok(((release - pad.view.yaw) * 180) / Math.PI < 1)
  }
})

test('a steady stick maintains degrees per second with rounded timestamps across the yaw wrap', () => {
  const orbit = createOrbit()
  let last = 0
  for (let i = 1; i <= 360; i++) {
    const dt = (Math.round((i * 1000) / 120) - Math.round(((i - 1) * 1000) / 120)) / 1000
    orbit.move(dt, { x: 1, y: 0 }, 0, 0, smooth)
    if (i > 60)
      assert.ok(Math.abs((last - orbit.view.yaw) / dt - (defaultStickSpeed * Math.PI) / 180) < 1e-8)
    last = orbit.view.yaw
  }
  assert.ok(orbit.view.yaw < -Math.PI)
  orbit.recenter(1.6)
  orbit.move(1 / 120, neutral, 0, 0, smooth)
  assert.equal(orbit.view.yaw, 1.6)
})

test('stick travel agrees with elapsed time across irregular frames in both axes', () => {
  const intervals = [8.4, 7.5, 9.2, 7.7, 8.9, 8.3, 7.9, 8.8, 8.3, 7.4, 9, 8.1, 8.8]
  const diagonal = stick(1, 1, 1.6)
  const orbit = createOrbit()
  const settings = { ...smooth, stickSpeed: 100 }
  // Settle the turn while keeping the pitch clear of its limits.
  for (let i = 0; i < 120; i++) orbit.move(1 / 120, diagonal, 0, 0, settings)
  const { yaw, pitch } = orbit.view
  let elapsed = 0
  for (const ms of intervals) {
    elapsed += ms / 1000
    orbit.move(ms / 1000, diagonal, 0, 0, settings)
    const travel = (elapsed * settings.stickSpeed * Math.PI) / (180 * Math.SQRT2)
    assert.ok(Math.abs(orbit.view.yaw - yaw + travel) < 1e-9)
    assert.ok(Math.abs(orbit.view.pitch - pitch - (travel * 2) / 3) < 1e-9)
  }
})

test('Direct preserves immediate input and the original full stick speed', () => {
  const orbit = createOrbit()
  const direct = { ...smooth, smooth: false, sensitivity: 0.75 }
  orbit.move(1 / 60, { x: 1, y: 0 }, 10, 0, direct)
  assert.equal(orbit.view.yaw, -0.1)
  orbit.move(1 / 60, neutral, 0, 0, smooth)
  assert.equal(orbit.view.yaw, -0.1)
})

test('full stick holds its speed across refresh rates and ignores mouse sensitivity', () => {
  const orbit = createOrbit()
  const settings = { ...smooth, sensitivity: 0.35, stickSpeed: 90 }
  for (const hz of [120, 60, 144]) {
    const start = orbit.view.yaw
    for (let i = 0; i < hz; i++) orbit.move(1 / hz, { x: 1, y: 0 }, 0, 0, settings)
    const degrees = ((start - orbit.view.yaw) * 180) / Math.PI
    assert.ok(degrees > 85 && degrees <= 90.001)
  }
  const stopped = orbit.view.yaw
  for (let i = 0; i < 60; i++) orbit.move(1 / 120, neutral, 0, 0, settings)
  assert.ok(((stopped - orbit.view.yaw) * 180) / Math.PI < 1)
})

test('a held stick uses all elapsed time through missed refreshes and rate changes', () => {
  const orbit = createOrbit()
  function pan(dt: number) {
    const last = orbit.view.yaw
    orbit.move(dt, { x: 1, y: 0 }, 0, 0, smooth)
    return ((last - orbit.view.yaw) * 180) / Math.PI
  }
  for (let i = 0; i < 120; i++) pan(1 / 120)
  for (const dt of [1 / 60, 1 / 120, 0.076, 1 / 120, 1 / 60, 1 / 60]) {
    assert.ok(Math.abs(pan(dt) - defaultStickSpeed * dt) < 1e-9)
  }
})

test('a noisy horizontal hold stays level and even under uneven 120 Hz timestamps', () => {
  const orbit = createOrbit()
  const expectedRate = (defaultStickSpeed * Math.PI) / 180
  const reference = createOrbit()
  for (let i = 0; i < 240; i++) {
    const last = orbit.view.yaw
    const dt = [6.8, 10, 8.2][i % 3] / 1000
    orbit.move(dt, stick(i % 2 ? 0.945 : 1, i % 4 ? -0.065 : 0.03, 1.6), 0, 0, smooth)
    reference.move(dt, { x: 1, y: 0 }, 0, 0, smooth)
    assert.ok(Math.abs(orbit.view.yaw - reference.view.yaw) < 1e-9)
    if (i > 90) assert.ok(Math.abs((last - orbit.view.yaw) / dt - expectedRate) < 1e-8)
    assert.equal(orbit.view.pitch, initialPitch)
  }
  const last = orbit.view.yaw
  orbit.move(1 / 120, neutral, 0, 0, smooth)
  for (let i = 0; i < 13; i++) orbit.move(1 / 120, stick(-0.8, 0.8, 1.6), 0, 0, smooth)
  assert.ok(orbit.view.yaw > last)
  assert.ok(orbit.view.pitch > initialPitch)
})

test('small variations during a partial pan are damped without losing intentional changes', () => {
  const orbit = createOrbit()
  const samples: number[] = []
  const settings = { ...smooth, stickSpeed: 100 }
  for (let i = 0; i < 240; i++) {
    const last = orbit.view.yaw
    orbit.move(1 / 120, stick(i % 4 < 2 ? 0.63 : 0.67, 0.04, 1.6), 0, 0, settings)
    if (i > 90) samples.push(((last - orbit.view.yaw) * 120 * 180) / Math.PI)
  }
  assert.ok(Math.max(...samples) - Math.min(...samples) < 0.6)
  assert.ok(Math.min(...samples) > 45 && Math.max(...samples) < 55)
  const last = orbit.view.yaw
  for (let i = 0; i < 6; i++) orbit.move(1 / 120, { x: -1, y: 0 }, 0, 0, settings)
  assert.ok(orbit.view.yaw > last)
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
