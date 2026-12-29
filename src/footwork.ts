import { MathUtils } from 'three'
import {
  footPath,
  roll,
  runWeight,
  sprintWeight,
  stanceFraction,
  strideLength,
  strikeDistance,
  tau,
} from './gait.ts'
import type { Body } from './locomotion.ts'

const { lerp, smoothstep } = MathUtils
type Foot = ReturnType<typeof footPath> & {
  side?: number
  twist?: number
  plantX?: number
  weight?: number
}

// Capture the displayed pose at an input edge. Stored takes can be scrubbed
// in either direction, so never advance a foot from the previous render.
export type Transfer = {
  kind: 'start' | 'stop' | 'pivot'
  yaw: number
  turn: number
  stop: number
  push: number
  left: Foot
  right: Foot
  x: number
  z: number
  support: number
  gait: number
  stance: number
  duration: number
}

function rest(stance: number, offset = 0) {
  return { z: 0.102 * stance + offset, y: 0.0945, pitch: 0 }
}

function blend(a: Foot, b: Foot, t: number) {
  return { y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), pitch: lerp(a.pitch, b.pitch, t) }
}

// In stance, foot travel is strikeDistance - phase * strideLength.
// When changing gait, conserve that point on the ground at the current
// phase. Phase advance already accounts for the body's actual travel.
export function trackPlants(b: Body, previous: number, cycles: number) {
  if (!b.grounded || b.style === 'Classic' || b.gait < 0.05 || b.transfer) {
    b.leftPlant = b.rightPlant = 0
    return
  }
  const v = b.strideSpeed
  if (previous === v && !b.leftPlant && !b.rightPlant) return
  const reachChange = strikeDistance(previous, b.style) - strikeDistance(v, b.style)
  const strideChange = strideLength(v, b.style) - strideLength(previous, b.style)
  const stance = Math.max(stanceFraction(v, b.style), stanceFraction(previous, b.style))
  const track = (t: number, offset: number) => {
    if (t + cycles >= 1) return 0
    if (t > stance) return offset
    return MathUtils.clamp(offset + reachChange + t * strideChange, -0.24, 0.24)
  }
  b.leftPlant = track((b.phase / tau) % 1, b.leftPlant)
  b.rightPlant = track((b.phase / tau + 0.5) % 1, b.rightPlant)
}

