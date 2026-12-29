import { MathUtils } from 'three'

const { lerp, smoothstep } = MathUtils
export const tau = 2 * Math.PI
export const styles = ['Trail', 'Field', 'Classic'] as const
export type Style = (typeof styles)[number]
export function nextStyle(style: Style) {
  return styles[(styles.indexOf(style) + 1) % styles.length]
}

// A cycle starts at left contact. Author in metres and seconds so gameplay
// and the inspector can share timing without depending on a clip or rig.
export const trail = {
  walk: 1.575,
  run: 5.556,
  sprint: 8.1,
  walkCycle: 8 / 9,
  runCycle: 8 / 15,
  sprintCycle: 16 / 35,
}
export const pace = (style: Style) =>
  style === 'Trail' ? trail : { walk: 1.65, run: 4.2, sprint: 7 }
export const runWeight = (v: number, style: Style = 'Field') =>
  style === 'Trail' ? smoothstep(v, trail.walk, 4.05) : smoothstep(v, 1.85, 3.25)
export const sprintWeight = (v: number, style: Style = 'Field') =>
  style === 'Trail' ? smoothstep(v, trail.run, trail.sprint) : smoothstep(v, 4.2, 8.5)

// Distance between successive contacts of the SAME foot, in metres.
export function strideLength(v: number, style: Style = 'Field') {
  if (style === 'Trail') {
    const walk = trail.walk * trail.walkCycle,
      run = trail.run * trail.runCycle
    if (v <= trail.walk) return lerp(0.15, walk, v / trail.walk)
    if (v <= trail.run) return lerp(walk, run, (v - trail.walk) / (trail.run - trail.walk))
    return (
      v *
      lerp(
        trail.runCycle,
        trail.sprintCycle,
        Math.min(1, (v - trail.run) / (trail.sprint - trail.run)),
      )
    )
  }
  // Three same-foot intervals in 2.66 s at the calibrated walking pace.
  // Shorten the step for creeping rather than stretching out the cycle.
  const classic = 1.12 + 0.24 * v
  const walk =
    style === 'Classic' ? classic : lerp(0.32 + 0.694 * v, classic, smoothstep(v, 1.65, 2.25))
  // 16 frames at 30 Hz for the cruise, tightening to about 13 at 7 m/s.
  const run = v / (1.875 + 0.155 * (v - 4.2))
  return lerp(walk, run, runWeight(v))
}

type Key = readonly [time: number, value: number, tangent: number]
// Cubic Hermite. Tangents are derivatives per cycle (or per recovery).
export function sample(t: number, keys: readonly Key[]) {
  let i = 1
  while (i < keys.length - 1 && t > keys[i][0]) i++
  const [a, x, dx] = keys[i - 1],
    [b, y, dy] = keys[i]
  const k = (t - a) / (b - a)
  return lerp(x, y, k * k * (3 - 2 * k)) + (b - a) * k * (1 - k) * ((1 - k) * dx - k * dy)
}

export function hipHeight(t: number, v: number, style: Style = 'Field') {
  const stance = stanceFraction(v, style)
  const bob = Math.cos(2 * tau * (t - 0.035))
  const walk =
    style === 'Trail'
      ? 0.848 - stepSize(v, style) ** 2 * (0.028 + 0.022 * Math.cos(2 * tau * (t - 0.01)))
      : style === 'Field'
        ? lerp(0.825, 0.797 - 0.028 * bob, stepSize(v))
        : 0.8 - 0.038 * bob
  // Catch the weight quickly, carry it over the supporting leg, then float.
  const phase = ((t + 0.5 - stance * 0.34) % 0.5) * 2
  const run = sample(phase, [
    [0, 0.752, 0],
    [0.23, 0.802, 0.28],
    [0.53, 0.847, 0],
    [0.76, 0.821, -0.245],
    [1, 0.752, 0],
  ])
  if (style === 'Trail') {
    const sprint = sprintWeight(v, style)
    const drive = lerp(0.739, 0.718, sprint) + ((run - 0.752) * lerp(0.11, 0.073, sprint)) / 0.095
    return lerp(walk, drive, runWeight(v, style))
  }
  return lerp(walk, run, runWeight(v))
}
function stepSize(v: number, style: Style = 'Field') {
  if (style === 'Trail') return Math.min(1, strideLength(v, style) / 1.4)
  return Math.min(1, strideLength(v) / 1.465)
}
export function stanceFraction(v: number, style: Style = 'Field') {
  if (style === 'Trail') {
    const contact = lerp(
      0.778 * stepSize(v, style),
      0.695 + 0.113 * sprintWeight(v, style),
      runWeight(v, style),
    )
    return contact / strideLength(v, style)
  }
  const plant = lerp(
    style === 'Field' ? 0.815 * stepSize(v) : 0.84,
    0.69 + 0.12 * sprintWeight(v),
    runWeight(v),
  )
  return Math.min(0.68, plant / strideLength(v, style))
}

const sole = 0.0975,
  toe = 0.159,
  heel = 0.065
