import { useEffect, useLayoutEffect, useState } from 'react'
import type { PanProbe } from './panProbe.ts'
import { addEffect, addAfterEffect, useThree } from '@react-three/fiber'
import { createGpuTimer, type FrameStats } from './frameStats.ts'

export function FrameProbe({ stats }: { stats: FrameStats }) {
  const renderer = useThree((s) => s.gl)
  useLayoutEffect(() => {
    const gpu = createGpuTimer(renderer.getContext() as WebGL2RenderingContext, stats)
    let start = 0
    function reset() {
      stats.reset()
      gpu?.discard()
    }
    document.addEventListener('visibilitychange', reset)
    const before = addEffect((time) => {
      // Use the animation frame timestamp for motion. Callback start time can
      // vary even between two regularly spaced display refreshes.
      stats.begin(time)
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
      stats.finish(cpu)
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

type PanelProps = {
  probe: PanProbe
  stats: FrameStats
  lowDpr: boolean
  setLowDpr: (low: boolean) => void
  stride: boolean
}
export function PerformancePanel({ stats, probe, lowDpr, setLowDpr, stride }: PanelProps) {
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
  useEffect(() => {
    probe.enabled = expanded && !stride
    return () => {
      probe.enabled = false
      probe.reset()
    }
  }, [expanded, stride, probe])
  const pan = expanded && !stride ? probe.read() : undefined
  const ms = (v?: number) => (v === undefined ? '—' : v.toFixed(1) + ' ms')
  return (
    <section className={'perf' + (stride ? ' perf-stride' : '')} aria-label="Performance">
      <button
        className="perf-toggle"
        aria-expanded={expanded}
        aria-label="Frame timings"
        title="Frame timings (P)"
        onClick={() => setExpanded(!expanded)}
      >
        <svg viewBox="0 0 20 16" aria-hidden="true">
          <path d="M1 9h4l3-7 4 12 3-7 2 2h2" />
        </svg>
        <b>{data?.fps ?? '—'} FPS</b>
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
            <span>60 Hz · 16.7 ms</span>120 Hz · 8.3 ms
          </div>
          <dl>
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
