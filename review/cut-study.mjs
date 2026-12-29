import { advance, speed, spawn } from '../src/locomotion.ts'
import { tuningFor } from '../src/motion.ts'
import { trail } from '../src/gait.ts'
import { equipment } from '../src/actions.ts'
import { createQuaternius } from '../src/quaternius.ts'

export const hz = 120,
  first = -68,
  last = 92

// Record the controller once. Both sides use the exact same world transforms,
// input edge, simulation clock and mannequin, including the Quick acceleration.
export function createStudy(scene, animations) {
  const model = createQuaternius(scene, animations)
  const approach = 187 // left heel approaching the ground on the reversal tick
  const bones = []
  scene.traverse((o) => {
    if (o.isBone) bones.push(o)
  })
  const hands = ['Left', 'Right'].map((s) => scene.getObjectByName(s + '_Hand'))
  function capture(authored) {
    const item = equipment(),
      body = spawn('Trail'),
      tune = tuningFor('Quick', 'Trail'),
      frames = []
    body.yaw = body.z = 0
    for (let i = 0; i <= approach + last; i++) {
      const z = i < approach ? trail.run : -trail.run
      advance(body, 0, z, tune, 1 / hz, () => 0)
      model.tick(body, item, 1 / hz, authored ? { x: 0, z } : undefined)
      scene.position.z = body.z
      scene.rotation.y = body.yaw
      model.pose(body, item, i / hz)
      frames.push({
        z: body.z,
        yaw: body.yaw,
        speed: speed(body),
        pose: bones.map((o) => ({ q: o.quaternion.clone(), p: o.position.clone() })),
        hands: hands.map((m) => m.morphTargetInfluences[0]),
      })
    }
    model.release()
    return frames
  }
  const original = capture(false),
    planted = capture(true)
  return (t, authored) => {
    const frame = (authored ? planted : original)[approach + t]
    scene.position.z = frame.z - original[approach].z
    scene.rotation.y = frame.yaw
    bones.forEach((o, i) => {
      o.position.copy(frame.pose[i].p)
      o.quaternion.copy(frame.pose[i].q)
    })
    hands.forEach((m, i) => {
      m.morphTargetInfluences[0] = frame.hands[i]
    })
    scene.updateMatrixWorld(true)
    return { z: scene.position.z, speed: frame.speed }
  }
}
