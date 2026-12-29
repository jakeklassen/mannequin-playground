import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Vector3, Box3, SkinnedMesh } from 'three'
import { createRig } from './rig.ts'
import { recordLaunch, recordPace, recordStop, recordTurn, tickRate } from './takes.ts'
import { floorAt, spawn, presets, step, tuningFor } from './motion.ts'
import { stanceFraction, strideLength, tau, trail } from './gait.ts'

async function setup() {
  const { scene } = await new GLTFLoader().parseAsync(
    new Uint8Array(readFileSync('public/mannequin.glb')).buffer,
    '',
  )
  const animate = createRig(scene)
  const b = spawn()
  b.yaw = 0
  b.gait = 1
  function render() {
    scene.position.z = b.z
    animate(b, 0)
    scene.updateMatrixWorld(true)
  }
  return { b, scene, render }
}

test('matching vertices on separate mesh pieces stay together for the entire stride', async () => {
  const { b, scene, render } = await setup()
  const vertices = new Map<string, Map<string, () => Vector3>>()
  scene.traverse((mesh) => {
    if (!(mesh instanceof SkinnedMesh)) return
    const pos = mesh.geometry.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const bind = new Vector3().fromBufferAttribute(pos, i)
      const key = bind
        .toArray()
        .map((x) => Math.round(x * 10000))
        .join()
      if (!vertices.has(key)) vertices.set(key, new Map())
      vertices
        .get(key)!
        .set(mesh.name, () =>
          mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld),
        )
    }
  })
  const seams = Array.from(vertices.values()).filter((s) => s.size > 1)
  assert.equal(seams.length, 61)
  for (const [style, v] of [
    ['Field', 1.65],
    ['Field', 4.2],
    ['Field', 7],
    ['Field', 9],
    ['Trail', trail.walk],
    ['Trail', trail.run],
    ['Trail', trail.sprint],
  ] as const) {
    b.style = style
    b.vz = v
    for (let i = 0; i < 120; i++) {
      b.phase = (tau * i) / 120
      render()
      for (const seam of seams) {
        const [a, c] = seam.values()
        assert.ok(
          a().distanceTo(c()) < 0.0001,
          'separation between ' + [...seam.keys()].join(' and '),
        )
      }
    }
  }
})

function toePoint(leg: SkinnedMesh) {
  const pos = leg.geometry.attributes.position
  let toe = 0
  for (let i = 1; i < pos.count; i++) {
    if (pos.getY(i) < 0 && pos.getZ(i) > pos.getZ(toe)) toe = i
  }
  // Track the sole itself. The ankle advances during toe-off.
  return () => leg.getVertexPosition(toe, new Vector3()).applyMatrix4(leg.matrixWorld)
}
for (const [style, v] of [
  ['Field', 4.2],
  ['Field', 7],
  ['Field', 9],
  ['Trail', trail.run],
  ['Trail', trail.sprint],
] as const) {
  test(
    style + ' run at ' + v + ' m/s plants each shoe, lifts the heel and drives the opposite arm',
    async () => {
      const { b, scene, render } = await setup()
      b.vz = v
      b.style = style
      const dt = strideLength(v, style) / v / 180
      for (const side of ['Left', 'Right']) {
        const leg = scene.getObjectByName(side + '_Leg') as SkinnedMesh
        const point = toePoint(leg)
        const joint = (id: string) =>
          scene.getObjectByName('QuickRigCharacter_' + id)!.getWorldPosition(new Vector3())
        b.phase = side === 'Left' ? 0 : Math.PI
        b.z = 0
        render()
        const contact = point().z
        const other = side === 'Left' ? 'Right' : 'Left'
        assert.ok(joint(other + 'Hand').z > joint(side + 'Hand').z + 0.4)
        let clearance = 0
        for (let i = 0; i < 180; i++) {
          render()
          const floor = new Box3().setFromObject(leg, true).min.y
          assert.ok(floor > -0.005, 'ground penetration ' + floor)
          if (i / 180 < stanceFraction(v, style)) {
            assert.ok(floor < 0.01, 'unplanted foot ' + floor)
            assert.ok(Math.abs(point().z - contact) < 0.008, 'toe drift ' + (point().z - contact))
          }
          clearance = Math.max(clearance, floor)
          step(b, 0, v, presets.Balanced, dt)
        }
        assert.ok(clearance > 0.18)
        render()
        assert.ok(Math.abs(point().z - contact - strideLength(v, style)) < 0.03)
      }
    },
  )
}

test('Trail shifts weight through each stride without moving the loaded shoe sideways', async () => {
  const { b, scene, render } = await setup()
  const hips = scene.getObjectByName('QuickRigCharacter_Hips')!
  const toe = toePoint(scene.getObjectByName('Left_Leg') as SkinnedMesh)
  const movement = new Box3()
  const contact = new Box3()
  Object.assign(b, { style: 'Trail', vz: trail.run, strideSpeed: trail.run })
  for (let i = 0; i < 120; i++) {
    const t = i / 120
    b.phase = t * tau
    b.z = t * strideLength(trail.run, 'Trail')
    render()
    movement.expandByPoint(hips.position)
    if (t < stanceFraction(trail.run, 'Trail')) contact.expandByPoint(toe())
  }
  const span = movement.getSize(new Vector3())
  assert.ok(Math.abs(span.z - 0.061) < 0.003)
  assert.ok(Math.abs(span.x - 0.068) < 0.003)
  const drift = contact.getSize(new Vector3())
  assert.ok(drift.x < 0.005 && drift.z < 0.008)
})

