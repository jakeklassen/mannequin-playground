import type { Body } from './locomotion.ts'

export const stepTime = 1 / 120

export function sceneOptions(params: URLSearchParams) {
  const animation = params.get('animation')?.toLowerCase()
  return {
    hills: params.get('course')?.toLowerCase() !== 'platforms',
    quaternius: animation ? animation !== 'procedural' : params.get('run') !== 'previous',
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
