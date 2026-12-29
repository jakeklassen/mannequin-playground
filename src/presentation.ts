import type { Body } from './locomotion.ts'
import { presets } from './motion.ts'

export const stepTime = 1 / 120

// Browser callbacks can arrive early and late in pairs even when the display
// presents at a steady cadence. Track both the period and the difference
// between elapsed and simulated time, so smoothing cannot accumulate drift.
export function createFrameClock() {
  let period = 0,
    offset = 0,
    samples = 0
  return (dt: number) => {
    if (dt <= 0) return 0

    // Start with a few observations, without assuming a refresh rate.
    if (samples < 12 && (!period || Math.abs(dt - period) < period * 0.5)) {
      samples++
      period += (dt - period) / samples
      return dt
    }

    // One missed refresh still advances the player by two intervals.
    const intervals = Math.max(1, Math.round(dt / period))
    const error = offset + dt - intervals * period
    // Real stalls and refresh changes must reach the simulation. Reacquire
    // the cadence if our estimate is off by more than a fraction of a frame.
    if (intervals > 3 || Math.abs(error) > Math.min(0.0025, period * 0.3)) {
      const step = Math.max(0, dt + offset)
      offset += dt - step
      samples = 1
      period = dt
      return step
    }

    // Critically damped phase tracking. Trust the period more as it settles.
    samples = Math.min(128, samples + 1)
    const gain = 2 / (samples + 1)
    const correction = gain * (2 - gain) * error
    const step = intervals * period + correction
    period += (gain * gain * error) / intervals
    offset = error - correction
    return step
  }
}

export const presetNames = Object.keys(presets) as (keyof typeof presets)[]

export function sceneOptions(params: URLSearchParams) {
  const preset = params.get('preset')?.toLowerCase()
  return {
    hills: params.get('course')?.toLowerCase() !== 'platforms',
    preset: presetNames.find((name) => name.toLowerCase() === preset) ?? 'Balanced',
    sword: params.get('gear') === 'sword',
    smooth: params.get('camera') !== 'direct',
  }
}

// Display one physics interval behind the accumulator. Even when no new tick
// is due, the camera and the gait can advance together to the frame timestamp.
export function createPresentation(initial: Body) {
  const previous = { ...initial },
    frame = { ...initial }
  const continuous = [
    'x',
    'y',
    'z',
    'yaw',
    'vx',
    'vy',
    'vz',
    'bank',
    'lean',
    'steer',
    'pivot',
    'gait',
    'drive',
    'look',
  ] as const
  function capture(body: Body) {
    Object.assign(previous, body)
  }
  function sample(body: Body, alpha: number) {
    Object.assign(frame, body)
    for (const k of continuous) frame[k] = previous[k] + (body[k] - previous[k]) * alpha
    if (previous.transfer === body.transfer)
      frame.elapsed = previous.elapsed + (body.elapsed - previous.elapsed) * alpha
    if (!body.grounded) frame.flight = previous.flight + (body.flight - previous.flight) * alpha
    // Starts, jumps and pivots can explicitly rephase the procedural gait.
    if (Math.abs(body.phase - previous.phase) < Math.PI / 2)
      frame.phase = previous.phase + (body.phase - previous.phase) * alpha
    return frame
  }
  return { capture, sample }
}
