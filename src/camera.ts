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
    follow(target: number, dt: number) {
      const rate = 59
      const decay = Math.exp(-rate * dt)
      const offset = value - target
      const c = velocity + rate * offset
      value = target + (offset + dt * c) * decay
      velocity = (velocity - rate * c * dt) * decay
      return value
    },
  }
}

export type CameraSettings = { smooth: boolean; sensitivity: number }

export function createOrbit() {
  const horizontal = axis(0),
    vertical = axis(initialPitch)
  const view = { yaw: 0, pitch: initialPitch, distance: 5.1 }
  let yaw = 0,
    pitch = initialPitch,
    interval = 0
  function recenter(angle = 0) {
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
    const { smooth, sensitivity } = settings
    const gain = smooth ? sensitivity : 1
    yaw -= (dx * 0.005 + look.x * dt * 3) * gain
    pitch = clamp(pitch + (dy * 0.005 + look.y * dt * 2) * gain, -0.08, 1.26)
    // Small variations in frame timestamps show up as uneven angular steps.
    // Filter only the response interval. Integrate stick travel with the real dt
    // above, and immediately follow large changes in refresh rate.
    interval = Math.abs(interval - dt) > 0.0015 ? dt : damp(interval, dt, 10, dt)
    view.yaw = smooth ? horizontal.follow(yaw, interval) : horizontal.reset(yaw)
    view.pitch = smooth ? vertical.follow(pitch, interval) : vertical.reset(pitch)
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
