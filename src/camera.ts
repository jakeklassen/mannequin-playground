import { MathUtils, Raycaster, Vector3, type Object3D, type Camera } from 'three'
import { hillFloor } from './hills.ts'
import type { Body } from './motion.ts'

const { clamp, damp } = MathUtils
export const initialPitch = 0.27

// A critically damped axis. Integrate the step response analytically so a
// pointer packet can span multiple refreshes without changing the final angle.
function axis(initial: number) {
  let value = initial,
    velocity = 0
  return {
    reset(angle: number) {
      velocity = 0
      value = angle
      return angle
    },
    follow(target: number, dt: number, travel: number) {
      const rate = 59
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

function turnAxis() {
  let speed = 0
  return {
    reset() {
      speed = 0
    },
    travel(target: number, dt: number) {
      // Filter the turn rate more at a steady hold. Brake quickly on release
      // or reversal, and integrate the exponential over this exact interval.
      const change = target - speed
      const rate =
        target === 0
          ? 105
          : target * speed < 0
            ? 80
            : 13 + 19 * MathUtils.smoothstep(Math.abs(change), 0.045, 0.3)
      const gain = -Math.expm1(-rate * dt)
      speed += change * gain
      if (target === 0 && Math.abs(speed) < 0.00001) speed = 0
      return target * dt - (change * gain) / rate
    },
  }
}

export const defaultStickSpeed = 100
export type CameraSettings = { smooth: boolean; sensitivity: number; stickSpeed: number }

export function createOrbit() {
  const horizontal = axis(0),
    vertical = axis(initialPitch)
  const turn = turnAxis(),
    tilt = turnAxis()
  const view = { yaw: 0, pitch: initialPitch, distance: 5.1 }
  let yaw = 0,
    pitch = initialPitch,
    interval = 0,
    period = 0,
    late = false
  function recenter(angle = 0) {
    turn.reset()
    tilt.reset()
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
      turn.reset()
      tilt.reset()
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
    // Preserve magnitude after straightening the direction. Near the rim
    // every horizontal hold should request the same turn rate as the test.
    const x = steadyAxis(look.x, radius),
      y = steadyAxis(look.y, radius)
    const scale = radius ? Math.min(1, radius / 0.92) / Math.hypot(x, y) : 0
    const speed = MathUtils.degToRad(settings.stickSpeed)
    const pan = -turn.travel(x * scale, step) * speed
    const rise = clamp(pitch + tilt.travel(y * scale, step) * speed * (2 / 3), -0.08, 1.26) - pitch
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
