import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Box3, Vector3, Quaternion, type SkinnedMesh } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createQuaternius } from './quaternius.ts'
import { movementScale, spawn, tuningFor } from './motion.ts'
import { createSurfacePose } from './surfacePose.ts'
import { createGearPose } from './gear.ts'
import { hillFloor } from './hills.ts'
import {
  equipment,
  handGrip,
  placeWeapon,
  reach as weaponLength,
  target,
  tickPlayer,
} from './actions.ts'

const load = (name: string) =>
  new GLTFLoader().parseAsync(new Uint8Array(readFileSync('public/' + name + '.glb')).buffer, '')
const library = load('quaternius-gameplay')
const dt = 1 / 120
async function game() {
  const { scene } = await load('mannequin')
  const motions = createQuaternius(scene, (await library).animations)
  const terrain = createSurfacePose(scene),
    gear = createGearPose(scene)
  const item = equipment(),
    b = spawn('Trail')
  const tune = tuningFor('Quick', 'Trail')
  const bone = (name: string) => scene.getObjectByName('QuickRigCharacter_' + name)!
  const wrist = bone('RightHand')
  const legs = ['Left', 'Right'].map((n) => scene.getObjectByName(n + '_Leg')!)
  let time = 0
  function tick(z = 0, x = 0, planted = false, sprint = 0) {
    tickPlayer(b, item, x, z, tune, dt, sprint)
    scene.position.set(b.x, b.y, b.z)
    scene.rotation.y = b.yaw
    motions.tick(b, item, dt, { x, z, planted, sprint })
    gear.restore()
    terrain.restore()
    const pose = motions.pose(b, item, (time += dt))
    terrain.apply(b)
    placeWeapon(item, b, gear.apply(item, b, pose), wrist)
    scene.updateMatrixWorld(true)
    return Math.min(...legs.map((l) => new Box3().setFromObject(l, true).min.y)) - b.y
  }
  return { motions, b, item, wrist, tick, bone, legs }
}
test('Quaternius drives the gameplay skeleton without adding root travel or leaking poses', async () => {
  const { motions, b, tick, bone } = await game()
  b.yaw = 0
  const toes = bone('LeftToeBase'),
    rest = toes.quaternion.clone()
  let contact = 0,
    flight = 0
  for (let i = 0; i < 250; i++) {
    const y = tick(i < 75 ? 1.575 : i < 185 ? 5.556 : 8.1)
    assert.ok(y >= -0.001)
    assert.ok(Math.abs(bone('Hips').position.z) < 0.25)
    if (i > 100 && i < 185) {
      if (y < 0.01) contact++
      if (y > 0.1) flight++
    }
  }
  assert.ok(contact > 10 && flight > 10)
  motions.release()
  assert.ok(toes.quaternion.angleTo(rest) < 0.0001)
  tick(8.1)
  assert.ok(bone('Hips').quaternion.angleTo(new Quaternion()) > 0.01)
})
for (const speed of [5.556, 8.1]) {
  test('Quaternius limits shoe drift during loaded steps at ' + speed + ' m/s', async () => {
    const { b, tick, legs } = await game()
    Object.assign(b, { x: -1, z: -3, yaw: 0 })
    const soles = legs.map((leg) => {
      const mesh = leg as SkinnedMesh
      const pos = mesh.geometry.attributes.position
      let toe = 0
      for (let i = 0; i < pos.count; i++) {
        if (pos.getY(i) < 0 && pos.getZ(i) > pos.getZ(toe)) toe = i
      }
      return { mesh, toe, loaded: [] as number[], plants: 0 }
    })
    for (let i = 0; i < 275; i++) {
      tick(speed)
      if (i < 55) continue
      for (const foot of soles) {
        const { mesh, toe, loaded } = foot
        if (new Box3().setFromObject(mesh, true).min.y < 0.013) {
          loaded.push(mesh.getVertexPosition(toe, new Vector3()).applyMatrix4(mesh.matrixWorld).z)
        } else {
          if (loaded.length >= 5) {
            assert.ok(Math.max(...loaded) - Math.min(...loaded) < 0.065)
            foot.plants++
          }
          loaded.length = 0
        }
      }
    }
    assert.ok(soles.every((s) => s.plants >= 2))
  })
}

