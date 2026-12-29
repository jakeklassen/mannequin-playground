import {
  AnimationMixer,
  Box3,
  MathUtils,
  Quaternion,
  Vector3,
  type AnimationClip,
  type Object3D,
  type Mesh,
  type SkinnedMesh,
} from 'three'
import { gravityFor, speed, type Body } from './locomotion.ts'
import { attackLengths, type Equipment, type StickPose } from './actions.ts'
import { surface } from './motion.ts'
import { pace } from './gait.ts'
import { createPlantTurn, type TurnInput } from './plantTurn.ts'

const { smoothstep, lerp, clamp } = MathUtils

// The controller is authoritative for travel. Keep small weight shifts, height
// and roll. The start and skid have nonlinear travel of their own.
function inPlace(source: AnimationClip) {
  const clip = source.clone()
  const hip = clip.tracks.find((t) => t.name === 'QuickRigCharacter_Hips.position')!
  const v = hip.values
  const stride = v[v.length - 1] - v[2]
  if (Math.abs(stride) > 0.1) {
    for (let i = 0; i < hip.times.length; i++) {
      const k = i * 3 + 2
      if (clip.name.endsWith('_Loop')) v[k] -= (stride * hip.times[i]) / clip.duration
      else v[k] = v[2]
    }
  }
  return { clip, stride }
}

