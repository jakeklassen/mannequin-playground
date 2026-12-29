import { Group, LoadingManager, SkeletonHelper, Vector3, type Object3D, type Mesh } from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { retarget, playOnce } from './retarget.ts'
import { dressMannequin } from './mannequin.ts'

export type Model = { label: string; asset: GLTF }
export async function readModel(input: File | string, label: string): Promise<Model> {
  const bytes = await (async () => {
    if (typeof input !== 'string') {
      if (input.size > 48 * 1024 * 1024) throw Error('Choose a self-contained GLB below 48 MB.')
      return input.arrayBuffer()
    }
    const response = await fetch(input)
    if (!response.ok) throw Error('Cannot load ' + label)
    return response.arrayBuffer()
  })()
  if (bytes.byteLength < 20 || new DataView(bytes).getUint32(0, true) !== 0x46546c67)
    throw Error('Expected a binary GLB file.')
  const manager = new LoadingManager()
  manager.setURLModifier((url) => {
    if (/^(blob:|data:)/.test(url)) return url
    throw Error('Use a GLB with embedded textures and buffers.')
  })
  const asset = await new GLTFLoader(manager).parseAsync(bytes, '')
  if (input === './mannequin.glb') dressMannequin(asset.scene)
  return { label, asset }
}

export function compare(source: Model, target: Model, index: number) {
  const motion = source.asset.animations[index]
  if (!motion) throw Error('Choose a source GLB with an animated humanoid.')
  const result = retarget(source.asset.scene, motion, target.asset.scene)
  const group = new Group()
  function figure(model: Model, original: boolean) {
    const scene = clone(model.asset.scene)
    const clip = original ? motion : result.clip
    const sample = playOnce(scene, clip)
    const container = new Group()
    const pivot = new Group()
    group.add(container)
    container.add(pivot)
    pivot.add(scene)
    pivot.quaternion.copy(original ? result.sourceBasis : result.targetBasis)
    let visibleMesh = false
    scene.traverse((o) => {
      if ((o as Mesh).isMesh) {
        visibleMesh = true
        o.frustumCulled = false
      }
    })
    if (!visibleMesh) {
      const helper = new SkeletonHelper(scene)
      group.add(helper)
    }
    const hips = scene.getObjectByName(original ? result.sourceHips : result.targetHips)!
    // Keep each runner in its own lane. Subtract net travel only from
    // the preview, leaving all translation in the reusable output clip.
    const horizontal = (time: number) => {
      sample(time)
      return hips.getWorldPosition(new Vector3()).setY(0)
    }
    const start = horizontal(0),
      travel = horizontal(clip.duration).sub(start)
    const size = original ? result.sourceLength : result.targetLength
    const factor = (visibleMesh ? 0.755 : 0.47) / size
    pivot.scale.setScalar(factor)
    return (t: number, x: number, z: number) => {
      sample(clip.duration * t)
      pivot.position.copy(start).addScaledVector(travel, t).multiplyScalar(-factor)
      container.position.set(x, 0, z)
    }
  }
  const left = figure(source, true),
    right = figure(target, false)
  return {
    source,
    target,
    index,
    group,
    result,
    pose(t: number, angle: number, both: boolean) {
      const x = both ? Math.cos(angle) * 1.025 : 0,
        z = both ? Math.sin(angle) * 1.025 : 0
      group.children[0].visible = both
      for (const child of group.children) if (child instanceof SkeletonHelper) child.visible = both
      if (both) left(t, -x, -z)
      right(t, x, z)
    },
    dispose() {
      group.removeFromParent()
      group.traverse((o: Object3D) => {
        if (o instanceof SkeletonHelper) o.dispose()
      })
    },
  }
}
export type Transfer = ReturnType<typeof compare>
