import { moveStick } from './gamepad.ts'
import { advance } from './locomotion.ts'
import { blocks, movementScale, spawn, step, type Body, type Tuning } from './motion.ts'
import { strideLength, pace, type Style } from './gait.ts'

export const tickRate = 120

// Replay actual controller inputs on flat ground. End after the first full
// stride past touchdown, so different jump heights still loop on the same foot.
export function recordJump(tune: Tuning, style: Style = 'Field') {
  const cruise = pace(style).run
  const b = { ...spawn(style), yaw: 0, z: -3, gait: 1, vz: cruise, strideSpeed: cruise }
  const take: Body[] = []
  const launch = 48
  const recovery = Math.round((tickRate * strideLength(cruise, style)) / cruise)
  let groundedTicks = 0
  while (groundedTicks < recovery) {
    if (take.length === launch) b.buffer = 0.13
    step(b, 0, cruise, tune, 1 / tickRate)
    take.push({ ...b })
    if (take.length > launch && b.grounded) groundedTicks++
  }
  return take
}

// A standing start and a full-stick release, with no obstacles or steering.
export function recordLaunch(tune: Tuning, style: Style) {
  const take: Body[] = []
  const b = { ...spawn(style), yaw: 0, z: 0 }
  const run = pace(style).run
  // Warm up with the previous landing stance so the resting shoes don't
  // jump back to the spawn pose each time the replay loops.
  for (let pass = 0; pass < 3; pass++) {
    const offset = b.stanceOffset
    take.length = 0
    b.z = 0
    for (let i = 0; i < 3 * tickRate || b.vz > 0 || b.transfer || b.brake > 0.02; i++) {
      const held = i >= 0.3 * tickRate && i < 1.8 * tickRate
      advance(b, 0, held ? run : 0, tune, 1 / tickRate, () => 0)
      take.push({ ...b })
    }
    if (style === 'Classic' || Math.abs(b.stanceOffset - offset) < 0.002) break
    if (pass === 1) b.stanceOffset = (offset + b.stanceOffset) / 2
  }
  return take
}

export function recordPace(tune: Tuning, style: Style = 'Field') {
  const take: Body[] = []
  const b = { ...spawn(style), yaw: 0, z: -3 }
  const { walk, run } = pace(style)
  for (let i = 0; i < 300 || b.vz > 0 || b.transfer || b.brake > 0.02; i++) {
    const v = i < 64 ? walk : i < 134 ? run : i < 194 ? tune.sprint : i < 240 ? run : 0
    step(b, 0, v, tune, 1 / tickRate)
    take.push({ ...b })
  }
  // Match the resting stance across the loop cut.
  for (const state of take) {
    if (state.gait > 0.999) break
    state.stance = b.stance
  }
  return take
}

// Replay the intended stick schedule, independent of emulator/render latency.
// Turn the course 90 degrees so world +Z reads as right in the side camera.
export function recordStop(tune: Tuning, style: Style = 'Field') {
  const take: Body[] = []
  const b = { ...spawn(style), yaw: Math.PI / 2, z: -3 }
  const input = moveStick(0.4, 0).x
  const walk = input * movementScale(input, false, 0, tune, style)
  for (let i = 0; i < 3 * tickRate; i++) {
    const held = i >= 0.6 * tickRate && i < 2.1 * tickRate
    step(b, 0, held ? walk : 0, tune, 1 / tickRate)
    take.push({ ...b })
  }
  return take
}

// Two full-stick reversals on the open lane. The second cut lands on a
// different half of the stride so both supports can be reviewed.
export function recordTurn(tune: Tuning, style: Style = 'Field') {
  const take: Body[] = []
  const b = { ...spawn(style), yaw: 0, z: -2 }
  const run = pace(style).run
  for (let i = 0; i < 420; i++) {
    const direction = i < 24 ? 0 : i < 124 ? 1 : i < 201 ? -1 : i < 306 ? 1 : 0
    step(b, 0, direction * run, tune, 1 / tickRate)
    take.push({ ...b })
  }
  return take
}

// Physical stick travel, before the radial dead zone. Hold a few points long
// enough to see a loaded step on both legs before blending up to a run.
export function analogInput(t: number) {
  const ramp = (start: number, duration: number) => Math.max(0, Math.min(1, (t - start) / duration))
  return (
    (0.24 * ramp(0, 0.35) +
      0.16 * ramp(1.55, 0.85) +
      0.2 * ramp(3.4, 0.85) +
      0.4 * ramp(4.6, 0.85)) *
    (1 - ramp(6.15, 0.85))
  )
}
export function recordAnalog(tune: Tuning, style: Style) {
  const take: Body[] = []
  const b = { ...spawn(style), yaw: 0, z: 0 }
  for (let i = 0; i < 7.5 * tickRate; i++) {
    const axis = moveStick(0, analogInput(i / tickRate)).y
    const target = axis * movementScale(axis, false, 0, tune, style)
    advance(b, 0, target, tune, 1 / tickRate, () => 0)
    take.push({ ...b })
  }
  return take
}

// Walk off the first platform, using its real collision edge and ground height.
export function recordDrop(tune: Tuning, style: Style) {
  const [x, z, , , y] = blocks[0]
  const v = pace(style).walk
  const b = { ...spawn(style), x, y, z, yaw: 0, gait: 1, strideSpeed: v, vz: v }
  const take: Body[] = []
  for (let i = 0; i < 2.5 * tickRate; i++) {
    step(b, 0, v, tune, 1 / tickRate)
    take.push({ ...b })
  }
  return take
}
