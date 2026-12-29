import { MathUtils, Quaternion, Vector3, type Object3D } from 'three'
import { hillGradient } from './hills.ts'
import { pace } from './gait.ts'
import { surface, speed, step, type Body, type Tuning } from './motion.ts'

const { smoothstep, lerp } = MathUtils
export const target = { x: 2.85, z: -1.55, radius: 0.32 }
export const reach = 0.96
export const seated = 0.72
export const attackLengths = [0.48, 0.46, 0.66]
export const equipment = (held = false) => ({
  held,
  carry: 0,
  stow: 0,
  sprintTime: 0,
  onBack: false,
  backGrip: new Vector3(),
  backRotation: new Quaternion(),
  shield: new Vector3(),
  shieldRotation: new Quaternion(),
  swordRotation: new Quaternion(),
  x: 0.965,
  y: 0,
  z: 1.85,
  yaw: 1.725,
  sheath: 0,
  action: 'idle' as 'idle' | 'pickup' | 'drop' | 'attack',
  elapsed: 0,
  attack: false,
  interact: false,
  stage: 0,
  queued: 0,
  struck: false,
  hits: 0,
  hitAge: 10,
  hitYaw: 0,
  hitStrength: 0,
  pause: 0,
  aim: 0,
  from: null as Pose | null,
  grip: new Vector3(),
  direction: new Vector3(),
  contact: new Vector3(),
  lastGrip: new Vector3(),
  lastEdge: new Vector3(),
})
export type Equipment = ReturnType<typeof equipment>
export function nearby(a: Equipment, b: Body) {
  return (
    !a.held && b.grounded && Math.abs(a.y - b.y) < 0.16 && Math.hypot(b.x - a.x, b.z - a.z) < 1.5
  )
}
function strike(a: Equipment, b: Body, stage: number, x: number, z: number) {
  a.from = stage ? actionPose(a, b) : null
  a.action = 'attack'
  a.stage = stage
  a.elapsed = 0
  a.struck = false
  // A directed attack follows the stick. With no input, favour a nearby
  // target in front so that a combo can be played from a standstill.
  const dx = target.x - b.x,
    dz = target.z - b.z
  const angle = Math.atan2(dx, dz)
  const aim = Math.hypot(x, z) > 0.65 ? Math.atan2(x, z) : b.yaw
  a.aim = Math.hypot(dx, dz) < 2.25 && Math.cos(aim - angle) > 0.58 ? angle : aim
}

