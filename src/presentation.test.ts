import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFrameClock, createPresentation, sceneOptions, stepTime } from './presentation.ts'
import { createOrbit, defaultStickSpeed } from './camera.ts'
import { spawn } from './locomotion.ts'
import { createFrameStats } from './frameStats.ts'

test('play starts unarmed on Hills with Balanced movement and the smooth camera', () => {
  const options = (query: string) => sceneOptions(new URLSearchParams(query))
  const defaults = { hills: true, preset: 'Balanced', sword: false, smooth: true }
  assert.deepEqual(options(''), defaults)
  assert.deepEqual(
    options('animation=procedural&run=previous&style=classic&turn=original'),
    defaults,
  )
  assert.deepEqual(options('preset=unknown'), defaults)
  assert.deepEqual(options('course=platforms&preset=quick&camera=direct&gear=sword'), {
    hills: false,
    preset: 'Quick',
    sword: true,
    smooth: false,
  })
})
test('the camera and gait advance smoothly at non-integral display rates without changing physics', () => {
  for (const hz of [60, 90, 120, 144, 165]) {
    const body = spawn()
    const display = createPresentation(body)
    let acc = 0
    for (let frame = 1; frame <= hz * 2; frame++) {
      acc += 1 / hz
      while (acc >= stepTime) {
        display.capture(body)
        body.x += 6 * stepTime
        body.phase += 10 * stepTime
        acc -= stepTime
      }
      const x = body.x
      const view = display.sample(body, acc / stepTime)
      const t = Math.max(0, frame / hz - stepTime)
      assert.ok(Math.abs(view.x - 6 * t) < 1e-9)
      assert.ok(Math.abs(view.phase - 10 * t) < 1e-9)
      assert.equal(body.x, x)
    }
    const reset = spawn()
    display.capture(reset)
    assert.deepEqual(display.sample(reset, 0.5), reset)
  }
})
test('a steady display gets even camera steps when callback timestamps fluctuate', () => {
  const frameTime = createFrameClock()
  const orbit = createOrbit()
  const settings = { smooth: true, sensitivity: 0.75, stickSpeed: defaultStickSpeed }
  const right = { x: 1, y: 0 }
  // Alternating short and long callbacks on a 120 Hz monitor. The display
  // still presents a frame every 8.33 ms.
  const intervals = [7.3, 9.4, 8.3, 7.9, 8.8, 8.3, 8.4, 7.5, 9.1]
  let drift = 0
  for (let i = 0; i < 1200; i++) {
    const raw = intervals[i % intervals.length] / 1000
    const dt = frameTime(raw)
    drift += raw - dt
    assert.ok(Math.abs(drift) < 0.0025)
    const last = orbit.view.yaw
    orbit.move(dt, right, 0, 0, settings)
    if (i >= 150) {
      const turn = ((last - orbit.view.yaw) * 180) / Math.PI
      assert.ok(Math.abs(turn - defaultStickSpeed / 120) < 0.005)
    }
  }
})

test('display timing follows refresh changes and accounts for missed frames without losing time', () => {
  const frameTime = createFrameClock()
  let elapsed = 0,
    delivered = 0
  for (const hz of [120, 60, 144, 90, 165, 119.88, 120]) {
    for (let i = 0; i < 720; i++) {
      const dt = (i === 270 ? 2 : 1) / hz
      const actual = frameTime(dt)
      elapsed += dt
      delivered += actual
      assert.ok(Math.abs(delivered - elapsed) < 0.00251)
      if (i > 240) assert.ok(Math.abs(dt - actual) < 0.00001)
    }
  }
  assert.equal(frameTime(0), 0)
  assert.ok(Math.abs(frameTime(0.075) - 0.075) < 0.00001)
})

test('timings retain isolated stalls, age them out and ignore a background pause', () => {
  const stats = createFrameStats()
  let now = 0
  stats.begin(now)
  for (let i = 0; i < 100; i++) {
    stats.begin((now += i === 4 ? 40 : 10))
    stats.finish(2, true)
  }
  const reading = stats.read()!
  assert.equal(reading.fps, 97)
  assert.equal(reading.cpu, 2)
  assert.equal(reading.p95, 10)
  assert.equal(reading.peak, 40)
  assert.equal(Math.max(...reading.bars), 40)
  for (let i = 0; i < 410; i++) {
    stats.begin((now += 10))
    stats.finish(1, true)
  }
  assert.equal(stats.read()!.peak, 10)
  stats.reset()
  stats.begin(now + 10000)
  stats.finish(2, true)
  assert.equal(stats.read(), null)
})

test('render submissions, camera updates and physics ticks are counted independently', () => {
  const stats = createFrameStats()
  for (const hz of [60, 120, 144]) {
    stats.reset()
    stats.begin(0)
    for (let i = 1; i <= hz; i++) {
      stats.begin((i * 1000) / hz)
      stats.ticks = Math.floor((i * 120) / hz) - Math.floor(((i - 1) * 120) / hz)
      stats.cameraUpdated = true
      stats.finish(1, true)
    }
    const data = stats.read()!
    assert.equal(data.fps, hz)
    assert.equal(data.cameraHz, hz)
    assert.equal(data.simulationHz, 120)
  }
  stats.reset()
  stats.begin(0)
  for (let i = 1; i <= 120; i++) {
    stats.begin((i * 1000) / 120)
    if (i % 3 === 0) stats.cameraUpdated = true
    stats.finish(1, i % 2 === 0)
  }
  const data = stats.read()!
  assert.equal(data.fps, 60)
  assert.equal(data.cameraHz, 40)
  assert.equal(data.simulationHz, 0)
})
