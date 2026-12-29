import { Euler, MathUtils, Quaternion, Vector3, type Object3D } from 'three'
import { roll as rollFoot } from './gait.ts'
import type { Body } from './locomotion.ts'

// The nominal Quick reversal path in mm at 120 Hz. Subtract the original
// travel from the authored keys so only the controller moves the player.
const travel = [
  0, 39, 74, 105, 132, 155, 175, 191, 203, 211, 215, 216, 212, 201, 182, 154, 119, 76, 24, -35,
  -103, -169, -234, -296, -355, -411, -463, -513, -560, -606, -653, -699, -745, -792, -838, -884,
  -931, -977, -1023, -1069, -1116, -1162, -1208, -1255, -1301, -1347, -1394,
]
const up = new Vector3(0, 1, 0)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
// One right-hand cut at a particular incoming stride phase. Time is in
// 120 Hz simulation ticks after the reversal. Distances are centimetres
// from the root on the input frame. +Z is the approach, +X anatomical left.
const radians = Math.PI / 180
const { smoothstep } = MathUtils
function sampleKeys(t: number, rows: number[][]) {
  let i = 0
  while (i < rows.length - 2 && t > rows[i + 1][0]) i++
  const a = rows[i],
    b = rows[i + 1],
    dt = b[0] - a[0],
    u = MathUtils.clamp((t - a[0]) / dt, 0, 1)
  // Monotone Hermite tangents keep each planted interval completely still.
  function tangent(row: number, k: number) {
    if (!row || row === rows.length - 1) return 0
    const a = rows[row - 1],
      b = rows[row],
      c = rows[row + 1]
    const p = (b[k] - a[k]) / (b[0] - a[0]),
      q = (c[k] - b[k]) / (c[0] - b[0])
    return p * q > 0 ? (2 * p * q) / (p + q) : 0
  }
  return a
    .map(
      (v, k) =>
        v +
        (b[k] - v) * u * u * (3 - 2 * u) +
        dt * u * (1 - u) * ((1 - u) * tangent(i, k) - u * tangent(i + 1, k)),
    )
    .slice(1)
}
const vector = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)
const rotation = (x: number, y: number, z: number) =>
  new Quaternion().setFromEuler(new Euler(x * radians, y * radians, z * radians, 'YXZ'))
const worldPoint = (bone: Object3D) => bone.getWorldPosition(vector())
const worldRotation = (bone: Object3D) => bone.getWorldQuaternion(new Quaternion())
function setWorld(bone: Object3D, q: Quaternion) {
  bone.quaternion.copy(worldRotation(bone.parent!).invert()).multiply(q)
}
function aimLeg(
  upper: Object3D,
  shin: Object3D,
  foot: Object3D,
  ankle: Vector3,
  pole: number,
  shoe: Quaternion,
) {
  const start = worldPoint(upper)
  const axis = ankle.clone().sub(start)
  const a = shin.position.length(),
    b = foot.position.length()
  const dist = MathUtils.clamp(axis.length(), Math.abs(a - b) + 0.002, a + b - 0.005)
  axis.normalize()
  const bend = vector(Math.sin(pole * radians), 0, Math.cos(pole * radians))
  bend.addScaledVector(axis, -bend.dot(axis)).normalize()
  const along = (dist * dist + a * a - b * b) / (2 * dist)
  const thigh = axis
    .clone()
    .multiplyScalar(along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)))
  const calf = axis.multiplyScalar(dist).sub(thigh)
  function line(bone: Object3D, rest: Vector3, dir: Vector3) {
    const yaw = rotation(0, pole, 0)
    const normal = rest.clone().normalize().applyQuaternion(yaw)
    const swing = new Quaternion().setFromUnitVectors(normal, dir.normalize())
    setWorld(bone, swing.multiply(yaw))
  }
  line(upper, shin.position, thigh)
  line(shin, foot.position, calf)
  setWorld(foot, shoe)
}

export type TurnInput = { x: number; z: number }

