import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recordJump, recordPace, recordStop, tickRate } from './takes.ts'
import { advance } from './locomotion.ts'
import { movementScale, spawn, step, presets, tuningFor } from './motion.ts'
import { moveStick } from './gamepad.ts'
import { strideLength, tau, trail, nextStyle } from './gait.ts'
import { duration, playback, stepFrame, restyle } from './playback.ts'
const run = (b: ReturnType<typeof spawn>, frames: number, z = 0) => {
  for (let i = 0; i < frames; i++) step(b, 0, z, presets.Balanced, 1 / 120)
}
test('run, reverse, brake without overshoot', () => {
  const b = spawn()
  run(b, 60, 4)
  assert.equal(b.vz, 4)
  run(b, 60, -4)
  assert.equal(b.vz, -4)
  run(b, 30)
  assert.equal(b.vz, 0)
})
test('wall blocks walking, jump clears it and lands on top', () => {
  const b = spawn()
  run(b, 300, -4)
  assert.equal(b.vz, 0)
  assert.ok(b.z > -4.5)
  b.buffer = 0.12
  run(b, 78, -4)
  assert.equal(b.y, 0.8)
  assert.ok(b.grounded)
})
test('a press just before landing queues the next jump', () => {
  const b = spawn()
  b.buffer = 0.12
  run(b, 75)
  assert.ok(b.vy < 0)
  b.buffer = 0.12
  run(b, 12)
  assert.ok(b.vy > 0)
})
test('a cruise stride repeats in about 16 frames at 30 Hz', () => {
  const b = spawn()
  b.vz = 4.2
  run(b, 64, 4.2)
  assert.ok(Math.abs(b.phase - 2 * Math.PI) < 0.001)
})
test('a running jump carries the passing leg through to first ground contact', () => {
  for (const side of [1, -1]) {
    const b = spawn()
    b.yaw = 0
    b.phase = side === 1 ? Math.PI + 0.2 : 0.2
    b.buffer = 0.12
    b.vz = 4.2
    run(b, 1, 4.2)
    assert.equal(b.lead, side)
    run(b, 70, 4.2)
    assert.ok(!b.grounded)
    const pre = b.phase
    run(b, 10, 4.2)
    assert.ok(b.grounded)
    assert.equal(pre, side === 1 ? 0 : Math.PI)
    assert.ok(b.phase - pre < 0.12)
    run(b, 5, 4.2)
    assert.ok(b.impact > 0.32)
    run(b, 36, 4.2)
    assert.ok(b.impact < 0.1)
  }
})

test('controller replays include recovery and repeat from the same stance', () => {
  for (const p of [
    ...Object.values(presets),
    { ...presets.Agile, jump: 0.5, braking: 5, sprint: 12 },
  ]) {
    const jump = recordJump(p)
    assert.ok(jump.some((b) => b.y >= p.jump - 0.002))
    const end = jump.at(-1)!
    assert.ok(end.grounded && end.impact < 0.01)
    assert.ok(Math.abs(end.phase - 2 * Math.PI) < 0.00001)
    const pace = recordPace(p)
    assert.ok(pace.every((b) => b.grounded && b.y === 0))
    assert.equal(pace.at(-1)!.vz, 0)
    assert.equal(pace[0].stance, pace.at(-1)!.stance)
  }
})

test('Field matches the walk cadence and preserves the run and sprint limits', () => {
  const p = presets.Balanced
  const travel = (x: number, y = 0, sprint = 0) => {
    const axis = moveStick(x, y)
    const r = Math.hypot(axis.x, axis.y)
    return r * movementScale(r, false, sprint, p, 'Field')
  }
  const walk = travel(0.4)
  assert.equal(travel(0.15), 0)
  assert.ok(Math.abs(walk - 1.65) < 1e-6)
  assert.ok(Math.abs(travel(0.32, 0.24) - walk) < 1e-6)
  assert.ok(Math.abs(strideLength(walk) / walk - 2.66 / 3) < 0.005)
  assert.equal(travel(1), 4.2)
  assert.equal(travel(1, 0, 1), 7)
  for (let i = 1; i <= 100; i++) assert.ok(travel(i / 100) >= travel((i - 1) / 100))
})