test('Quaternius opens both sides of the stride as the sprint trigger increases', async () => {
  const tune = tuningFor('Quick', 'Trail')
  let previous = [0, 0]
  let jog = 0
  for (const trigger of [0, 0.25, 0.5, 0.75, 1]) {
    const { b, bone, tick } = await game()
    Object.assign(b, { yaw: 0, x: -1, z: -3 })
    const speed = movementScale(1, false, trigger, tune, 'Trail')
    const feet = ['Left', 'Right'].map((side) => bone(side + 'Foot'))
    const point = new Vector3()
    const reach = [0, 0]
    for (let i = 0; i < 264; i++) {
      tick(speed)
      if (i < 76) continue
      // Measure the side-on silhouette, independent of translation per cycle.
      const gap = feet[0].getWorldPosition(point).z - feet[1].getWorldPosition(point).z
      reach[0] = Math.max(reach[0], gap)
      reach[1] = Math.max(reach[1], -gap)
    }
    assert.ok(
      reach.every((value, i) => value > previous[i] + 0.01),
      'stride closed at trigger ' + trigger,
    )
    if (trigger === 0) jog = Math.max(...reach)
    previous = reach
  }
  assert.ok(Math.min(...previous) > jog + 0.15)
})

test('Quaternius sprint extends both knees smoothly through push-off and the loop seam', async () => {
  const { b, tick, bone } = await game()
  Object.assign(b, { yaw: 0, x: -1, z: -3 })
  const legs = ['Left', 'Right'].map((side) => ({
    joints: ['UpLeg', 'Leg', 'Foot'].map((name) => bone(side + name)),
    bends: [] as number[],
    path: [] as Vector3[],
  }))
  // Sample the live pose at 60 Hz for more than two full-speed cycles.
  for (let i = 0; i < 270; i++) {
    tick(8.1)
    if (i < 60 || i % 2 !== 0) continue
    for (const { joints, bends, path } of legs) {
      const [hip, knee, ankle] = joints.map((j) => j.getWorldPosition(new Vector3()))
      const bend = (hip.clone().sub(knee).angleTo(knee.clone().sub(ankle)) * 180) / Math.PI
      bends.push(bend)
      path.push(knee.sub(hip))
    }
  }
  for (const { bends, path } of legs) {
    // Keep real extension and recovery. A frozen knee would also be smooth.
    const straightest = Math.min(...bends)
    assert.ok(straightest > 9 && straightest < 22 && Math.max(...bends) > 100)
    for (let i = 2; i < path.length; i++) {
      assert.ok(Math.abs(bends[i] - bends[i - 1]) < 17, 'abrupt sprint knee extension')
      const change = path[i]
        .clone()
        .add(path[i - 2])
        .addScaledVector(path[i - 1], -2)
      assert.ok(change.length() < 0.045, 'knee changed direction too abruptly')
    }
  }
})

