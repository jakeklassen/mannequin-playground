import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Vector3 } from 'three'
import { spawn, tuningFor, floorAt } from './motion.ts'
import { createRig } from './rig.ts'
import { createGearPose } from './gear.ts'
import {
  actionPose,
  toggleGear,
  equipment,
  nearby,
  placeStick,
  target,
  tickPlayer,
} from './actions.ts'

const dt = 1 / 120
const tune = tuningFor('Quick', 'Trail')
async function practice() {
  const { scene } = await new GLTFLoader().parseAsync(
    new Uint8Array(readFileSync('public/mannequin.glb')).buffer,
    '',
  )
  const rig = createRig(scene, floorAt)
  const gear = createGearPose(scene)
  const wrist = scene.getObjectByName('QuickRigCharacter_RightHand')!
  const a = equipment(),
    b = spawn('Trail')
  let time = 0
  function tick() {
    tickPlayer(b, a, 0, 0, tune, dt)
    scene.position.set(b.x, b.y, b.z)
    scene.rotation.y = b.yaw
    const pose = actionPose(a, b)
    gear.restore()
    rig(b, (time += dt), pose)
    placeStick(a, b, gear.apply(a, b, pose), wrist)
  }
  return { a, b, tick, wrist }
}

test('the resting stick stays put and the hand reaches the grip at pickup', async () => {
  const { a, b, tick, wrist } = await practice()
  tick()
  const direction = a.direction.clone(),
    grip = a.grip.clone()
  b.yaw = 0
  tick()
  assert.ok(a.direction.distanceTo(direction) < 1e-6)
  b.yaw = Math.PI
  assert.ok(nearby(a, b))
  a.interact = true
  for (let i = 0; i < 68; i++) {
    tick()
    if (i === 32)
      assert.ok(wrist.localToWorld(new Vector3(-0.087, 0, 0.012)).distanceTo(grip) < 0.05)
  }
  assert.ok(a.held && a.action === 'idle')
  for (const held of [false, true]) {
    a.interact = true
    for (let i = 0; i < 68; i++) tick()
    assert.equal(a.held, held)
    assert.equal(nearby(a, b), !held)
    assert.equal(a.action, 'idle')
  }
})

test('a remote stick, an empty hand and airborne actions are ignored', () => {
  const a = equipment(),
    b = { ...spawn('Trail'), x: 3 }
  a.interact = a.attack = true
  tickPlayer(b, a, 0, 0, tune, dt)
  assert.equal(a.action, 'idle')
  b.x = 0
  a.attack = true
  tickPlayer(b, a, 0, 0, tune, dt)
  assert.equal(a.action, 'idle')
  a.held = true
  b.buffer = 0.13
  for (let i = 0; i < 32; i++) {
    a.attack = a.interact = true
    tickPlayer(b, a, 0, 0, tune, dt)
    assert.ok(!b.grounded && a.held && a.action === 'idle')
  }
})

test('the real hand lands one hit per buffered swing, only within reach', async () => {
  const { a, b, tick } = await practice()
  for (const [distance, yaw, expected] of [
    [0.67, 0, 3],
    [1.38, 0.55, 3],
    [1.7, 0, 3],
    [2.5, 0, 0],
    [1.35, Math.PI, 0],
  ]) {
    Object.assign(b, spawn('Trail'), { x: target.x, z: target.z - distance, yaw })
    Object.assign(a, equipment(), { held: true })
    const hits: number[] = []
    for (let i = 0; i < 215; i++) {
      a.attack = i === 0 || i === 20 || i === 48
      const previous = a.hits
      tick()
      if (a.hits !== previous) {
        hits.push(a.stage)
        assert.ok(a.contact.y >= 0.46 && a.contact.y <= 1.62)
        assert.ok(
          Math.hypot(a.contact.x - target.x, a.contact.z - target.z) <= target.radius + 0.055,
        )
      }
    }
    assert.equal(a.hits, expected)
    assert.deepEqual(hits, expected ? [0, 1, 2] : [])
    assert.equal(a.action, 'idle')
    assert.equal(a.queued, 0)
  }
})

test('a single swing recovers and a later input opens a new combo', async () => {
  const { a, b, tick } = await practice()
  Object.assign(b, { x: target.x, z: target.z - 1, yaw: 0 })
  a.held = true
  for (let i = 0; i < 2; i++) {
    a.attack = true
    for (let j = 0; j < 80; j++) tick()
    assert.equal(a.hits, i + 1)
    assert.equal(a.stage, 0)
    assert.equal(a.action, 'idle')
  }
})

test('procedural attacks also aim with the wrist and connect with the visible blade', async () => {
  const { a, b, tick, wrist } = await practice()
  Object.assign(b, { x: target.x, z: target.z + 1 })
  toggleGear(a)
  const hits: number[] = []
  for (let i = 0; i < 270; i++) {
    a.attack = i % 12 === 0 && i < 36
    const count = a.hits
    tick()
    if (a.hits > count) hits.push(a.stage)
    assert.ok(wrist.getWorldDirection(new Vector3()).distanceTo(a.direction) < 1e-5)
  }
  assert.deepEqual(hits, [0, 1, 2])
})
