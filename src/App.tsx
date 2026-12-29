import { Suspense, useEffect, useLayoutEffect, useCallback, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import { type Group } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createChaseCamera, defaultStickSpeed } from './camera.ts'
import { createPanProbe } from './panProbe.ts'
import { createPresentation, sceneOptions, stepTime } from './presentation.ts'
import { FrameProbe, MatchMouse, PerformancePanel } from './PerformancePanel.tsx'
import { createFrameStats } from './frameStats.ts'
import { createGearPose } from './gear.ts'
import { createSurfacePose } from './surfacePose.ts'
import { equipment, toggleGear, nearby, actionPose, placeStick, tickPlayer } from './actions.ts'
import { Practice } from './Practice.tsx'
import { Course } from './Course'
import { controls } from './input'
import { button, gamepadReader, connectedPads } from './gamepad.ts'
import { createRig } from './rig'
import { createQuaternius } from './quaternius.ts'
import { nextStyle, styles, pace, type Style } from './gait.ts'
import { surface, movementScale, spawn, speed, presets, tuningFor } from './motion.ts'
import { StrideControls, StrideView } from './Stride'
import { playback, strideInput, restyle } from './playback.ts'

function model() {
  const readPad = gamepadReader()
  const params = new URLSearchParams(location.search)
  const { hills, quaternius } = sceneOptions(params)
  const query = params.get('style')?.toLowerCase()
  const preset =
    presetNames.find((name) => name.toLowerCase() === params.get('preset')?.toLowerCase()) ??
    'Balanced'
  const style = styles.find((s) => s.toLowerCase() === query) ?? 'Trail'
  return {
    stats: createFrameStats(),
    camera: {
      smooth: params.get('camera') !== 'direct',
      sensitivity: 0.75,
      stickSpeed: defaultStickSpeed,
    },
    probe: createPanProbe(),
    hills,
    b: spawn(style, hills),
    previousRun: params.get('run') === 'previous',
    quaternius,
    planted: params.get('turn') !== 'original',
    item: equipment(params.get('gear') === 'sword'),
    hint: '',
    reset: 0,
    initialPreset: preset,
    tune: tuningFor(preset, style),
    velocity: '0.0',
    state: 'Idle',
    readPad,
    pad: readPad([]),
  }
}
type Simulation = ReturnType<typeof model>
// Poll once before the simulation tick, including while the stride viewer is open.
function PadInput({
  sim,
  refresh,
  press,
}: {
  sim: Simulation
  refresh: () => void
  press: (buttons: number) => void
}) {
  useFrame(() => {
    const previous = sim.pad
    const pad = sim.readPad(connectedPads(), document.hasFocus() && !document.hidden)
    sim.pad = pad
    if (pad.labels !== previous.labels || pad.unmapped !== previous.unmapped) refresh()
    if (pad.pressed) press(pad.pressed)
  }, -1)
  return null
}
function Player({ sim, refresh }: { sim: Simulation; refresh: () => void }) {
  const [{ scene }, { animations }] = useLoader(GLTFLoader, [
    './mannequin.glb',
    './quaternius-gameplay.glb',
  ])
  const animate = useMemo(() => createRig(scene, (x, z) => surface(sim.b)(x, z)), [scene, sim])
  const gear = useMemo(() => createGearPose(scene), [scene])
  const hillside = useMemo(() => createSurfacePose(scene), [scene])
  const library = useMemo(() => createQuaternius(scene, animations), [scene, animations])
  useLayoutEffect(
    () => () => {
      gear.restore()
      hillside.restore()
      library.release()
    },
    [gear, hillside, library],
  )
  const player = useRef<Group>(null!)
  const wrist = useMemo(() => scene.getObjectByName('QuickRigCharacter_RightHand')!, [scene])
  const item = sim.item
  function pose(b: Simulation['b'], time: number, lag = 0) {
    player.current.position.set(b.x, b.y, b.z)
    player.current.rotation.y = b.yaw
    gear.restore()
    hillside.restore()
    const action = sim.quaternius ? null : actionPose(item, b)
    if (!sim.quaternius) {
      library.release()
      animate(b, time, action, sim.previousRun)
    }
    const held = sim.quaternius ? library.pose(b, item, time, lag) : action
    hillside.apply(b)
    placeStick(item, b, gear.apply(item, b, held), wrist)
  }
  const gl = useThree((s) => s.gl)
  const input = useRef<ReturnType<typeof controls> | null>(null)
  const world = useThree((s) => s.scene)
  const obstacles = useRef<import('three').Object3D[]>([])
  useEffect(() => {
    obstacles.current = world.getObjectsByProperty('name', 'solid')
  }, [world, sim.hills])
  const cam = useMemo(
    () => ({
      display: createPresentation(sim.b),
      chase: createChaseCamera(),
      reset: sim.reset,
      tick: 0,
      acc: 0,
    }),
    [sim],
  )
  useEffect(() => {
    const c = controls(gl.domElement, () => sim.reset++, sim.probe)
    input.current = c
    return () => c.dispose()
  }, [gl, sim])
  useFrame(({ camera, clock }, delta) => {
    const c = input.current
    if (!c) return
    const dt = Math.min(0.08, sim.stats.delta ?? delta)
    if (cam.reset !== sim.reset) {
      sim.b = spawn(sim.b.style, sim.hills)
      Object.assign(item, equipment(item.sword))
      sim.hint = ''
      cam.display.capture(sim.b)
      cam.acc = 0
      cam.chase.reset()
      cam.reset = sim.reset
      c.recenter()
    }
    const b = sim.b
    const { x, z, trigger, jumpHeld, sprint, walk, strike, use } = c.read(
      dt,
      sim.pad,
      b.yaw,
      sim.camera,
    )
    const { yaw } = c.view
    const scale = movementScale(Math.hypot(x, z), walk, sprint, sim.tune, b.style)
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw)
    item.attack ||= strike
    item.interact ||= use
    b.jumpHeld = jumpHeld
    if (trigger) b.buffer = 0.13
    const wish = {
      x: (x * cos + z * sin) * scale,
      z: (z * cos - x * sin) * scale,
      sprint,
      planted: sim.quaternius && sim.planted,
    }
    cam.acc += dt
    while (cam.acc >= stepTime) {
      if (cam.acc < 2 * stepTime) cam.display.capture(b)
      tickPlayer(b, item, wish.x, wish.z, sim.tune, stepTime, sprint)
      library.tick(b, item, stepTime, wish)
      sim.stats.ticks++
      cam.acc -= stepTime
      // Keep all contact tests on the authoritative simulation timeline.
      if (item.action === 'attack' && cam.acc >= stepTime) pose(b, clock.elapsedTime - cam.acc)
    }
    const display = cam.display.sample(b, cam.acc / stepTime)
    if (item.action === 'attack') pose(b, clock.elapsedTime)
    else pose(display, clock.elapsedTime, stepTime - cam.acc)
    cam.chase.follow(camera, display, c.view, dt, sim.camera.smooth, obstacles.current)
    sim.stats.cameraUpdated = true
    cam.tick += dt
    if (cam.tick > 0.07) {
      cam.tick = 0
      const v = speed(b)
      const hint = [item.held, nearby(item, b), item.stage, item.action, item.hits].join()
      const state =
        item.action === 'attack'
          ? (sim.quaternius ? ['Cut', 'Return', 'Finisher'] : ['Sweep', 'Backhand', 'Slam'])[
              item.stage
            ]
          : item.action === 'pickup'
            ? 'Pick up'
            : item.action === 'drop'
              ? 'Drop'
              : !b.grounded
                ? b.vy > 0
                  ? 'Jump'
                  : 'Fall'
                : sim.quaternius && library.planting()
                  ? 'Plant'
                  : sim.quaternius && library.skidding()
                    ? 'Skid'
                    : b.transfer?.kind === 'pivot'
                      ? 'Turn'
                      : b.impact > 0.32
                        ? 'Land'
                        : v < 0.1
                          ? b.transfer?.kind === 'stop'
                            ? 'Stop'
                            : 'Idle'
                          : v < (b.style === 'Trail' ? 2.8 : 2.3)
                            ? 'Walk'
                            : v < (b.style === 'Trail' ? pace(b.style).run + 0.05 : 4.6)
                              ? 'Run'
                              : 'Sprint'
      if (sim.velocity !== v.toFixed(1) || sim.state !== state || sim.hint !== hint) {
        sim.hint = hint
        sim.velocity = v.toFixed(1)
        sim.state = state
        refresh()
      }
    }
  }, -0.5)
  return (
    <>
      <group ref={player}>
        <primitive object={scene} />
      </group>
      <Practice item={item} />
    </>
  )
}
const ranges = {
  acceleration: [5, 65],
  braking: [5, 80],
  turning: [3, 35],
  sprint: [5, 12],
  jump: [0.5, 2.5],
} as const
const presetNames = Object.keys(presets) as (keyof typeof presets)[]
export function App() {
  const [sim] = useState(model)
  const [lowDpr, setLowDpr] = useState(
    () => new URLSearchParams(location.search).get('dpr') === '1',
  )
  const [, draw] = useState(0)
  const refresh = () => draw((n) => n + 1)
  const [open, setOpen] = useState(false)
  const [clip, inspect] = useState<ReturnType<typeof playback> | null>(() => {
    const mode = new URLSearchParams(location.search).get('stride')
    return mode === null ? null : playback(sim.tune, sim.b.style, mode)
  })
  const [preset, select] = useState<keyof typeof presets | 'Custom'>(sim.initialPreset)
  const canCompare =
    !clip || (sim.b.style === 'Trail' && clip.mode !== 'Retarget' && clip.mode !== 'BVH')
  const changeGear = useCallback(() => {
    if (clip) return
    toggleGear(sim.item)
    draw((n) => n + 1)
  }, [clip, sim])
  const changeCourse = useCallback(() => {
    if (clip) return
    sim.hills = !sim.hills
    sim.reset++
    draw((n) => n + 1)
  }, [clip, sim])
  const toggleCamera = useCallback(() => {
    if (clip) return
    sim.camera.smooth = !sim.camera.smooth
    draw((n) => n + 1)
  }, [clip, sim])
  const toggleTurn = useCallback(() => {
    if (clip || !sim.quaternius || sim.b.style !== 'Trail') return
    sim.planted = !sim.planted
    draw((n) => n + 1)
  }, [clip, sim])
  const toggleAnimation = useCallback(() => {
    if (clip) sim.previousRun = !sim.previousRun
    else sim.quaternius = !sim.quaternius
    draw((n) => n + 1)
  }, [clip, sim])
  useEffect(() => {
    if (!canCompare) return
    function key(e: KeyboardEvent) {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.code === 'KeyV') toggleAnimation()
      if (e.code === 'KeyT') toggleTurn()
      if (e.code === 'KeyQ') changeGear()
      if (e.code === 'KeyH') changeCourse()
      if (e.code === 'KeyF') toggleCamera()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [canCompare, toggleAnimation, toggleTurn, changeGear, changeCourse, toggleCamera])
  function applyPreset(name: keyof typeof presets) {
    sim.tune = tuningFor(name, sim.b.style)
    select(name)
  }
  function changeStyle(style: Style) {
    if (style === sim.b.style) return
    if (preset !== 'Custom') sim.tune = tuningFor(preset, style)
    else if (style === 'Trail') sim.tune.sprint = Math.max(sim.tune.sprint, 6)
    sim.b.style = style
    sim.b.pivot = sim.b.steer = sim.b.drive = 0
    sim.b.leftPlant = sim.b.rightPlant = 0
    sim.b.transfer = null
    sim.b.stanceOffset = 0
    if (clip) {
      // Swap the take under the playhead so a paused frame stays paused.
      restyle(clip, sim.tune, style)
    }
    refresh()
  }
  function toggleStride() {
    setOpen(false)
    inspect(clip ? null : playback(sim.tune, sim.b.style))
  }
  function press(pressed: number) {
    if (pressed & button.west && clip?.mode !== 'Retarget' && clip?.mode !== 'BVH')
      changeStyle(nextStyle(sim.b.style))
    if (pressed & button.menu || (clip && pressed & button.east)) {
      toggleStride()
    } else if (clip) {
      strideInput(clip, pressed)
      refresh()
    } else {
      if (pressed & button.east) changeGear()
      if (pressed & button.view) {
        if (sim.pad.leftTrigger) changeCourse()
        else sim.reset++
      }
      if (pressed & button.leftStick) toggleTurn()
      if (pressed & button.rightStick && sim.pad.leftTrigger) toggleCamera()
      if (canCompare && pressed & button.leftBumper) toggleAnimation()
      if (pressed & (button.left | button.right)) {
        const i =
          preset === 'Custom' ? 0 : presetNames.indexOf(preset) + (pressed & button.right ? 1 : -1)
        applyPreset(presetNames[(i + presetNames.length) % presetNames.length])
      }
    }
  }
  const match = {
    probe: sim.probe,
    stickSpeed: sim.camera.smooth ? sim.camera.stickSpeed : undefined,
    matchSpeed(speed: number) {
      sim.camera.stickSpeed = speed
      refresh()
    },
  }
  const pad = sim.pad.labels
  const item = sim.item
  const keys = pad
    ? [
        'LS Move',
        'RS Look',
        pad.trigger + ' Sprint',
        pad.south + ' Jump',
        'R3 Center',
        pad.view + ' Reset',
      ]
    : ['WASD Move', 'Drag Orbit', 'C Walk', 'Shift Sprint', 'Space Jump']
  return (
    <>
      <Canvas
        shadows="percentage"
        camera={{ fov: 45, near: 0.04, far: 150 }}
        dpr={lowDpr ? 1 : [1, 1.75]}
      >
        <FrameProbe stats={sim.stats} />
        <PadInput sim={sim} refresh={refresh} press={press} />
        <Suspense fallback={null}>
          {clip ? (
            <StrideView clip={clip} previousRun={sim.previousRun} />
          ) : (
            <>
              <Course rolling={sim.hills} />
              <Player sim={sim} refresh={refresh} />
            </>
          )}
        </Suspense>
      </Canvas>
      <PerformancePanel
        stats={sim.stats}
        {...match}
        tuning={open}
        lowDpr={lowDpr}
        setLowDpr={setLowDpr}
        stride={!!clip}
      />
      <header>
        <h1>
          <i />
          <i />
          <i />
          Mannequin <span>Playground</span>
        </h1>
        {!clip && (
          <div className="scene-controls">
            <button
              className="course"
              onClick={changeCourse}
              title="Switch course and reset to spawn"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M2 19 9 5l5 10 3-6 5 10ZM6 11l3 1 2-2" />
              </svg>
              {sim.hills ? '02 Hills' : '01 Platforms'} ⇄
              <kbd>{pad ? pad.leftTrigger + ' + ' + pad.view : 'H'}</kbd>
            </button>
            <button
              className="camera-mode"
              title="Compare smooth and direct camera response (F)"
              onClick={toggleCamera}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="2" y="6" width="14" height="12" rx="3" />
                <path d="m16 10 6-3v10l-6-3" />
              </svg>
              {sim.camera.smooth ? 'Smooth' : 'Direct'}
              <kbd>{pad ? pad.leftTrigger + ' + R3' : 'F'}</kbd>
            </button>
          </div>
        )}
        <nav>
          {canCompare && (
            <button
              title={
                clip
                  ? 'Compare Trail runs at the same frame (V)'
                  : 'Switch animation between Quaternius and procedural (V)'
              }
              onClick={toggleAnimation}
            >
              <kbd>{pad && !clip ? pad.bumpers.split('/')[0] : 'V'}</kbd>
              {clip
                ? sim.previousRun
                  ? 'Previous run'
                  : 'New run'
                : sim.quaternius
                  ? 'Quaternius'
                  : sim.previousRun && sim.b.style === 'Trail'
                    ? 'Previous run'
                    : 'Procedural'}
            </button>
          )}
          {clip && clip.mode !== 'Retarget' && clip.mode !== 'BVH' && (
            <button
              onClick={() => changeStyle(nextStyle(sim.b.style))}
              title="Cycle Trail, Field and Classic at the current frame"
            >
              {pad && <kbd>{pad.west}</kbd>}
              {sim.b.style}
              {sim.tune.quick && sim.b.style === 'Trail' ? ' · Quick' : ''} ⇄
            </button>
          )}
          {!clip && (
            <div
              className={'controller' + (pad ? ' connected' : '')}
              role="status"
              title={
                pad
                  ? 'D-pad left/right changes presets. Up/down zooms.'
                  : sim.pad.unmapped
                    ? 'Switch the controller to standard or XInput mode.'
                    : 'Connect your controller to the computer running the browser.'
              }
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M7 5h10c2 0 3 2 4 6l1 6c.4 3-2 4-4 2l-3-3H9l-3 3c-2 2-4.4 1-4-2l1-6c1-4 2-6 4-6Z" />
                <path d="M6 10h4M8 8v4m7-1h.2m2-2h.2" />
              </svg>
              {pad
                ? '← ' + preset + ' →'
                : sim.pad.unmapped
                  ? 'Unmapped gamepad'
                  : 'Press a gamepad button'}
            </div>
          )}
          {clip ? (
            <button onClick={() => inspect(null)}>← Playground</button>
          ) : (
            <>
              <button onClick={toggleStride}>{pad && <kbd>{pad.menu}</kbd>}Stride</button>
              <button
                onClick={() => sim.reset++}
                title="Reset position (R)"
                aria-label="Reset position"
              >
                <svg viewBox="0 0 24 24">
                  <path d="M4 5v6h6M4 11a8 8 0 1 1 1 6" />
                </svg>
              </button>
              <button aria-expanded={open} onClick={() => setOpen(!open)}>
                <svg viewBox="0 0 24 24">
                  <path d="M3 7h5m4 0h9M3 17h10m4 0h4" />
                  <circle cx="10" cy="7" r="2" />
                  <circle cx="15" cy="17" r="2" />
                </svg>
                Tuning
              </button>
            </>
          )}
        </nav>
      </header>
      {open && (
        <aside>
          <strong>Camera</strong>
          <label>
            Mouse speed{' '}
            <output>
              {sim.camera.smooth ? Math.round(sim.camera.sensitivity * 100) + '%' : 'Direct · 100%'}
            </output>
            <input
              type="range"
              disabled={!sim.camera.smooth}
              min={0.3}
              max={1.3}
              step={0.05}
              value={sim.camera.sensitivity}
              onChange={(e) => {
                sim.camera.sensitivity = e.target.valueAsNumber
                refresh()
              }}
            />
          </label>
          <label>
            Stick speed{' '}
            <output>{sim.camera.smooth ? sim.camera.stickSpeed + '°/s' : 'Direct · 172°/s'}</output>
            <input
              type="range"
              disabled={!sim.camera.smooth}
              min={15}
              max={180}
              step={1}
              value={sim.camera.stickSpeed}
              onChange={(e) => {
                sim.camera.stickSpeed = e.target.valueAsNumber
                refresh()
              }}
            />
          </label>
          <MatchMouse {...match} />
          <strong className="movement-title">Movement</strong>
          <div className="choices" aria-label="Locomotion" role="group">
            {styles.map((name) => (
              <button
                key={name}
                aria-pressed={sim.b.style === name}
                onClick={() => changeStyle(name)}
              >
                {pad && name === sim.b.style && <kbd>{pad.west}</kbd>}
                {name}
              </button>
            ))}
          </div>
          <div className="choices presets" role="group" aria-label="Movement preset">
            {presetNames.map((name) => (
              <button key={name} aria-pressed={preset === name} onClick={() => applyPreset(name)}>
                {name}
              </button>
            ))}
          </div>
          {(Object.keys(ranges) as (keyof typeof ranges)[]).map((k) => (
            <label key={k}>
              {k}{' '}
              <output>
                {sim.tune[k]}{' '}
                {k === 'jump' ? 'm' : k === 'sprint' ? 'm/s' : k === 'turning' ? 's⁻¹' : 'm/s²'}
              </output>
              <input
                type="range"
                min={k === 'sprint' && sim.b.style === 'Trail' ? 6 : ranges[k][0]}
                max={ranges[k][1]}
                step={k === 'jump' ? 0.05 : k === 'sprint' ? 0.1 : 1}
                value={sim.tune[k]}
                onChange={(e) => {
                  sim.tune[k] = e.target.valueAsNumber
                  select('Custom')
                  refresh()
                }}
              />
            </label>
          ))}
        </aside>
      )}
      {clip ? (
        <StrideControls onMode={refresh} clip={clip} close={toggleStride} pad={sim.pad} />
      ) : (
        <footer>
          <div className="equipment">
            <button
              onClick={changeGear}
              aria-pressed={item.sword}
              title="Toggle sword and shield"
              disabled={item.action !== 'idle'}
            >
              <kbd>{pad?.east ?? 'Q'}</kbd>Sword + shield
            </button>
            {item.held && (
              <>
                <span>
                  <kbd>{pad?.attack ?? 'J'}</kbd> Attack
                </span>
                <span className="combo" aria-label="Combo progress">
                  {[0, 1, 2].map((n) => (
                    <span
                      key={n}
                      className={item.action === 'attack' && n <= item.stage ? 'on' : ''}
                    />
                  ))}
                </span>
              </>
            )}
            {!item.sword && (item.held || nearby(item, sim.b) || item.action !== 'idle') && (
              <span>
                <kbd>{pad?.north ?? 'E'}</kbd> {item.held ? 'Drop' : 'Pick up stick'}
              </span>
            )}
            {item.hits > 0 && (
              <span className="hits">
                {item.hits} {item.hits === 1 ? 'hit' : 'hits'}
              </span>
            )}
          </div>
          <div className="meter">
            <b>{sim.velocity}</b> m/s <em>{sim.state}</em>
            {sim.quaternius && sim.b.style === 'Trail' && (
              <button
                className="compare"
                onClick={toggleTurn}
                title="Compare planted and original turns"
                aria-pressed={sim.planted}
              >
                <kbd>{pad ? 'L3' : 'T'}</kbd>
                {sim.planted ? 'Planted turn' : 'Original turn'}
              </button>
            )}
            <button
              className="compare"
              title="Cycle Trail, Field and Classic controller settings"
              onClick={() => changeStyle(nextStyle(sim.b.style))}
            >
              {pad && <kbd>{pad.west}</kbd>}
              {sim.b.style}
              {sim.quaternius ? ' physics' : ''} ⇄
            </button>
          </div>
          <div className="keys">
            {keys.map((k) => (
              <span key={k}>
                <kbd>{k.split(' ')[0]}</kbd> {k.split(' ')[1]}
              </span>
            ))}
          </div>
        </footer>
      )}
    </>
  )
}