test('Quaternius running jump extends before contact and recovers on the same controller', async () => {
  const { b, wrist, tick } = await game()
  b.yaw = 0
  for (let i = 0; i < 92; i++) tick(5.556)
  b.buffer = 0.12
  let high = 0,
    step = 0
  const previous = wrist.getWorldPosition(new Vector3())
  for (let i = 0; i < 110; i++) {
    const y = tick(5.556)
    assert.ok(y >= -0.001)
    high = Math.max(high, y)
    const next = wrist.getWorldPosition(new Vector3())
    step = Math.max(step, next.distanceTo(previous))
    previous.copy(next)
  }
  assert.ok(high > 0.25 && b.grounded && step < 0.2, 'peak hand travel ' + step)
})
test('Quaternius kneeling pose reaches the sword, keeps the knee above ground and releases it', async () => {
  const { item, tick, wrist } = await game()
  tick()
  const goal = item.grip.clone()
  for (const held of [true, false]) {
    item.interact = true
    for (let i = 0; i < 75; i++) {
      assert.ok(tick() >= -0.001)
      if (held && i === 32) assert.ok(wrist.localToWorld(handGrip.clone()).distanceTo(goal) < 0.025)
      // Measure the lowest point on the shield rim while lifting or lowering it.
      const face = new Vector3(0, 0, 1).applyQuaternion(item.shieldRotation)
      const rim = item.shield.y + 0.076 * face.y - 0.31 * Math.hypot(face.x, face.z)
      assert.ok(rim > 0, 'shield rim crossed the ground')
    }
    assert.equal(item.held, held)
  }
})
test('Quaternius combo branches to recovery or connects once per queued strike within reach', async () => {
  for (const [presses, distance, expected] of [
    [1, 1, 1],
    [2, 1, 2],
    [3, 0.67, 3],
    [3, 1.38, 3],
    [3, 1.7, 3],
    [3, 2.5, 0],
  ]) {
    const { item, b, tick } = await game()
    Object.assign(b, { x: target.x, z: target.z - distance, yaw: 0 })
    item.held = true
    const hits: number[] = []
    for (let i = 0; i < 270; i++) {
      item.attack = i % 12 === 0 && i < presses * 12
      const previous = item.hits
      tick()
      if (item.hits > previous) hits.push(item.stage)
    }
    assert.deepEqual(hits, [0, 1, 2].slice(0, expected))
    assert.equal(item.action, 'idle')
    assert.equal(item.queued, 0)
  }
})

test('live Trail reversals plant either foot without changing travel or camera heading', async () => {
  for (const [frames, lead] of [
    [187, 'Left'],
    [138, 'Right'],
  ] as const) {
    const live = await game(),
      original = await game()
    const braking = new Box3(),
      exit = new Box3()
    live.b.yaw = original.b.yaw = Math.PI / 2
    live.b.x = original.b.x = -5
    const toe = (side: string) => live.bone(side + 'ToeBase').getWorldPosition(new Vector3())
    for (let i = -frames; i < 50; i++) {
      const x = i < 0 ? 5.556 : -5.556
      const min = live.tick(0, x, true)
      original.tick(0, x)
      assert.ok(min >= -0.001)
      assert.deepEqual(live.b, original.b)
      assert.equal(live.motions.planting(), i >= 0 && i < 46)
      assert.equal(original.motions.planting(), false)
      if (i >= 6 && i <= 12) braking.expandByPoint(toe(lead))
      if (i >= 14 && i <= 22) exit.expandByPoint(toe(lead === 'Left' ? 'Right' : 'Left'))
      if (i === 13) assert.ok(live.bone('Hips').position.y < 0.56)
    }
    for (const planted of [braking, exit])
      assert.ok(planted.getSize(new Vector3()).length() < 0.015)
  }
})

test('interrupting a pivot through neutral accepts new input and keeps pose changes continuous', async () => {
  for (const action of ['jump', 'release', 'redirect', 'toggle']) {
    const { b, tick, bone, motions } = await game()
    b.yaw = b.z = 0
    const joints = ['LeftHand', 'RightHand', 'LeftFoot', 'RightFoot'].map(bone)
    const positions = () => joints.map((j) => j.getWorldPosition(new Vector3()))
    for (let i = -135; i < 14; i++) tick(i < -2 ? 5.556 : i < 0 ? 0 : -5.556, 0, true)
    assert.equal(motions.planting(), true)
    let previous = positions()
    if (action === 'jump') b.buffer = 0.13
    // Include the Quick controller's full settling step after release.
    for (let i = 0; i < 24; i++) {
      const incoming = Math.abs(b.vz)
      tick(
        action === 'release' ? 0 : action === 'redirect' ? 5.556 : -5.556,
        0,
        action !== 'toggle',
      )
      assert.equal(motions.planting(), false)
      if (action === 'jump') assert.ok(!b.grounded && b.y > 0)
      if (action === 'release') assert.ok(Math.abs(b.vz) <= incoming)
      const current = positions()
      for (const [k, p] of current.entries())
        assert.ok(p.distanceTo(previous[k]) < 0.34, action + ' ' + joints[k].name + ' at ' + i)
      previous = current
    }
    if (action === 'redirect') assert.ok(b.vz > 0)
    if (action === 'release') assert.ok(Math.abs(b.vz) < 0.01)
  }
})

