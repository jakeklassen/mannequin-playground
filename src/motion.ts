import { pace, type Style } from './gait.ts'
import { advance, type Body, type Tuning } from './locomotion.ts'
export { spawn, speed, type Body, type Tuning } from './locomotion.ts'
import { hillFloor, hillBoundary } from './hills.ts'
import { moveStick } from './gamepad.ts'
export const presets = {
  Balanced: { acceleration: 23, braking: 32, turning: 15, sprint: 7, jump: 1.35 },
  Quick: { acceleration: 65, braking: 45, turning: 22, sprint: 7, jump: 1.35, quick: true },
  Agile: { acceleration: 50, braking: 64, turning: 26, sprint: 9, jump: 1.6 },
  Heavy: { acceleration: 13, braking: 17, turning: 9, sprint: 6, jump: 1.15 },
}
export function tuningFor(name: keyof typeof presets, style: Style): Tuning {
  const tune = { ...presets[name] }
  if (style === 'Trail') tune.sprint += pace(style).sprint - presets.Balanced.sprint
  return tune
}
export const blocks = [
  // center X, center Z, width, depth, height
  [0, -6, 4, 3, 0.8],
  [0, -11, 4, 4, 1.65],
  [0, -16, 4, 3, 2.35],
  [-7, -3, 4, 5, 1],
  [-8, -9, 6, 4, 2],
  [-9, -15, 6, 5, 3],
  [7, -2, 4, 3, 0.35],
  [7, -5, 4, 3, 0.7],
  [7, -8, 4, 3, 1.05],
  [7, -11, 4, 3, 1.4],
  [10, 6, 3, 6, 1.05],
  [-10, 5, 3, 3, 0.75],
  [-5, 11, 5, 3, 1.2],
  [3, 12, 6, 4, 0.9],
]
// Anchor walking pace to 40% physical deflection after the stick dead zone.
const walkInput = moveStick(0.4, 0).x

export function movementScale(
  radius: number,
  walk: boolean,
  sprint: number,
  tune: Tuning,
  style: Style,
) {
  const rates = pace(style)
  const top = walk ? rates.walk : rates.run + sprint * (tune.sprint - rates.run)
  const gain = (rates.walk / rates.run - walkInput) / (walkInput * (1 - walkInput))
  const weight = style !== 'Classic' && !walk ? 1 + gain * (1 - Math.min(1, radius)) : 1
  return (top * weight) / Math.max(1, radius)
}
export function floorAt(x: number, z: number, margin = 0) {
  if (Math.abs(x) > 20 || Math.abs(z) > 20) return Infinity
  let h = 0
  for (const [cx, cz, w, d, y] of blocks)
    if (Math.abs(x - cx) < w / 2 + margin && Math.abs(z - cz) < d / 2 + margin) h = Math.max(h, y)
  return h
}
export const surface = (b: Body) => (b.hills ? hillFloor : floorAt)
const wallAt = (x: number, z: number) => floorAt(x, z, 0.16)
export function step(b: Body, x: number, z: number, p: Tuning, dt: number) {
  if (b.hills) return advance(b, x, z, p, dt, hillFloor, hillBoundary, true)
  // Wall clearance must not turn into an invisible shelf. While leaving a
  // platform, allow motion out through its margin without re-entering it.
  const blocked = wallAt(b.x, b.z) > b.y + 0.001 ? floorAt : wallAt
  advance(b, x, z, p, dt, floorAt, blocked)
}
