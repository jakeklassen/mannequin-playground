import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Quaternion } from 'three'
import { readFileSync } from 'node:fs'
import { createRig } from '../src/rig.ts'
import { strideLength, tau, type Style } from '../src/gait.ts'
import { spawn, tuningFor } from '../src/motion.ts'
import {
  clipHeaders,
  measureLoop,
  members,
  sequence,
  unpack,
  type Element,
  type Clip,
} from './animation-data.ts'
import { playback } from '../src/playback.ts'

function rotationSpan(samples: Quaternion[]) {
  let angle = 0
  for (let i = 0; i < samples.length; i++) {
    for (let j = 0; j < i; j++) angle = Math.max(angle, samples[i].angleTo(samples[j]))
  }
  return (angle * 180) / Math.PI
}
async function mannequinMetrics(style: Style) {
  const bytes = new Uint8Array(readFileSync(new URL('../public/mannequin.glb', import.meta.url)))
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer, '')
  const rig = createRig(scene)
  const bone = (name: string) => scene.getObjectByName('QuickRigCharacter_' + name)!
  const speeds = playback(tuningFor('Balanced', style), style).speeds
  return Object.entries(speeds).map(([name, speed]) => {
    const b = { ...spawn(style), yaw: 0, vz: speed, gait: 1, strideSpeed: speed }
    const travel = strideLength(speed, style),
      seconds = travel / speed
    const y: number[] = [],
      legs: Quaternion[] = [],
      arms: Quaternion[] = []
    for (let i = 0; i < 240; i++) {
      b.phase = (tau * i) / 240
      rig(b, (seconds * i) / 240)
      y.push(bone('Hips').position.y)
      legs.push(bone('LeftLeg').quaternion.clone())
      arms.push(bone('LeftForeArm').quaternion.clone())
    }
    return {
      name,
      travel,
      seconds,
      speed,
      vertical: Math.max(...y) - Math.min(...y),
      shank: rotationSpan(legs),
      forearm: rotationSpan(arms),
    }
  })
}

function resource(data: Buffer, suffix: string) {
  for (const entry of members(data)) {
    if (entry.name.endsWith('/' + suffix) || entry.name === suffix) return unpack(entry.bytes)
  }
  throw new Error('Missing ' + suffix + ' in this archive')
}

function route(nodes: Element[], clip: string) {
  const queue = [[0]]
  const visited = new Set<number>()
  for (const ids of queue) {
    const id = ids.at(-1)!
    if (visited.has(id)) continue
    visited.add(id)
    const node = nodes[id]
    if (node.params.FileName === clip) return ids.map((i) => nodes[i])
    for (const next of node.children) queue.push([...ids, next])
  }
  throw new Error('No reachable clip named ' + clip)
}

const round = (n: number) => Number(n.toFixed(4))
function row(name: string, m: ReturnType<typeof measureLoop>) {
  return {
    name,
    seconds: round(m.seconds),
    distance: round(m.travel),
    speed: round(m.speed),
    vertical: round(m.vertical),
    shankDeg: round(m.shank),
    forearmDeg: round(m.forearm),
  }
}

function showSequence(nodes: Element[], clips: Map<string, Clip>) {
  const label = (v: unknown) => (typeof v === 'number' ? round(v) : v)
  for (const node of nodes) {
    const clip = clips.get(String(node.params.FileName))
    const params = Object.entries(node.params)
      .map(([k, v]) => k + '=' + label(v))
      .join(' ')
    const children = node.children.map((id, i) => {
      const r = node.ranges[i]
      return '#' + id + (r ? ' [' + label(r.Start) + ', ' + label(r.End) + ']' : '')
    })
    console.log(
      '#' + node.id,
      node.kind,
      params,
      clip ? clip.frames + ' frames' + (clip.loop ? ' loop' : '') : '',
      children.join(' '),
    )
  }
}

export async function study(file: string, action?: string) {
  const pack = unpack(readFileSync(file))
  const player = resource(pack, 'GameROMPlayer.sbactorpack')
  const tracks = resource(pack, 'Player_Animation.sbfres')
  const clips = new Map(clipHeaders(tracks).map((clip) => [clip.name, clip]))
  const nodes = sequence(resource(player, 'Player_' + (action || 'Move') + '.bas'))
  if (action) {
    showSequence(nodes, clips)
    return
  }
  console.log(
    'Wii U player animation library · ' +
      clips.size +
      ' clip headers · ' +
      nodes.length +
      ' Move elements',
  )
  const field = await mannequinMetrics('Field')
  const trail = await mannequinMetrics('Trail')
  const rows = []
  for (const [i, gait] of ['Walk', 'Run', 'Dash'].entries()) {
    const name = 'Nml_Move_' + gait
    const path = route(nodes, name)
    const clip = clips.get(name)
    if (!clip) throw new Error('Missing clip ' + name)
    const params = path.at(-1)!.params
    const rate = Number(params.Rate ?? 1)
    const m = measureLoop(tracks, clip, rate)
    console.log(
      gait +
        ' · ' +
        clip.frames +
        ' frames × ' +
        round(rate) +
        ' · ' +
        clip.curves +
        ' curves · ' +
        path.map((n) => n.kind + ' #' + n.id).join(' > '),
    )
    rows.push(
      row('Reference ' + gait, m),
      row('Field ' + field[i].name, field[i]),
      row('Trail ' + trail[i].name, trail[i]),
    )
  }
  console.table(rows)
  console.log('Reference speeds assume 30 source frames/s and one metre per unit. Full loops only.')
  console.log(
    'Vertical travel compares the skeleton root with mannequin hips. Joint spans are local left-side rotations.',
  )
}

if (import.meta.main) {
  const [file, action] = process.argv.slice(2)
  if (!file || file === '--help') {
    console.log(
      'Usage: node scripts/animation-study.ts <TitleBG.pack> [Move|Link_Brake|Turn|Wait|Jump|Land|MoveUpper]',
    )
    if (!file) process.exitCode = 2
  } else {
    try {
      await study(file, action)
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err))
      process.exitCode = 1
    }
  }
}