test('Stop replays the quarter turn, 40% stick and release through the live controller', () => {
  const p = presets.Balanced
  const take = recordStop(p)
  assert.equal(take.length, 3 * tickRate)
  assert.equal(take[71].yaw, Math.PI / 2)
  assert.equal(take[71].vz, 0)
  assert.ok(Math.abs(take[83].yaw) < 0.1)
  assert.ok(Math.abs(take[120].vz - 1.65) < 1e-6)
  assert.ok(Math.abs((take[227].phase - take[120].phase) / tau - 1) < 0.01)
  assert.ok(take[251].vz > take[252].vz)
  assert.equal(take[270].vz, 0)
  assert.equal(take[270].transfer?.kind, 'stop')
  assert.equal(take[320].transfer, null)
  assert.ok(take[320].brake < 0.05)
  const old = recordStop(p, 'Classic')
  assert.ok(old[120].vz < 1.2)
  assert.ok(old.every((b) => !b.transfer))
  const view = playback(p, 'Field', 'stop')
  assert.equal(duration(view), 3)
  stepFrame(view, 1)
  assert.equal(view.turns, 1 / take.length)
  assert.ok(view.paused)
})

test('a stop can be interrupted immediately by steering or jumping', () => {
  const take = recordStop(presets.Balanced)
  const b = { ...take[272] }
  run(b, 1, -1.65)
  assert.ok(b.vz < 0)
  assert.equal(b.transfer?.kind, 'start')
  run(b, 40, -1.65)
  assert.equal(b.transfer, null)
  assert.ok(Math.abs(Math.cos(b.yaw) + 1) < 0.01)
  const jump = { ...take[272], buffer: 0.13 }
  run(jump, 1)
  assert.ok(!jump.grounded && jump.vy > 0)
  assert.equal(jump.transfer, null)
})

test('Trail maps physical stick and trigger travel to the three Balanced strides', () => {
  const tune = tuningFor('Balanced', 'Trail')
  const radius = moveStick(0.4, 0).x
  const velocity = (r: number, trigger: number) =>
    r * movementScale(r, false, trigger, tune, 'Trail')
  for (const [v, target, period] of [
    [velocity(radius, 0), 1.575, 8 / 9],
    [velocity(1, 0), 5.556, 8 / 15],
    [velocity(1, 1), 8.1, 16 / 35],
  ]) {
    assert.ok(Math.abs(v - target) < 1e-6)
    assert.ok(Math.abs(strideLength(v, 'Trail') / v - period) < 1e-6)
  }
  assert.equal(movementScale(1, true, 0, tune, 'Trail'), trail.walk)
  assert.equal(presets.Balanced.sprint, 7)
})

test('changing style swaps Turn under a paused playhead and preserves camera and rate', () => {
  const clip = playback(tuningFor('Balanced', 'Trail'), 'Trail', 'turn')
  clip.paused = true
  clip.turns = 0.34
  clip.view = 'Angle'
  clip.rate = 0.25
  const previous = clip.takes.Turn
  const next = nextStyle(clip.style)
  restyle(clip, tuningFor('Balanced', next), next)
  assert.equal(clip.mode, 'Turn')
  assert.equal(clip.turns, 0.34)
  assert.equal(clip.view, 'Angle')
  assert.equal(clip.rate, 0.25)
  assert.ok(clip.paused)
  assert.equal(clip.speeds.Run, 4.2)
  assert.notEqual(previous, clip.takes.Turn)
  assert.ok(clip.takes.Turn.every((b) => b.style === 'Field'))
  assert.equal(nextStyle(nextStyle(next)), 'Trail')
})

