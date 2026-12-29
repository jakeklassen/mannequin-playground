import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import { type Group } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createChaseCamera, defaultStickSpeed } from './camera.ts'
import {
  createFrameClock,
  createPresentation,
  presetNames,
  sceneOptions,
  stepTime,
} from './presentation.ts'
import { FrameProbe, PerformancePanel } from './PerformancePanel.tsx'
import { createFrameStats } from './frameStats.ts'
import { createGearPose } from './gear.ts'
import { createSurfacePose } from './surfacePose.ts'
import { equipment, toggleGear, nearby, placeStick, tickPlayer } from './actions.ts'
import { Practice } from './Practice.tsx'
import { Course } from './Course'
import { controls } from './input'
import { button, gamepadReader, connectedPads } from './gamepad.ts'
import { dressMannequin } from './mannequin.ts'
import { createQuaternius } from './quaternius.ts'
import { nextStyle, styles, trail } from './gait.ts'
import { movementScale, spawn, speed, type presets, tuningFor } from './motion.ts'
import { playback, strideInput, restyle } from './playback.ts'

// Load the procedural rig and retargeting tools only when inspecting clips.
const StrideView = lazy(() => import('./Stride').then((m) => ({ default: m.StrideView })))
const StrideControls = lazy(() => import('./Stride').then((m) => ({ default: m.StrideControls })))

