import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { readSoma } from './soma.ts'

// Two synthetic keys. SOMA has a static Root, hips in cm, and two neck joints.
function fixture() {
  const keys: string[][] = [[], []]
  // BVH channel values follow depth-first joint order.
  function branch(name: string, descendants: () => string, offset = '0 0 0'): string {
    const moving = name === 'Root' || name === 'Hips'
    for (const [i, k] of keys.entries()) {
      if (moving) k.push(name === 'Hips' && i ? '0 10 100' : '0 0 0')
      const angle = name === 'LeftArm' ? -80 : name === 'RightArm' ? 80 : 0
      k.push(angle + ' 0 ' + (i && name.startsWith('Neck') ? 10 : 0))
    }
    return `${name === 'Root' ? 'ROOT' : 'JOINT'} ${name}
{
OFFSET ${offset}
CHANNELS ${moving ? '6 Xposition Yposition Zposition' : '3'} Zrotation Yrotation Xrotation
${descendants()}}
`
  }
  function chain(names: string[], offsets: string[] = []): string {
    return names.length
      ? branch(names[0], () => chain(names.slice(1), offsets.slice(1)), offsets[0])
      : ''
  }
  const sides = ['Left', 'Right']
  const root = branch('Root', () =>
    branch(
      'Hips',
      () =>
        branch('Spine1', () =>
          branch('Spine2', () =>
            branch(
              'Chest',
              () =>
                chain(['Neck1', 'Neck2', 'Head']) +
                sides
                  .map((s) => chain([s + 'Shoulder', s + 'Arm', s + 'ForeArm', s + 'Hand']))
                  .join(''),
            ),
          ),
        ) +
        sides
          .map((s) =>
            chain(
              [s + 'Leg', s + 'Shin', s + 'Foot', s + 'ToeBase'],
              ['0 0 0', '0 -41 0', '0 -34.5 0'],
            ),
          )
          .join(''),
    ),
  )
  return (
    'HIERARCHY\n' +
    root +
    'MOTION\nFrames: 2\nFrame Time: 0.033333\n' +
    keys.map((k) => k.join(' ')).join('\n')
  )
}
test('SOMA BVH maps travel, vertical movement and both neck rotations onto the game skeleton', async () => {
  const { scene } = await new GLTFLoader().parseAsync(
    new Uint8Array(readFileSync('public/mannequin.glb')).buffer,
    '',
  )
  const hips = scene.getObjectByName('QuickRigCharacter_Hips')!
  const neck = scene.getObjectByName('QuickRigCharacter_Neck')!
  const motion = readSoma(fixture())
  assert.ok(Math.abs(motion.duration - 1 / 30) < 0.000001)
  const { pose } = motion.bind(scene)
  assert.equal(pose(0), 0)
  const y = hips.position.y
  assert.ok(Math.abs(y - 0.85) < 0.001)
  assert.ok(Math.abs(pose(0.5) - 0.5) < 0.0001)
  assert.ok(Math.abs(neck.rotation.x - Math.PI / 18) < 0.0001)
  assert.ok(Math.abs(pose(1) - 1) < 0.0001)
  assert.ok(Math.abs(hips.position.y - y - 0.1) < 0.0001)
  assert.ok(Math.abs(neck.rotation.x - Math.PI / 9) < 0.0001)
  assert.ok(
    Math.abs(
      scene.getObjectByName('QuickRigCharacter_LeftArm')!.rotation.z + (80 * Math.PI) / 180,
    ) < 0.0001,
  )
})
test('rejects invalid or incomplete takes before binding the scene', () => {
  assert.throws(() => readSoma('invalid'))
  assert.throws(() => readSoma(fixture().replace('LeftArm', 'Other')), /LeftArm/)
  assert.throws(() => readSoma(fixture().replace('0.033333', '0')))
})
