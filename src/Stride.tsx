import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import { Group, OrthographicCamera, type SkinnedMesh } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { tickRate, analogInput } from './takes.ts'
import { blocks, floorAt, spawn } from './motion.ts'
import { strideLength, tau } from './gait.ts'
import { TransferControls } from './TransferControls'
import { createRig } from './rig.ts'
import type { Pad } from './gamepad.ts'
import {
  available,
  changeRate,
  choose,
  duration,
  isTake,
  seek,
  stepFrame,
  views,
  type Playback,
} from './playback.ts'

export function StrideView({ clip }: { clip: Playback }) {
  const { scene } = useLoader(GLTFLoader, './mannequin.glb')
  const rig = useMemo(
    () => createRig(scene, (x, z) => (clip.mode === 'Drop' ? floorAt(x, z) : 0)),
    [scene, clip],
  )
  const body = useMemo(() => spawn(clip.style), [clip.style])
  const floor = useRef<Group>(null!)
  const belt = useRef<Group>(null!)
  const pair = useRef<Group>(null!)
  const ledge = useRef<Group>(null!)
  const [, center, width, depth, rise] = blocks[0]
  const runner = useRef<Group>(null!)
  const source = useRef<Playback['source']>(null)
  useEffect(
    () => () => {
      clip.transfer?.dispose()
    },
    [clip],
  )
  const preview = useRef<ReturnType<NonNullable<Playback['source']>['bind']> | null>(null)
  const cam = useMemo(() => new OrthographicCamera(-1, 1, 1, -1, 0.1, 45), [])
  const { size, set, get } = useThree()
  useLayoutEffect(() => {
    const previous = get().camera
    set({ camera: cam })
    return () => {
      set({ camera: previous })
      ;(scene.getObjectByName('Left_Leg') as SkinnedMesh).skeleton.pose()
    }
  }, [set, get, cam, scene])
  useFrame((_, delta) => {
    const mode = clip.mode
    const transfer = mode === 'Retarget' ? clip.transfer : null
    runner.current.visible = mode !== 'Retarget'
    pair.current.visible = !!transfer
    if (!clip.paused) clip.turns += (Math.min(0.08, delta) * clip.rate) / duration(clip)
    const cycle = clip.turns - Math.floor(clip.turns)
    ledge.current.visible = mode === 'Drop'
    if (!isTake(mode)) runner.current.rotation.y = 0
    const current = mode === 'BVH' ? clip.source : null
    if (source.current !== current) {
      source.current = current
      runner.current.position.y = 0
      runner.current.updateWorldMatrix(true, true)
      ;(scene.getObjectByName('Left_Leg') as SkinnedMesh).skeleton.pose()
      preview.current = current?.bind(scene) ?? null
    }
    let height = 1.79
    if (mode === 'Retarget') {
      if (transfer && transfer.group.parent !== pair.current) {
        pair.current.clear()
        pair.current.add(transfer.group)
      }
    } else if (preview.current) {
      belt.current.position.z = -(
        preview.current.pose(Math.min(1, (cycle * current!.count) / (current!.count - 1))) % 0.5
      )
      height = preview.current.height
    } else if (isTake(mode)) {
      const take = clip.takes[mode]
      const index = Math.min(take.length - 1, Math.floor(cycle * take.length + 1e-8))
      const state = take[index]
      rig(state, cycle * duration(clip), null, clip.previousRun)
      runner.current.position.y = state.y
      runner.current.rotation.y = state.yaw
      const distance = take[take.length - 1].z - (take[0].z - take[0].vz / tickRate)
      belt.current.position.z = -((state.z + Math.floor(clip.turns) * distance) % 0.5)
      if (mode === 'Jump') height += clip.jump
      if (mode === 'Drop') {
        height += rise
        ledge.current.position.z = center - state.z
      }
      if (mode === 'Analog' && clip.reading) {
        const value =
          Math.round(100 * analogInput(index / tickRate)) +
          '% stick · ' +
          state.vz.toFixed(2) +
          ' m/s'
        if (clip.reading.value !== value) clip.reading.value = value
      }
    } else if (mode !== 'BVH') {
      const v = clip.speeds[mode]
      body.phase = cycle * tau
      body.vz = v
      body.gait = 1
      rig(body, cycle, null, clip.previousRun)
      runner.current.position.y = 0
      belt.current.position.z = -((clip.turns * strideLength(v, clip.style)) % 0.5)
    }
    const halfH =
      (Math.max(
        1.34,
        ((transfer && clip.compare ? 2.18 : 1.01) * size.height) / size.width,
        (1.08 * size.height) / Math.max(180, size.height - 156),
      ) *
        height) /
      1.79
    const halfW = (halfH * size.width) / size.height
    cam.top = halfH
    cam.bottom = -halfH
    cam.left = -halfW
    cam.right = halfW
    const rear = clip.view === 'Rear'
    const angle = rear ? Math.PI : clip.view === 'Angle' ? 0.71 * Math.PI : Math.PI / 2
    floor.current.rotation.y = Math.PI / 2 - angle
    belt.current.visible = clip.view === 'Side' && mode !== 'Retarget'
    transfer?.pose(cycle, angle, clip.compare)
    cam.position.set(-10 * Math.sin(angle), height / 2, 10 * Math.cos(angle))
    cam.lookAt(0, height / 2, 0)
    cam.updateProjectionMatrix()
    if (clip.slider && !clip.paused) clip.slider.valueAsNumber = cycle
  })
  return (
    <>
      <color attach="background" args={['#e4edf5']} />
      <hemisphereLight args={['#ffffff', '#d8e1ff', 2]} />
      <directionalLight position={[-2, 4, 2]} intensity={2.2} color="#fff4e3" />
      <group ref={pair} />
      <group ref={runner}>
        <primitive object={scene} />
      </group>
      <group ref={ledge}>
        <mesh position-y={rise / 2}>
          <boxGeometry args={[width, rise, depth]} />
          <meshBasicMaterial color="#91a8bc" transparent opacity={0.72} depthWrite={false} />
        </mesh>
        <mesh position={[0, rise - 0.018, 0]}>
          <boxGeometry args={[width, 0.036, depth]} />
          <meshBasicMaterial color="#647e95" />
        </mesh>
      </group>
      <group ref={floor}>
        <mesh position={[0, -0.5, 0]}>
          <boxGeometry args={[0.05, 1, 24]} />
          <meshBasicMaterial color="#c6d4e1" />
        </mesh>
      </group>
      <group ref={belt}>
        {Array.from({ length: 61 }, (_, i) => (
          <mesh key={i} position={[0, -0.015, (i - 30) * 0.25]}>
            <boxGeometry args={[0.1, i % 2 ? 0.025 : 0.055, 0.012]} />
            <meshBasicMaterial color={i % 2 ? '#96a9b9' : '#5c7186'} />
          </mesh>
        ))}
      </group>
    </>
  )
}

