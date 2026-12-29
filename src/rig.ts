import {
  Bone,
  Euler,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  type Object3D,
} from 'three'
import { gravityFor, speed, type Body, type Ground } from './locomotion.ts'
import type { ActionPose } from './actions.ts'
import { groundFoot } from './footwork.ts'
import { hipHeight, sample, runWeight, sprintWeight, stanceFraction, tau } from './gait.ts'

const { lerp, clamp, smoothstep } = MathUtils
const { sin, cos, atan2, acos } = Math

// The hand lingers forward as the opposite heel lands. Elbow and wrist
// arrive at their extremes a little later than the upper arm.
function walkArm(t: number) {
  return sample(t, [
    [0, 0.215, 0.13],
    [0.065, 0.22, 0],
    [0.17, 0.17, -0.98],
    [0.285, 0.01, -1.75],
    [0.4, -0.18, -1.13],
    [0.58, -0.26, 0],
    [0.68, -0.195, 1.15],
    [0.805, 0.005, 1.65],
    [0.91, 0.16, 1.05],
    [1, 0.215, 0.13],
  ])
}

const suit = new MeshStandardMaterial({ color: '#243448', roughness: 0.75 })
const shell = new MeshStandardMaterial({ color: '#ff571d', roughness: 0.53 })
const light = new MeshStandardMaterial({ color: '#f4f7f7' })
export function createRig(scene: Object3D, ground: Ground = () => 0) {
  scene.traverse((o) => {
    if (o instanceof Mesh) {
      o.castShadow = true
      o.frustumCulled = false
      o.material = o.name === 'Torso' ? shell : /Head|Upper_Arm/.test(o.name) ? light : suit
    }
  })
  const joint = (name: string) => scene.getObjectByName('QuickRigCharacter_' + name) as Bone
  const hips = joint('Hips'),
    spine = joint('Spine'),
    chest = joint('Spine2'),
    neck = joint('Neck')
  // Bind-pose offset. The cached scene may already be posed when switching views.
  const restZ = -0.026
  const limbs = [1, -1].map((sign) => {
    const side = sign === 1 ? 'Left' : 'Right'
    return {
      sign,
      thigh: joint(side + 'UpLeg'),
      shin: joint(side + 'Leg'),
      foot: joint(side + 'Foot'),
      shoulder: joint(side + 'Shoulder'),
      arm: joint(side + 'Arm'),
      wrist: joint(side + 'Hand'),
      elbow: joint(side + 'ForeArm'),
      hand: scene.getObjectByName(side + '_Hand') as Mesh,
    }
  })
  const rot = new Euler(),
    q = new Quaternion()
  // Specify each segment in the character's coordinate system, irrespective of
  // the parent's twist or the player's heading in the world.
  function pose(bone: Bone, parent: Quaternion, x: number, y = 0, z = 0) {
    q.setFromEuler(rot.set(x, y, z, 'YXZ'))
    bone.quaternion.copy(parent).invert().multiply(q)
  }
  const spineRot = new Quaternion(),
    chestRot = new Quaternion(),
    armRot = new Quaternion(),
    legRot = new Quaternion()
  return (b: Body, time: number, action: ActionPose = null, previousRun = false) => {
    const v = b.strideSpeed || speed(b),
      run = runWeight(v, b.style),
      sprint = sprintWeight(v, b.style)
    const trail = b.style === 'Trail'
    // The feet leave the current step on launch. On descent, reach for the
    // surface below, including raised platforms, before contact.
    const falling = b.grounded ? 0 : smoothstep(-b.vy, -2, 5)
    const drop = b.grounded ? 0 : Math.max(0, b.y - ground(b.x, b.z))
    const gravity = gravityFor(b.style)
    const timeToContact = (b.vy + Math.sqrt(b.vy ** 2 + 2 * gravity * drop)) / gravity
    const steppingOff = trail && !b.launched
    const moving = trail ? smoothstep(b.airSpeed, 0.2, 4.2) : 1
    const air =
      smoothstep(b.flight, 0, steppingOff ? 0.09 : 0.103) *
      smoothstep(timeToContact, 0, trail ? 0.115 : 0.16)
    const liftOff = steppingOff ? 0 : 1 - smoothstep(b.flight, 0.06, 0.32)
    const tuck = trail ? 1 - smoothstep(Math.abs(b.vy), 0, 8) : 0
    const balance = steppingOff ? smoothstep(drop, 0, 1.3) : 0
    const stride = b.gait * (1 - air) * (1 - b.pivot)
    const cycle = (b.phase / tau) % 1
    const impact = (trail ? 0.18 : 0.245) * b.impact
    const rest = 0.836 + sin(time * 2.8) * 0.002 - b.brake * 0.065
    const stance = b.stance * (1 - b.gait) * (1 - air) * (1 - b.pivot)
    const field = b.style !== 'Classic'
    const walk = field ? 1 - run : 0
    const swingSize = field ? lerp(0.26, 1, smoothstep(v, 0, 1.65)) : 1
    const drive = run * stride
    // Slow over the loaded foot, then push through the stride. These are
    // body offsets in metres, independent of the controller's speed.
    const weight = sin(b.phase + 0.42)
    const running = trail && !previousRun ? drive : 0
    const startLoad = running * b.drive
    const stopLoad = trail && !previousRun ? run * b.brake * (1 - air) : 0
    const surge =
      -running * (0.0305 + 0.018 * sprint) * sin(2 * b.phase - 1.08) +
      0.035 * startLoad -
      0.056 * stopLoad
    const hipTurn = -cos(b.phase + 0.94) * stride * (0.1 + 0.075 * run + 0.04 * sprint)
    const shift = weight * stride + 0.45 * stance
    hips.position.y =
      lerp(rest, hipHeight(cycle, v, b.style), stride) -
      impact -
      (steppingOff ? 0.012 : 0.032) * air
    if (b.transfer?.kind === 'stop') {
      // Catch the weight on the last contact before rising to standing.
      const f = b.elapsed / b.transfer.duration
      hips.position.y -=
        b.transfer.gait * 0.027 * smoothstep(f, 0, 0.16) * (1 - smoothstep(f, 0.24, 0.63))
    }
    // Plant before driving out. Lead the turn with the shoulders and
    // let the hips sink onto the supporting leg at the direction change.
    const support = b.transfer?.support ?? b.stance
    hips.position.y -= action?.crouch ?? 0
    hips.position.z = restZ + (action?.load ?? 0) + surge
    hips.position.y -= 0.101 * b.pivot + 0.022 * b.drive
    hips.position.x =
      shift * lerp(trail ? 0.027 : 0.032, 0.027, run) +
      0.015 * support * b.pivot +
      running * (0.007 + 0.008 * sprint) * weight
    hips.rotation.set(
      0,
      hipTurn +
        0.32 * (action?.twist ?? 0) +
        0.175 * b.steer -
        air * b.lead * 0.15 -
        0.094 * stance,
      (trail ? -0.032 - 0.032 * run : -0.064) * shift,
    )
    const tilt =
      (action?.tilt ?? 0) +
      0.032 +
      stride * (0.04 - 0.025 * walk) +
      b.pivot * 0.165 +
      b.drive * 0.079 +
      0.125 * startLoad +
      0.07 * stopLoad +
      running * (0.074 - 0.046 * sprint + 0.039 * cos(2 * b.phase - 1.75)) +
      (trail ? drive * (0.048 - 0.03 * sprint) : 0) +
      drive * (0.083 + 0.2 * sprint) +
      0.046 * drive * cos(2 * b.phase - 1.22) +
      b.lean * (0.177 - 0.076 * walk) +
      impact * 1.71 +
      air * (trail ? 0.04 + 0.125 * moving + 0.09 * tuck : 0.06 + 0.22 * liftOff + 0.18 * falling)
    const bank =
      -b.bank * 0.5 - 0.087 * b.steer + air * b.lead * (0.115 * liftOff - 0.086 * falling)
    // Pelvis leads the ribcage. Counter-rotate the neck to keep the gaze steady.
    const shoulderTurn =
      (action?.twist ?? 0) +
      cos(b.phase + 0.44) * stride * (0.155 + 0.206 * run - 0.042 * walk) +
      (0.14 + 0.19 * liftOff - 0.1 * falling) * b.lead * air * moving +
      b.look * 0.4 +
      0.27 * b.steer +
      0.085 * stance
    pose(spine, hips.quaternion, tilt * 0.6, shoulderTurn * 0.26, bank * 0.54 - 0.04 * shift)
    spineRot.copy(q)
    pose(chest, spineRot, tilt, shoulderTurn, bank + 0.162 * drive * sin(b.phase - 0.07))
    chestRot.copy(q)
    pose(
      neck,
      chestRot,
      0.035 +
        tilt * 0.2 +
        0.018 * drive * sin(2 * b.phase) +
        running * 0.044 * sin(2 * b.phase - 1.25),
      b.look * 0.87 + shoulderTurn * 0.12 + 0.2 * b.steer,
      bank * 0.28,
    )

    // Locate the back wall of a drop in the pose's forward axis. The heel
    // must clear the lip and stay in front of the wall during recovery.
    let heelLimit = -Infinity
    if (steppingOff) {
      const behind = (d: number) => ground(b.x - d * sin(b.yaw), b.z - d * cos(b.yaw)) > b.y
      if (behind(0.64)) {
        let near = 0,
          far = 0.64
        for (let i = 0; i < 7; i++) {
          const d = (near + far) / 2
          if (behind(d)) far = d
          else near = d
        }
        heelLimit = 0.15 - near
      }
    }
    for (const { sign, thigh, shin, foot, shoulder, arm, elbow, wrist, hand } of limbs) {
      const t = (cycle + (sign < 0 ? 0.5 : 0)) % 1
      const leading = sign === b.lead
      const target = groundFoot(b, sign, previousRun)
      const hipZ = -thigh.position.x * sin(hips.rotation.y)
      const h =
        hips.position.y + thigh.position.x * sin(hips.rotation.z) - lerp(0.0945, target.y, 1 - air)
      const z = target.z * (1 - air) - hipZ - (action?.load ?? 0) - surge
      // Hold the loaded foot in the lane while the pelvis crosses over it.
      // Release it before recovery. The pivot has its own ground anchor.
      if (running && target.plantX === undefined) {
        const stance = stanceFraction(v, b.style)
        const anchor = 1 - smoothstep(t, stance, stance + 0.18) + smoothstep(t, 0.78, 1)
        target.plantX = sign * (0.086 + 0.006 * sprint)
        target.weight = running * anchor
      }
      // Trail the heel to the inside and lead the next step with the knee.
      const lock = (target.weight ?? 0) * (1 - air)
      const swing = (1 - lock) * drive * smoothstep(t, 0.31, 0.5) * (1 - smoothstep(t, 0.73, 0.978))
      let spread =
        sign * (lerp(0.029, -0.085, stride) + 0.13 * swing + 0.115 * air) +
        ((target.side ?? 0) * (1 - air)) / Math.max(0.48, h)
      // Solve lateral reach first during a pivot. The rig has small
      // horizontal offsets at both knee and ankle. Account for these
      // before projecting the two segments onto the bending plane.
      if (lock && target.plantX !== undefined) {
        const hipX =
          hips.position.x + thigh.position.x * cos(hips.rotation.y) * cos(hips.rotation.z)
        const dx = target.plantX - hipX
        const length = -shin.position.y - foot.position.y
        const offset = shin.position.x + foot.position.x
        const angle =
          Math.asin(clamp(dx / Math.hypot(length, offset), -0.46, 0.46)) - atan2(offset, length)
        spread = lerp(spread, angle, lock)
      }
      const upper = lerp(
          -shin.position.y,
          -shin.position.y * cos(spread) - shin.position.x * sin(spread),
          lock,
        ),
        lower = lerp(
          -foot.position.y,
          -foot.position.y * cos(spread) - foot.position.x * sin(spread),
          lock,
        )
      // Ease into extension instead of hitting the IK singularity at a locked knee.
      const reach = Math.hypot(h, z)
      const softness = lerp(0.008, trail ? lerp(0.004, 0.032, run) : 0.032, stride)
      const limit = upper + lower - softness
      const dist =
        reach <= limit ? reach : limit + softness * (1 - Math.exp(-(reach - limit) / softness))
      const aim = -atan2(z, h)
      const bend = acos(
        clamp((dist * dist - upper * upper - lower * lower) / (2 * upper * lower), -1, 1),
      )
      const lift = aim - atan2(lower * sin(bend), upper + lower * cos(bend))
      const kneeDrive = leading
        ? -1.07 - 0.28 * liftOff + 0.53 * falling
        : 0.34 - 0.56 * (1 - liftOff) + 0.37 * falling
      // Landing leg opens on descent. A standing hop draws both feet
      // in, whereas an unpowered fall keeps one leg reaching down.
      const thighAir = steppingOff
        ? leading
          ? -0.49
          : lerp(-0.58, 0.12, moving)
        : trail
          ? lerp(
              -0.31 - 0.43 * tuck + (leading ? -0.14 : 0.14),
              leading ? -0.91 - 0.36 * tuck + 0.42 * falling : 0.32 - 0.52 * falling,
              moving,
            )
          : kneeDrive
      const shinAir = steppingOff
        ? leading
          ? 0.04
          : lerp(0.76, 0.67, moving)
        : trail
          ? lerp(
              0.48 + 0.32 * tuck + (leading ? -0.12 : 0.12),
              leading ? 0.28 + 0.14 * tuck - 0.35 * falling : 1.06 + 0.36 * tuck - 0.36 * falling,
              moving,
            )
          : leading
            ? 0.41 - 0.47 * falling
            : 1.24 + 0.21 * liftOff - 0.11 * falling
      let thighAngle = lerp(lift, thighAir, air)
      let shinAngle = lerp(lift + bend, shinAir, air)
      if (heelLimit !== -Infinity) {
        const ankleZ = -upper * sin(thighAngle) - lower * sin(shinAngle)
        const limit = heelLimit - hipZ - (action?.load ?? 0)
        if (ankleZ < limit) {
          const progress = b.grounded ? 1 : smoothstep(b.flight, 0, 0.081)
          const forward = lerp(ankleZ, limit, progress)
          const raise = b.grounded
            ? 0
            : Math.min(0.115, (limit - ankleZ) * 0.52) * Math.sin(Math.PI * progress)
          const vertical = upper * cos(thighAngle) + lower * cos(shinAngle) - raise
          const knee = acos(
            clamp(
              (forward ** 2 + vertical ** 2 - upper ** 2 - lower ** 2) / (2 * upper * lower),
              -1,
              1,
            ),
          )
          thighAngle =
            -atan2(forward, vertical) - atan2(lower * sin(knee), upper + lower * cos(knee))
          shinAngle = thighAngle + knee
        }
      }
      pose(thigh, hips.quaternion, thighAngle, 0, spread)
      legRot.copy(q)
      pose(shin, legRot, shinAngle, sign * 0.29 * swing, spread)
      legRot.copy(q)
      pose(
        foot,
        legRot,
        target.pitch * (1 - air) +
          air *
            (steppingOff
              ? leading
                ? 0.16
                : 0.49
              : trail
                ? lerp(0.53, leading ? 0.26 : 0.83, moving)
                : leading
                  ? 0.41
                  : 0.88),
        sign * 0.17 * swing + (target.twist ?? 0) * (1 - air),
        sign * 0.11 * swing,
      )

      // The elbow leads on the backswing. The wrist catches up later, with
      // a loose arm on the return and a tighter pump in the sprint.
      const sweep = sample(t, [
        [0, 0.76, -3.5],
        [0.24, -0.48, -5],
        [0.41, -1, 0],
        [0.65, -0.03, 6],
        [0.89, 1, 0],
        [1, 0.76, -3.5],
      ])
      const flex = sample(t, [
        [0, 1.14, -2.4],
        [0.16, 0.84, 0],
        [0.44, 1.39, 0],
        [0.67, 1.2, -0.2],
        [0.9, 1.3, 0],
        [1, 1.14, -2.4],
      ])
      const rear = smoothstep(sweep, -0.55, 1)
      shoulder.rotation.set(
        0,
        -sign * (0.09 * drive * sweep + running * 0.11 * sin(t * tau - 0.63)),
        sign * (0.205 * drive * (rear - 0.5) + 0.065 * air),
      )
      armRot.copy(chestRot).multiply(shoulder.quaternion)
      const pump = lerp(
        field ? lerp(0.08, walkArm(t), swingSize) : 0.19 + sweep * 0.39,
        0.19 + sweep * (0.81 + 0.27 * rear + 0.14 * sprint),
        run,
      )
      const upperArm =
        lerp(0.09 + sin(time * 2.8) * 0.035, pump, stride) +
        air *
          (steppingOff
            ? leading
              ? 0.33
              : -0.38
            : trail
              ? lerp(
                  -0.29 - 0.42 * liftOff + (leading ? 0.32 : -0.22),
                  leading
                    ? 0.61 + 0.38 * liftOff - 0.39 * falling
                    : -0.76 - 0.48 * liftOff + 0.35 * falling,
                  moving,
                )
              : leading
                ? 0.56 + 0.53 * liftOff + 0.23 * falling
                : -0.29 - 1.14 * liftOff - 0.16 * falling) +
        impact * 2.5 +
        sign * support * b.pivot * 0.32 -
        b.pivot * 0.12 +
        (trail ? drive * 0.108 * sprint * sweep : 0) +
        running * (0.09 * sin(t * tau - 0.3) - 0.05) +
        0.14 * startLoad * sweep -
        0.17 * stopLoad +
        sign * stance * (0.12 + (0.28 - 0.18 * walk) * b.brake) -
        (0.22 - 0.145 * walk) * b.brake
      const walkElbow = trail
        ? 0.273 - 0.163 * swingSize * cos(t * tau - 0.08)
        : field
          ? 0.217 - 0.08 * cos(t * tau + 0.14)
          : 0.54
      const runElbow = trail
        ? lerp(1.18 + 1.15 * (flex - 1.14), 0.53 + 2.18 * (flex - 0.84), sprint)
        : flex + 0.11 * sprint
      const elbowFlex =
        lerp(0.28, lerp(walkElbow, runElbow, run), stride) +
        air * (0.25 + 0.51 * liftOff) +
        0.49 * b.pivot +
        (0.21 - 0.135 * walk) * b.brake
      const flare =
        drive * (0.12 + 0.445 * rear - 0.145 * sprint * rear) +
        air *
          (steppingOff
            ? 0.24 + 0.56 * balance
            : trail
              ? 0.22 + 0.3 * falling + 0.16 * tuck
              : leading
                ? 0.68 - 0.33 * liftOff + 0.36 * falling
                : 1.17 - 0.61 * liftOff - 0.51 * falling) +
        0.4 * b.impact +
        0.19 * b.pivot +
        0.1 * Math.abs(b.steer)
      const weapon = sign < 0 && action ? action.weight : 0
      const guard = sign > 0 && action ? action.guard : 0
      const yaw = action?.yaw ?? 0
      pose(
        arm,
        armRot,
        lerp(upperArm, action?.arm ?? 0, weapon) + guard * 0.46,
        yaw * weapon * 0.81,
        sign * (-1.425 + lerp(flare, 0.22, weapon) + 0.4 * guard),
      )
      armRot.copy(q)
      pose(
        elbow,
        armRot,
        lerp(upperArm - elbowFlex, action?.forearm ?? 0, weapon) - 0.5 * guard,
        lerp(-sign * (0.1 + 0.26 * stride * (1 - walk) * (1 - rear)), yaw, weapon),
        sign *
          (-1.54 -
            0.085 * drive * rear +
            (trail
              ? 0.17 + 0.35 * falling
              : leading
                ? 0.4 + 0.32 * falling
                : 0.8 - 0.49 * falling) *
              air),
      )
      wrist.rotation.set(
        (1 - weapon) *
          (0.15 * drive * sin(t * tau - 0.7) +
            running * 0.135 * sin(t * tau - 1.07) -
            0.085 * walk * stride * sin(t * tau - 0.27)),
        sign * 0.1 * air,
        sign * 0.07 * drive * sin(t * tau),
      )
      hand.morphTargetInfluences![0] = lerp(
        0.19 + (0.48 + 0.21 * sprint - 0.37 * walk) * stride + 0.045 * air,
        1,
        weapon,
      )
    }
  }
}
