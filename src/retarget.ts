import {
  AnimationClip,
  AnimationMixer,
  LoopOnce,
  MathUtils,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
  type Object3D,
  type SkinnedMesh,
} from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'

// Map roles, never indices. Intermediate joints (twists, extra vertebrae and
// armatures) are included through each mapped joint's model-space transform.
const roles = [
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'LeftToeBase',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
  'RightToeBase',
] as const
export type Role = (typeof roles)[number]
export type BoneNames = Partial<Record<Role, string>>
const required: Role[] = [
  'Hips',
  'Head',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
]
const normalize = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/^(quickrigcharacter|mixamorig\d*)/, '')
const aliases: Record<string, string[]> = {
  Hips: ['pelvis'],
  Spine: ['spine01'],
  Spine1: ['spine02'],
  Spine2: ['spine03', 'chest', 'upperchest'],
  Neck: ['neck01'],
}
for (const side of ['Left', 'Right']) {
  const suffix = side[0].toLowerCase()
  for (const [role, names] of Object.entries({
    Shoulder: ['clavicle', 'shoulder'],
    Arm: ['upperarm'],
    ForeArm: ['lowerarm', 'forearm'],
    Hand: ['wrist', 'hand'],
    UpLeg: ['upperleg', 'thigh'],
    Leg: ['lowerleg', 'calf', 'shin'],
    Foot: ['foot'],
    ToeBase: ['toes', 'ball', 'toe'],
  }))
    aliases[side + role] = names.map((n) => n + suffix)
}
const pos = (o: Object3D) => o.getWorldPosition(new Vector3())
const rot = (o: Object3D) => o.getWorldQuaternion(new Quaternion()).normalize()
const up = new Vector3(0, 1, 0)
function rig(root: Object3D, names: BoneNames, label: string) {
  const named = new Map<string, Object3D[]>()
  root.updateMatrixWorld(true)
  root.traverse((o) => {
    if (!o.name || (o as SkinnedMesh).isMesh) return
    const key = normalize(o.name)
    const matches = named.get(key) ?? []
    matches.push(o)
    named.set(key, matches)
  })
  const bones = new Map<Role, Object3D>()
  const used = new Set<Object3D>()
  for (const role of roles) {
    const candidates = names[role] ? [names[role]!] : [role, ...(aliases[role] ?? [])]
    for (const name of candidates) {
      const nodes = named.get(normalize(name)) ?? []
      const exact = nodes.filter((n) => n.name === name)
      const choices = exact.length ? exact : nodes
      if (!choices.length) continue
      if (choices.length > 1 || used.has(choices[0]))
        throw Error(label + ' has an ambiguous joint for ' + role + '.')
      bones.set(role, choices[0])
      used.add(choices[0])
      break
    }
  }
  const missing = required.filter((k) => !bones.has(k))
  if (missing.length) throw Error(label + ' needs mapped joints for ' + missing.join(', ') + '.')
  const get = (k: Role) => bones.get(k)!
  const joint = (k: Role) => pos(get(k))
  const leg = (s: 'Left' | 'Right') =>
    joint(`${s}UpLeg`).distanceTo(joint(`${s}Leg`)) + joint(`${s}Leg`).distanceTo(joint(`${s}Foot`))
  const length = (leg('Left') + leg('Right')) / 2
  const left = joint('LeftUpLeg').sub(joint('RightUpLeg'))
  if (
    !Number.isFinite(length) ||
    length < 1e-6 ||
    Math.hypot(left.x, left.z) < 1e-7 ||
    joint('Head').y <= joint('Hips').y
  )
    throw Error(label + ' needs a non-degenerate, Y-up rest pose.')
  // Turn anatomical left towards +X, forward towards +Z.
  const basis = new Quaternion().setFromAxisAngle(up, Math.atan2(left.z, left.x))
  const hips = get('Hips')
  const rest = pos(hips)
  return { root, bones, hips, rest, length, basis, get }
}

