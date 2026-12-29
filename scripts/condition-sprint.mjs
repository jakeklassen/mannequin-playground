import { Box3, MathUtils, Quaternion, Vector3, Vector4 } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { playOnce } from '../src/retarget.ts'

// Centre the filter on each key so contact timing doesn't lag the controller.
// The final key repeats the first and must not count twice in the window.
function soften(track, duration) {
  const n = track.times.length - 1
  const sigma = (0.03 * n) / duration
  const radius = Math.ceil(3 * sigma)
  const source = track.values.slice()
  const centre = new Vector4(),
    q = new Vector4(),
    sum = new Vector4()
  for (let i = 0; i < n; i++) {
    centre.fromArray(source, i * 4)
    sum.set(0, 0, 0, 0)
    for (let j = -radius; j <= radius; j++) {
      q.fromArray(source, 4 * ((i + j + n) % n))
      // Opposite quaternion signs can describe the same joint orientation.
      const weight = Math.exp(-0.5 * (j / sigma) ** 2)
      sum.addScaledVector(q, q.dot(centre) < 0 ? -weight : weight)
    }
    sum.normalize().toArray(track.values, i * 4)
  }
  track.values.copyWithin(4 * n, 0, 4)
}

// Adjust thigh pitch around the character's lateral axis. The calf retains
// its local rotation, so this changes reach without straightening the knee.
// Counter-rotate at the ankle to preserve the shoe's original orientation.
function adjustSwing(clip, pitch) {
  const rotations = (joint) =>
    clip.tracks.find((track) => track.name === 'QuickRigCharacter_' + joint + '.quaternion').values
  const hips = rotations('Hips')
  const axis = new Vector3(),
    delta = new Quaternion()
  const pelvis = new Quaternion(),
    thigh = new Quaternion(),
    calf = new Quaternion(),
    shoe = new Quaternion()
  for (const side of ['Left', 'Right']) {
    const upper = rotations(side + 'UpLeg'),
      lower = rotations(side + 'Leg'),
      foot = rotations(side + 'Foot')
    for (let i = 0; i < hips.length; i += 4) {
      const angle = pitch(side, i / (hips.length - 4))
      if (!angle) continue
      pelvis.fromArray(hips, i)
      thigh.fromArray(upper, i)
      calf.fromArray(lower, i).premultiply(thigh).premultiply(pelvis)
      shoe.fromArray(foot, i)
      delta.setFromAxisAngle(axis.set(1, 0, 0).applyQuaternion(pelvis.invert()), angle)
      thigh.premultiply(delta).normalize().toArray(upper, i)
      delta.setFromAxisAngle(axis.set(1, 0, 0).applyQuaternion(calf.invert()), -angle)
      shoe.premultiply(delta).normalize().toArray(foot, i)
    }
  }
}

function softenLegs(clip) {
  for (const track of clip.tracks) {
    if (/(Left|Right)(UpLeg|Leg|Foot|ToeBase)\.quaternion$/.test(track.name))
      soften(track, clip.duration)
  }
}

export function conditionJog(clip) {
  softenLegs(clip)
  const { smoothstep } = MathUtils
  // The forward and leaning jogs share left contact at phase zero.
  // Recover the heel sooner and shorten the reach ahead of touchdown.
  adjustSwing(clip, (side, phase) => {
    const t = (phase + (side === 'Right' ? 0.5 : 0)) % 1
    const recover = smoothstep(t, 0.18, 0.405) * (1 - smoothstep(t, 0.475, 0.69))
    const reach = smoothstep(t, 0.6, 0.795) * (1 - smoothstep(t, 0.835, 0.99))
    return 0.115 * reach - 0.235 * recover
  })
  // Reduce the high point of the jog's bounce on this rig, keeping the
  // height during support and the entire forward travel track intact.
  const hip = clip.tracks.find((t) => t.name.endsWith('_Hips.position'))
  for (let i = 1; i < hip.values.length; i += 3)
    hip.values[i] -= 0.035 * smoothstep(hip.values[i], 0.765, 0.88)
}

const support = { Left: 0.123, Right: 0.67 }

// Quaternius UAL1 Sprint_Loop extends the trailing knee in one source frame.
// Work on the retargeted legs only. Preserve the source and the upper body.
export function conditionSprint(clip, target) {
  softenLegs(clip)

  // Measure the smoothed shoes on the actual mesh. Retain a little clearance
  // either side of support so the heel doesn't skim along the ground.
  const rig = clone(target)
  const sample = playOnce(rig, clip)
  const legs = ['Left', 'Right'].map((side) => rig.getObjectByName(side + '_Leg'))
  const hip = clip.tracks.find((t) => t.name.endsWith('_Hips.position'))
  const n = hip.times.length - 1
  const bounds = new Box3()
  const floor = [],
    heights = [],
    offsets = [],
    planted = []
  const { smoothstep } = MathUtils
  for (let i = 0; i < n; i++) {
    sample(hip.times[i])
    const low = Math.min(...legs.map((leg) => bounds.setFromObject(leg, true).min.y))
    const y = hip.values[i * 3 + 1]
    // These two support windows are asymmetric in this particular take.
    const phase = i / n
    const mid = phase < 0.4 || phase > 0.9 ? support.Left : support.Right
    const t = phase - mid - Math.round(phase - mid)
    const d = Math.abs(t)
    const lift = 0.042 * smoothstep(d, 0.036, 0.123) * (1 - smoothstep(d, 0.123, 0.21))
    floor.push(y - low + lift)
    heights.push(Math.max(y, floor[i]))
    planted.push(d <= 0.036)
    offsets.push(-0.24 * t * (1 - smoothstep(d, 0.075, 0.2)))
  }
  // Ease the pelvis up to the required height instead of snapping it up
  // on the first penetrating frame. Keep the load-bearing samples fixed.
  let curve = heights
  for (let pass = 0; pass < 12; pass++) {
    curve = curve.map((_, i) => {
      if (planted[i]) return floor[i]
      const adjacent = (curve[(i + n - 1) % n] + curve[(i + 1) % n]) / 2
      return Math.max(floor[i], MathUtils.lerp(heights[i], adjacent, 0.7))
    })
  }
  for (let i = 0; i <= n; i++) {
    hip.values[3 * i + 1] = curve[i % n]
    // Apply the same correction on the loop seam, preserving net travel.
    hip.values[3 * i + 2] += offsets[i % n]
  }

  // Open the sprint in flight, leaving the measured support windows alone.
  adjustSwing(clip, (side, phase) => {
    const offset = phase - support[side]
    const t = offset - Math.round(offset)
    const swing = Math.sin(2 * Math.PI * t) * smoothstep(Math.abs(t), 0.076, 0.19)
    return (t < 0 ? 0.26 : 0.275) * swing
  })
}
