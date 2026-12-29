import { Euler, MathUtils, Matrix4, Quaternion, Vector3, type Mesh, type Object3D } from 'three'
import {
  attackLengths,
  reach as weaponLength,
  type Equipment,
  type WeaponPose,
  handGrip,
  gripHeight,
  seated,
} from './actions.ts'
import { hillFloor, hillGradient } from './hills.ts'
import { type Body } from './motion.ts'

// Local +X runs elbow to wrist. Point the shield's face down forearm
// +Y and its upper rim towards +Z. The grip and cuffs are built in this frame.
const brace = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 1).normalize(), Math.PI)
const { smoothstep } = MathUtils
const identity = new Quaternion(),
  up = new Vector3(0, 1, 0)
const toHand = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2)
// The blade runs from the right shoulder to the opposite hip. An open
// channel guides the upper blade. The final 27 cm slide into a closed boot.
const dock = new Vector3(-0.243, 0.063, -0.222)
const diagonal = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -2.52)
const sling = diagonal.clone().multiply(new Quaternion().setFromAxisAngle(up, -0.45))
const travel = 0.27
const raised = dock.clone().addScaledVector(up.clone().applyQuaternion(diagonal), -travel)
const entry = diagonal.clone().multiply(new Quaternion().setFromAxisAngle(up, -1.29))