export function playOnce(root: Object3D, clip: AnimationClip) {
  const mixer = new AnimationMixer(root)
  const a = mixer.clipAction(clip)
  a.setLoop(LoopOnce, 1)
  a.clampWhenFinished = true
  a.play()
  return (time: number) => {
    // LoopOnce pauses on the last key. Sampling is seekable in either direction.
    a.paused = false
    mixer.setTime(MathUtils.clamp(time, 0, clip.duration))
    root.updateMatrixWorld(true)
  }
}

// Track a bounded subset of actual skinned sole vertices on the target.
// A skeleton-only source has no sole geometry for matching contact.
function soleSampler(root: Object3D, target: Rig, side?: 'Left' | 'Right') {
  const feet = side
    ? [target.get(`${side}Foot`)]
    : [target.get('LeftFoot'), target.get('RightFoot')]
  const points: { mesh: SkinnedMesh; index: number }[] = []
  const vec = new Vector3()
  const ankle = Math.min(...feet.map((f) => pos(f).y))
  root.traverse((o) => {
    const m = o as SkinnedMesh
    if (!m.isSkinnedMesh) return
    const joints = m.geometry.getAttribute('skinIndex'),
      weights = m.geometry.getAttribute('skinWeight')
    if (!joints || !weights) return
    const ids = new Set(
      m.skeleton.bones.flatMap((b, i) => (feet.some((f) => f === b || f === b.parent) ? [i] : [])),
    )
    for (let i = 0; i < joints.count; i++) {
      let foot = false
      for (let j = 0; j < 4; j++)
        if (ids.has(joints.getComponent(i, j)) && weights.getComponent(i, j) > 0.25) foot = true
      if (!foot) continue
      if (m.getVertexPosition(i, vec).applyMatrix4(m.matrixWorld).y <= ankle + target.length * 0.05)
        points.push({ mesh: m, index: i })
    }
  })
  if (!points.length) return null
  const step = Math.max(1, Math.ceil(points.length / 384))
  return () => {
    let low = Infinity
    for (let i = 0; i < points.length; i += step) {
      const { mesh, index } = points[i]
      low = Math.min(low, mesh.getVertexPosition(index, vec).applyMatrix4(mesh.matrixWorld).y)
    }
    return low
  }
}

type Rig = ReturnType<typeof rig>
function setWorld(node: Object3D, q: Quaternion) {
  if (node.parent) q.premultiply(rot(node.parent).invert())
  node.quaternion.copy(q.normalize())
}