test('the forearm cuffs and sword grip stay fixed through all three hit windows', async () => {
  const { item, b, tick, bone } = await game()
  Object.assign(b, { x: target.x, z: target.z + 1, hills: true })
  item.held = true
  const hits: number[] = []
  for (let i = 0; i < 270; i++) {
    item.attack = i % 12 === 0 && i < 36
    const previous = item.hits
    tick()
    if (item.hits !== previous) hits.push(item.stage)
    for (const x of [0.083, -0.039]) {
      const cuff = new Vector3(x, 0, 0).applyQuaternion(item.shieldRotation).add(item.shield)
      const local = bone('LeftForeArm').worldToLocal(cuff)
      assert.ok(local.distanceTo(new Vector3(0.166 - x, 0, 0.008)) < 1e-5)
    }
    const handle = new Vector3(-0.174, 0.004, -0.043)
      .applyQuaternion(item.shieldRotation)
      .add(item.shield)
    assert.ok(
      bone('LeftHand')
        .worldToLocal(handle)
        .distanceTo(new Vector3(0.085, -0.043, 0)) < 1e-5,
    )
    const wrist = bone('RightHand')
    assert.ok(
      wrist.worldToLocal(item.grip.clone()).distanceTo(new Vector3(-0.088, -0.043, 0)) < 1e-5,
    )
    assert.ok(wrist.getWorldDirection(new Vector3()).distanceTo(item.direction) < 1e-5)
    const guard = new Vector3(1, 0, 0).applyQuaternion(item.swordRotation)
    assert.ok(
      guard.dot(new Vector3(1, 0, 0).applyQuaternion(wrist.getWorldQuaternion(new Quaternion()))) >
        0.9999,
    )
    assert.ok(Math.abs(item.direction.length() - 1) < 1e-6)
  }
  assert.deepEqual(hits, [0, 1, 2])
  item.interact = true
  for (let i = 0; i < 70; i++) tick()
  assert.ok(!item.held)
})
test('a full sprint and reversal on the steep hill clear the ground with both shoes and the shield', async () => {
  const { b, item, tick, legs, motions } = await game()
  Object.assign(b, { hills: true, z: -3, yaw: -Math.PI / 2, y: hillFloor(0, -3) })
  item.held = true
  let highest = 0,
    turn = false,
    touches = 0
  const p = new Vector3()
  for (let i = 0; i < 332; i++) {
    tick(0, i < 210 ? -8.1 : 8.1, true)
    assert.ok(b.grounded)
    assert.equal(b.y, hillFloor(b.x, b.z))
    highest = Math.max(highest, b.y)
    turn ||= motions.planting()
    let clearance = Infinity
    for (const leg of legs) {
      const mesh = leg as SkinnedMesh
      for (let v = 0; v < mesh.geometry.attributes.position.count; v++) {
        mesh.getVertexPosition(v, p).applyMatrix4(mesh.matrixWorld)
        clearance = Math.min(clearance, p.y - hillFloor(p.x, p.z))
      }
    }
    assert.ok(clearance >= -0.001)
    if (clearance < 0.01) touches++
    for (let j = 0; j < 24; j++) {
      const angle = (j * Math.PI) / 12
      p.set(0.31 * Math.sin(angle), 0.31 * Math.cos(angle), 0.11)
        .applyQuaternion(item.shieldRotation)
        .add(item.shield)
      assert.ok(p.y > hillFloor(p.x, p.z))
    }
  }
  assert.ok(highest > 3.65 && turn && touches > 45)
})
test('Hills supports a continuous descent, a running jump and a bounded play area', async () => {
  const { b, tick } = await game()
  b.hills = true
  let peak = 0
  // Run far enough past the crest at z = -10 to jump on the descent.
  for (let i = 0; i < 360 && b.z > -13.5; i++) {
    tick(-5.556)
    peak = Math.max(peak, b.y)
    assert.ok(b.grounded && !b.flight && !b.landing)
  }
  assert.ok(peak > 2.18 && b.y < peak - 0.4)
  b.buffer = 0.13
  tick(-5.556)
  assert.ok(!b.grounded && b.vy > 0)
  for (let i = 0; i < 230; i++) tick(-5.556)
  assert.ok(b.grounded && b.z >= -20 && b.z < -19.9 && b.vz === 0)
  assert.equal(b.y, hillFloor(b.x, b.z))
})