// Author the arc in shoulder space. The guard follows the forearm while
// the point goes up in front, back outside the head, then down behind it.
function orientation(tip: number[], crossbar: number[]) {
  const y = new Vector3().fromArray(tip).normalize()
  const z = new Vector3().fromArray(crossbar).cross(y).normalize()
  const x = new Vector3().crossVectors(y, z)
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
}
function key(grip: number[], tip: number[], crossbar: number[]) {
  return { grip: new Vector3().fromArray(grip), q: orientation(tip, crossbar) }
}
const arc = [
  key([-0.46, -0.32, 0.34], [-0.2, 0.94, 0.33], [0.2, 0.35, -0.9]),
  key([-0.44, -0.12, 0.41], [-0.11, 1, -0.18], [0.15, -0.18, -1]),
  key([-0.43, 0.12, 0.36], [-0.05, 0.38, -0.92], [0.06, -0.92, -0.39]),
  key([-0.385, 0.26, 0.24], [-0.04, -0.31, -1], [0, -1, 0.31]),
  key([-0.39, 0.3, 0.025], [0.08, -0.65, -0.76], [-0.18, -0.77, 0.65]),
  key([-0.405, 0.296, -0.137], [0.3, -0.84, -0.45], [-0.22, -0.5, 0.87]),
  { grip: raised, q: entry },
]
// Sweep the shield past the hip before sliding the forearm out of the cuffs.
const alongArm = new Vector3(1, 0, 0)
const armWide = new Quaternion().setFromUnitVectors(
  alongArm,
  new Vector3(0.66, -0.71, -0.25).normalize(),
)
const armBack = new Quaternion().setFromUnitVectors(
  alongArm,
  new Vector3(0.52, -0.34, -0.78).normalize(),
)
const cuffLow = orientation([1, 0, 0], [0, -1, 0.15])
const cuffBack = orientation([0.5, 0, -0.866], [-0.65, -0.66, -0.36])
const behind = new Quaternion().setFromAxisAngle(alongArm, Math.PI)
// Guide the released hand forward before blending it into the sprint.
// A direct blend to the pumping arm can change arcs at 180 degrees.
const releasePose = orientation([0.45, 0.2, -0.88], [-0.65, -0.52, -0.54]).multiply(toHand)
// Keep some of the animated arm pump, but shorten it for a loaded hand.
// Work in the animated pelvis frame. During a planted turn this can be
// facing a very different direction from the controller.
export function createGearPose(scene: Object3D) {
  const bone = (name: string) => scene.getObjectByName('QuickRigCharacter_' + name)!
  const hips = bone('Hips')
  const arms = ['Left', 'Right'].map((side) => ({
    arm: bone(side + 'Arm'),
    elbow: bone(side + 'ForeArm'),
    hand: bone(side + 'Hand'),
    glove: scene.getObjectByName(side + '_Hand') as Mesh,
  }))
  const matrix = new Matrix4()
  const mid = bone('Spine1'),
    chest = bone('Spine2'),
    neck = bone('Neck'),
    head = bone('Head')
  const clavicles = ['LeftShoulder', 'RightShoulder'].map(bone)
  const gaze = new Quaternion(),
    basis = new Quaternion(),
    local = new Quaternion()
  const leftKnee = bone('LeftLeg'),
    rightKnee = bone('RightLeg')
  const back = new Quaternion(),
    base = new Vector3()
  const baseline = arms.map(() => new Quaternion())
  const sourceChest = new Quaternion()

  function world(j: Object3D, q: Quaternion, w = 1) {
    j.parent!.getWorldQuaternion(parent)
    j.quaternion.slerp(parent.invert().multiply(q), w)
  }
  // Stabilise the ribcage in the direction of the animated pelvis. Preserve
  // the underlying gaze and arm pump independently of the spine correction.
  function loadedTorso(yaw: number, weight: number, packed: number, bank: number) {
    if (!weight) return
    head.getWorldQuaternion(gaze)
    arms.forEach(({ arm }, i) => arm.getWorldQuaternion(baseline[i]))
    basis.setFromAxisAngle(up, -yaw)
    // Read the uncorrected chest. Sampling it after adjusting the mid-spine
    // damps the shoulder counter-rotation twice.
    chest.getWorldQuaternion(sourceChest)
    for (const j of [mid, chest]) {
      const high = j === chest
      j.getWorldQuaternion(local)
      if (high) local.slerp(sourceChest, 1 - packed)
      euler.setFromQuaternion(local.premultiply(basis), 'YXZ')
      const twist = high ? MathUtils.lerp(0.29, 0.32, packed) : 0.36 + 0.11 * packed
      const pitch = high ? 0.49 + 0.17 * packed : 0.31 + 0.19 * packed
      set(
        j,
        MathUtils.lerp(euler.x, pitch, 0.77),
        yaw + euler.y * twist - (high ? 0.045 : 0.02) * (1 - packed),
        euler.z * twist + bank * 0.13,
        weight,
      )
    }
    for (const shoulder of clavicles)
      shoulder.quaternion.slerp(identity, (0.46 + 0.32 * packed) * weight)
    chest.getWorldQuaternion(local).slerp(gaze, 0.62)
    world(neck, local, weight)
    world(head, gaze)
    arms.forEach(({ arm }, i) => world(arm, baseline[i]))
  }
  function mountFrame(a: Equipment) {
    // Local X follows the shoulder line. Local Y follows the spine.
    const x = arms[0].arm
      .getWorldPosition(new Vector3())
      .sub(arms[1].arm.getWorldPosition(origin))
      .normalize()
    neck.getWorldPosition(base)
    const y = base.clone().sub(hips.getWorldPosition(origin)).normalize()
    const z = new Vector3().crossVectors(x, y).normalize()
    y.crossVectors(z, x)
    back.setFromRotationMatrix(matrix.makeBasis(x, y, z))
    a.backGrip.copy(dock).applyQuaternion(back).add(base)
    a.backRotation.copy(back).multiply(sling)
  }
  const grip = new Vector3(),
    wrist = new Vector3(),
    shoulder = new Vector3()
  const line = new Vector3(),
    pole = new Vector3(),
    bicep = new Vector3(),
    lowerDir = new Vector3()
  const target = new Quaternion(),
    forearm = new Quaternion()
  function reachBack(t: number, weight: number) {
    const { arm, elbow, hand } = arms[1]
    const aligned = 0.49
    if (t < aligned) {
      const f = MathUtils.clamp((t - 0.13) / (aligned - 0.13), 0, 1) * (arc.length - 1)
      const i = Math.min(arc.length - 2, Math.floor(f))
      grip.lerpVectors(arc[i].grip, arc[i + 1].grip, f - i)
      target.slerpQuaternions(arc[i].q, arc[i + 1].q, f - i)
    } else {
      const slide = smoothstep(t, aligned, seated)
      grip.lerpVectors(raised, dock, slide)
      target.slerpQuaternions(entry, sling, slide)
    }
    // Solve the arm to the grip, keeping the elbow on the guard side of
    // the wrist. Preserve both segment lengths and put twist on the forearm.
    grip.applyQuaternion(back).add(base)
    target.premultiply(back)
    pole.set(1, 0, 0).applyQuaternion(target)
    target.multiply(toHand)
    wrist.copy(handGrip).applyQuaternion(target).negate().add(grip)
    arm.getWorldPosition(shoulder)
    line.subVectors(wrist, shoulder)
    const upper = elbow.position.length(),
      lower = hand.position.length()
    const d = MathUtils.clamp(line.length(), Math.abs(upper - lower) + 0.001, upper + lower - 0.001)
    line.normalize()
    pole.addScaledVector(line, -pole.dot(line)).normalize()
    const along = (upper * upper - lower * lower + d * d) / (2 * d)
    bicep
      .copy(line)
      .multiplyScalar(along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, upper * upper - along * along)))
    lowerDir.copy(line).multiplyScalar(d).sub(bicep).normalize()
    const old = elbow.getWorldPosition(swing).sub(shoulder).normalize()
    rotation.setFromUnitVectors(old, bicep.normalize()).multiply(arm.getWorldQuaternion(local))
    world(arm, rotation, weight)
    swing.copy(hand.position).normalize().applyQuaternion(target)
    forearm.setFromUnitVectors(swing, lowerDir).multiply(target)
    target.premultiply(rotation.copy(forearm).invert())
    if (t > seated)
      forearm.slerp(local.copy(back).multiply(releasePose), smoothstep(t, seated, 0.87))
    world(elbow, forearm, weight)
    hand.quaternion.slerp(target, weight)
  }

  // Both pickup and drop pass through the same hilt position at contact.
  const chain = [arms[1].elbow, arms[1].arm]
  function reachHilt(item: Equipment, t: number) {
    const weight = smoothstep(t, 0.195, 0.255) * (1 - smoothstep(t, 0.285, 0.377))
    if (!weight) return
    const hand = arms[1].hand
    hand.localToWorld(grip.copy(handGrip))
    wrist.set(item.x, item.y + gripHeight, item.z).lerp(grip, 1 - weight)
    for (let pass = 0; pass < 6; pass++) {
      for (const bone of chain) {
        bone.getWorldPosition(origin)
        hand.localToWorld(grip.copy(handGrip))
        line.subVectors(grip, origin).normalize()
        pole.subVectors(wrist, origin).normalize()
        rotation.setFromUnitVectors(line, pole).multiply(bone.getWorldQuaternion(local))
        world(bone, rotation)
      }
    }
  }

  const joints = [
    mid,
    chest,
    neck,
    head,
    ...clavicles,
    ...arms.flatMap(({ arm, elbow, hand }) => [arm, elbow, hand]),
  ].map((j) => ({ j, q: new Quaternion() }))
  const rotation = new Quaternion(),
    euler = new Euler(),
    parent = new Quaternion()
  const forward = new Vector3(),
    swing = new Vector3(),
    origin = new Vector3()
  let changed = false
  function restore() {
    if (!changed) return
    for (const { j, q } of joints) j.quaternion.copy(q)
    changed = false
  }
  function set(j: Object3D, pitch: number, yaw: number, roll: number, w: number) {
    rotation.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'))
    j.parent!.getWorldQuaternion(parent)
    j.quaternion.slerp(parent.invert().multiply(rotation), w)
  }
  // On a traverse the weapon point can meet the ground on the uphill
  // side. Lift at the elbow to preserve the grip and test the new tip.
  const tip = new Vector3(),
    axis = new Vector3()
  function clearGround(weight: number) {
    const { elbow, hand } = arms[1]
    for (let i = 0; i < 3; i++) {
      hand.getWorldDirection(forward)
      hand.localToWorld(tip.copy(handGrip)).addScaledVector(forward, weaponLength)
      const margin = tip.y - hillFloor(tip.x, tip.z)
      if (margin > 0.105) break
      axis.crossVectors(forward, up).normalize()
      const lift = Math.min(0.57, Math.max(0, 0.114 - margin) * 0.97) * weight
      rotation.setFromAxisAngle(axis, lift).multiply(elbow.getWorldQuaternion(local))
      world(elbow, rotation)
    }
  }
  function apply(a: Equipment, b: Body, pose: WeaponPose | null) {
    if (!pose) return pose
    for (const { j, q } of joints) q.copy(j.quaternion)
    changed = true
    hips.getWorldDirection(forward)
    const yaw = Math.atan2(forward.x, forward.z)
    const grade = b.hills ? hillGradient(b.x, b.z) : null
    const climb = grade ? smoothstep(grade.x * Math.sin(yaw) + grade.z * Math.cos(yaw), 0, 0.7) : 0
    const f = a.action === 'attack' ? a.elapsed / attackLengths[a.stage] : 0
    const strike =
      (a.stage && a.action === 'attack' ? 1 : smoothstep(f, 0, 0.26)) *
      (a.queued ? 1 : 1 - smoothstep(f, 0.77, 1))
    const [left, right] = arms
    const load = smoothstep(a.carry, 0, 1) * (1 - strike)
    const packed = smoothstep(a.stow, seated, 1)
    const picking = a.action === 'pickup' || a.action === 'drop'
    const lift = picking
      ? smoothstep(a.action === 'pickup' ? a.elapsed : 0.56 - a.elapsed, 0.3, 0.49)
      : 1
    // Opposite knee travel gives a phase-locked impulse without a second clock.
    const beat = MathUtils.clamp(
      rightKnee.getWorldPosition(swing).sub(leftKnee.getWorldPosition(origin)).dot(forward) * 1.68,
      -1,
      1,
    )
    loadedTorso(yaw, load * (1 - 0.86 * b.pivot), packed, b.bank)
    mountFrame(a)
    function pump(side: typeof left) {
      side.hand.getWorldPosition(swing)
      side.arm.getWorldPosition(origin)
      return MathUtils.clamp(swing.sub(origin).dot(forward) * 2, -1, 1)
    }
    const front = pump(left),
      rear = pump(right)
    const carry = (1 - strike) * lift
    const draw = 1 - packed
    const shieldWeight = lift * (1 - smoothstep(a.stow, 0.43, 0.9))
    set(
      left.arm,
      MathUtils.lerp(-0.23 - 0.24 * front + 0.34 * strike, -0.1 - 0.12 * beat, load),
      yaw,
      -1.09,
      (0.78 + 0.21 * load) * shieldWeight,
    )
    set(
      left.elbow,
      MathUtils.lerp(-1.75 - 0.19 * front + 0.16 * strike, -1.59 - 0.11 * beat, load) -
        0.31 * climb,
      yaw - 0.05,
      -1.52,
      (0.84 + 0.15 * load) * shieldWeight,
    )
    if (picking) {
      // The kneeling clip reaches with only the right hand. Bring the left
      // forearm forward to meet the shield before the mannequin stands up.
      const t = a.action === 'pickup' ? a.elapsed : 0.56 - a.elapsed
      const weight = smoothstep(t, 0.12, 0.25) * (1 - smoothstep(t, 0.335, 0.46))
      set(left.arm, -0.1, b.yaw, -1.1, weight)
      set(left.elbow, -0.5 - 1.21 * pose.grip, b.yaw, -Math.PI / 2, weight)
    }
    const sweep = smoothstep(a.stow, 0.24, 0.51) * (1 - smoothstep(a.stow, 0.79, 1))
    if (sweep > 0) {
      const t = smoothstep(a.stow, 0.47, 0.74)
      world(
        left.arm,
        rotation.copy(back).multiply(local.slerpQuaternions(armWide, armBack, t)),
        sweep,
      )
      world(
        left.elbow,
        rotation.copy(back).multiply(local.slerpQuaternions(cuffLow, cuffBack, t)),
        sweep,
      )
    }
    const grasp = lift * (1 - smoothstep(a.stow, 0.65, 0.8))
    left.hand.quaternion.slerp(identity, grasp)
    left.glove.morphTargetInfluences![0] = MathUtils.lerp(0.43, 1, grasp)
    left.elbow.localToWorld(a.shield.set(0.166, 0, 0.008))
    left.elbow.getWorldQuaternion(a.shieldRotation).multiply(brace)
    if (a.stow > 0.65) {
      const t = smoothstep(a.stow, 0.65, 0.81)
      a.shield.lerp(origin.set(0.045, -0.325, -0.3).applyQuaternion(back).add(base), t)
      a.shieldRotation.slerp(local.copy(back).multiply(behind), t)
    }
    // Carry with the elbow behind the ribs and a neutral, inward-facing palm.
    // The thumb and weapon point forward, down and just outside the knee.
    const held = carry * draw
    const reach =
      a.action === 'attack' ? smoothstep(a.stow, 0.04, 0.36) : smoothstep(a.stow, 0, 0.15)
    if (held > 0) {
      set(
        right.arm,
        MathUtils.lerp(0.15 - 0.25 * rear, 0.67 + 0.05 * beat, load),
        yaw,
        1.1 + (0.105 + 0.052 * beat) * load,
        (0.86 + 0.14 * load) * held,
      )
      set(
        right.elbow,
        MathUtils.lerp(-0.76 - 0.26 * rear, 0.058 - 0.073 * beat, load) - 0.22 * climb,
        yaw - 0.28 + 0.27 * load,
        1.44 - (0.16 + 0.022 * rear) * load,
        (0.9 + 0.1 * load) * held,
      )
      right.elbow.rotateX(-(0.48 + 0.076 * rear) * load * draw)
      right.hand.quaternion.slerp(
        rotation.setFromEuler(
          euler.set(0.1 - 0.09 * load, -0.13 - (0.33 - 0.024 * rear) * load, -0.05),
        ),
        held,
      )
    }
    if (picking) reachHilt(a, a.action === 'pickup' ? a.elapsed : 0.56 - a.elapsed)
    if (reach > 0 && draw > 0) reachBack(a.stow, reach * draw)
    if ('forearm' in pose && strike > 0) {
      // The procedural swing supplies a blade arc instead of a wrist
      // track. Share it between the forearm and a forward-angled grip.
      const reach = 0.7
      set(right.elbow, -pose.pitch - reach, b.yaw + pose.yaw, Math.PI / 2, strike)
      right.hand.quaternion.slerp(rotation.setFromEuler(euler.set(0, -reach, 0)), strike)
    }
    if (b.hills && a.action === 'idle' && load > 0.01 && reach < 0.92)
      clearGround(load * (1 - smoothstep(reach, 0.56, 0.92)))
    right.glove.morphTargetInfluences![0] = MathUtils.lerp(
      0.39,
      1,
      pose.grip * (1 - smoothstep(a.stow, seated, 0.83)),
    )
    return pose
  }
  return { apply, restore }
}
