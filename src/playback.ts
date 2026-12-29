import {
  recordDrop,
  recordAnalog,
  recordJump,
  recordLaunch,
  recordPace,
  recordStop,
  recordTurn,
  tickRate,
} from './takes.ts'
import type { Transfer } from './transfer.ts'
import type { Tuning } from './motion.ts'
import type { readSoma } from './soma.ts'
import { strideLength, pace, type Style } from './gait.ts'
import { button } from './gamepad.ts'

const modes = [
  'Walk',
  'Run',
  'Sprint',
  'Jump',
  'Pace',
  'Stop',
  'Turn',
  'Analog',
  'Drop',
  'Launch',
  'Retarget',
] as const
type Mode = (typeof modes)[number] | 'BVH'
export const views = ['Side', 'Rear', 'Angle'] as const
export function playback(tune: Tuning, style: Style = 'Field', initial?: string | null) {
  return {
    speeds: { Walk: pace(style).walk, Run: pace(style).run, Sprint: tune.sprint },
    style,
    previousRun: false,
    takes: {
      Jump: recordJump(tune, style),
      Launch: recordLaunch(tune, style),
      Pace: recordPace(tune, style),
      Stop: recordStop(tune, style),
      Turn: recordTurn(tune, style),
      Analog: recordAnalog(tune, style),
      Drop: recordDrop(tune, style),
    },
    jump: tune.jump,
    mode: (modes.find((m) => m.toLowerCase() === initial?.toLowerCase()) ?? 'Run') as Mode,
    view: 'Side' as (typeof views)[number],
    transfer: null as Transfer | null,
    compare: true,
    source: null as ReturnType<typeof readSoma> | null,
    rate: 1,
    paused: false,
    turns: 0,
    reading: null as HTMLOutputElement | null,
    slider: null as HTMLInputElement | null,
  }
}
export type Playback = ReturnType<typeof playback>

export function isTake(mode: Mode): mode is keyof Playback['takes'] {
  return (
    mode === 'Jump' ||
    mode === 'Launch' ||
    mode === 'Pace' ||
    mode === 'Stop' ||
    mode === 'Turn' ||
    mode === 'Drop' ||
    mode === 'Analog'
  )
}
export function restyle(clip: Playback, tune: Tuning, style: Style) {
  const { speeds, takes, jump } = playback(tune, style)
  Object.assign(clip, { speeds, takes, jump, style })
}

export function duration(c: Playback) {
  const m = c.mode
  if (m === 'Retarget') return c.transfer?.result.clip.duration ?? 1
  if (m === 'BVH') return (c.source!.duration * c.source!.count) / (c.source!.count - 1)
  if (isTake(m)) return c.takes[m].length / tickRate
  return strideLength(c.speeds[m], c.style) / c.speeds[m]
}

export function choose(clip: Playback, mode: Mode) {
  clip.mode = mode
  clip.turns = 0
  if (clip.slider) clip.slider.value = '0'
}
export function seek(clip: Playback, turns: number) {
  clip.paused = true
  clip.turns = turns
  if (clip.slider) clip.slider.valueAsNumber = turns - Math.floor(turns)
}
export function stepFrame(clip: Playback, direction: number) {
  const samples =
    clip.mode === 'Retarget' && clip.transfer
      ? clip.transfer.result.frames - 1
      : clip.mode === 'BVH'
        ? clip.source!.count
        : isTake(clip.mode)
          ? clip.takes[clip.mode].length
          : 60
  seek(clip, (Math.round(clip.turns * samples) + direction) / samples)
}
export function changeRate(clip: Playback) {
  clip.rate = clip.rate === 0.25 ? 1 : clip.rate / 2
}
export function available(clip: Playback): readonly Mode[] {
  return clip.source ? [...modes, 'BVH'] : modes
}
export function strideInput(clip: Playback, pressed: number) {
  if (pressed & button.south) clip.paused = !clip.paused
  if (pressed & button.north) changeRate(clip)
  if (pressed & (button.left | button.right)) stepFrame(clip, pressed & button.right ? 1 : -1)
  if (pressed & (button.up | button.down)) {
    const i = views.indexOf(clip.view) + (pressed & button.down ? 1 : -1)
    clip.view = views[(i + views.length) % views.length]
  }
  if (pressed & (button.leftBumper | button.rightBumper)) {
    const choices = available(clip)
    const i = choices.indexOf(clip.mode) + (pressed & button.rightBumper ? 1 : -1)
    choose(clip, choices[(i + choices.length) % choices.length])
  }
}