for (const preset of ['Balanced', 'Quick'] as const) {
  test(preset + ' Trail lands the last running step after release on either leg', async () => {
    const { b, scene, render } = await setup()
    const legs = ['Left', 'Right'].map((side) => scene.getObjectByName(side + '_Leg')!)
    const tune = tuningFor(preset, 'Trail')
    const take = recordLaunch(tune, 'Trail')
    assert.equal(take[0].vz, 0)
    assert.equal(take[160].vz, trail.run)
    assert.ok(take.some((s) => s.transfer?.kind === 'start'))
    assert.ok(take.some((s) => s.transfer?.kind === 'stop'))
    assert.equal(take.at(-1)!.vz, 0)
    // Sample one full cycle of release times at full speed.
    for (const state of take.slice(140, 204)) {
      Object.assign(b, state)
      let airborne = 0
      for (let i = 0; i < 60; i++) {
        step(b, 0, 0, tune, 1 / tickRate)
        render()
        const low = Math.min(...legs.map((leg) => new Box3().setFromObject(leg, true).min.y))
        airborne = low > 0.02 ? airborne + 1 : 0
        assert.ok(
          airborne <= (preset === 'Quick' ? 10 : 18),
          'both shoes above 2 cm for ' + airborne + ' ticks',
        )
      }
    }
  })
}

test('the first walking step pushes off without pulling the swing shoe backwards', async () => {
  const { b, scene, render } = await setup()
  b.gait = 0
  render()
  const foot = (side: string) =>
    scene.getObjectByName('QuickRigCharacter_' + side + 'Foot')!.getWorldPosition(new Vector3()).z
  const front = foot('Left'),
    back = foot('Right')
  for (let i = 0; i < 24; i++) {
    step(b, 0, 1.65, presets.Balanced, 1 / tickRate)
    render()
    assert.ok(Math.abs(foot('Left') - front) < 0.005)
    assert.ok(foot('Right') >= back - 0.003)
  }
  assert.ok(foot('Right') > front + 0.25)
})

test('at least one shoe carries the weight through a walk stop at any phase', async () => {
  const { b, scene, render } = await setup()
  const legs = ['Left', 'Right'].map((side) => scene.getObjectByName(side + '_Leg')!)
  for (let i = 0; i < 36; i++) {
    Object.assign(b, spawn(), {
      yaw: 0,
      gait: 1,
      strideSpeed: 1.65,
      vz: 1.65,
      phase: (tau * i) / 36,
    })
    for (let j = 0; j < 60; j++) {
      step(b, 0, 0, presets.Balanced, 1 / tickRate)
      render()
      const floor = Math.min(...legs.map((leg) => new Box3().setFromObject(leg, true).min.y))
      assert.ok(
        floor > -0.005 && floor < 0.01,
        'contact at phase ' + i + ' tick ' + j + ' was ' + floor + ' m',
      )
    }
  }
})

test('the final plant stays put while the trailing foot steps in, even when scrubbing', async () => {
  const { b, scene, render } = await setup()
  const take = recordStop(presets.Balanced)
  const planted = scene.getObjectByName('QuickRigCharacter_LeftFoot')!
  const behind = scene.getObjectByName('Right_Leg')!
  const frame = (index: number) => {
    Object.assign(b, take[index])
    render()
    return [planted.getWorldPosition(new Vector3()).z, new Box3().setFromObject(behind, true).min.y]
  }
  const [end, floor] = frame(320)
  const [support, clearance] = frame(268)
  assert.ok(Math.abs(end - support) < 0.005)
  assert.ok(floor < 0.006 && clearance > 0.035)
  frame(100)
  assert.deepEqual(frame(268), [support, clearance])
})

test('walk into run keeps the loaded toe in place as the stride lengthens', async () => {
  const { b, scene, render } = await setup()
  const take = recordPace(presets.Balanced)
  const leg = scene.getObjectByName('Right_Leg') as SkinnedMesh
  const toe = toePoint(leg)
  // Tick 64 requests a run with the right foot under the hips.
  Object.assign(b, take[63])
  render()
  const contact = toe().z
  let plantedTicks = 0
  for (const frame of take.slice(64, 90)) {
    Object.assign(b, frame)
    render()
    if (new Box3().setFromObject(leg, true).min.y > 0.01) break
    assert.ok(Math.abs(toe().z - contact) < 0.008)
    plantedTicks++
  }
  assert.ok(plantedTicks >= 10)
  // Foot placement must not slow the controller's acceleration.
  const classic = recordPace(presets.Balanced, 'Classic')
  for (let i = 64; i < 90; i++) assert.equal(take[i].vz, classic[i].vz)
})

