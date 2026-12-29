// Compare full-stick reversals from a Savage Wind position log against the
// same input in the playground. Keep the raw log outside the browser project.
import { readFileSync } from 'node:fs'
import { advance, spawn } from '../src/locomotion.ts'
import { tuningFor } from '../src/motion.ts'
import { trail } from '../src/gait.ts'

type Point = { t: number; x: number; z: number }
function samples(log: string): Point[] {
  const points: Point[] = []
  for (const match of log.matchAll(
    /\[clock\] t \S+ frames \d+ game (\S+) tod \S+ pos (\S+) \S+ (\S+) stamina (\S+)/g,
  )) {
    const [, game, x, z, stamina] = match
    if (Number(stamina) < 0) continue
    const point = { t: Number(game) / 30, x: Number(x), z: Number(z) }
    if (!Number.isFinite(point.t + point.x + point.z)) continue
    points.push(point)
  }
  return points
}

function simulate(name: 'Balanced' | 'Quick') {
  const b = { ...spawn('Trail'), yaw: 0 }
  const p = tuningFor(name, 'Trail')
  const points: Point[] = []
  for (let i = 0; i < 240; i++) {
    if (i % 2 === 0) points.push({ t: i / 120, x: b.x, z: b.z })
    advance(b, 0, i < 120 ? trail.run : -trail.run, p, 1 / 120, () => 0)
  }
  return points
}

// Estimate incoming heading from the preceding 0.2 seconds. Require
// sustained motion both ways and exclude loading gaps or teleports.
function turns(name: string, points: Point[]) {
  const rows = []
  const threshold = 0.9 * trail.run
  for (let i = 13; i + 27 < points.length; i++) {
    const before = points[i - 1],
      start = points[i - 13]
    const dx = before.x - start.x,
      dz = before.z - start.z
    const length = Math.hypot(dx, dz)
    if (length < 0.95) continue
    const speeds: number[] = []
    for (let j = i - 11; j <= i + 26; j++) {
      const a = points[j - 1],
        b = points[j],
        dt = b.t - a.t
      const vx = (b.x - a.x) / dt,
        vz = (b.z - a.z) / dt
      if (dt < 0.01 || dt > 0.024 || Math.hypot(vx, vz) > 12) break
      speeds.push((dx * vx + dz * vz) / length)
    }
    if (
      speeds.length !== 38 ||
      speeds.slice(0, 11).some((s) => s < threshold) ||
      speeds[11] >= threshold
    )
      continue
    const exit = speeds.findIndex((s, j) => j >= 11 && s <= -threshold)
    if (exit < 0 || exit > 32 || speeds.slice(-5).some((s) => s > -4.5)) continue
    const peak = -Math.min(...speeds.slice(exit))
    rows.push({
      name,
      gameSeconds: +points[i].t.toFixed(2),
      reversalMs: Math.round((points[i + exit - 11].t - points[i].t) * 1000),
      peakMetresPerSecond: +peak.toFixed(2),
    })
    i += 26
  }
  return rows
}
if (import.meta.main) {
  const rows = [...turns('Balanced', simulate('Balanced')), ...turns('Quick', simulate('Quick'))]
  for (const [index, path] of process.argv.slice(2).entries()) {
    const found = turns('Take ' + (index + 1), samples(readFileSync(path, 'utf8')))
    if (!found.length) throw new Error('No clean 60 Hz full-stick reversals in ' + path)
    rows.push(...found)
  }
  console.table(rows)
}
