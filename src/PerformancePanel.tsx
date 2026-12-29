import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import type { PanProbe } from './panProbe.ts'
import { addEffect, addAfterEffect, useThree } from '@react-three/fiber'
import { createGpuTimer, type FrameStats } from './frameStats.ts'

export function FrameProbe({ stats }: { stats: FrameStats }) {
  const renderer = useThree((s) => s.gl)
  useLayoutEffect(() => {
    const gpu = createGpuTimer(renderer.getContext() as WebGL2RenderingContext, stats)
    let start = 0,
      frame = 0
    function reset() {
      stats.reset()
      gpu?.discard()
    }
    document.addEventListener('visibilitychange', reset)
    const before = addEffect((time) => {
      // Use the animation frame timestamp for motion. Callback start time can
      // vary even between two regularly spaced display refreshes.
      stats.begin(time)
      frame = renderer.info.render.frame
      gpu?.start(time)
      start = performance.now()
    })
    const after = addAfterEffect(() => {
      const cpu = performance.now() - start
      gpu?.end()
      stats.calls = renderer.info.render.calls
      stats.triangles = renderer.info.render.triangles
      stats.dpr = renderer.getPixelRatio()
      stats.width = renderer.domElement.width
      stats.height = renderer.domElement.height
      // A browser callback and a Three.js submission are distinct events.
      stats.finish(cpu, renderer.info.render.frame !== frame)
    })
    return () => {
      before()
      after()
      document.removeEventListener('visibilitychange', reset)
      reset()
    }
  }, [renderer, stats])
  return null
}

function savePan(probe: PanProbe) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([probe.csv()], { type: 'text/csv' }))
  link.download = 'camera-pan.csv'
  link.href = url
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

type MatchProps = {
  probe: PanProbe
  stickSpeed: number | undefined
  matchSpeed: (speed: number) => void
}

export function MatchMouse({ probe, stickSpeed, matchSpeed }: MatchProps) {
  const mouse = useSyncExternalStore(probe.subscribe, probe.sampledSpeed)
  const direct = stickSpeed === undefined
  const matched = mouse === stickSpeed
  const hint = direct
    ? 'Press F to use Smooth mode.'
    : !mouse
      ? 'Drag across the scene for a second.'
      : mouse < 15
        ? 'Drag a little faster to reach 15°/s.'
        : mouse > 180
          ? 'Drag more slowly to stay below 180°/s.'
          : matched
            ? 'Full stick matches your mouse speed.'
            : 'Apply this speed at full stick.'
  return (
    <div className="mouse-match">
      <button
        className="match-pan"
        disabled={direct || mouse < 15 || mouse > 180 || matched}
        onClick={() => matchSpeed(mouse)}
      >
        Match mouse
        {mouse > 0 && !direct && <span>{mouse}°/s</span>}
      </button>
      <small>{hint}</small>
    </div>
  )
}