for (const preset of ['Balanced', 'Quick'] as const)
  test(
    preset + ' keeps the Trail support ankle in place through both halves of the Turn replay',
    async () => {
      const { b, scene, render } = await setup()
      const take = recordTurn(tuningFor(preset, 'Trail'), 'Trail')
      const contacts = new Map<number, Vector3>()
      let ticks = 0
      for (const frame of take) {
        const edge = frame.transfer
        if (edge?.kind !== 'pivot') continue
        const f = frame.elapsed / edge.duration
        if (f < 0.32 || f > 0.54) continue
        Object.assign(b, frame)
        scene.rotation.y = b.yaw
        render()
        const side = edge.support === 1 ? 'Left' : 'Right'
        const leg = scene.getObjectByName(side + '_Leg')!
        const ankle = scene
          .getObjectByName('QuickRigCharacter_' + side + 'Foot')!
          .getWorldPosition(new Vector3())
        const first = contacts.get(edge.support)
        if (!first) contacts.set(edge.support, ankle)
        else assert.ok(ankle.distanceTo(first) < 0.005, 'sliding on ' + side)
        assert.ok(Math.abs(new Box3().setFromObject(leg, true).min.y) < 0.005)
        ticks++
      }
      assert.equal(contacts.size, 2)
      assert.ok(ticks >= 12)
    },
  )

test('Trail walk rises over the support leg and rolls off the planted toe', async () => {
  const { b, scene, render } = await setup()
  const v = trail.walk
  Object.assign(b, { style: 'Trail', vz: v, strideSpeed: v })
  const hip = scene.getObjectByName('QuickRigCharacter_Hips')!
  const leg = scene.getObjectByName('Left_Leg') as SkinnedMesh
  const point = toePoint(leg)
  const heights: number[] = [],
    plants: number[] = []
  for (let i = 0; i < 120; i++) {
    const t = i / 120
    b.phase = t * tau
    b.z = t * strideLength(v, b.style)
    render()
    heights.push(hip.position.y)
    const progress = t / stanceFraction(v, b.style)
    if (progress >= 0.3 && progress < 1) plants.push(point().z)
  }
  assert.ok(Math.max(...plants) - Math.min(...plants) < 0.006)
  const rise = Math.max(...heights) - Math.min(...heights)
  assert.ok(rise > 0.035 && rise < 0.05)
})

test('Trail flexes the knee through recovery and stands tall over the loaded foot at low speeds', async () => {
  const { b, scene, render } = await setup()
  const point = (name: string) =>
    scene.getObjectByName('QuickRigCharacter_Left' + name)!.getWorldPosition(new Vector3())
  const leg = scene.getObjectByName('Left_Leg')!
  for (const v of [0.15, 0.35, 0.5, 0.85, 1.2, trail.walk, 1.9]) {
    Object.assign(b, { style: 'Trail', vz: v, strideSpeed: v })
    const stance = stanceFraction(v, b.style)
    let bend = 0,
      lift = 0
    for (let i = 0; i < 120; i++) {
      b.phase = (tau * i) / 120
      render()
      const heel = new Box3().setFromObject(leg, true).min.y
      const knee = point('Leg')
      const angle =
        (knee.clone().sub(point('UpLeg')).angleTo(point('Foot').sub(knee)) * 180) / Math.PI
      if (i / 120 < stance) {
        assert.ok(heel >= -0.005 && heel < 0.01)
        if (i === Math.floor(stance * 60))
          assert.ok(angle > 6 && angle < 26, 'midstance knee ' + angle)
      } else {
        bend = Math.max(bend, angle)
        lift = Math.max(lift, heel)
      }
    }
    assert.ok(lift > 0.006 && bend < 73)
  }
})

test('both skinned shoes clear the lip and wall on a walk-off from either foot', async () => {
  const { scene } = await setup()
  const rig = createRig(scene, floorAt)
  const legs = ['Left', 'Right'].map((s) => scene.getObjectByName(s + '_Leg') as SkinnedMesh)
  const p = tuningFor('Quick', 'Trail')
  const point = new Vector3()
  for (const v of [0.2, 0.5, trail.walk, 2.3, trail.run, trail.sprint]) {
    for (let k = 0; k < 10; k++) {
      const b = {
        ...spawn('Trail'),
        yaw: 0,
        vz: v,
        phase: (k * tau) / 10,
        gait: 1,
        strideSpeed: v,
        y: 0.8,
        z: -4.5001,
      }
      for (let i = 0; i < 46; i++) {
        step(b, 0, v, p, 1 / tickRate)
        if (i === 0) assert.ok(!b.grounded && b.y < 0.8 && b.vy < 0)
        scene.position.set(b.x, b.y, b.z)
        rig(b, i / tickRate)
        scene.updateMatrixWorld(true)
        for (const m of legs) {
          for (let j = 0; j < m.geometry.attributes.position.count; j++) {
            m.getVertexPosition(j, point).applyMatrix4(m.matrixWorld)
            assert.ok(point.y >= -0.005 && (point.y >= 0.795 || point.z >= -4.505))
          }
        }
      }
      assert.ok(b.grounded && b.y === 0)
    }
  }
})