const gameplayStyle = 'Trail'
function model() {
  const readPad = gamepadReader()
  const { hills, preset, sword, smooth } = sceneOptions(new URLSearchParams(location.search))
  return {
    stats: createFrameStats(),
    camera: {
      smooth,
      sensitivity: 0.75,
      stickSpeed: defaultStickSpeed,
    },
    hills,
    b: spawn(gameplayStyle, hills),
    item: equipment(sword),
    hint: '',
    reset: 0,
    initialPreset: preset,
    tune: tuningFor(preset, gameplayStyle),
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
  useLayoutEffect(() => dressMannequin(scene), [scene])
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
    const held = library.pose(b, item, time, lag)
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
      frameTime: createFrameClock(),
      time: 0,
      display: createPresentation(sim.b),
      chase: createChaseCamera(),
      reset: sim.reset,
      tick: 0,
      acc: 0,
    }),
    [sim],
  )
  useEffect(() => {
    const c = controls(gl.domElement, () => sim.reset++)
    input.current = c
    return () => c.dispose()
  }, [gl, sim])
  useFrame(({ camera }, delta) => {
    const c = input.current
    if (!c) return
    // Keep the HUD on raw timestamps. Give input, animation and movement
    // the same estimate of the interval between displayed frames.
    const dt = Math.min(0.08, cam.frameTime(sim.stats.delta ?? delta))
    cam.time += dt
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
    }
    cam.acc += dt
    while (cam.acc >= stepTime) {
      if (cam.acc < 2 * stepTime) cam.display.capture(b)
      tickPlayer(b, item, wish.x, wish.z, sim.tune, stepTime, sprint)
      library.tick(b, item, stepTime, wish)
      sim.stats.ticks++
      cam.acc -= stepTime
      // Keep all contact tests on the authoritative simulation timeline.
      if (item.action === 'attack' && cam.acc >= stepTime) pose(b, cam.time - cam.acc)
    }
    const display = cam.display.sample(b, cam.acc / stepTime)
    if (item.action === 'attack') pose(b, cam.time)
    else pose(display, cam.time, stepTime - cam.acc)
    cam.chase.follow(camera, display, c.view, dt, sim.camera.smooth, obstacles.current)
    sim.stats.cameraUpdated = true
    cam.tick += dt
    if (cam.tick > 0.07) {
      cam.tick = 0
      const v = speed(b)
      const hint = [item.held, nearby(item, b), item.stage, item.action, item.hits].join()
      const state =
        item.action === 'attack'
          ? ['Cut', 'Return', 'Finisher'][item.stage]
          : item.action === 'pickup'
            ? 'Pick up'
            : item.action === 'drop'
              ? 'Drop'
              : !b.grounded
                ? b.vy > 0
                  ? 'Jump'
                  : 'Fall'
                : library.planting()
                  ? 'Plant'
                  : library.skidding()
                    ? 'Skid'
                    : b.transfer?.kind === 'pivot'
                      ? 'Turn'
                      : b.impact > 0.32
                        ? 'Land'
                        : v < 0.1
                          ? b.transfer?.kind === 'stop'
                            ? 'Stop'
                            : 'Idle'
                          : v < 2.8
                            ? 'Walk'
                            : v < trail.run + 0.05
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
  sprint: [6, 12],
  jump: [0.5, 2.5],
} as const
const descriptions = {
  Balanced: 'Steady acceleration and controlled stops.',
  Quick: 'Faster starts and sharper reversals.',
  Agile: 'Faster sprints, stronger braking and higher jumps.',
  Heavy: 'Slow starts, longer stops and lower jumps.',
  Custom: 'Choose a preset to restore its values.',
}
export function App() {
  const [sim] = useState(model)
  const [lowDpr, setLowDpr] = useState(
    () => new URLSearchParams(location.search).get('dpr') === '1',
  )
  const [, draw] = useState(0)
  const refresh = () => draw((n) => n + 1)
  const [open, setOpen] = useState(false)
  const [clip, inspect] = useState<ReturnType<typeof playback> | null>(() => {
    const params = new URLSearchParams(location.search)
    if (!params.has('stride')) return null
    const style =
      styles.find((s) => s.toLowerCase() === params.get('style')?.toLowerCase()) ?? gameplayStyle
    const viewer = playback(tuningFor(sim.initialPreset, style), style, params.get('stride'))
    viewer.previousRun = params.get('run') === 'previous'
    return viewer
  })
  const [preset, select] = useState<keyof typeof presets | 'Custom'>(sim.initialPreset)
  const procedural = clip && clip.mode !== 'Retarget' && clip.mode !== 'BVH'
  const changeGear = useCallback(() => {
    toggleGear(sim.item)
    draw((n) => n + 1)
  }, [sim])
  const changeCourse = useCallback(() => {
    sim.hills = !sim.hills
    sim.reset++
    draw((n) => n + 1)
  }, [sim])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      if (clip) {
        if (procedural && clip.style === 'Trail' && e.code === 'KeyV') {
          clip.previousRun = !clip.previousRun
          draw((n) => n + 1)
        }
        return
      }
      if (e.key === 'Escape') setOpen(false)
      if (e.code === 'KeyQ') changeGear()
      if (e.code === 'KeyH') changeCourse()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [clip, procedural, changeGear, changeCourse])

  function applyPreset(name: keyof typeof presets) {
    sim.tune = tuningFor(name, gameplayStyle)
    select(name)
    refresh()
  }
  function cycleStudy() {
    if (!clip || !procedural) return
    const next = nextStyle(clip.style)
    restyle(clip, preset === 'Custom' ? sim.tune : tuningFor(preset, next), next)
    refresh()
  }
  function press(pressed: number) {
    if (clip) {
      if (pressed & (button.menu | button.east)) return inspect(null)
      if (pressed & button.west) return cycleStudy()
      strideInput(clip, pressed)
      refresh()
      return
    }
    if (pressed & button.menu) return setOpen(!open)
    if (pressed & button.east) changeGear()
    if (pressed & button.view) {
      if (sim.pad.leftTrigger) changeCourse()
      else sim.reset++
    }
    if (open && pressed & (button.left | button.right)) {
      const i =
        preset === 'Custom' ? 0 : presetNames.indexOf(preset) + (pressed & button.right ? 1 : -1)
      applyPreset(presetNames[(i + presetNames.length) % presetNames.length])
    }
  }
  const pad = sim.pad.labels
  const item = sim.item
  const keys = pad
    ? ['LS Move', 'RS Look', pad.trigger + ' Sprint', pad.south + ' Jump', 'R3 Center']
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
            <StrideView clip={clip} />
          ) : (
            <>
              <Course rolling={sim.hills} />
              <Player sim={sim} refresh={refresh} />
            </>
          )}
        </Suspense>
      </Canvas>
      <header>
        <div className="identity">
          <h1>
            <i />
            <i />
            <i />
            Mannequin <span>Playground</span>
            <code aria-label={'Build ' + import.meta.env.VITE_BUILD_ID}>
              {import.meta.env.VITE_BUILD_ID}
            </code>
          </h1>
          <PerformancePanel
            stats={sim.stats}
            lowDpr={lowDpr}
            setLowDpr={setLowDpr}
            stride={!!clip}
          />
        </div>
        <nav>
          {clip ? (
            <>
              {procedural && clip.style === 'Trail' && (
                <button
                  onClick={() => {
                    clip.previousRun = !clip.previousRun
                    refresh()
                  }}
                  title="Compare procedural runs (V)"
                >
                  <kbd>V</kbd>
                  {clip.previousRun ? 'Previous run' : 'New run'}
                </button>
              )}
              {procedural && (
                <button onClick={cycleStudy} title="Compare older procedural movement studies">
                  {pad && <kbd>{pad.west}</kbd>}Procedural · {clip.style} ⇄
                </button>
              )}
              <button onClick={() => inspect(null)}>← Playground</button>
            </>
          ) : (
            <>
              <button
                className="course"
                onClick={changeCourse}
                title={
                  'Switch to ' +
                  (sim.hills ? 'Platforms' : 'Hills') +
                  ' (' +
                  (pad ? pad.leftTrigger + ' + ' + pad.view : 'H') +
                  ')'
                }
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  {sim.hills ? (
                    <path d="M2 19 9 5l5 10 3-6 5 10ZM6 11l3 1 2-2" />
                  ) : (
                    <path d="M2 19v-6h7V8h7V4h6v15Z" />
                  )}
                </svg>
                {sim.hills ? 'Hills' : 'Platforms'}
                <svg className="swap" viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M3 7h14l-3-3M17 13H3l3 3" />
                </svg>
              </button>
              <button
                onClick={() => sim.reset++}
                title={'Reset position (' + (pad?.view ?? 'R') + ')'}
                aria-label="Reset position"
              >
                <svg viewBox="0 0 24 24">
                  <path d="M4 5v6h6M4 11a8 8 0 1 1 1 6" />
                </svg>
              </button>
              <button
                aria-expanded={open}
                aria-controls="tuning"
                title={pad ? 'Tuning (' + pad.menu + ')' : 'Tuning'}
                onClick={() => setOpen(!open)}
              >
                <svg viewBox="0 0 24 24">
                  <path d="M3 7h5m4 0h9M3 17h10m4 0h4" />
                  <circle cx="10" cy="7" r="2" />
                  <circle cx="15" cy="17" r="2" />
                </svg>
                Tuning {pad && <kbd>{pad.menu}</kbd>}
              </button>
            </>
          )}
        </nav>
      </header>
      {open && (
        <aside id="tuning" aria-label="Tuning">
          <strong>Movement</strong>
          {pad && <output>← → Preset</output>}
          <div className="choices presets" role="group" aria-label="Movement preset">
            {presetNames.map((name) => (
              <button key={name} aria-pressed={preset === name} onClick={() => applyPreset(name)}>
                {name}
              </button>
            ))}
          </div>
          <p>{descriptions[preset]}</p>
          <details>
            <summary>Fine-tune movement</summary>
            {(Object.keys(ranges) as (keyof typeof ranges)[]).map((k) => (
              <label key={k}>
                {k}{' '}
                <output>
                  {sim.tune[k]}{' '}
                  {k === 'jump' ? 'm' : k === 'sprint' ? 'm/s' : k === 'turning' ? 's⁻¹' : 'm/s²'}
                </output>
                <input
                  type="range"
                  min={ranges[k][0]}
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
          </details>
          <strong>Camera</strong>
          <div className="choices" role="group" aria-label="Camera response">
            {['Smooth', 'Direct'].map((name) => (
              <button
                key={name}
                aria-pressed={sim.camera.smooth === (name === 'Smooth')}
                onClick={() => {
                  sim.camera.smooth = name === 'Smooth'
                  refresh()
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <label>
            Mouse speed{' '}
            <output>
              {sim.camera.smooth ? Math.round(sim.camera.sensitivity * 100) + '%' : '100%'}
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
            <output>{sim.camera.smooth ? sim.camera.stickSpeed + '°/s' : '172°/s'}</output>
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
          <button
            className="viewer-link"
            onClick={() => {
              setOpen(false)
              inspect(playback(sim.tune, gameplayStyle, 'Retarget'))
            }}
          >
            Animation tools <span aria-hidden="true">→</span>
          </button>
        </aside>
      )}
      {clip ? (
        <Suspense fallback={null}>
          <StrideControls onMode={refresh} clip={clip} close={() => inspect(null)} pad={sim.pad} />
        </Suspense>
      ) : (
        <footer>
          <div className="meter">
            <div className="speed">
              <b>{sim.velocity}</b> m/s <em>{sim.state}</em>
            </div>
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
          </div>
          <div className="keys">
            {pad ? (
              <svg viewBox="0 0 24 24" role="img" aria-label="Controller connected">
                <path d="M7 5h10c2 0 3 2 4 6l1 6c.4 3-2 4-4 2l-3-3H9l-3 3c-2 2-4 1-4-2l1-6c1-4 2-6 4-6Z" />
                <path d="M6 10h4M8 8v4m7-1h.2m2-2h.2" />
              </svg>
            ) : (
              sim.pad.unmapped && <span>Unmapped gamepad</span>
            )}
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