test('Trail can turn, release, or jump mid-cut on an independent flat course', () => {
  const p = tuningFor('Balanced', 'Trail')
  const dt = 1 / tickRate
  for (const start of [-Math.PI / 2, 0, Math.PI]) {
    for (const action of ['release', 'keep', 'jump', 'back']) {
      const b = { ...spawn('Trail'), yaw: start }
      let pivot = false,
        air = false
      for (let i = 0; i < 340; i++) {
        const v =
          i < 100
            ? trail.run
            : i < 119
              ? -trail.run
              : action === 'release'
                ? 0
                : action === 'back'
                  ? trail.run
                  : -trail.run
        if (i === 119 && action === 'jump') b.buffer = 0.13
        const yaw = b.yaw
        advance(b, 0, v, p, dt, () => 0)
        assert.ok(Math.abs(b.yaw - yaw) <= 22 * dt + 1e-8)
        if (b.transfer?.kind === 'pivot') pivot = true
        if (!b.grounded) air = true
      }
      assert.ok(pivot)
      assert.equal(air, action === 'jump')
      assert.equal(b.grounded, true)
      assert.equal(b.vz, action === 'release' ? 0 : action === 'back' ? trail.run : -trail.run)
      assert.equal(b.transfer, null)
      if (b.vz) assert.ok(Math.cos(b.yaw) * Math.sign(b.vz) > 0.99)
    }
  }
})

test('Trail jump finishes on the original foot after the full recovery stride', () => {
  const tune = tuningFor('Balanced', 'Trail')
  const take = recordJump(tune, 'Trail')
  assert.ok(Math.abs(Math.max(...take.map((b) => b.y)) - tune.jump) < 0.001)
  assert.ok(Math.abs(take.at(-1)!.phase - tau) < 1e-6)
  assert.ok(take.at(-1)!.grounded)
})

test('the course boundary belongs to the playground and leaves other worlds open', () => {
  const open = spawn('Trail')
  const course = spawn('Trail')
  const tune = tuningFor('Balanced', 'Trail')
  for (let i = 0; i < 600; i++) {
    advance(open, trail.run, 0, tune, 1 / tickRate, () => 0)
    step(course, trail.run, 0, tune, 1 / tickRate)
  }
  assert.ok(open.x > 25)
  assert.ok(course.x <= 20 && course.x > 19.9)
  assert.equal(course.vx, 0)
})

test('Quick shortens a run stop without changing the cruise speed or jump height', () => {
  const p = tuningFor('Quick', 'Trail')
  const b = { ...spawn('Trail'), yaw: 0 }
  const tick = (v: number) => advance(b, 0, v, p, 1 / tickRate, () => 0)
  for (let i = 0; i < tickRate; i++) tick(trail.run)
  assert.equal(b.vz, trail.run)
  const release = b.z
  for (let i = 0; i < tickRate; i++) tick(0)
  assert.equal(b.vz, 0)
  assert.ok(b.z - release > 0.17 && b.z - release < 0.24)
  assert.equal(b.transfer, null)
  assert.equal(p.jump, presets.Balanced.jump)
})

test('Quick pushes out of committed turns only, including stick travel through neutral', () => {
  const p = tuningFor('Quick', 'Trail')
  for (const crossing of [0, 1, 2, 4, 6, 8, 12]) {
    const b = { ...spawn('Trail'), yaw: 0 }
    const tick = (v: number) => advance(b, 0, v, p, 1 / tickRate, () => 0)
    for (let i = 0; i < tickRate; i++) tick(trail.run)
    let peak = 0,
      exit = 0
    for (let i = 0; i < tickRate; i++) {
      const axis = moveStick(0, Math.max(-1, 1 - (2 * (i + 1)) / (crossing + 1))).y
      tick(axis * movementScale(Math.abs(axis), false, 0, p, 'Trail'))
      if (!exit && b.vz <= -5) exit = i + 1
      peak = Math.max(peak, -b.vz)
    }
    assert.ok(exit > 0 && exit <= crossing + 19)
    assert.ok(peak > trail.run + 0.8 && peak <= p.sprint + 1e-6)
    assert.equal(b.vz, -trail.run)
  }
})
test('a walk reversal or an interrupted pivot never triggers an uncommanded sprint', () => {
  const p = tuningFor('Quick', 'Trail')
  for (const v of [trail.walk, trail.run]) {
    const b = { ...spawn('Trail'), yaw: 0 }
    const tick = (z: number) => advance(b, 0, z, p, 1 / tickRate, () => 0)
    for (let i = 0; i < tickRate; i++) tick(v)
    for (let i = 0; i < tickRate; i++) {
      tick(i < 10 || v === trail.walk ? -v : 0)
      assert.ok(Math.abs(b.vz) <= v + 1e-6)
    }
    assert.equal(b.vz, v === trail.walk ? -v : 0)
  }
})