// Keep the carry cycle on simulation time. Briefly crossing neutral on a
// reversal or letting the trigger flutter should not repeatedly draw the weapon.
function updateCarry(a: Equipment, b: Body, request: number, sprint: number, dt: number) {
  const v = speed(b),
    jog = pace(b.style).run
  const free = a.action === 'idle' && a.held
  const reversing = b.transfer?.kind === 'pivot'
  const fast =
    sprint > (a.onBack ? 0.22 : 0.35) &&
    request > jog + 0.32 &&
    (v > jog + 0.32 || (a.onBack && reversing))
  if (!free) {
    a.sprintTime = 0
    a.onBack = false
  } else if (b.grounded) {
    const changing = a.onBack ? !fast : fast
    a.sprintTime = changing ? a.sprintTime + dt : 0
    if (a.sprintTime >= (a.onBack ? 0.145 : 0.058)) {
      a.onBack = !a.onBack
      a.sprintTime = 0
    }
  }
  a.stow = MathUtils.clamp(a.stow + dt * (a.onBack ? 1 / 0.57 : free ? -1 / 0.47 : -1 / 0.24), 0, 1)
  const load =
    free && b.grounded ? smoothstep(reversing ? Math.max(request, v) : v, 0.45, jog * 0.73) : 0
  a.carry += MathUtils.clamp(load - a.carry, -dt / (free ? 0.2 : 0.13), dt / 0.18)
}
export function tickPlayer(
  b: Body,
  a: Equipment,
  x: number,
  z: number,
  tune: Tuning,
  dt: number,
  sprint = 0,
) {
  a.hitAge += dt
  const busy = a.action !== 'idle'
  if (b.grounded && !busy && !b.buffer) {
    if (a.interact && (a.held || nearby(a, b))) {
      a.action = a.held ? 'drop' : 'pickup'
      a.elapsed = 0
      a.aim = a.held ? b.yaw : Math.atan2(a.x - b.x, a.z - b.z) + 0.48
      if (a.held) {
        // Choose a supported surface in front, even beside a wall.
        for (const d of [0.55, 0.27, 0]) {
          const px = b.x + d * Math.sin(b.yaw - 0.48),
            pz = b.z + d * Math.cos(b.yaw - 0.48)
          const ground = surface(b)(px, pz)
          if (
            Math.max(Math.abs(px), Math.abs(pz)) > 20 ||
            Math.abs(ground - b.y) > 0.145 ||
            Math.hypot(px - target.x, pz - target.z) < 0.5
          )
            continue
          a.x = px
          a.y = ground
          a.z = pz
          a.yaw = b.yaw - 0.48
          if (b.hills) {
            // Lay the blade along the contour, clear of the uphill face.
            const slope = hillGradient(px, pz)
            if (Math.hypot(slope.x, slope.z) > 0.03) a.yaw = Math.atan2(slope.z, -slope.x)
          }
          break
        }
      }
    } else if (a.attack && a.held) strike(a, b, 0, x, z)
  } else if (a.action === 'attack' && a.attack) {
    a.queued = Math.min(2 - a.stage, a.queued + 1)
  }
  a.interact = a.attack = false
  if (a.pause > 0) {
    a.pause = Math.max(0, a.pause - dt)
    return
  }
  if (a.action !== 'idle') {
    // Begin the windup immediately but leave time for the blade to clear
    // the shoulder before the first hit window.
    a.elapsed += a.action === 'attack' && a.stow > 0 ? dt * 0.55 : dt
    if (a.action === 'attack') {
      const f = a.elapsed / attackLengths[a.stage]
      if (a.queued && f >= 0.72) {
        a.queued--
        strike(a, b, a.stage + 1, x, z)
      } else if (f >= 1) a.action = 'idle'
    } else {
      if (a.elapsed >= 0.27) a.held = a.action === 'pickup'
      if (a.elapsed >= 0.56) a.action = 'idle'
    }
  }
  const locked = a.action !== 'idle'
  if (locked) {
    // Plant the feet for the swing. Let a late jump press buffer during recovery.
    if (a.action !== 'attack' || a.elapsed < attackLengths[a.stage] - 0.1) b.buffer = 0
    x = z = 0
    // Take a short approach step when interacting at the edge of reach.
    if (a.action === 'pickup' && a.elapsed < 0.2) {
      const dx = a.x - b.x,
        dz = a.z - b.z,
        d = Math.hypot(dx, dz)
      if (d > 0.65) {
        const rate = Math.min(3, (d - 0.56) * 10) / d
        x = dx * rate
        z = dz * rate
      }
    }
  }
  step(b, x, z, tune, dt)
  updateCarry(a, b, Math.hypot(x, z), sprint, dt)
  if (locked) {
    if (a.action === 'pickup' && a.elapsed < 0.21 && Math.hypot(a.x - b.x, a.z - b.z) > 0.25)
      a.aim = Math.atan2(a.x - b.x, a.z - b.z) + 0.48
    const turn = a.aim - b.yaw
    b.yaw += MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -16 * dt, 16 * dt)
  }
  if (!b.grounded && locked) {
    a.action = 'idle'
    a.queued = 0
  }
  const dx = b.x - target.x,
    dz = b.z - target.z,
    d = Math.hypot(dx, dz)
  if (b.y < 1.52 && d < 0.67) {
    const nx = d ? dx / d : 0,
      nz = d ? dz / d : 1
    b.x = target.x + 0.67 * nx
    b.z = target.z + 0.67 * nz
    const inward = Math.min(0, b.vx * nx + b.vz * nz)
    b.vx -= nx * inward
    b.vz -= nz * inward
  }
}

