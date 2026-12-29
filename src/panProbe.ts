// The performance panel can substitute an ideal full-right stick for four
// seconds. Keep a short local history to compare hardware and reference pans.
const capacity = 1440
const fullRight = { x: 1, y: 0 }

export function createPanProbe() {
  const frames = new Float64Array(capacity * 6)
  let cursor = 0,
    count = 0,
    remaining = 0
  const probe = {
    enabled: false,
    get testing() {
      return remaining > 0
    },
    toggle() {
      remaining = remaining > 0 ? 0 : 4
    },
    stop() {
      remaining = 0
    },
    reset() {
      remaining = count = cursor = 0
    },
    input(look: typeof fullRight, interrupt: boolean) {
      if (interrupt || look.x || look.y) remaining = 0
      return remaining > 0 ? fullRight : look
    },
    record(dt: number, rawX: number, rawY: number, yaw: number, pitch: number) {
      if (!probe.enabled || dt <= 0) return
      const i = cursor * 6
      frames[i] = dt * 1000
      frames[i + 1] = rawX
      frames[i + 2] = rawY
      frames[i + 3] = (yaw * 180) / Math.PI
      frames[i + 4] = (pitch * 180) / Math.PI
      frames[i + 5] = Number(remaining > 0)
      // Avoid one extra test frame from fractional refresh periods.
      remaining = remaining - dt > 1e-9 ? remaining - dt : 0
      cursor = (cursor + 1) % capacity
      count = Math.min(count + 1, capacity)
    },
    read() {
      if (!count) return
      const i = ((cursor + capacity - 1) % capacity) * 6
      return { x: frames[i + 1], y: frames[i + 2], step: frames[i + 3] }
    },
    csv() {
      const rows: string[] = []
      let time = 0
      for (let n = 1; n <= count && time < 4000 - 1e-6; n++) {
        const i = ((cursor + capacity - n) % capacity) * 6
        time += frames[i]
        rows.push(Array.from(frames.subarray(i, i + 6), (v) => String(+v.toFixed(6))).join(','))
      }
      return ['dt_ms,stick_x,stick_y,yaw_right_deg,pitch_down_deg,test', ...rows.reverse()].join(
        '\n',
      )
    },
  }
  return probe
}
export type PanProbe = ReturnType<typeof createPanProbe>