// Solve one leg in world space. Foot pitch, roll and the height of the pelvis
// are already authored. Only the hip and knee rotations supply the reach.
function legContact(src: Rig, dst: Rig, side: 'Left' | 'Right', change: Quaternion, scale: number) {
  const thigh = dst.get(`${side}UpLeg`),
    shin = dst.get(`${side}Leg`),
    foot = dst.get(`${side}Foot`)
  const from = src.get(`${side}UpLeg`),
    ankle = src.get(`${side}Foot`)
  const sourceHeight = soleSampler(src.root, src, side),
    targetHeight = soleSampler(dst.root, dst, side)
  if (!targetHeight || !sourceHeight) return null
  const restForward = new Vector3(0, 0, 1)
    .applyQuaternion(src.basis.clone().invert())
    .applyQuaternion(rot(src.hips).invert())
  return () => {
    const gap = Math.max(0, sourceHeight() * scale - 0.007 * dst.length)
    const influence = 1 - MathUtils.smoothstep(gap, dst.length * 0.015, dst.length * 0.24)

    const a = pos(thigh),
      b = pos(shin),
      c = pos(foot)
    const upper = b.clone().sub(a),
      lower = c.clone().sub(b)
    const u = upper.length(),
      l = lower.length()
    const desired = pos(ankle).sub(pos(from)).applyQuaternion(change).multiplyScalar(scale)
    const sourceReach = desired.length()
    desired.y = MathUtils.lerp(desired.y, c.y - a.y + gap - targetHeight(), influence)
    const margin = (u + l) * 0.001
    const reach = u + l - margin
    desired.y = MathUtils.clamp(desired.y, -reach, reach)
    const horizontal = Math.hypot(desired.x, desired.z)
    const room = Math.sqrt(Math.max(0, reach ** 2 - desired.y ** 2))
    if (horizontal > 1e-6) {
      // At extension, a few millimetres of ankle travel can flip the knee.
      // Give the source bend priority when the leg reaches ahead or behind.
      const projected = Math.sqrt(Math.max(0, sourceReach ** 2 - desired.y ** 2))
      const bias =
        MathUtils.smoothstep(horizontal / (u + l), 0.18, 0.5) *
        MathUtils.smoothstep(sourceReach / (u + l), 0.8, 0.988)
      const goal = MathUtils.lerp(horizontal, projected, bias * 0.55)
      const softness = Math.min(room, (u + l) * 0.022)
      const distance =
        goal > room - softness && softness
          ? room - softness * Math.exp((room - softness - goal) / softness)
          : Math.min(room, goal)
      desired.x *= distance / horizontal
      desired.z *= distance / horizontal
    }
    const distance = desired.length()
    if (distance <= Math.abs(u - l) + 1e-6) return
    const axis = desired.clone().normalize()
    const pole = pos(src.get(`${side}Leg`))
      .sub(pos(from))
      .applyQuaternion(change)
    const original = pos(ankle).sub(pos(from)).applyQuaternion(change).normalize()
    pole.addScaledVector(original, -pole.dot(original))
    const facing = restForward.clone().applyQuaternion(rot(src.hips)).applyQuaternion(change)
    pole.lerp(
      facing.multiplyScalar(0.055 * src.length),
      1 - MathUtils.smoothstep(pole.length() / src.length, 0.015, 0.095),
    )
    pole.addScaledVector(axis, -pole.dot(axis)).normalize()
    const along = (distance ** 2 + u ** 2 - l ** 2) / (2 * distance)
    const transverse = Math.sqrt(Math.max(0, u * u - along * along))
    const knee = axis.multiplyScalar(along).addScaledVector(pole, transverse)
    const aimed = (node: Object3D, v: Vector3, w: Vector3) => {
      const start = rot(node)
      const turn = new Quaternion().setFromUnitVectors(v.normalize(), w.normalize())
      return turn.multiply(start)
    }
    const ankleRot = rot(foot)
    const calfRot = aimed(shin, lower, desired.sub(knee))
    const thighRot = aimed(thigh, upper, knee)
    setWorld(thigh, thighRot)
    setWorld(shin, calfRot)
    setWorld(foot, ankleRot)
  }
}

