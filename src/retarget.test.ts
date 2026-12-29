import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { AnimationClip, Box3, Group, Quaternion, Vector3, type Object3D } from 'three'
import { readModel, compare } from './transfer.ts'
import { retarget, playOnce } from './retarget.ts'
import { duration, playback, stepFrame } from './playback.ts'
import { tuningFor } from './motion.ts'

function asset(name: string) {
  const label = name + '.glb'
  return readModel(new File([new Uint8Array(readFileSync('public/' + label))], label), label)
}
const q = () => asset('quaternius-strides')
const mannequin = () => asset('mannequin')
const rotation = (o: Object3D) => o.getWorldQuaternion(new Quaternion()).normalize()
const at = (o: Object3D) => o.getWorldPosition(new Vector3())
const ground = (o: Object3D) => new Box3().setFromObject(o, true).min.y

test('Quaternius jog bakes all 22 roles, scaled travel and world rotations onto a clean mannequin', async () => {
  const [source, target, fresh] = await Promise.all([q(), mannequin(), mannequin()])
  const src = source.asset.scene,
    dst = target.asset.scene,
    model = fresh.asset.scene
  const motion = source.asset.animations[0]
  assert.equal(motion.name, 'Jog_Fwd_Loop')
  const hip = dst.getObjectByName('QuickRigCharacter_Hips')!
  const rest = at(hip)
  // Test the pure rotation transfer separately. Foot fitting intentionally changes calf rotation.
  const take = retarget(src, motion, dst, { groundFeet: false })
  assert.equal(take.mapped, 22)
  assert.ok(Math.abs(take.scale - 0.91017) < 0.0001)
  assert.ok(at(hip).distanceTo(rest) < 1e-6)
  const saved = AnimationClip.parse(JSON.parse(JSON.stringify(take.clip.toJSON())))
  assert.equal(saved.tracks.length, 23)
  assert.equal(saved.duration, motion.duration)
  const sourceCalf = src.getObjectByName('calf_l')!
  const targetCalf = model.getObjectByName('QuickRigCharacter_LeftLeg')!
  const from = rotation(sourceCalf).invert(),
    to = rotation(targetCalf).invert()
  const show = playOnce(model, saved),
    reference = playOnce(src, motion)
  const hips = model.getObjectByName(hip.name)!
  show(0)
  const start = at(hips)
  show(saved.duration)
  assert.ok(Math.abs(at(hips).z - start.z - 5 * take.scale) < 0.0001)
  for (const f of [0.1, 0.92, 0.63, 0.18, 0.01]) {
    show(f * saved.duration)
    reference(f * motion.duration)
    assert.ok(
      rotation(sourceCalf).multiply(from).angleTo(rotation(targetCalf).multiply(to)) < 0.004,
    )
  }
})

test('walk, jog and sprint match support frames while retaining flight on both runs', async () => {
  const [source, target] = await Promise.all([q(), mannequin()])
  for (const [i, motion] of source.asset.animations.entries()) {
    const transfer = compare(source, target, i)
    const [left, right] = transfer.group.children
    const sourceHip = left.getObjectByName('pelvis')!
    const targetHip = right.getObjectByName('QuickRigCharacter_Hips')!
    const sourceHead = left.getObjectByName('Head')!
    const targetHead = right.getObjectByName('QuickRigCharacter_Head')!
    let hipOffset = 0,
      previousHead = 0
    let contacts = 0,
      flight = 0
    const count = (transfer.result.frames - 1) * 2
    for (let j = 0; j < count; j++) {
      transfer.pose(j / count, Math.PI / 2, true)
      transfer.group.updateMatrixWorld(true)
      // After normalizing leg length the pelvis must follow the same arc,
      // even at toe-off and when support switches between feet.
      const hip = at(targetHip).y - at(sourceHip).y
      if (j === 0) hipOffset = hip
      assert.ok(Math.abs(hip - hipOffset) < 0.0001, motion.name + ' extra hip motion')
      const head = at(targetHead).y - at(sourceHead).y
      if (j > 0) assert.ok(Math.abs(head - previousHead) < 0.003, motion.name + ' head jerk')
      previousHead = head
      const before = ground(left),
        after = ground(right)
      assert.ok(after >= -0.005, motion.name + ' ground penetration ' + after)
      if (before < 0.006) {
        contacts++
        assert.ok(after < 0.007, motion.name + ' hovering ' + after)
      }
      if (before > 0.08) {
        flight++
        assert.ok(after > 0.04)
      }
    }
    assert.ok(contacts > 10)
    if (!motion.name.startsWith('Walk')) assert.ok(flight > 10)
    transfer.pose(0.3, Math.PI, false)
    assert.equal(left.visible, false)
    assert.ok(right.position.length() < 1e-6)
    transfer.dispose()
  }
})

test('the same motion can target a second humanoid with a distinct parent space and facing', async () => {
  const [kay, small, large] = await Promise.all([asset('kaykit-runs'), mannequin(), q()])
  const motion = kay.asset.animations[1]
  const first = retarget(kay.asset.scene, motion, small.asset.scene)
  assert.equal(first.mapped, 18)
  assert.ok(first.scale > 2 && first.scale < 2.02)
  const parent = new Group()
  parent.rotation.y = Math.PI / 2
  parent.scale.setScalar(0.5)
  parent.add(large.asset.scene)
  const second = retarget(kay.asset.scene, motion, parent)
  assert.equal(second.mapped, 18)
  assert.ok(second.scale > 1.09 && second.scale < 1.11)
  const play = playOnce(parent, second.clip)
  const foot = parent.getObjectByName('foot_l')!
  play(0)
  const start = at(foot)
  play(0.5 * motion.duration)
  assert.ok(Math.abs(at(foot).x - start.x) > 0.5)
  assert.ok(second.clip.tracks.every((t) => t.values.every(Number.isFinite)))
})

test('Stride scrubs the selected take at the baked sample rate', async () => {
  const [source, target] = await Promise.all([q(), mannequin()])
  const clip = playback(tuningFor('Quick', 'Trail'), 'Trail', 'retarget')
  assert.equal(clip.mode, 'Retarget')
  clip.transfer = compare(source, target, 1)
  assert.equal(duration(clip), source.asset.animations[1].duration)
  stepFrame(clip, 1)
  assert.ok(clip.paused)
  assert.equal(clip.turns, 1 / (clip.transfer.result.frames - 1))
  stepFrame(clip, -1)
  assert.equal(clip.turns, 0)
})

test('unsupported sources, mistyped joint maps and invalid GLBs fail before playback', async () => {
  const [source, target] = await Promise.all([q(), mannequin()])
  const { scene, animations } = source.asset
  assert.throws(() => retarget(scene, animations[0], new Group()), /Target needs mapped joints/)
  assert.throws(
    () => retarget(scene, animations[0], target.asset.scene, { source: { LeftFoot: 'BadFoot' } }),
    /LeftFoot/,
  )
  assert.throws(() => compare(target, source, 0), /animated humanoid/)
  await assert.rejects(readModel(new File(['invalid'], 'a.glb'), 'a'), /binary GLB/)
})
