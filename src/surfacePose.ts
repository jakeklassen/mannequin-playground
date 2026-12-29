import { MathUtils, Quaternion, Vector3, type Object3D, type SkinnedMesh } from 'three'
import type { Body } from './locomotion.ts'
import { hillFloor, hillGradient } from './hills.ts'

const up = new Vector3(0, 1, 0)
const at = (joint: Object3D) => joint.getWorldPosition(new Vector3())
const orientation = (joint: Object3D) => joint.getWorldQuaternion(new Quaternion())
function turn(joint: Object3D, q: Quaternion) {
  joint.quaternion.copy(orientation(joint.parent!).invert()).multiply(q)
}
function aim(joint: Object3D, child: Object3D, direction: Vector3) {
  const current = at(child).sub(at(joint)).normalize()
  const delta = new Quaternion().setFromUnitVectors(current, direction.normalize())
  turn(joint, delta.multiply(orientation(joint)))
}

// Solve on top of either animation source. Save only the joints we touch so
// that these corrections never become input to the next mixer evaluation.
export function createSurfacePose(scene: Object3D) {
  const bone = (n: string) => scene.getObjectByName('QuickRigCharacter_' + n)!
  const hips = bone('Hips')
  const legs = ['Left', 'Right'].map((side) => {
    const thigh = bone(side + 'UpLeg'),
      shin = bone(side + 'Leg'),
      foot = bone(side + 'Foot')
    return {
      thigh,
      shin,
      foot,
      mesh: scene.getObjectByName(side + '_Leg') as SkinnedMesh,
      side: side === 'Left' ? 1 : -1,
      a: shin.position.length(),
      b: foot.position.length(),
    }
  })
  const edited = legs
    .flatMap((l) => [l.thigh, l.shin, l.foot])
    .map((j) => ({ j, rest: new Quaternion() }))
  const vertex = new Vector3()
  let restY: number | undefined
  function restore() {
    if (restY === undefined) return
    hips.position.y = restY
    for (const { j, rest } of edited) j.quaternion.copy(rest)
    restY = undefined
  }
  function apply(body: Body) {
    if (!body.hills) return
    const floor = hillFloor(body.x, body.z)
    const amount = 1 - MathUtils.smoothstep(body.y - floor, 0, 0.32)
    if (!amount) return
    scene.updateWorldMatrix(true, true)
    // Bias the stance down with the grade, independently of the gait.
    // Lowering the root by the entire reach deficit adds a second bob.
    const grade = hillGradient(body.x, body.z)
    const across = new Vector3(Math.cos(body.yaw), 0, -Math.sin(body.yaw))
    const crossSlope = grade.x * across.x + grade.z * across.z
    const brace = amount * MathUtils.smoothstep(Math.abs(crossSlope), 0.075, 0.62)
    const sink = amount * 0.095 * Math.hypot(grade.x, grade.z) + 0.036 * brace
    const targets = legs.map(({ thigh, shin, foot, a, b, mesh, side }) => {
      const origin = at(thigh),
        knee = at(shin),
        ankle = at(foot)
      let clearance = Infinity
      for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
        mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld)
        clearance = Math.min(clearance, vertex.y - body.y)
      }
      const contact = amount * (1 - MathUtils.smoothstep(clearance, 0.012, 0.115))
      const shoe = orientation(foot)
      // Decompose the grade across and along the shoe, even when the
      // animated toes point down. A side slope loads the uphill edge.
      const lateral = new Vector3(1, 0, 0).applyQuaternion(shoe).setY(0).normalize()
      // Reduce the idle stance's pronounced toe-out on a traverse.
      // Only steer a foot whose heading is close to the travel direction.
      const angle = Math.atan2(lateral.z * across.x - lateral.x * across.z, lateral.dot(across))
      const yaw =
        brace *
        contact *
        (1 - MathUtils.smoothstep(Math.abs(angle), 0.82, 1.38)) *
        (angle - MathUtils.clamp(angle, -0.24, 0.24))
      lateral.applyAxisAngle(up, yaw)
      const toe = lateral.clone().cross(up)
      const slope = hillGradient(ankle.x, ankle.z)
      const roll = lateral.x * slope.x + lateral.z * slope.z
      const pitch = toe.x * slope.x + toe.z * slope.z
      const normal = up
        .clone()
        .addScaledVector(lateral, -0.13 * Math.tanh(roll / 0.13) * contact)
        .addScaledVector(toe, -0.52 * Math.tanh(pitch / 0.52) * contact)
        .normalize()
      const tilt = new Quaternion()
        .setFromUnitVectors(up, normal)
        .multiply(new Quaternion().setFromAxisAngle(up, yaw))
      shoe.premultiply(tilt)
      const axis = ankle.clone().sub(origin).normalize()
      const bend = knee.sub(origin)
      bend.addScaledVector(axis, -bend.dot(axis))
      if (bend.lengthSq() < 1e-7) bend.set(Math.sin(body.yaw), 0, Math.cos(body.yaw))
      // Widen the downhill step. Support the inside edge of the sole
      // rather than forcing the ankle to lie flush against the hill.
      const original = ankle.clone()
      if (side * crossSlope < 0) ankle.addScaledVector(across, side * 0.058 * brace)
      ankle.y += amount * (hillFloor(ankle.x, ankle.z) - floor)
      if (contact > 0) {
        let bottom = Infinity
        for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
          mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld)
          vertex.sub(original).applyQuaternion(tilt).add(ankle)
          bottom = Math.min(bottom, vertex.y - hillFloor(vertex.x, vertex.z))
        }
        ankle.y += contact * (clearance + body.y - floor - bottom)
      }
      origin.y -= sink
      // Find the longest reachable step along the slope without dragging
      // the foot up off the ground. Keep the clip's original swing lift.
      const reach = a + b - 0.004
      if (ankle.distanceToSquared(origin) > reach * reach) {
        const lift = ankle.y - amount * hillFloor(ankle.x, ankle.z)
        const rx = ankle.x - origin.x,
          rz = ankle.z - origin.z
        let lo = 0,
          hi = 1
        for (let i = 0; i < 10; i++) {
          const u = (hi + lo) * 0.5
          const y = lift + amount * hillFloor(origin.x + rx * u, origin.z + rz * u)
          if ((rx * rx + rz * rz) * u * u + (origin.y - y) ** 2 < reach * reach) lo = u
          else hi = u
        }
        ankle.x = origin.x + rx * lo
        ankle.z = origin.z + rz * lo
        ankle.y = lift + amount * hillFloor(ankle.x, ankle.z)
      }
      return { ankle, bend, shoe, lateral, contact }
    })
    restY = hips.position.y
    for (const { j, rest } of edited) rest.copy(j.quaternion)
    hips.position.y -= sink
    legs.forEach(({ thigh, shin, foot, a, b }, i) => {
      const { ankle, bend, shoe, lateral, contact } = targets[i]
      const axis = ankle.sub(at(thigh))
      const d = MathUtils.clamp(axis.length(), Math.abs(a - b) + 0.001, a + b - 0.001)
      axis.normalize()
      bend.addScaledVector(axis, -bend.dot(axis)).normalize()
      // Let the knee follow the toe line on a traverse instead of
      // projecting the original flat-ground bend out over the ankle.
      const track = axis.clone().cross(lateral).normalize()
      bend
        .lerp(
          track,
          brace * (0.48 + 0.48 * contact) * MathUtils.smoothstep(track.dot(bend), -0.35, 0.25),
        )
        .normalize()
      const along = (a * a - b * b + d * d) / (2 * d)
      const upper = axis
        .clone()
        .multiplyScalar(along)
        .addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)))
      const lower = axis.multiplyScalar(d).sub(upper)
      aim(thigh, shin, upper)
      aim(shin, foot, lower)
      if (brace > 0) {
        const shinUp = at(shin).sub(at(foot)).normalize()
        const side = new Vector3(1, 0, 0).applyQuaternion(shoe)
        const angle = Math.asin(MathUtils.clamp(side.dot(shinUp), -1, 1))
        const excess = angle - MathUtils.clamp(angle, -0.17, 0.17)
        const hinge = side.cross(shinUp).normalize()
        shoe.premultiply(new Quaternion().setFromAxisAngle(hinge, -excess * brace))
      }
      turn(foot, shoe)
    })
    // Final clearance over a convex crest includes the animated toe.
    scene.updateMatrixWorld(true)
    let penetration = 0
    for (const { mesh } of legs) {
      for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
        mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld)
        penetration = Math.max(penetration, hillFloor(vertex.x, vertex.z) - vertex.y)
      }
    }
    hips.position.y += penetration
  }
  return { restore, apply }
}