test('Sprint_Exit requires a sustained sprint followed by release', async () => {
  for (const [speed, trigger, expected] of [
    [1.575, 0, false],
    [5.556, 0, false],
    [8.1, 0, false],
    [8.1, 1, true],
  ] as const) {
    const { b, motions, tick } = await game()
    b.yaw = 0
    b.z = -4
    for (let i = 0; i < 100; i++) tick(speed, 0, true, trigger)
    let skid = false
    for (let i = 0; i < 60; i++) {
      tick(0, 0, true)
      skid ||= motions.skidding()
    }
    assert.equal(skid, expected)
    assert.equal(motions.skidding(), false)
  }
})
test('both traverses brace across the slope without rolling the downhill ankle', async () => {
  for (const sign of [-1, 1]) {
    const { b, tick, bone } = await game()
    Object.assign(b, { x: -7.8, z: -3 - sign * 1.25, hills: true, yaw: sign < 0 ? Math.PI : 0 })
    b.y = hillFloor(b.x, b.z)
    const side = sign < 0 ? 'Right' : 'Left'
    for (let i = 0; i < 300; i++) {
      tick(i < 194 ? sign * 1.32 : 0)
      const foot = bone(side + 'Foot')
      const shin = bone(side + 'Leg')
        .getWorldPosition(new Vector3())
        .sub(foot.getWorldPosition(new Vector3()))
        .normalize()
      const lateral = new Vector3(1, 0, 0).applyQuaternion(
        foot.getWorldQuaternion(new Quaternion()),
      )
      assert.ok(Math.abs(lateral.y) < 0.26, side + ' roll at ' + i)
      assert.ok(Math.abs(lateral.dot(shin)) < 0.21, side + ' ankle at ' + i)
    }
  }
})

