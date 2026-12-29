import { MathUtils } from 'three'
import { strideLength, tau, sprintWeight, type Style } from './gait.ts'
import { beginTransfer, trackPlants, type Transfer } from './footwork.ts'

// Sole game-world dependency. Positions are metres, angles radians, and time seconds.
export type Ground = (x: number, z: number) => number
export type Tuning = {
  acceleration: number
  braking: number
  turning: number
  sprint: number
  jump: number
  quick?: boolean
}

export const spawn = (style: Style = 'Field', hills = false) => ({
  hills,
  style,
  transfer: null as Transfer | null,
  elapsed: 0,
  x: 0,
  z: 2,
  y: 0,
  vx: 0,
  vz: 0,
  vy: 0,
  yaw: Math.PI,
  grounded: true,
  grace: 0.1,
  buffer: 0,
  impact: 0,
  flight: 0,
  launched: false,
  jumpHeld: true,
  jumpCut: false,
  takeoffY: 0,
  airSpeed: 0,
  dropPhase: 0,
  lead: 1,
  landing: 0,
  look: 0,
  gait: 0,
  stance: 1,
  stanceOffset: 0,
  leftPlant: 0,
  rightPlant: 0,
  brake: 0,
  phase: 0,
  strideSpeed: 0,
  lean: 0,
  bank: 0,
  pivot: 0,
  drive: 0,
  steer: 0,
  runIn: 0,
})
export type Body = ReturnType<typeof spawn>
export const gravityFor = (style: Style) => (style === 'Trail' ? 34 : 24)
export const speed = (b: Body) => Math.hypot(b.vx, b.vz)
export function advance(
  b: Body,
  x: number,
  z: number,
  p: Tuning,
  dt: number,
  floorAt: Ground,
  wallAt: Ground = floorAt,
  followSurface = false,
) {
  const previous = speed(b)
  const oldStrideSpeed = b.strideSpeed || previous
  const requested = Math.hypot(x, z)
  const trail = b.style === 'Trail'
  const field = b.style !== 'Classic'
  const targetYaw = requested ? Math.atan2(x, z) : b.yaw
  const bearing = Math.atan2(Math.sin(targetYaw - b.yaw), Math.cos(targetYaw - b.yaw))
  const alignment = (b.vx * x + b.vz * z) / (previous * requested || 1)
  const reverse = trail && b.grounded && alignment < -0.62 && requested > 0.35
  const quick = trail && p.quick && b.grounded
  // A thumbstick crosses neutral over several samples. Remember a
  // recent run until the player commits to a new heading or settles.
  b.runIn = quick ? Math.max(previous >= 5.2 ? 0.12 : 0, b.runIn - dt) : 0
  // After release shed most of the run speed in the first two ticks, then
  // let the last step cover a short distance while the body settles.
  const catchStep = quick && !requested && b.strideSpeed > 2.4
  const catchSpeed = 1.85
  const brakingRate = catchStep
    ? Math.max(0.24 * p.braking, Math.min(5 * p.braking, (previous - catchSpeed) / dt))
    : field && requested === 0 && b.strideSpeed < 2.4
      ? p.braking * 0.5
      : p.braking
  if (field && b.grounded) {
    if (
      reverse &&
      previous > 0.42 &&
      previous <= p.braking * 0.15 &&
      Math.abs(bearing) > 1.85 &&
      b.transfer?.kind !== 'pivot'
    ) {
      const braking = p.braking * 1.22
      const stop = (previous * previous) / (2 * braking) - previous * dt * 0.5
      const push = quick
        ? MathUtils.smoothstep(b.runIn, 0, 0.075) * MathUtils.smoothstep(-alignment, 0.78, 0.99)
        : 0
      beginTransfer(b, 'pivot', requested, stop, bearing, push)
      b.runIn = 0
    } else if (
      requested > 0 &&
      (b.transfer?.kind === 'stop' || (previous === 0 && b.gait < 0.01 && !b.transfer))
    ) {
      beginTransfer(b, 'start', requested, 0, trail ? bearing : 0)
    } else if (
      requested === 0 &&
      previous > 0 &&
      previous <= (catchStep ? catchSpeed : Math.min(2.4, brakingRate * 0.14)) &&
      b.transfer?.kind !== 'stop' &&
      b.transfer?.kind !== 'pivot'
    ) {
      // Sum the remaining per-tick displacements after braking.
      const n = Math.floor(previous / (brakingRate * dt))
      const travel = dt * n * (previous - (brakingRate * dt * (n + 1)) / 2)
      beginTransfer(b, 'stop', previous, travel)
    }
  }
  // Keep the shape of a running step as the controller brakes to a stop.
  // Otherwise the recovering leg switches to a walk in the middle of a step.
  if (requested > 0) {
    const change = (requested - b.strideSpeed) * (1 - Math.exp(-dt * 10))
    // Limit how fast the swing arc can change as a walk becomes a run.
    // This never rate-limits the actual controller velocity.
    const blending =
      field && b.strideSpeed >= 1.3 && b.strideSpeed < (trail ? 4.05 : 3.3) && !b.transfer
    if ((previous === 0 && (!field || b.gait < 0.1)) || b.strideSpeed === 0)
      b.strideSpeed = requested
    else b.strideSpeed += blending ? Math.min(change, 8 * dt) : change
  }
  // Push off only when the player follows through with the cut. Keep
  // the bonus out of strideSpeed so cadence follows distance travelled.
  const edge = b.transfer
  let driveRate = p.acceleration
  if (quick && edge?.push && !b.buffer && requested > 0 && !reverse) {
    const heading = Math.cos(targetYaw - edge.yaw - edge.turn)
    const f = (b.elapsed + dt) / edge.duration
    const push =
      edge.push *
      MathUtils.smoothstep(heading, 0.7, 0.98) *
      MathUtils.smoothstep(requested, 3, 5.4) *
      (1 - MathUtils.smoothstep(f, 0.69, 1))
    // If the stick has already shed the incoming speed, let the body
    // come over the support foot before accelerating out of the turn.
    driveRate *= 1 + push * MathUtils.lerp(-0.86, 0.78, MathUtils.smoothstep(f, 0.24, 0.4))
    const bonus =
      push * MathUtils.smoothstep(f, 0.4, 0.6) * Math.max(0, Math.min(2.55, p.sprint - requested))
    x *= 1 + bonus / requested
    z *= 1 + bonus / requested
  }
  const reversing = x * b.vx + z * b.vz < 0
  const delta = Math.hypot(x - b.vx, z - b.vz)
  // Steering should not make a fast ground preset brake to a standstill
  // mid-jump. A released stick retains some horizontal carry.
  const rate =
    trail && !b.grounded
      ? requested === 0
        ? b.launched
          ? 5.5
          : 3.5
        : reversing
          ? 14
          : 11
      : (reverse
          ? p.braking * 1.22
          : reversing || Math.hypot(x, z) < previous
            ? brakingRate
            : driveRate) * (b.grounded ? 1 : 0.35)
  const mix = Math.min(1, (rate * dt) / (delta || 1))
  b.vx += (x - b.vx) * mix
  b.vz += (z - b.vz) * mix
  const v = speed(b)
  const angle = v > (field ? 0.001 : 0.15) ? Math.atan2(b.vx, b.vz) - b.yaw : 0
  const turn = Math.atan2(Math.sin(angle), Math.cos(angle))
  const pivot = field && b.grounded ? 1 + 1.75 * (1 - MathUtils.smoothstep(previous, 0, 3.5)) : 1
  const turning = edge?.kind === 'pivot'
  const start = edge?.kind === 'start'
  const elapsed = (b.elapsed + dt) / (edge?.duration || 1)
  let yawStep = turn * (1 - Math.exp(-dt * p.turning * pivot))
  if (trail && edge && ((start && requested > 0) || turning)) {
    // Follow the changing stick immediately, but spread a half-turn across
    // the loading step. Preserve the chosen direction at the ±π wrap.
    const deviation = targetYaw - edge.yaw - edge.turn
    const correction = requested ? Math.atan2(Math.sin(deviation), Math.cos(deviation)) : 0
    const release = MathUtils.smoothstep(elapsed, 0, turning ? 0.81 : 0.72)
    const goal =
      Math.abs(correction) > 2 ? targetYaw : edge.yaw + (edge.turn + correction) * release
    const angleToGoal = Math.atan2(Math.sin(goal - b.yaw), Math.cos(goal - b.yaw))
    yawStep = angleToGoal * (1 - Math.exp(-dt * p.turning * 3.8))
  }
  // A flick back through centre can change the target by π in one tick.
  const maxTurn = (quick ? 26 : 22) * dt
  b.yaw += trail ? MathUtils.clamp(yawStep, -maxTurn, maxTurn) : yawStep
  const groundedWeight = b.grounded ? 1 : 1 - MathUtils.smoothstep(b.flight + dt, 0, 0.103)
  b.pivot = turning ? Math.sin(Math.min(1, elapsed) * Math.PI) ** 2 * groundedWeight : 0
  const impulse = start || turning ? Math.sin(Math.min(1, elapsed) * Math.PI) : 0
  b.drive = trail && start ? impulse * groundedWeight : 0
  b.steer = trail && edge ? (impulse * edge.turn * groundedWeight) / Math.PI : 0
  b.bank += (Math.sin(turn) * Math.min(1, v / 4) - b.bank) * (1 - Math.exp(-dt * 9))
  b.lean +=
    (Math.max(-1, Math.min(1, (v - previous) / (dt * 26))) - b.lean) * (1 - Math.exp(-dt * 10))
  const gaze = requested > 0.1 ? Math.atan2(x, z) - b.yaw : 0
  b.look +=
    (Math.max(-0.8, Math.min(0.8, Math.atan2(Math.sin(gaze), Math.cos(gaze)))) - b.look) *
    (1 - Math.exp(-dt * 17))
  b.landing *= Math.exp(-dt * 12)
  b.impact += (b.landing - b.impact) * (1 - Math.exp(-dt * 23))
  const gravity = gravityFor(b.style)
  if (b.buffer > 0 && b.grace > 0) {
    b.launched = true
    b.jumpCut = false
    b.takeoffY = b.y
    b.flight = 0
    b.vy = Math.sqrt(2 * gravity * p.jump)
    b.grounded = false
    b.buffer = b.grace = 0
  }
  // A tap is a low hop. Delay release for proportionally more height.
  // Only cut once, so pressing again cannot add energy in the air.
  if (trail && b.launched && b.vy > 0 && !b.jumpHeld && !b.jumpCut) {
    const fraction = (b.flight * gravity) / Math.sqrt(2 * gravity * p.jump)
    const peak = p.jump * (0.5 + 0.5 * MathUtils.smoothstep(fraction, 0.18, 0.7))
    b.vy = Math.min(b.vy, Math.sqrt(2 * gravity * Math.max(0, peak - (b.y - b.takeoffY))))
    b.jumpCut = true
  }
  b.buffer = Math.max(0, b.buffer - dt)
  const nx = b.x + b.vx * dt,
    nz = b.z + b.vz * dt
  if (wallAt(nx, b.z) <= b.y + 0.001) b.x = nx
  else b.vx = 0
  if (wallAt(b.x, nz) <= b.y + 0.001) b.z = nz
  else b.vz = 0
  const floor = floorAt(b.x, b.z)
  b.y += b.vy * dt - 0.5 * gravity * dt * dt
  b.vy -= gravity * dt
  // Continuous terrain stays under a grounded runner on the descent.
  // A jump clears grounded before integration, so its arc remains free.
  if (b.y <= floor || (followSurface && b.grounded)) {
    if (!b.grounded) {
      b.landing = trail ? MathUtils.smoothstep(-b.vy, 1.8, 10) : Math.min(1, -b.vy / 9)
    }
    b.flight = 0
    b.launched = false
    b.y = floor
    b.vy = 0
    b.grounded = true
    b.grace = 0.1
  } else {
    // Let the trailing leg pass the supporting foot and lead the landing.
    if (b.flight === 0) {
      b.airSpeed = v
      b.lead = b.phase % tau >= Math.PI ? 1 : -1
      if (trail && !b.launched) {
        // Carry the step over the lip. Aim for the closest upcoming
        // contact to where the gait would be when it reaches the floor.
        const flight = Math.sqrt((2 * (b.y - floor)) / gravity)
        const travel = (v * flight) / strideLength(b.strideSpeed || v, b.style)
        // At a walk, step down with the foot already reaching over the
        // lip. Swapping legs during a short fall makes the feet scissor.
        const half =
          v < 2.5 && flight < 0.35
            ? Math.round(b.phase / Math.PI)
            : Math.round(b.phase / Math.PI + 2 * travel)
        b.dropPhase = Math.max(b.phase, Math.PI * half)
        b.lead = half % 2 === 0 ? 1 : -1
      }
    }
    // Change the underlying stride while the jumping pose has full weight.
    // Walking off a ledge keeps the existing stride.
    if (b.launched && b.flight < 0.11 && b.flight + dt >= 0.11 && b.vy > 0)
      b.phase = b.lead === 1 ? 0 : Math.PI
    b.flight += dt
    b.grounded = false
    b.grace = Math.max(0, b.grace - dt)
  }
  // Blend the pose through take-off before releasing its planted foot.
  if (!b.grounded && (b.flight >= 0.103 || b.transfer?.kind === 'stop')) {
    b.transfer = null
    b.steer = b.drive = b.pivot = 0
  }
  if (b.transfer) {
    b.elapsed += dt
    if (
      b.grounded &&
      b.transfer.kind === 'pivot' &&
      b.elapsed - dt < b.transfer.duration * 0.5 &&
      b.elapsed >= b.transfer.duration * 0.5
    ) {
      b.phase = b.transfer.support === 1 ? Math.PI : 0
      b.stance = -b.transfer.support
    }
    if (b.transfer.kind === 'stop') {
      const { duration, gait, stance } = b.transfer
      const f = b.elapsed / duration
      b.gait = gait * (1 - MathUtils.smoothstep(f, 0, 0.8))
      b.stance = stance
      const load =
        gait * MathUtils.smoothstep(f, 0, 0.32) * (1 - MathUtils.smoothstep(f, 0.42, 1.18))
      const effort = trail ? 0.58 + 0.32 * sprintWeight(b.strideSpeed, b.style) : 0.77
      b.brake = MathUtils.damp(b.brake, load * effort, 32, dt)
      b.leftPlant = b.rightPlant = 0
      if (f >= 1) b.transfer = null
      return
    }
    if (b.elapsed >= b.transfer.duration) b.transfer = null
  }
  // Settle with the forward foot still ahead. Keep the same side while
  // standing, and let the upper body catch up after the feet have stopped.
  if (!field && requested === 0 && previous > 0 && b.grounded) {
    const toStop = speed(b) ** 2 / (2 * p.braking)
    const stopPhase = b.phase + (tau * toStop) / strideLength(b.strideSpeed, b.style)
    b.stance = Math.cos(stopPhase + 0.47) >= 0 ? 1 : -1
  }
  const braking =
    !field && requested === 0 && b.grounded ? MathUtils.smoothstep(previous, 0, 2.4) : 0
  b.brake = MathUtils.damp(b.brake, braking, braking > b.brake ? 26 : 9, dt)
  const moving = MathUtils.smoothstep(
    speed(b),
    0,
    field
      ? Math.min(1.25, Math.max(trail ? 0.095 : 0.32, b.strideSpeed * 0.62))
      : Math.max(1.25, b.strideSpeed * 0.62),
  )
  b.gait = MathUtils.damp(b.gait, moving, 18, dt)
  const cycles = (speed(b) * dt) / strideLength(b.strideSpeed || speed(b), b.style)
  trackPlants(b, oldStrideSpeed, cycles)
  if (b.grounded) b.phase += tau * cycles
  else if (trail && !b.launched) {
    const remaining = (b.vy + Math.sqrt(b.vy ** 2 + 2 * gravity * (b.y - floor))) / gravity
    b.phase += ((b.dropPhase - b.phase) * dt) / (remaining + dt)
  }
}