type Pose = {
  arm: number
  forearm: number
  yaw: number
  pitch: number
  twist: number
  crouch: number
  tilt: number
  load: number
  guard: number
  grip: number
  weight: number
  sweep: number
}
export type ActionPose = ReturnType<typeof actionPose>
function carry(b: Body): Pose {
  const swing = Math.cos(b.phase) * b.gait * 0.15
  return {
    arm: 0.08 + swing,
    forearm: -0.93 + swing,
    yaw: -0.32,
    pitch: 0.54 - swing,
    twist: 0.05,
    crouch: 0,
    tilt: 0,
    load: 0,
    guard: 0,
    grip: 1,
    weight: 1,
    sweep: 0,
  }
}
function blend(a: Pose, b: Pose, t: number): Pose {
  const out = { ...a }
  for (const k of Object.keys(out) as (keyof Pose)[]) out[k] = lerp(a[k], b[k], t)
  return out
}
function cut(stage: number, f: number): Pose {
  const overhead = stage === 2
  const side = stage === 1 ? -1 : 1
  const arc = smoothstep(f, 0.29, 0.67)
  const chest = smoothstep(f, 0.17, 0.58)
  const extension = Math.sin(Math.PI * arc)
  return {
    yaw: overhead ? 0.15 : side * lerp(-1.55, 1.28, arc),
    pitch: overhead ? lerp(1.27, -0.67, arc) : lerp(0.35, -0.28, arc) * side,
    arm: overhead ? lerp(-2.69, -0.81, arc) : -0.86 - 0.44 * extension,
    forearm: overhead ? lerp(-3.17, -1.29, arc) : -1.73 - 0.18 * side * (1 - 2 * arc),
    twist: overhead ? lerp(-0.59, 0.49, chest) : side * lerp(-0.96, 0.97, chest),
    crouch: overhead ? 0.028 + 0.115 * arc : 0.065 + 0.026 * extension,
    tilt: overhead ? lerp(-0.14, 0.48, chest) : 0.19 + 0.1 * extension,
    load: lerp(-0.055, overhead ? 0.092 : 0.072, chest),
    guard: 1,
    grip: 1,
    weight: 1,
    sweep: extension,
  }
}
export function actionPose(a: Equipment, b: Body): Pose | null {
  if (a.action === 'idle' && !a.held) return null
  const idle = carry(b)
  if (a.action === 'idle') {
    idle.weight = 1 - smoothstep(a.stow, 0.56, 1)
    return idle
  }
  if (a.action === 'attack') {
    const f = a.elapsed / attackLengths[a.stage]
    const start = a.from ?? idle
    const swing = blend(start, cut(a.stage, f), smoothstep(f, 0, 0.29))
    return blend(swing, idle, smoothstep(f, 0.72, 1))
  }
  const down = a.action === 'pickup'
  const t = down ? a.elapsed : 0.56 - a.elapsed
  const reachDown = smoothstep(t, 0, 0.27) * (1 - smoothstep(t, 0.3, 0.56))
  const grip = smoothstep(t, 0.225, 0.31)
  return {
    ...blend(
      idle,
      {
        ...idle,
        arm: -0.13,
        forearm: -0.21,
        twist: 0.22,
        tilt: 1.37,
        crouch: 0.415,
        guard: 0.3,
        pitch: 0.09,
      },
      reachDown,
    ),
    grip,
    weight: Math.max(reachDown, grip),
  }
}

