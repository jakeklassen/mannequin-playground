// node scripts/bake-quaternius.mjs <UAL1 root-motion GLB> <UAL2 Standard in-place GLB>
// Bake onto the actual play rig once, independent of the current browser pose.
import { readFileSync, writeFileSync } from 'node:fs'
import { Group } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { retarget } from '../src/retarget.ts'
import { conditionJog, conditionSprint } from './condition-sprint.mjs'

const loader = new GLTFLoader()
async function load(file) {
  return loader.parseAsync(new Uint8Array(readFileSync(file)).buffer, '')
}
const locomotion = await load(process.argv[2])
const combat = await load(process.argv[3])
const target = await load('public/mannequin.glb')
const names = [
  'Idle_Loop',
  'Walk_Loop',
  'Jog_Fwd_Loop',
  'Sprint_Loop',
  'Jog_Fwd_LeanL_Loop',
  'Jog_Fwd_LeanR_Loop',
  'Jump_Start',
  'Jump_Loop',
  'Jump_Land',
  'PickUp_Kneeling',
  'Sword_Idle',
  'Sprint_Enter',
  'Sprint_Exit',
]
const extra = [
  'NinjaJump_Start',
  'NinjaJump_Idle_Loop',
  'NinjaJump_Land',
  'Sword_Regular_A',
  'Sword_Regular_A_Rec',
  'Sword_Regular_B',
  'Sword_Regular_B_Rec',
  'Sword_Regular_C',
]
const animations = [...names, ...extra].map((name) => {
  const source = extra.includes(name) ? combat : locomotion
  const take = source.animations.find((a) => a.name === name)
  if (!take) throw Error('Missing Quaternius animation ' + name)
  const { clip, mapped } = retarget(source.scene, take, target.scene, { fps: 60 })
  if (mapped !== 22) throw Error('Unexpected joint count ' + mapped)
  if (name.startsWith('Jog_Fwd_')) conditionJog(clip)
  if (name === 'Sprint_Loop') conditionSprint(clip, target.scene)
  if (name === 'Jog_Fwd_Loop') {
    const z = clip.tracks.at(-1).values
    if (z.at(-1) - z[2] < 1) throw Error('Use the UAL1 root-motion version')
  }
  return clip
})
// Keep the root travel in the asset for measuring stride length at load.
// The mannequin already ships with the app, so only export the hierarchy.
const rig = new Group()
rig.add(target.scene.getObjectByName('QuickRigCharacter_Hips').clone())
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}
const output = await new GLTFExporter().parseAsync(rig, { binary: true, animations })
writeFileSync('public/quaternius-gameplay.glb', new Uint8Array(output))
console.log('Baked', animations.length, 'clips into', output.byteLength, 'bytes')