test('a loaded jog keeps shoulder motion, the palm inward and the point forward', async () => {
  const span = (values: number[]) => Math.max(...values) - Math.min(...values)
  for (const mode of ['free', 'sword']) {
    const { b, item, tick, bone, wrist } = await game()
    Object.assign(b, { yaw: 0, z: -2 })
    item.held = mode === 'sword'
    const shoulders: number[] = [],
      right: number[] = [],
      left: number[] = [],
      stride: number[] = []
    const p = new Vector3()
    for (let i = 0; i < 220; i++) {
      tick(5.556)
      assert.equal(item.stow, 0)
      if (i < 73) continue
      // Measure the shoulder line after both spine and clavicle corrections.
      bone('RightArm').getWorldPosition(p).sub(bone('LeftArm').getWorldPosition(new Vector3()))
      shoulders.push(Math.atan2(p.z, -p.x))
      if (item.held) {
        // The fingers curl toward local -Y. With yaw zero, the thigh is at +X.
        const palm = p.set(0, -1, 0).applyQuaternion(wrist.getWorldQuaternion(new Quaternion()))
        assert.ok(palm.x > 0.68 && palm.y < 0.04)
        assert.ok(item.direction.z > 0.55 && item.direction.y < -0.15 && item.direction.x < -0.25)
      }
      right.push(bone('RightHand').getWorldPosition(p).z - b.z)
      left.push(bone('LeftHand').getWorldPosition(p).z - b.z)
      stride.push(bone('LeftFoot').getWorldPosition(p).z - b.z)
    }
    assert.ok(span(stride) > 0.8)
    if (mode === 'free') assert.ok(span(right) > 0.55)
    else {
      assert.ok(span(shoulders) > 0.34 && span(shoulders) < 0.66)
      assert.ok(span(right) > 0.03 && span(right) < 0.19)
    }
    if (mode !== 'sword') assert.ok(span(left) > 0.44)
  }
})
test('sword and shield stow on a sustained sprint and draw on slowdown or attack', async () => {
  const { b, item, tick, wrist } = await game()
  Object.assign(b, { yaw: 0, z: -5, hills: true, y: hillFloor(0, -5) })
  item.held = true
  const sprint = () => tick(8.1, 0, true, 1)
  for (let i = 0; i < 55; i++) tick(5.556)
  const last = item.grip.clone()
  const neutral = new Quaternion()
  for (let i = 0; i < 88; i++) {
    sprint()
    assert.ok(item.grip.distanceTo(last) < 0.2)
    assert.ok(wrist.quaternion.angleTo(neutral) < 0.6)
    last.copy(item.grip)
  }
  assert.equal(item.stow, 1)
  assert.ok(item.grip.distanceTo(item.backGrip) < 0.001)
  assert.ok(
    item.direction.distanceTo(new Vector3(0, 1, 0).applyQuaternion(item.backRotation)) < 0.001,
  )
  assert.ok(item.shield.z < b.z)
  for (let i = 0; i < 10; i++) tick(5.556)
  assert.equal(item.stow, 1)
  for (let i = 0; i < 70; i++) {
    tick(5.556)
    assert.ok(wrist.quaternion.angleTo(neutral) < 0.6)
  }
  assert.equal(item.stow, 0)
  assert.equal(item.carry, 1)
  for (let i = 0; i < 88; i++) sprint()
  assert.equal(item.stow, 1)
  item.attack = true
  for (let i = 0; i < 30; i++) {
    const dir = item.direction.clone()
    tick()
    assert.equal(item.action, 'attack')
    assert.ok(item.direction.distanceTo(dir) < 0.7)
  }
  assert.equal(item.stow, 0)
})
test('the hilt clears the shoulder, slides down the sheath and releases without a wrist jump', async () => {
  for (const phase of [0, 8, 24, 40]) {
    const { item, b, tick, wrist, bone } = await game()
    Object.assign(b, { yaw: 0, z: -5 })
    item.held = true
    for (let i = 0; i < 55 + phase; i++) tick(5.556)
    const last = wrist.getWorldPosition(new Vector3())
    const relative = new Vector3(),
      q = new Quaternion()
    let travel = 0,
      previous = Infinity,
      peak = 0,
      samples = 0
    for (let i = 0; i < 90; i++) {
      tick(8.1, 0, true, 1)
      const current = wrist.getWorldPosition(new Vector3())
      assert.ok(current.distanceTo(last) < 0.18, 'wrist jumped between frames')
      last.copy(current)
      peak = Math.max(peak, item.grip.y - bone('Neck').getWorldPosition(current).y)
      if (item.stow <= 0.65) {
        const cuff = bone('LeftForeArm').localToWorld(new Vector3(0.166, 0, 0.008))
        assert.ok(cuff.distanceTo(item.shield) < 0.001, 'shield left the arm during the swing')
        if (item.stow > 0.61) assert.ok(item.shield.z < b.z, 'shield has to reach the back first')
      }
      if (item.stow < 0.49 || item.stow > 0.72) continue
      const axis = new Vector3(0, 1, 0).applyQuaternion(item.backRotation)
      relative
        .subVectors(item.grip, item.backGrip)
        .applyQuaternion(q.copy(item.backRotation).invert())
      assert.ok(axis.y < -0.4 && item.direction.dot(axis) > 0.999)
      assert.ok(Math.hypot(relative.x, relative.z) < 0.002)
      assert.ok(-relative.y <= previous && relative.y <= 0.001)
      assert.ok(wrist.localToWorld(handGrip.clone()).distanceTo(item.grip) < 0.001)
      previous = -relative.y
      travel = Math.max(travel, previous)
      samples++
    }
    assert.ok(peak > 0.2 && travel > 0.25 && previous < 0.01 && samples >= 14)
    assert.equal(item.stow, 1)
  }
})

test('a low blade lifts clear of the uphill side on a traverse', async () => {
  const { b, item, tick } = await game()
  item.held = true
  Object.assign(b, { hills: true, yaw: 0, x: -7.8, z: -8, y: hillFloor(-7.8, -8) })
  const tip = new Vector3()
  for (let i = 0; i < 230; i++) {
    tick(5.556)
    tip.copy(item.grip).addScaledVector(item.direction, weaponLength)
    assert.ok(tip.y - hillFloor(tip.x, tip.z) > 0.05)
  }
})