// Both pieces share a single pickup and drop. The world marker is the
// hilt. The shield rests face up, beside the left hand of the kneeling pose.
export type WeaponPose = Pick<Pose, 'grip' | 'sweep'> | Pose
export const handGrip = new Vector3(-0.088, -0.043, 0)
export const gripHeight = 0.065
const up = new Vector3(0, 1, 0)
const hilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
const groundRotation = new Quaternion(),
  flatFacing = new Quaternion(),
  normal = new Vector3(),
  offset = new Vector3()
function restEquipment(a: Equipment, b: Body, grip: number) {
  const { x, y, z, yaw } = a
  const floor = surface(b)
  const sx = x + 0.61 * Math.cos(yaw + 0.48) - 0.075 * Math.sin(yaw + 0.48)
  const sz = z - 0.61 * Math.sin(yaw + 0.48) - 0.075 * Math.cos(yaw + 0.48)
  const slope = b.hills ? hillGradient(sx, sz) : { x: 0, z: 0 }
  normal.set(-slope.x, 1, -slope.z).normalize()
  const height = b.hills ? floor(sx, sz) : y
  offset.set(sx, height, sz).addScaledVector(normal, 0.085)
  a.shield.lerp(offset, 1 - grip)
  groundRotation.setFromUnitVectors(offset.set(0, 0, 1), normal)
  groundRotation.multiply(
    flatFacing.setFromAxisAngle(offset.set(0, 0, 1), yaw + 0.48 + Math.PI / 2),
  )
  a.shieldRotation.slerp(groundRotation, 1 - grip)
  a.grip.lerp(offset.set(x, y + gripHeight, z), 1 - grip)
  groundRotation.setFromAxisAngle(up, yaw).multiply(hilt)
  a.swordRotation.slerp(groundRotation, 1 - grip)
}

export function placeWeapon(a: Equipment, b: Body, pose: WeaponPose | null, wrist: Object3D) {
  a.lastGrip.copy(a.grip)
  a.lastEdge.copy(a.direction)
  const grip = pose?.grip ?? 0
  a.sheath = grip
  wrist.localToWorld(a.grip.copy(handGrip))
  wrist.getWorldQuaternion(a.swordRotation).multiply(hilt)
  if (grip < 1) restEquipment(a, b, grip)
  if (a.stow >= seated) {
    a.grip.copy(a.backGrip)
    a.swordRotation.copy(a.backRotation)
  }
  a.direction.copy(up).applyQuaternion(a.swordRotation)
  // Resolve hits against the visible edge once per strike.
  if (a.action !== 'attack' || a.struck || !pose || pose.sweep < 0.22) return
  // A fast cut can cross the entire pad between two simulation ticks.
  // Subdivide the arc, keeping the physical blade length for each sample.
  const steps = Math.max(1, Math.ceil(a.lastEdge.distanceTo(a.direction) / 0.18))
  for (let i = 1; i <= steps; i++) {
    const from = offset.lerpVectors(a.lastGrip, a.grip, i / steps)
    const edge = normal.lerpVectors(a.lastEdge, a.direction, i / steps).normalize()
    const dx = target.x - from.x,
      dz = target.z - from.z
    const t = MathUtils.clamp(
      (dx * edge.x + dz * edge.z) / Math.max(0.00001, edge.x * edge.x + edge.z * edge.z),
      0,
      reach,
    )
    const h = from.y + t * edge.y
    if (
      h >= 0.46 &&
      h <= 1.62 &&
      Math.hypot(dx - t * edge.x, dz - t * edge.z) <= target.radius + 0.055
    ) {
      a.contact.copy(from).addScaledVector(edge, t)
      break
    }
    if (i === steps) return
  }
  a.struck = true
  a.hits++
  a.hitAge = 0
  a.hitStrength = a.stage === 2 ? 1 : 0.61
  a.hitYaw = b.yaw + (a.stage === 2 ? 0 : a.stage === 0 ? 0.73 : -0.73)
  a.pause = a.stage === 2 ? 0.065 : 0.032
}
