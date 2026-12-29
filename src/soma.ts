import { Quaternion, Vector3, type Object3D, type Mesh } from 'three'
import { BVHLoader } from 'three/addons/loaders/BVHLoader.js'

// SOMA's standard T-pose is Y-up, +Z forward, with two neck joints.
// The target uses one neck and the same model-space rest axes.
const map: Record<string, string> = {
  Hips: 'Hips',
  Spine: 'Spine1',
  Spine1: 'Spine2',
  Spine2: 'Chest',
  Neck: 'Neck1',
  Head: 'Head',
}
for (const s of ['Left', 'Right']) {
  map[s + 'UpLeg'] = s + 'Leg'
  map[s + 'Leg'] = s + 'Shin'
  for (const name of ['Foot', 'ToeBase', 'Shoulder', 'Arm', 'ForeArm', 'Hand'])
    map[s + name] = s + name
}

export function readSoma(text: string) {
  const count = Number(text.match(/Frames:\s*(\d+)/)?.[1])
  if (!text.trim().startsWith('HIERARCHY') || !Number.isInteger(count) || count < 2 || count > 3600)
    throw Error('Expected a short SOMA motion with at least two frames.')
  const { clip, skeleton } = new BVHLoader().parse(text)
  const tracks = new Map(clip.tracks.map((t) => [t.name, t.values]))
  function track(id: string) {
    const data = tracks.get(id)
    if (!data || !data.every(Number.isFinite))
      throw Error('Invalid or missing ' + id + ' in SOMA BVH.')
    return data
  }
  const translation = track('Hips.position')
  const joints = Object.entries(map).map(([name, source]) => ({
    name,
    keys: track(source + '.quaternion'),
  }))
  const extra = track('Neck2.quaternion')
  const leg =
    skeleton.getBoneByName('LeftShin')!.position.length() +
    skeleton.getBoneByName('LeftFoot')!.position.length()
  const duration = clip.duration
  if (!Number.isFinite(duration) || duration <= 0 || !leg)
    throw Error('Invalid motion scale or timing.')
  const scale = 0.755 / leg
  return {
    duration,
    count,
    bind(scene: Object3D) {
      const joint = (name: string) => scene.getObjectByName('QuickRigCharacter_' + name)!
      const bones = joints.map(({ name, keys }) => ({ bone: joint(name), name, keys }))
      const hips = joint('Hips')
      const other = new Quaternion(),
        second = new Quaternion()
      const feet = ['LeftFoot', 'RightFoot'].map(joint)
      const hands = ['Left', 'Right'].map((s) => scene.getObjectByName(s + '_Hand') as Mesh)
      function rotation(
        q: Quaternion,
        keys: ArrayLike<number>,
        from: number,
        to: number,
        t: number,
      ) {
        q.fromArray(keys, 4 * from).slerp(other.fromArray(keys, 4 * to), t)
      }
      function apply(t: number) {
        const index = t * (count - 1),
          from = Math.floor(index),
          to = Math.min(count - 1, from + 1)
        for (const { bone, name, keys } of bones) {
          rotation(bone.quaternion, keys, from, to, index - from)
          if (name === 'Neck') {
            rotation(second, extra, from, to, index - from)
            bone.quaternion.multiply(second)
          }
        }
        for (const mesh of hands) mesh.morphTargetInfluences![0] = 0.45
        const position = (axis: number) =>
          (translation[from * 3 + axis] +
            (translation[to * 3 + axis] - translation[from * 3 + axis]) * (index - from) -
            translation[axis]) *
          scale
        hips.position.set(position(0), position(1), -0.026)
        return position(2)
      }
      // Remove only one constant height bias, preserving jumps and hip motion.
      let ground = Infinity,
        peak = 0
      const point = new Vector3()
      for (let i = 0; i < count; i++) {
        apply(i / (count - 1))
        peak = Math.max(peak, hips.position.y)
        for (const foot of feet) {
          foot.updateWorldMatrix(true, false)
          for (const z of [-0.065, 0.159])
            ground = Math.min(ground, point.set(0, -0.095, z).applyMatrix4(foot.matrixWorld).y)
        }
      }
      return {
        height: peak - ground + 0.98,
        pose(t: number) {
          const distance = apply(t)
          hips.position.y -= ground
          return distance
        },
      }
    },
  }
}