export function StrideControls({
  clip,
  close,
  pad,
  onMode,
}: {
  clip: Playback
  close: () => void
  pad: Pad
  onMode: () => void
}) {
  const [, draw] = useState(0)
  const refresh = () => draw((n) => n + 1)
  const [error, setError] = useState('')
  const speed =
    clip.mode === 'Run' || clip.mode === 'Sprint' || clip.mode === 'Walk'
      ? clip.speeds[clip.mode]
      : null
  const [filename, setFilename] = useState('')
  const file = useRef<HTMLInputElement>(null)
  async function load(file: File) {
    try {
      if (file.size > 16 * 1024 * 1024) throw Error('Clip too large')
      const { readSoma } = await import('./soma.ts')
      clip.source = readSoma(await file.text())
      setError('')
      setFilename(file.name)
      choose(clip, 'BVH')
      onMode()
    } catch {
      setError('Expected a SOMA BVH exported with --bvh_standard_tpose.')
    }
  }
  function toggle() {
    clip.paused = !clip.paused
    refresh()
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.target instanceof HTMLSelectElement) return
      if (e.key === 'Escape') close()
      if (e.code === 'Space') {
        e.preventDefault()
        if (!e.repeat) toggle()
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        stepFrame(clip, e.key === 'ArrowRight' ? 1 : -1)
        refresh()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <>
      <div className="view-options">
        <div className="gaits">
          {views.map((name) => (
            <button
              key={name}
              aria-pressed={name === clip.view}
              onClick={() => {
                clip.view = name
                refresh()
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <input
          ref={file}
          type="file"
          hidden
          accept=".bvh"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void load(f)
            e.target.value = ''
          }}
        />
        <button
          onClick={() => file.current?.click()}
          title="Preview a local Kimodo SOMA T-pose clip"
        >
          Import BVH
        </button>
      </div>
      {error && <div role="alert">{error}</div>}
      {clip.mode === 'Retarget' && <TransferControls clip={clip} refresh={refresh} />}
      {clip.mode === 'Analog' && (
        <output
          aria-live="off"
          className="stick-reading"
          ref={(el) => {
            clip.reading = el
          }}
        />
      )}
      {pad.labels && (
        <div className="stride-pad">
          {pad.labels.bumpers} Clip · ↑↓ View · ←→ Frame · {pad.labels.south} Play/Pause ·{' '}
          {pad.labels.north} Speed · {pad.labels.east} Playground
        </div>
      )}
      <div className="transport">
        <select
          aria-label="Animation preview"
          value={clip.mode}
          onChange={(event) => {
            const mode = available(clip).find((name) => name === event.target.value)
            if (mode) {
              choose(clip, mode)
              onMode()
            }
          }}
        >
          <option>Retarget</option>
          {clip.source && <option>BVH</option>}
          <optgroup label="Procedural studies">
            {available(clip).map((mode) =>
              mode === 'Retarget' || mode === 'BVH' ? null : <option key={mode}>{mode}</option>,
            )}
          </optgroup>
        </select>
        <output title={clip.mode === 'BVH' ? filename : 'Clip duration'}>
          {clip.mode === 'Stop' && '40% stick · '}
          {clip.mode === 'Turn' && 'Reversals · '}
          {speed !== null && Number(speed.toFixed(2)) + ' m/s · '}
          {duration(clip).toFixed(2)} s
        </output>
        <button title="Space" onClick={toggle}>
          {clip.paused ? 'Play' : 'Pause'}
        </button>
        <input
          type="range"
          aria-label="Stride position"
          title="Scrub stride or use the arrow keys"
          min={0}
          max={1}
          step={0.001}
          ref={(input) => {
            clip.slider = input
          }}
          onChange={(e) => {
            seek(clip, Math.floor(clip.turns) + Math.min(0.999, e.target.valueAsNumber))
            refresh()
          }}
        />
        <button
          title="Playback speed"
          onClick={() => {
            changeRate(clip)
            refresh()
          }}
        >
          {clip.rate}×
        </button>
      </div>
    </>
  )
}