// Keep heel or toe fixed as the ankle rotates about it.
export function roll(a: number) {
  const pivot = a > 0 ? toe : -heel
  return {
    z: pivot * (1 - Math.cos(a)) + sole * Math.sin(a),
    y: sole * Math.cos(a) + pivot * Math.sin(a),
    pitch: a,
  }
}

export function strikeDistance(v: number, style: Style = 'Field') {
  if (style === 'Trail')
    return lerp(
      0.324 * stepSize(v, style),
      0.223 + 0.024 * sprintWeight(v, style),
      runWeight(v, style),
    )
  const walk = style === 'Field' ? 0.345 * stepSize(v) : 0.37
  return lerp(walk, 0.224 + 0.033 * sprintWeight(v), runWeight(v))
}

export function footPath(t: number, v: number, style: Style = 'Field') {
  const run = runWeight(v, style),
    sprint = sprintWeight(v, style)
  const stride = strideLength(v, style),
    stance = stanceFraction(v, style)
  const field = style !== 'Classic'
  const active = style === 'Trail'
  const size = field ? stepSize(v, style) : 1
  const strike = strikeDistance(v, style)
  const heelAngle = lerp(
    active ? -0.175 * size : field ? -0.135 * size : -0.22,
    -0.04 * (1 - sprint),
    run,
  )
  const toeAngle = lerp((active ? 0.74 : 0.68) * size, 0.93 + 0.19 * sprint, run)
  const toeStart = lerp(active ? 0.65 : 0.69, 0.54, run)
  const toeSpan = 1 - toeStart
  const toeSlope = (toeAngle * 1.15) / (toeSpan * stance)
  if (t <= stance) {
    const progress = t / stance
    const rollTime = Math.max(0, progress - toeStart) / toeSpan
    const pitch =
      heelAngle * (1 - smoothstep(progress, 0, 0.29)) +
      toeAngle * rollTime ** 2 * (1.85 - 0.85 * rollTime)
    const ankle = roll(pitch)
    ankle.z += strike - t * stride
    return ankle
  }
  // Heel folds up behind the body, passes beneath the hip, then reaches
  // forward. At both ends match the ground's backward velocity.
  const f = (t - stance) / (1 - stance)
  const start = roll(toeAngle),
    end = roll(heelAngle)
  // A quiet walking pelvis leaves clearance to the swing knee.
  // Pick the heel up early, then let the ankle lead into extension.
  const fold = active ? size * (1 - run) : 0
  const lift = active ? size : field ? 0.42 + 0.58 * size : 1
  const rate = -stride * (1 - stance)
  const release = toeSlope * (1 - stance)
  const z = sample(f, [
    [0, strike - stance * stride + start.z, rate + start.y * release],
    [0.16, lerp((active ? -0.332 : -0.365) * size, -0.52, run), 0.14 * size],
    [0.36, lerp((active ? -0.136 : -0.145) * size, -0.3, run), 1.96 * size],
    [0.6, 0.17 * size, 1.5 * size],
    [
      0.84,
      lerp((active ? 0.329 : field ? 0.348 : 0.373) * size, 0.372 + 0.026 * sprint, run),
      0.32 * size,
    ],
    [1, strike + end.z, rate],
  ])
  const y = sample(f, [
    [0, start.y, 0.24],
    [0.17, lerp(lerp(sole, 0.196, lift), 0.38 + 0.068 * sprint, run), 0.87 * run],
    [0.35, lerp(lerp(sole, 0.178, lift), 0.455 + 0.077 * sprint, run), 0],
    [0.63, lerp(lerp(sole, 0.127, lift), 0.312 + 0.095 * sprint, run), -0.91 * run],
    [0.86, lerp(lerp(sole, 0.13, lift), 0.18 + 0.051 * sprint, run), -1.07 * run],
    [1, end.y, -0.56 * run],
  ])
  const pitch = sample(f, [
    [0, toeAngle, release],
    [0.11, lerp(0.745 * size, 1.34 + 0.12 * sprint, run), 0],
    [0.32, lerp(0.62 * size, 1.44, run), -0.55 * size],
    [0.59, lerp(0.05 * size, 0.49, run), -3.4 * size],
    [0.86, lerp((field ? -0.19 : -0.28) * size, -0.23, run), 0],
    [1, heelAngle, 0],
  ])
  if (active) {
    const curl = sample(f, [
      [0, 0, 0],
      [0.2, 0.062, 0.26],
      [0.36, 0.079, 0],
      [0.62, 0.014, -0.12],
      [1, 0, 0],
    ])
    const liftKnee = Math.sin(Math.PI * f) ** 2 * run * lerp(-0.073, 0.025, sprint)
    const extend = sprint * smoothstep(f, 0.64, 0.9) * (1 - smoothstep(f, 0.9, 1))
    const angle = pitch + fold * 0.05 * Math.sin(Math.PI * f) ** 2
    return {
      y: Math.max(y + fold * curl * 0.38 + liftKnee - 0.036 * extend, roll(angle).y),
      z: z + 0.013 * extend,
      pitch: angle,
    }
  }
  return { y, z, pitch }
}