test('Trail jumps vary with button duration and never add a second boost on repress', () => {
  const p = tuningFor('Balanced', 'Trail')
  const heights = [0, 12, 18, 60].map((hold) => {
    const b = { ...spawn('Trail'), buffer: 0.13 }
    let top = 0
    for (let i = 0; i < 95; i++) {
      b.jumpHeld = i < hold || i > hold + 1
      advance(b, 0, 0, p, 1 / 120, () => 0)
      top = Math.max(top, b.y)
    }
    assert.ok(b.grounded && !b.launched)
    return top
  })
  assert.ok(Math.abs(heights[0] - p.jump * 0.5) < 0.002)
  assert.ok(heights[0] < heights[1] && heights[1] < heights[2] && heights[2] < heights[3])
  assert.ok(Math.abs(heights[3] - p.jump) < 0.002)
})

test('walk-offs retain momentum and reach the lower floor without a jump impulse', () => {
  const p = tuningFor('Quick', 'Trail')
  const ground = (_: number, z: number) => (z <= 0 ? 1 : 0)
  const b = {
    ...spawn('Trail'),
    y: 1,
    z: 0,
    yaw: 0,
    vz: trail.run,
    gait: 1,
    strideSpeed: trail.run,
  }
  for (let i = 0; i < 6; i++) advance(b, 0, trail.run, p, 1 / 120, ground)
  assert.ok(!b.grounded && !b.launched && b.vy < 0 && b.grace > 0)
  const late = { ...b, buffer: 0.13 }
  advance(late, 0, trail.run, p, 1 / 120, ground)
  assert.ok(late.launched && late.vy > 0)
  for (let i = 0; i < 30 && !b.grounded; i++) advance(b, 0, 0, p, 1 / 120, ground)
  assert.ok(b.grounded && b.y === 0 && b.vz > 4 && b.landing > 0)
})

test('Analog replays the live dead zone, walk, full run and release', () => {
  const clip = playback(tuningFor('Balanced', 'Trail'), 'Trail', 'analog')
  assert.equal(clip.mode, 'Analog')
  const take = clip.takes.Analog
  assert.equal(take[15].vz, 0)
  assert.ok(take[tickRate].vz > 0 && take[tickRate].vz < 0.7)
  assert.ok(Math.abs(take[3 * tickRate].vz - trail.walk) < 1e-6)
  assert.equal(take[6 * tickRate].vz, trail.run)
  assert.equal(take.at(-1)!.vz, 0)
  assert.ok(take.every((b) => b.grounded))
})
test('Drop replays a step off the first platform through landing and recovery', () => {
  const clip = playback(tuningFor('Balanced', 'Trail'), 'Trail', 'drop')
  assert.equal(clip.mode, 'Drop')
  const take = clip.takes.Drop
  assert.equal(take[0].y, 0.8)
  assert.ok(take.some((b) => !b.grounded && !b.launched && b.vy < 0))
  assert.ok(take.some((b) => b.grounded && b.impact > 0.1))
  assert.ok(take.at(-1)!.grounded && take.at(-1)!.y === 0)
})