type PanelProps = MatchProps & {
  tuning: boolean
  stats: FrameStats
  lowDpr: boolean
  setLowDpr: (low: boolean) => void
  stride: boolean
}
export function PerformancePanel({
  stats,
  probe,
  stickSpeed,
  matchSpeed,
  tuning,
  lowDpr,
  setLowDpr,
  stride,
}: PanelProps) {
  const [expanded, setExpanded] = useState(() => new URLSearchParams(location.search).has('perf'))
  const [data, update] = useState(stats.read)
  useEffect(() => {
    const timer = window.setInterval(() => update(stats.read()), 250)
    function key(e: KeyboardEvent) {
      if (
        e.code === 'KeyP' &&
        !e.repeat &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)
      )
        setExpanded((open) => !open)
    }
    window.addEventListener('keydown', key)
    return () => {
      clearInterval(timer)
      window.removeEventListener('keydown', key)
    }
  }, [stats])
  useEffect(() => {
    stats.expanded = expanded
  }, [stats, expanded])
  const sampling = (expanded || tuning) && !stride
  useEffect(() => {
    if (!expanded) probe.stop()
  }, [expanded, probe])
  useEffect(() => {
    probe.enabled = sampling
    return () => {
      probe.enabled = false
      probe.reset()
    }
  }, [sampling, probe])
  const pan = expanded && !stride ? probe.read() : undefined
  const ms = (v?: number) => (v === undefined ? '—' : v.toFixed(1) + ' ms')
  return (
    <section className={'perf' + (stride ? ' perf-stride' : '')} aria-label="Performance">
      <button
        className="perf-toggle"
        aria-expanded={expanded}
        aria-label="Frame timings"
        title="Frames submitted by Three.js per second and mean browser frame interval (P)"
        onClick={() => setExpanded(!expanded)}
      >
        <svg viewBox="0 0 20 16" aria-hidden="true">
          <path d="M1 9h4l3-7 4 12 3-7 2 2h2" />
        </svg>
        <b>
          {expanded ? 'Render ' : ''}
          {data?.fps ?? '—'} FPS
        </b>
        <span>{ms(data?.mean)}</span>
        <kbd>P</kbd>
      </button>
      {expanded && (
        <div className="perf-detail">
          <div className="perf-caption">
            Frame time <span>Last 4 s</span>
          </div>
          <svg
            className="perf-chart"
            viewBox="0 0 240 54"
            role="img"
            aria-label="Frame time with an orange guide at 16.7 milliseconds"
          >
            <path d="M0 29H240" strokeDasharray="3 3" strokeWidth="0.8" stroke="#ff955c" />
            <path d="M0 41.5H240" strokeWidth="0.7" stroke="#647481" />
            <polyline
              points={data?.bars
                .map(
                  (v, i) =>
                    ((i * 240) / 95).toFixed(1) + ',' + Math.max(1, 54 - v * 1.5).toFixed(1),
                )
                .join(' ')}
              stroke="#75e4c6"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </svg>
          <div className="perf-legend">
            Graph guides <span>16.7 ms</span>
            <span>8.3 ms</span>
          </div>
          <dl>
            {!stride && (
              <>
                <div title="Chase camera updates per second">
                  <dt>Camera</dt>
                  <dd>{data?.cameraHz ?? '—'} Hz</dd>
                </div>
                <div title="Fixed simulation ticks per second">
                  <dt>Physics</dt>
                  <dd>{data?.simulationHz ?? '—'} Hz</dd>
                </div>
              </>
            )}
            <div>
              <dt>P95</dt>
              <dd>{ms(data?.p95)}</dd>
            </div>
            <div>
              <dt>Worst</dt>
              <dd>{ms(data?.peak)}</dd>
            </div>
            <div title="Mean CPU time in R3F updates and render submission">
              <dt>CPU</dt>
              <dd>{ms(data?.cpu)}</dd>
            </div>
            <div title="Latest WebGL timer sample, when supported">
              <dt>GPU</dt>
              <dd>{ms(stats.gpu)}</dd>
            </div>
            <div>
              <dt>Draws</dt>
              <dd>{stats.calls}</dd>
            </div>
            <div>
              <dt>Tris</dt>
              <dd>{(stats.triangles / 1000).toFixed(1)}k</dd>
            </div>
          </dl>
          <div className="perf-density">
            <span>
              {stats.width} × {stats.height} · {stats.dpr.toFixed(2)}×
            </span>
            <button
              aria-pressed={lowDpr}
              title="Compare rendering at one pixel per CSS pixel"
              onClick={() => {
                stats.reset()
                setLowDpr(!lowDpr)
              }}
            >
              1× DPR
            </button>
          </div>
          {!stride && (
            <div className="perf-pan">
              <div
                className="perf-caption"
                title="Raw right stick X and Y · Horizontal orbit angle per frame"
              >
                RS {pan ? pan.x.toFixed(2) + ', ' + pan.y.toFixed(2) : '—'}
                <span>{pan ? pan.step.toFixed(3) + '°/frame' : '—'}</span>
              </div>
              <div className="perf-caption perf-rate">
                Pan {pan?.speed ?? 0}°/s <span>Full stick {stickSpeed ?? 172}°/s</span>
              </div>
              <MatchMouse probe={probe} stickSpeed={stickSpeed} matchSpeed={matchSpeed} />
              <div className="perf-density">
                <button
                  aria-pressed={probe.testing}
                  title="Simulate a full right stick for four seconds. Move the stick or drag to cancel."
                  onClick={probe.toggle}
                >
                  {probe.testing ? 'Stop pan' : 'Test pan · 4 s'}
                </button>
                <button
                  title="Save the last four seconds of stick and camera motion locally"
                  onClick={() => savePan(probe)}
                >
                  Save CSV
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