export function createQuaternius(scene: Object3D, library: AnimationClip[]) {
  const mixer = new AnimationMixer(scene)
  const plant = createPlantTurn(scene)
  const clips = library.map((source) => {
    const { clip, stride } = inPlace(source)
    const action = mixer.clipAction(clip)
    action.paused = true
    return { action, stride, duration: clip.duration }
  })
  type Sample = (typeof clips)[number]
  function get(name: string) {
    const take = clips.find((c) => c.action.getClip().name === name)
    if (!take) throw Error('Missing Quaternius clip ' + name)
    return take
  }
  const idle = get('Idle_Loop'),
    walk = get('Walk_Loop'),
    jog = get('Jog_Fwd_Loop'),
    sprint = get('Sprint_Loop')
  const left = get('Jog_Fwd_LeanL_Loop'),
    right = get('Jog_Fwd_LeanR_Loop')
  const enter = get('Sprint_Enter'),
    exit = get('Sprint_Exit')
  const jump = get('Jump_Start'),
    fall = get('Jump_Loop'),
    land = get('Jump_Land')
  const tuck = get('NinjaJump_Start'),
    hang = get('NinjaJump_Idle_Loop'),
    unfold = get('NinjaJump_Land')
  const pickup = get('PickUp_Kneeling'),
    guard = get('Sword_Idle')
  const cuts = ['A', 'B', 'C'].map((n) => get('Sword_Regular_' + n))
  const returns = [get('Sword_Regular_A_Rec'), get('Sword_Regular_B_Rec')]
  const pelvis = scene.getObjectByName('QuickRigCharacter_Hips')!
  const legs = ['Left', 'Right'].map((side) => scene.getObjectByName(side + '_Leg') as SkinnedMesh)
  const bounds = new Box3()
  let correction = 0,
    forward = 0
  const wrist = scene.getObjectByName('QuickRigCharacter_RightHand')!
  const hand = scene.getObjectByName('Right_Hand') as Mesh
  const other = scene.getObjectByName('Left_Hand') as Mesh
  const rotation = new Quaternion(),
    direction = new Vector3()
  // Correct small differences in arm length at the pickup marker. Restore
  // the mixer pose before the next evaluation, including on paused frames.
  const arm = ['RightForeArm', 'RightArm'].map((n) => ({
    bone: scene.getObjectByName('QuickRigCharacter_' + n)!,
    saved: new Quaternion(),
  }))
  const gripPoint = new Vector3(),
    goal = new Vector3(),
    joint = new Vector3(),
    from = new Vector3(),
    to = new Vector3()
  const turn = new Quaternion()
  let adjusted = false
  function reachStick(item: Equipment, weight: number) {
    if (!weight) return
    for (const { bone, saved } of arm) saved.copy(bone.quaternion)
    adjusted = true
    wrist.localToWorld(gripPoint.set(-0.087, 0, 0.012))
    goal.set(item.x, item.y + 0.055, item.z).lerp(gripPoint, 1 - weight)
    for (let pass = 0; pass < 6; pass++) {
      for (const { bone } of arm) {
        bone.getWorldPosition(joint)
        wrist.localToWorld(gripPoint.set(-0.087, 0, 0.012))
        from.subVectors(gripPoint, joint).normalize()
        to.subVectors(goal, joint).normalize()
        turn.setFromUnitVectors(from, to)
        bone.getWorldQuaternion(rotation)
        turn.multiply(rotation)
        bone.parent!.getWorldQuaternion(rotation).invert()
        bone.quaternion.copy(rotation.multiply(turn))
      }
    }
  }
  let active = false
  let cycle = 0,
    cycleRate = 0,
    velocity = 0,
    starting = 1,
    stopping = 1,
    settle = 0,
    sprintTime = 0,
    sprintRelease = 0,
    skid = 0,
    landing = 1,
    impact = 0,
    wasGrounded = true
  let lastBody: Body | undefined
  let recovery = 1,
    stage = 0,
    airRun = 0
  function release() {
    if (!active) return
    plant.reset()
    mixer.stopAllAction()
    // The procedural rig does not write toe, head or intermediate spine rotations.
    legs[0].skeleton.pose()
    correction = forward = 0
    adjusted = false
    active = false
  }
  function weights(b: Body) {
    const rates = pace(b.style)
    const run = smoothstep(velocity, rates.walk * 0.92, rates.run * 0.84)
    const fast = smoothstep(velocity, rates.run * 0.96, rates.sprint)
    return { run, fast }
  }
  // Advance the same cycle for all gait samples. A crossfade between two
  // independent playback clocks would put opposite feet on the ground.
  function tick(
    b: Body,
    item: Equipment,
    dt: number,
    input?: TurnInput & { sprint?: number; planted?: boolean },
  ) {
    const v = speed(b)
    if (lastBody !== b) {
      plant.reset()
      lastBody = b
      cycle = 0
      velocity = v
      wasGrounded = b.grounded
      starting = stopping = landing = recovery = 1
      settle = sprintTime = sprintRelease = skid = 0
    }
    if (item.action === 'attack') {
      stage = item.stage
      recovery = 0
    } else if (item.action !== 'idle' || !item.held || !b.grounded) recovery = 1
    else recovery += dt
    if (!b.grounded && wasGrounded) airRun = b.launched ? 0.62 * smoothstep(b.airSpeed, 1.8, 7) : 0
    if (b.grounded && !wasGrounded) {
      landing = 0
      impact = b.landing
    }
    if (b.grounded && v > 0.1 && velocity < 0.08) {
      cycle = 0
      settle = 0
      starting = 0
      stopping = 1
    }
    // Require a sustained sprint and a real release. A fast pivot can
    // briefly boost speed above jog even with the trigger untouched.
    const requested = input ? Math.hypot(input.x, input.z) : v
    const runSpeed = pace(b.style).run
    const free = b.grounded && item.action === 'idle' && b.transfer?.kind !== 'pivot'
    const sprinting =
      free && (input?.sprint ?? 0) > 0.35 && v > runSpeed + 0.42 && requested > runSpeed + 0.42
    sprintTime = sprinting ? sprintTime + dt : 0
    // Allow the trigger or the stick to return to neutral first.
    sprintRelease = free ? (sprintTime >= 0.075 ? 0.095 : Math.max(0, sprintRelease - dt)) : 0
    if (sprintRelease > 0 && requested < 0.1) {
      stopping = 0
      skid = 1
      sprintRelease = 0
    }
    // Finish the last walking step over the braking interval. Waiting
    // for the final few cm/s snaps the stance from walk to idle.
    settle = clamp(settle + dt * (free && requested < 0.1 && v < 2.5 && !skid ? 6 : -12), 0, 1)
    if (!free || requested > 0.1) skid = Math.max(0, skid - dt / 0.06)
    wasGrounded = b.grounded
    landing += dt
    starting += dt
    stopping += dt
    velocity = MathUtils.damp(velocity, v, 21, dt)
    const { run, fast } = weights(b)
    const distance = lerp(lerp(walk.stride, jog.stride, run), sprint.stride, fast)
    const amount = smoothstep(velocity, 0, 0.45)
    cycleRate = v / Math.max(distance * amount, 0.56)
    cycle = (cycle + dt * cycleRate) % 1
    const exitPhase = plant.tick(
      b,
      item.action === 'idle' && input?.planted !== false ? input : undefined,
      cycle,
      velocity,
      dt,
    )
    if (exitPhase !== undefined) {
      cycle = exitPhase
      cycleRate = 0
      stopping = starting = 1
    }
  }
  function sample(take: Sample, t: number, weight: number) {
    if (weight <= 0) return
    take.action.enabled = true
    take.action.time = clamp(t, 0, take.duration)
    take.action.weight = weight
  }
  function pose(b: Body, item: Equipment, time: number, lag = 0): StickPose | null {
    // Sample the final fractional tick in the same time domain as the camera.
    // Rewind by the actual cycle increment so a loop wrap stays continuous.
    const sampleCycle = cycle - cycleRate * lag
    const phase = sampleCycle < 0 ? sampleCycle + 1 : sampleCycle
    if (!active) {
      for (const c of clips) c.action.play()
      active = true
    }
    for (const c of clips) c.action.enabled = false
    let base = 1
    let grip = item.held ? 1 : 0,
      sweep = 0,
      reach = 0
    const attacking = item.action === 'attack'
    const picking = item.action === 'pickup' || item.action === 'drop'
    let armed = item.held
    if (picking) {
      const t = item.action === 'pickup' ? item.elapsed : 0.56 - item.elapsed
      // Match the kneeling grip to the interaction marker in both directions.
      const frame = t < 0.27 ? (18.25 * t) / 0.27 : 18.25 + (39.75 * (t - 0.27)) / 0.29
      grip = smoothstep(t, 0.235, 0.307)
      reach = smoothstep(t, 0.195, 0.255) * (1 - smoothstep(t, 0.279, 0.327))
      const w = smoothstep(t, 0, 0.095) * (1 - smoothstep(t, 0.421, 0.56))
      sample(pickup, frame / 30, w)
      base -= w
      armed = t > 0.27
    } else if (attacking) {
      const f = item.elapsed / attackLengths[item.stage]
      // The regular combo branches at the same input windows as Trail.
      // Stretch the brief contact arcs over multiple physics ticks.
      const frame =
        item.stage === 2
          ? f < 0.39
            ? (18 * f) / 0.39
            : f < 0.59
              ? 18 + (4 * (f - 0.39)) / 0.2
              : 22 + (13 * (f - 0.59)) / 0.41
          : f < 0.35
            ? (5 * f) / 0.35
            : f < 0.55
              ? 5 + (4 * (f - 0.35)) / 0.2
              : 9 + ([13, 16][item.stage] - 9) * Math.min(1, (f - 0.55) / 0.17)
      const w = item.stage === 0 ? smoothstep(f, 0, 0.2) : 1
      sample(cuts[item.stage], frame / 30, w)
      base -= w
      sweep =
        item.stage === 2 ? Number(frame >= 18 && frame <= 23) : Number(frame >= 5 && frame <= 9)
      if (item.stage < 2 && f >= 0.72) {
        cuts[item.stage].action.enabled = false
        sample(returns[item.stage], (f - 0.72) * attackLengths[item.stage] * 1.65, 1)
      }
    } else if (recovery < 0.44) {
      // Finish an unqueued strike without locking movement during recovery.
      const w = 1 - smoothstep(recovery, 0.09, 0.44)
      if (stage === 2) sample(cuts[2], 35 / 30 + recovery * 1.8, w)
      else sample(returns[stage], (0.28 * attackLengths[stage] + recovery) * 1.65, w)
      base -= w
    }
    if (!b.grounded) {
      const gravity = gravityFor(b.style)
      const height = Math.max(0, b.y - surface(b)(b.x, b.z))
      const remaining = (b.vy + Math.sqrt(b.vy * b.vy + 2 * gravity * height)) / gravity
      const w = base * smoothstep(b.flight, 0, b.launched ? 0.085 : 0.14)
      const landingPose = 1 - smoothstep(remaining, 0, 0.1)
      const rising = b.launched ? 1 - smoothstep(b.flight, 0.21, 0.43) : 0
      const regular = w * (1 - airRun)
      sample(land, 0, regular * landingPose)
      sample(jump, 0.1 + b.flight * 2.15, regular * (1 - landingPose) * rising)
      sample(fall, b.flight % fall.duration, regular * (1 - landingPose) * (1 - rising))
      // The faster take tucks both knees. Start extending before touchdown.
      const open = 1 - smoothstep(remaining, 0, 0.16)
      sample(unfold, (1 - clamp(remaining / 0.16, 0, 1)) * 0.095, w * airRun * open)
      sample(tuck, 0.045 + b.flight * 2.4, w * airRun * (1 - open) * rising)
      sample(hang, b.flight % hang.duration, w * airRun * (1 - open) * (1 - rising))
      base -= w
    } else if (landing - lag < 0.39) {
      const landTime = Math.max(0, landing - lag)
      const moving = smoothstep(velocity, 0.3, 4)
      // At contact continue from the final airborne pose. Fading to the
      // movement layer in one tick can move a hand tens of centimetres.
      const w =
        base * (1 - smoothstep(landTime, 0, lerp(0.39, 0.19, moving) * lerp(0.56, 1, impact)))
      sample(land, landTime * 2.2, w * (1 - airRun))
      sample(unfold, 0.095 + landTime * 2.2, w * airRun)
      base -= w
    }
    const { run, fast } = weights(b)
    const lean = clamp(b.bank * 2.4 + b.steer, -1, 1)
    const move = smoothstep(velocity, 0, 0.45) * (1 - smoothstep(settle, 0, 1))
    const entryTime = Math.max(0, starting - lag),
      exitTime = Math.max(0, stopping - lag)
    const push =
      base * run * (1 - smoothstep(entryTime, 0.06, 0.22)) * smoothstep(entryTime, 0, 0.065)
    sample(enter, entryTime * 3.5, push)
    base -= push
    const brake =
      skid * base * smoothstep(exitTime, 0, 0.08) * (1 - smoothstep(exitTime, 0.1, 0.42)) * 0.65
    sample(exit, exitTime * 3.5, brake)
    base -= brake
    const still = armed ? guard : idle
    sample(still, time % still.duration, base * (1 - move))
    const moving = base * move
    sample(walk, phase * walk.duration, moving * (1 - run) * (1 - fast))
    const running = moving * run * (1 - fast)
    sample(jog, phase * jog.duration, running * (1 - Math.abs(lean)))
    sample(lean > 0 ? left : right, phase * jog.duration, running * Math.abs(lean))
    sample(sprint, phase * sprint.duration, moving * fast)
    // Pose blending can dip a knee or a toe below the contact plane even
    // when both original takes are grounded. Correct only penetration.
    if (adjusted) {
      for (const { bone, saved } of arm) bone.quaternion.copy(saved)
      adjusted = false
    }
    plant.restore()
    pelvis.position.y -= correction
    pelvis.position.z -= forward
    mixer.update(0)
    scene.parent?.updateWorldMatrix(true, false)
    scene.updateMatrixWorld(true)
    const minY = Math.min(
      bounds.setFromObject(legs[0], true).min.y,
      bounds.setFromObject(legs[1], true).min.y,
    )
    correction = Math.max(0, b.y - minY)
    // Sprint contact is baked into the clip. Only the jog needs live compensation.
    const jogTime = phase - 0.112 - 0.5 * Math.round((phase - 0.112) * 2)
    const jogPlant = 1 - smoothstep(Math.abs(jogTime), 0.06, 0.19)
    forward = running * jogTime * 0.46 * jogPlant
    pelvis.position.z += forward
    pelvis.position.y += correction
    const close = plant.apply(b)
    if (close > 0) {
      const sole = Math.min(
        bounds.setFromObject(legs[0], true).min.y,
        bounds.setFromObject(legs[1], true).min.y,
      )
      pelvis.position.y += Math.max(0, b.y - sole)
    }
    reachStick(item, reach)
    hand.morphTargetInfluences![0] = lerp(
      0.2 + 0.49 * close,
      1,
      grip * (1 - smoothstep(item.stow, 0.61, 0.9)),
    )
    other.morphTargetInfluences![0] = armed ? 0.63 : 0.2 + 0.49 * close
    if (!grip) return null
    // Orient the weapon along the animated fist. Keep the carry clear of
    // the ground and use the unmodified blade axis through a strike.
    direction.set(-0.25, 0, 1).normalize().applyQuaternion(wrist.getWorldQuaternion(rotation))
    const yaw = Math.atan2(direction.x, direction.z) - b.yaw
    const pitch = Math.asin(clamp(direction.y, -1, 1))
    return { grip, sweep, yaw, pitch: attacking ? pitch : Math.max(pitch, -0.3) }
  }
  return {
    tick,
    pose,
    release,
    planting: plant.active,
    skidding: () => active && exit.action.enabled && exit.action.weight > 0,
  }
}
