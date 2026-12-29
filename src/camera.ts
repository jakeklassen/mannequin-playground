import { MathUtils, Raycaster, Vector3, type Object3D, type Camera } from 'three'
import { hillFloor } from './hills.ts'
import type { Body } from './motion.ts'

const { clamp, damp } = MathUtils
export const initialPitch = 0.27

// One critically damped response for mouse displacement and stick speed.
// At a fixed frame rate, filtering velocity then integrating gives the same
// motion as integrating first and filtering the target angle.
const response = 59
const stickBrake = 160
function axis(initial: number, releaseRate = response) {
  let value = initial,
    velocity = 0
  return {
    reset(angle: number) {
      velocity = 0
      value = angle
      return angle
    },
    follow(target: number, dt: number, travel = 0) {
      const rate = target === 0 ? releaseRate : response
      const decay = Math.exp(-rate * dt)
      // The stick already supplies a filtered rate. Move both ends of the
      // spring by its travel so only pointer deltas go through this filter.
      const offset = value + travel - target
      const c = velocity + rate * offset
      value = target + (offset + dt * c) * decay
      velocity = (velocity - rate * c * dt) * decay
      return value
    },
  }
}

// At the edge of a real stick, tiny off-axis readings can pitch the
// camera throughout a horizontal pan. Ease back into diagonals gradually.
function steadyAxis(component: number, radius: number) {
  return radius ? component * MathUtils.smoothstep(Math.abs(component) / radius, 0.09, 0.27) : 0
}

export const defaultStickSpeed = 72
export type CameraSettings = { smooth: boolean; sensitivity: number; stickSpeed: number }

export function createOrbit() {
  const horizontal = axis(0),
    vertical = axis(initialPitch)
  // Brake more quickly on release to keep small aim corrections precise.
  const turn = axis(0, stickBrake),
    tilt = axis(0, stickBrake)
  const view = { yaw: 0, pitch: initialPitch, distance: 5.1 }
  let yaw = 0,
    pitch = initialPitch,
    interval = 0,
    period = 0,
    late = false
  function recenter(angle = 0) {
    turn.reset(0)
    tilt.reset(0)
    view.yaw = yaw = horizontal.reset(angle)
    view.pitch = pitch = vertical.reset(initialPitch)
  }
  function move(
    dt: number,
    look: { x: number; y: number },
    dx: number,
    dy: number,
    settings: CameraSettings,
  ) {
    if (!settings.smooth) {
      turn.reset(0)
      tilt.reset(0)
      yaw -= dx * 0.005 + look.x * dt * 3
      pitch = clamp(pitch + dy * 0.005 + look.y * dt * 2, -0.08, 1.26)
      view.yaw = horizontal.reset(yaw)
      view.pitch = vertical.reset(pitch)
      return
    }
    // Don't turn through an entire stall on the next frame. Keep one normal
    // step for a late frame, then follow a sustained drop in refresh rate.
    if (dt > 0) {
      if (period > 0 && dt > period * 1.4 && !late) late = true
      else {
        late = false
        period = Math.abs(dt - period) > period * 0.4 ? dt : period + (dt - period) * 0.08
      }
    }
    const step = dt > 0 ? period : 0
    const radius = Math.hypot(look.x, look.y)
    // Hold a constant speed at the rim even if the stick wobbles slightly.
    const x = steadyAxis(look.x, radius),
      y = steadyAxis(look.y, radius)
    const scale = radius ? Math.min(1, radius / 0.92) / Math.hypot(x, y) : 0
    const distance = MathUtils.degToRad(settings.stickSpeed) * step
    const pan = -turn.follow(x * scale, step) * distance
    const verticalSpeed = tilt.follow(y * scale, step)
    const rise = clamp(pitch + verticalSpeed * distance * (2 / 3), -0.08, 1.26) - pitch
    yaw += pan - dx * 0.005 * settings.sensitivity
    pitch = clamp(pitch + rise + dy * 0.005 * settings.sensitivity, -0.08, 1.26)
    interval = Math.abs(interval - dt) > 0.0015 ? dt : damp(interval, dt, 10, dt)
    view.yaw = horizontal.follow(yaw, interval, pan)
    view.pitch = vertical.follow(pitch, interval, rise)
  }
  return { view, move, recenter }
}

type View = ReturnType<typeof createOrbit>['view']

// The nearest intersection can move a metre as a sight line grazes a crest.
// Instead, find the minimum angle clearing the entire slope and lift the
// orbit at constant radius. Begin easing up before we hit the hard limit.
function slopeLimit(target: Vector3, sin: number, cos: number, reach: number) {
  let slope = -Infinity
  const samples = Math.ceil(reach / 0.1)
  for (let i = 1; i <= samples; i++) {
    const d = (reach * i) / samples
    const y = hillFloor(target.x + d * sin, target.z + d * cos)
    slope = Math.max(slope, (y + 0.16 - target.y) / d)
  }
  return Math.atan(slope)
}

export function createChaseCamera() {
  const target = new Vector3(),
    direction = new Vector3(),
    ray = new Raycaster()
  let lift = 0,
    distance = 0
  function reset() {
    distance = lift = 0
  }
  function follow(
    camera: Camera,
    b: Body,
    view: View,
    dt: number,
    smooth: boolean,
    obstacles: Object3D[],
  ) {
    const first = distance === 0
    if (first) {
      target.set(b.x, b.y + 1.15, b.z)
      distance = view.distance
    }
    target.x = smooth ? damp(target.x, b.x, 28, dt) : b.x
    target.z = smooth ? damp(target.z, b.z, 28, dt) : b.z
    target.y = Math.max(b.y + 0.45, damp(target.y, b.y + 1.15, 9, dt))
    const sin = Math.sin(view.yaw),
      cos = Math.cos(view.yaw)
    distance = damp(distance, view.distance, view.distance < distance ? 19 : 8, dt)
    if (b.hills) {
      const minPitch = slopeLimit(target, sin, cos, distance * Math.cos(Math.max(view.pitch, 0)))
      const deficit = minPitch - view.pitch
      const wanted = Math.max(0, deficit + 0.085) * MathUtils.smoothstep(deficit, -0.13, 0)
      lift = Math.max(0, deficit, damp(lift, wanted, wanted > lift ? 22 : 10, dt))
    } else lift = 0
    const pitch = Math.min(1.4, view.pitch + lift)
    direction.set(sin * Math.cos(pitch), Math.sin(pitch), cos * Math.cos(pitch))
    if (obstacles.length) {
      ray.set(target, direction)
      ray.far = distance + 0.22
      const hit = ray.intersectObjects(obstacles, false)[0]
      if (hit) distance = Math.min(distance, Math.max(0.38, hit.distance - 0.22))
    }
    camera.position.copy(target).addScaledVector(direction, distance)
    camera.lookAt(target)
  }
  return { reset, follow }
}
