import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPresentation, sceneOptions, stepTime } from './presentation.ts'
import { spawn } from './locomotion.ts'
import { createFrameStats } from './frameStats.ts'

test('start on Hills with Quaternius, preserving explicit and legacy comparison links', () => {
  const options = (query: string) => sceneOptions(new URLSearchParams(query))
  assert.deepEqual(options(''), { hills: true, quaternius: true })
  assert.deepEqual(options('course=platforms&animation=procedural'), {
    hills: false,
    quaternius: false,
  })
  assert.equal(options('run=previous').quaternius, false)
  assert.equal(options('run=previous&animation=quaternius').quaternius, true)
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