export type Options = { source?: BoneNames; target?: BoneNames; fps?: number; groundFeet?: boolean }
export function retarget(
  source: Object3D,
  motion: AnimationClip,
  target: Object3D,
  options: Options = {},
) {
  const fps = options.fps ?? 120
  if (
    !(motion.duration > 0 && motion.duration <= 60 && fps >= 1 && fps <= 120) ||
    !motion.tracks.length ||
    !motion.tracks.every((t) => t.times.every(Number.isFinite) && t.values.every(Number.isFinite))
  )
    throw Error('Expected a finite animation up to 60 seconds long.')
  const from = clone(source),
    to = clone(target)
  const src = rig(from, options.source ?? {}, 'Source'),
    dst = rig(to, options.target ?? {}, 'Target')
  const scale = dst.length / src.length
  const change = dst.basis.clone().invert().multiply(src.basis)
  const inverse = change.clone().invert()
  const links: { s: Object3D; d: Object3D; tail: Quaternion; keys: number[] }[] = []
  // Parent-first traversal lets unmapped target helpers keep their local rest pose.
  to.traverse((d) => {
    const role = roles.find((k) => dst.bones.get(k) === d)
    const s = role && src.bones.get(role)
    if (!s) return
    const tail = rot(s).invert().multiply(inverse).multiply(rot(d))
    links.push({ s, d, tail, keys: [] })
  })
  if (
    !motion.tracks.some(
      (t) =>
        t.name.endsWith('.quaternion') && links.some((j) => t.name === j.s.name + '.quaternion'),
    )
  )
    throw Error('This clip has no rotations on the mapped skeleton.')
  const sample = playOnce(from, motion)
  const left = options.groundFeet === false ? null : legContact(src, dst, 'Left', change, scale)
  const right = options.groundFeet === false ? null : legContact(src, dst, 'Right', change, scale)
  const sole = left && right ? null : soleSampler(to, dst)
  const intervals = Math.max(1, Math.round(motion.duration * fps))
  const times = Array.from({ length: intervals + 1 }, (_, i) => (motion.duration * i) / intervals)
  const hips: number[] = [],
    displacements: Vector3[] = []
  const q = new Quaternion(),
    parent = new Quaternion()
  let floor = Infinity,
    peak = 0
  for (const time of times) {
    sample(time)
    for (const { s, d, tail } of links) {
      // qTargetWorld = basis * qSourceWorld * inverse(qSourceRest)
      //                * inverse(basis) * qTargetRest.
      s.getWorldQuaternion(q).premultiply(change).multiply(tail)
      if (d.parent) q.premultiply(d.parent.getWorldQuaternion(parent).invert())
      q.normalize()
      d.quaternion.copy(q)
    }
    const delta = pos(src.hips).sub(src.rest).applyQuaternion(change).multiplyScalar(scale)
    displacements.push(delta.clone().applyQuaternion(dst.basis))
    const p = delta.add(dst.rest)
    peak = Math.max(peak, p.y)
    if (dst.hips.parent) dst.hips.parent.worldToLocal(p)
    dst.hips.position.copy(p)
    hips.push(p.x, p.y, p.z)
    to.updateMatrixWorld(true)
    if (left && right) {
      left()
      right()
      floor = 0
    } else {
      const low =
        sole?.() ??
        Math.min(pos(dst.get('LeftFoot')).y, pos(dst.get('RightFoot')).y) - 0.12 * dst.length
      floor = Math.min(floor, low)
    }
    for (const { d, keys } of links) {
      q.copy(d.quaternion)
      if (keys.length && q.dot(parent.fromArray(keys, keys.length - 4)) < 0)
        q.set(-q.x, -q.y, -q.z, -q.w)
      keys.push(q.x, q.y, q.z, q.w)
    }
  }
  // A meshless source only provides a constant floor estimate.
  const offset = new Vector3(0, 1, 0)
  if (dst.hips.parent) {
    const m = dst.hips.parent.matrixWorld.clone().invert()
    offset.applyMatrix4(m).sub(new Vector3().applyMatrix4(m))
  }
  for (let i = 0; i < hips.length; i += 3) {
    hips[i] += offset.x * -floor
    hips[i + 1] += offset.y * -floor
    hips[i + 2] += offset.z * -floor
  }
  if (!hips.every(Number.isFinite) || links.some((l) => !l.keys.every(Number.isFinite)))
    throw Error('Non-finite joint transform.')
  const tracks = links.map(
    (l) => new QuaternionKeyframeTrack(l.d.name + '.quaternion', times, l.keys),
  )
  const clip = new AnimationClip(motion.name, motion.duration, [
    ...tracks,
    new VectorKeyframeTrack(dst.hips.name + '.position', times, hips),
  ])
  return {
    clip,
    mapped: links.length,
    scale,
    frames: times.length,
    sourceBasis: src.basis,
    targetBasis: dst.basis,
    sourceHips: src.hips.name,
    targetHips: dst.hips.name,
    sourceLength: src.length,
    targetLength: dst.length,
    displacements,
    floor,
    peak: peak - floor,
  }
}