export function groundFoot(b: Body, sign: number, previousRun = false): Foot {
  const v = b.strideSpeed || Math.hypot(b.vx, b.vz)
  const t = (b.phase / tau + (sign < 0 ? 0.5 : 0)) % 1
  const edge = b.transfer
  const idle = rest(sign * b.stance, b.style !== 'Classic' ? b.stanceOffset : 0)
  if (!edge) {
    const foot = footPath(t, v, b.style)
    const offset = sign === 1 ? b.leftPlant : b.rightPlant
    if (offset && b.style !== 'Classic') {
      const stance = stanceFraction(v, b.style)
      // A shortening stride can move a supporting foot beyond the
      // knee's reach. Let the heel release as it passes behind the hip.
      const reach = offset < 0 ? smoothstep(foot.z, -0.22, 0.075) : 1
      foot.z += offset * reach * (1 - smoothstep(t, stance, lerp(stance, 1, 0.72)))
    }
    return blend(idle, foot, b.gait)
  }

  const from = sign === 1 ? edge.left : edge.right
  const support = sign === edge.support
  const travel = (b.z - edge.z) * Math.cos(b.yaw) + (b.x - edge.x) * Math.sin(b.yaw)
  const f = b.elapsed / edge.duration
  const trail = b.style === 'Trail'
  const arcSize = Math.abs(edge.turn) / Math.PI
  if (edge.kind === 'pivot') {
    // Brake on one foot. Reproject its contact from the incoming heading
    // as the pelvis turns, then step onto the other foot for push-off.
    const phase = Math.sin(Math.PI * f) ** 2
    const delta = b.yaw - edge.yaw
    const dx = b.x - edge.x,
      dz = b.z - edge.z
    const along = dz * Math.cos(edge.yaw) + dx * Math.sin(edge.yaw)
    const across = dx * Math.cos(edge.yaw) - dz * Math.sin(edge.yaw)
    const load = smoothstep(f, 0, 0.31)
    const launch = support ? smoothstep(f, 0.54, 0.96) : smoothstep(f, 0.51, 0.74 - 0.1 * edge.push)
    const anchor = { ...from, z: from.z - along }
    // For a diagonal cut the inside foot needs room to stay on its
    // own side of the centre line as the body turns across it.
    const inside = sign * edge.turn > 0
    const z = edge.stop + (inside ? -0.065 : 0.125) - along
    const x = sign * (inside ? 0.119 : 0.025) - across
    const locked = {
      z: 0.026 + MathUtils.clamp(z * Math.cos(delta) + x * Math.sin(delta), -0.35, 0.35),
      y: 0.095,
      pitch: 0,
    }
    const place = smoothstep(f, 0.24, 0.64)
    const step = {
      z: lerp(-0.125, 0.175, place),
      y: lerp(0.224, 0.095, place),
      pitch: 0.48 * (1 - place),
    }
    const target = blend(idle, footPath(t, v, b.style), b.gait)
    const foot = blend(blend(anchor, support ? locked : step, load), target, launch)
    foot.y = Math.max(foot.y, roll(foot.pitch).y - 0.003)
    // When a quick cut interrupts a planted step, pick up the shoe
    // briefly to place it at the new anchor instead of dragging it.
    if (support && edge.push) {
      const adjust = smoothstep(Math.abs(from.z - edge.stop - 0.15), 0.05, 0.28)
      foot.y += 0.048 * edge.push * adjust * 4 * load * (1 - load)
    }
    const plantX = x * Math.cos(delta) - z * Math.sin(delta)
    return {
      ...foot,
      side: support ? 0 : sign * 0.092 * phase * (1 - launch),
      plantX,
      weight: support ? load * (1 - launch) : 0,
      twist: (support ? -0.42 : 0.44) * phase * Math.sign(edge.turn),
    }
  }
  if (edge.kind === 'start') {
    // Match the looping pose as a running start hands off to the first stride.
    const walkBlend = v < 0.32 ? b.gait : smoothstep(b.gait, 0, 0.8)
    const run = trail && !previousRun ? runWeight(v, b.style) : 0
    const target = blend(idle, footPath(t, v, b.style), lerp(walkBlend, b.gait, run))
    const angle = b.yaw - edge.yaw
    const lateral = sign * 0.116
    const across = (b.x - edge.x) * Math.cos(b.yaw) - (b.z - edge.z) * Math.sin(b.yaw)
    const lock = trail && support ? 1 - smoothstep(Math.abs(angle), 0.36, 1.68) : 0
    const localZ = 0.026 + (from.z - 0.026) * Math.cos(angle) + lateral * Math.sin(angle)
    const planted = { ...from, z: lerp(from.z, localZ, lock) - travel }
    const foot = blend(planted, target, smoothstep(f, 0, support ? 1 : 0.85))
    if (!support && edge.gait < 0.3) {
      // Start the swing at the standing shoe, even though the looping
      // stride would still have its toes much farther behind the body.
      const lift = Math.sin(Math.PI * f) ** 2
      foot.z = lerp(foot.z, Math.max(foot.z, planted.z), 1 - smoothstep(f, 0.56, 1))
      foot.y = Math.max(foot.y, roll(foot.pitch).y - 0.003) + 0.028 * lift * b.gait
    }
    if (trail) {
      const shift =
        lateral * Math.cos(angle) - (from.z - 0.026) * Math.sin(angle) - across - lateral
      const release = 1 - smoothstep(f, 0, 1)
      const turnStep = arcSize * Math.sin(f * Math.PI) ** 2
      foot.y = Math.max(foot.y, roll(foot.pitch).y - 0.003)
      if (!support) foot.y += turnStep * 0.034
      return {
        ...foot,
        side: support
          ? MathUtils.clamp(shift * release * lock, -0.065, 0.115)
          : sign * turnStep * 0.086,
        twist: support ? -angle * release * lock : Math.sign(edge.turn) * turnStep * 0.54,
      }
    }
    return foot
  }
  // Unroll onto the sole while the body passes over the planted foot.
  // The other foot closes first. Only then may this foot adjust its stance.
  const to = rest(sign * edge.stance, b.stanceOffset)
  const runStop = trail && !previousRun ? runWeight(v, b.style) : 0
  const flatten = smoothstep(f, 0, lerp(0.16, 0.3, runWeight(v, b.style)) - runStop * 0.085)
  const base = roll(from.pitch)
  const anchor = from.z - base.z - edge.stop
  // Let the heel rise if the last loaded leg is behind the body.
  const trailing = support ? runStop * smoothstep(-anchor, 0.13, 0.38) : 0
  const sole = roll(lerp(from.pitch, trailing * 0.94, flatten))
  const planted = {
    y: lerp(from.y - base.y, -0.003, flatten) + sole.y,
    pitch: sole.pitch,
    z: from.z - travel + sole.z - base.z,
  }
  if (runStop && support) {
    // When release catches a foot mid-flight, land within leg reach.
    // Subtract remaining braking travel before fixing the contact point.
    const airborne = smoothstep(from.y - base.y, 0, 0.05)
    const adjust = MathUtils.clamp(anchor, -0.31, 0.17) - anchor
    planted.z += adjust * airborne * runStop * flatten
  }
  const u = support ? smoothstep(f, 0.6, 1) : smoothstep(f, 0.13, 0.6)
  const foot = blend(support ? planted : { ...from, z: from.z - travel }, to, u)
  const arc = 4 * u * (1 - u)
  const amount = support ? smoothstep(Math.abs(planted.z - to.z), 0.012, 0.11) : 1
  const weight = arc * amount * edge.gait
  foot.pitch += 0.19 * weight * (1 - u)
  foot.y = Math.max(roll(foot.pitch).y - 0.003, foot.y) + (support ? 0.034 : 0.056) * weight
  return foot
}