export function createPlantTurn(scene: Object3D) {
  const bones = new Map<string, Object3D>()
  const saved: { bone: Object3D; rotation: Quaternion; last: Quaternion }[] = []
  scene.traverse((bone) => {
    if (bone.type !== 'Bone') return
    bones.set(bone.name.replace('QuickRigCharacter_', ''), bone)
    saved.push({ bone, rotation: new Quaternion(), last: new Quaternion() })
  })
  const hips = bones.get('Hips')!
  const rest = new Vector3()
  // Cache the last visible pose for interrupted turns. Its yaw is relative
  // to the world, even when the controller takes the other route around π.
  const lastPosition = new Vector3()
  const yawChange = new Quaternion()
  let lastYaw = 0,
    lastClose = 0,
    retained = 1,
    carry = false,
    hasPose = false
  let changed = false
  function restore() {
    if (!changed) return
    hips.position.copy(rest)
    for (const { bone, rotation } of saved) bone.quaternion.copy(rotation)
    changed = false
  }
  let t = 46,
    fade = 0,
    flip = 1,
    approach = 0,
    steer = 0
  const brakeAnchor = new Vector3(),
    exitAnchor = new Vector3()
  const frame = new Quaternion()
  const joint = (name: string) =>
    bones.get(
      flip === 1
        ? name
        : name.startsWith('Left')
          ? 'Right' + name.slice(4)
          : name.startsWith('Right')
            ? 'Left' + name.slice(5)
            : name,
    )!
  function reset() {
    restore()
    t = 46
    fade = 0
    hasPose = carry = false
  }
  function tick(
    b: Body,
    input: TurnInput | undefined,
    phase: number,
    velocity: number,
    dt: number,
  ) {
    const edge = b.transfer
    const moving = input && Math.hypot(input.x, input.z) > 0.35 && b.grounded && b.style === 'Trail'
    // A thumbstick can pass through neutral before the opposing sample.
    // Use the controller's remembered run and the incoming animation phase.
    if (
      moving &&
      edge?.kind === 'pivot' &&
      b.elapsed <= dt + 1e-6 &&
      (velocity > 2.8 || edge.push > 0.15) &&
      Math.abs(edge.turn) > 2.3
    ) {
      carry = t < 46 && hasPose
      if (!carry) hasPose = false
      retained = 1
      t = 0
      fade = 0
      approach = edge.yaw
      steer = wrap(edge.turn - Math.PI)
      // In the gameplay loops the feet pass each other near phases 0.15 and 0.65.
      flip = Math.cos((phase + 0.1) * 2 * Math.PI) >= 0 ? 1 : -1
    } else if (t < 46) {
      const delta = moving ? wrap(Math.atan2(input.x, input.z) - approach - Math.PI) : 0
      if (fade || !moving || Math.abs(delta) > 1.05 || Math.abs(delta - steer) > 0.85) {
        // Once interrupted, fade the current pose. No delayed push-off.
        if (!fade) retained = 1
        fade++
        if (!hasPose || fade >= 14) reset()
        return
      }
      steer = MathUtils.damp(steer, delta, 32, dt)
      t++
    }
    if (t >= 46) return
    frame.setFromAxisAngle(up, approach + steer * smoothstep(t, 7, 32))
    // Remember contact positions on physics ticks, even if a display
    // frame skips over the strike. Only the free foot follows the root.
    if (t === 5) brakeAnchor.copy(point(b, 0.14, 0, 0.37))
    if (t === 12) exitAnchor.copy(point(b, -0.18, 0, -0.19))
    // Match the outgoing jog while the underlying cycle is fully covered.
    if (t === 19) return flip === 1 ? 0.63 : 0.13
  }
  function point(b: Body, x: number, y: number, z: number) {
    const p = vector(flip * x, y, z - travel[t] / 1000).applyQuaternion(frame)
    return p.set(p.x + b.x, p.y + b.y, p.z + b.z)
  }
  function orient(x: number, y: number, z: number) {
    return rotation(x, flip * y, flip * z).premultiply(frame)
  }
  function apply(b: Body) {
    if ((t === 0 && !carry) || t >= 46) return 0
    for (const { bone, rotation } of saved) rotation.copy(bone.quaternion)
    rest.copy(hips.position)
    changed = true
    let close = fade ? 0 : pose(b)
    if (fade || carry) {
      // Decay the already-rendered contribution. Repeated renders in one
      // tick keep the identical pose, and skipped ticks advance the fade.
      const next = fade ? 1 - smoothstep(fade, 0, 14) : 1 - smoothstep(t, 0, 6)
      const amount = next / retained
      yawChange.setFromAxisAngle(up, lastYaw - b.yaw)
      hips.position.lerp(lastPosition.applyQuaternion(yawChange), amount)
      for (const { bone, last } of saved) {
        if (bone === hips) last.premultiply(yawChange)
        bone.quaternion.slerp(last, amount)
      }
      close = MathUtils.lerp(close, lastClose, amount)
      retained = next
      if (!next) carry = false
    }
    for (const { bone, last } of saved) last.copy(bone.quaternion)
    lastPosition.copy(hips.position)
    lastYaw = b.yaw
    lastClose = close
    hasPose = true
    scene.updateMatrixWorld(true)
    return close
  }
  function pose(b: Body) {
    const key = (rows: number[][]) => sampleKeys(t, rows)
    const weight = smoothstep(t, 0, 6) * (1 - smoothstep(t, 32, 46))
    // Carry the pelvis into the plant, sink onto the outside foot and pass
    // inside the support line before accelerating out on the other leg.
    const [x, y, z, pitch, heading, bank] = key([
      [0, 1, 80, -5, 6, 0, 6],
      [3, 2, 73, 4, 3, -3, 4],
      [6, 3, 64, 11, 0, -13, -2],
      [10, 1, 55, 19, -5, -39, -7],
      [13, -4, 52, 20, -3, -70, -9],
      [16, -10, 55, 13, 3, -106, -6],
      [20, -12, 59, -6, 8, -145, 3],
      [24, -9, 61, -30, 12, -166, 6],
      [28, -5, 66, -51, 11, -184, 5],
      [34, -1, 78, -81, 7, -193, 0],
      [40, 0, 83, -109, 4, -183, -4],
      [46, -1, 82, -137, 5, -180, -5],
    ])
    hips.position.copy(hips.parent!.worldToLocal(point(b, x / 100, y / 100, z / 100)))
    setWorld(hips, orient(pitch, heading, bank))
    // Head picks up the exit, then clavicles, then belt. Keep the spine
    // turning through the reversal even when root velocity reaches zero.
    const [lean, yaw, roll, look, nod] = key([
      [0, 37, 54, 27, 0, 21],
      [4, 25, 31, 16, -34, 14],
      [7, 14, 0, 5, -74, 10],
      [11, 13, -45, -3, -122, 9],
      [14, 20, -80, -6, -153, 12],
      [18, 32, -124, -5, -172, 14],
      [22, 44, -162, 0, -184, 17],
      [26, 48, -192, 6, -184, 17],
      [31, 44, -207, 9, -177, 16],
      [39, 38, -181, 1, -178, 16],
      [46, 40, -161, -12, -180, 17],
    ])
    const belt = worldRotation(hips),
      chest = orient(lean, yaw, roll),
      head = orient(nod, look, roll * 0.23)
    setWorld(joint('Spine'), belt.clone().slerp(chest, 0.24))
    setWorld(joint('Spine1'), belt.clone().slerp(chest, 0.62))
    setWorld(joint('Spine2'), chest)
    setWorld(joint('Neck'), chest.clone().slerp(head, 0.72))
    setWorld(joint('Head'), head)

    // Foot targets are stationary at the ball while the heel peels up.
    // x, height above contact, z, pitch, yaw, knee direction.
    const brake = key([
      [0, 10, 6, 37, -26, -5, 0],
      [3, 13, 1, 38, -10, -16, 1],
      [5, 14, 0, 37, 0, -25, -3],
      [8, 14, 0, 37, 0, -25, -9],
      [12, 14, 0, 37, 6, -25, -34],
      [15, 14, 0, 37, 28, -25, -64],
      [17, 13, 2, 35, 48, -52, -84],
      [20, 8, 9, 29, 67, -94, -110],
      [23, -1, 15, 7, 75, -130, -133],
      [27, -13, 17, -35, 55, -159, -160],
      [32, -14, 14, -92, 7, -179, -181],
      [37, -10, 17, -128, -5, -183, -186],
      [43, -9, 10, -160, -16, -180, -180],
      [46, -10, 7, -175, -19, -180, -180],
    ])
    const exit = key([
      [0, -9, 16, -58, 74, 5, 0],
      [4, -16, 12, -44, 69, -22, -29],
      [8, -24, 6, -28, 28, -73, -82],
      [12, -18, 0, -19, -3, -137, -137],
      [15, -18, 0, -19, 0, -137, -147],
      [19, -18, 0, -19, 0, -137, -157],
      [23, -18, 0, -19, 13, -137, -166],
      [26, -18, 0, -19, 37, -137, -173],
      [29, -11, 1, -17, 54, -154, -178],
      [32, 0, 6, -19, 68, -168, -175],
      [36, 9, 10, -40, 74, -178, -175],
      [40, 10, 11, -61, 80, -180, -178],
      [46, 9, 13, -84, 87, -183, -178],
    ])
    for (const [side, [px, dy, pz, angle, facing, pole]] of [
      ['Left', brake],
      ['Right', exit],
    ] as const) {
      const braking = side === 'Left'
      const pin = braking
        ? t >= 5
          ? 1 - smoothstep(t, 15, 22)
          : 0
        : t >= 12
          ? 1 - smoothstep(t, 26, 32)
          : 0
      const anchor = braking ? brakeAnchor : exitAnchor
      const shoe = orient(angle, facing, 0)
      const offset = rollFoot(angle * radians)
      const ankle = point(b, px / 100, 0, pz / 100)
      // Preserve the roll and lift as the toe leaves the ground.
      if (pin) {
        const center = braking ? point(b, 0.14, 0, 0.37) : point(b, -0.18, 0, -0.19)
        ankle.addScaledVector(anchor.clone().sub(center).setY(0), pin)
      }
      ankle.add(
        vector(
          flip * offset.z * Math.sin(facing * radians),
          offset.y + dy / 100 - 0.0025,
          offset.z * Math.cos(facing * radians),
        ).applyQuaternion(frame),
      )
      const knee = (approach + steer * smoothstep(t, 7, 32)) / radians + flip * pole
      aimLeg(joint(side + 'UpLeg'), joint(side + 'Leg'), joint(side + 'Foot'), ankle, knee, shoe)
      joint(side + 'ToeBase').quaternion.identity()
    }
    // Outside elbow opens to catch the spin. The inside arm folds close
    // first, then trails the shoulder as the opposite knee comes through.
    const arms = key([
      [0, 74, 17, 80, -4, 16, 91, 4],
      [5, 72, 30, 96, -18, 23, 97, -12],
      [9, 48, 31, 105, -35, 30, 87, -49],
      [13, 39, 19, 106, -9, 26, 104, -90],
      [17, 18, 16, 113, 35, 24, 112, -126],
      [21, -13, 12, 104, 65, 30, 84, -158],
      [24, -17, 16, 95, 64, 22, 79, -178],
      [27, 10, 23, 90, 53, 17, 84, -188],
      [31, 47, 31, 92, 9, 17, 94, -191],
      [36, 64, 28, 86, -24, 18, 95, -178],
      [41, 49, 18, 82, -28, 14, 90, -168],
      [46, 22, 15, 84, -28, 20, 92, -161],
    ])
    for (const [side, sign, index] of [
      ['Left', 1, 0],
      ['Right', -1, 3],
    ] as const) {
      const [pump, flare, bend] = arms.slice(index)
      const heading = arms[6]
      joint(side + 'Shoulder').rotation.set(0, -flip * sign * 0.12, 0)
      setWorld(joint(side + 'Arm'), orient(pump, heading, sign * (flare - 90)))
      setWorld(
        joint(side + 'ForeArm'),
        orient(pump - bend, heading + sign * 5, sign * (flare * 0.37 - 93)),
      )
      joint(side + 'Hand').rotation.set(0, 0, 0)
    }
    hips.position.lerp(rest, 1 - weight)

    for (const { bone, rotation } of saved) bone.quaternion.slerp(rotation, 1 - weight)
    return weight * smoothstep(t, 0, 11) * (1 - smoothstep(t, 23, 41))
  }
  return { tick, apply, restore, reset, active: () => t < 46 && !fade }
}