export function beginTransfer(
  b: Body,
  kind: Transfer['kind'],
  v: number,
  stoppingDistance: number,
  turn = 0,
  push = 0,
) {
  const left = groundFoot(b, 1),
    right = groundFoot(b, -1)
  const run = runWeight(kind === 'stop' ? b.strideSpeed : v, b.style)
  const sprint = sprintWeight(b.strideSpeed, b.style)
  const trail = b.style === 'Trail'
  const angle = Math.abs(turn) / Math.PI
  let support = b.stance,
    stance = b.stance
  if (kind === 'pivot') {
    // Prefer a weight-bearing foot near the front when both are close.
    support = left.z - 1.6 * left.y >= right.z - 1.6 * right.y ? 1 : -1
    if (Math.abs(turn) > Math.PI - 0.12) turn = -support * Math.PI
  } else if (kind === 'start') {
    if (trail && angle > 0.28 && b.gait < 0.3) support = -Math.sign(turn)
    // Lead with the back foot. Start partway into support, where the
    // standing foot already lies, instead of stretching out to heel strike.
    if (b.gait < 0.3) {
      const start = support === 1 ? left : right
      const phase = (strikeDistance(v, b.style) - start.z) / strideLength(v, b.style)
      b.phase = ((support === 1 ? 0 : 0.5) + MathUtils.clamp(phase, 0, 0.21)) * tau
    }
  } else {
    const phase = (b.phase / tau) % 1
    support = phase < 0.5 ? 1 : -1
    // Once the swing foot has passed the ankle, finish that step.
    // Trying to stop on the receding foot here would overextend the knee.
    const handoff = Math.min(0.305, 0.8 * stanceFraction(b.strideSpeed, b.style))
    if (phase % 0.5 > handoff) support *= -1
    const foot = support === 1 ? left : right
    const position = foot.z - roll(foot.pitch).z - stoppingDistance
    if (b.gait > 0.35) {
      stance = position >= 0 ? support : -support
      // Allow the resting pair to settle a few cm either side of center,
      // preserving contact rather than always sliding to a fixed idle pose.
      b.stanceOffset = MathUtils.clamp(position - support * stance * 0.102, -0.055, 0.055)
    }
  }
  let duration = kind === 'start' ? lerp(0.22, 0.135, run) : lerp(0.39, 0.32, run)
  if (trail) {
    if (kind === 'pivot') duration = 0.28 + 0.035 * sprint - 0.028 * push
    else if (kind === 'start') duration = lerp(0.218, 0.146, run) + 0.088 * angle
    else duration = lerp(1 / 3, 8 / 30, run) + 0.134 * sprint
  }
  b.transfer = {
    kind,
    yaw: b.yaw,
    turn,
    stop: stoppingDistance,
    push,
    left,
    right,
    x: b.x,
    z: b.z,
    gait: b.gait,
    support,
    stance,
    duration,
  }
  b.elapsed = 0
}
