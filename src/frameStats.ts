// Rolling four-second sample. Keep the render loop allocation-free and only
// sort / format values when the HUD polls, independently of the scene.
const capacity = 1440
export function createFrameStats() {
  const intervals = new Float32Array(capacity),
    work = new Float32Array(capacity),
    rendered = new Uint8Array(capacity),
    camera = new Uint8Array(capacity),
    simulation = new Uint8Array(capacity)
  let cursor = 0,
    count = 0,
    last: number | undefined
  const stats = {
    delta: undefined as number | undefined,
    expanded: false,
    gpu: undefined as number | undefined,
    cameraUpdated: false,
    ticks: 0,
    calls: 0,
    triangles: 0,
    width: 0,
    height: 0,
    dpr: 1,
    reset() {
      last = stats.delta = stats.gpu = undefined
      count = cursor = 0
    },
    begin(timestamp: number) {
      stats.ticks = 0
      stats.cameraUpdated = false
      stats.delta = last === undefined ? undefined : Math.max(0, timestamp - last) * 0.001
      last = timestamp
    },
    finish(cpuMs: number, submitted: boolean) {
      if (!stats.delta) return
      intervals[cursor] = stats.delta * 1000
      work[cursor] = cpuMs
      rendered[cursor] = Number(submitted)
      camera[cursor] = Number(stats.cameraUpdated)
      simulation[cursor] = stats.ticks
      cursor = (cursor + 1) % capacity
      count = Math.min(count + 1, capacity)
    },
    read() {
      let total = 0,
        cpu = 0,
        renders = 0,
        cameraUpdates = 0,
        ticks = 0,
        n = 0
      const frames: number[] = []
      while (n < count && total < 4000) {
        const i = (cursor - 1 - n + capacity) % capacity
        total += intervals[i]
        cpu += work[i]
        renders += rendered[i]
        cameraUpdates += camera[i]
        ticks += simulation[i]
        frames.push(intervals[i])
        n++
      }
      if (!n) return null
      // A single missed frame should remain visible between HUD updates.
      const bars = Array.from({ length: 96 }, () => 0)
      let age = 0
      for (const ms of frames) {
        const x = 95 - Math.floor((age * 96) / 4000)
        bars[x] = Math.max(bars[x], ms)
        age += ms
      }
      frames.sort((a, b) => a - b)
      return {
        fps: Math.round((1000 * renders) / total),
        cameraHz: Math.round((1000 * cameraUpdates) / total),
        simulationHz: Math.round((1000 * ticks) / total),
        mean: total / n,
        cpu: cpu / n,
        p95: frames[Math.ceil(n * 0.95) - 1],
        peak: frames[n - 1],
        bars,
      }
    },
  }
  return stats
}
export type FrameStats = ReturnType<typeof createFrameStats>

// Sample occasionally. Never wait for a query or infer GPU time from CPU time.
export function createGpuTimer(gl: WebGL2RenderingContext, stats: FrameStats) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  if (!ext) return
  let query: WebGLQuery | null = null,
    active = false,
    next = 0
  function discard() {
    if (query) gl.deleteQuery(query)
    query = null
  }
  return {
    start(now: number) {
      if (!stats.expanded) {
        discard()
        stats.gpu = undefined
        return
      }
      if (query && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        if (gl.getParameter(ext.GPU_DISJOINT_EXT)) stats.gpu = undefined
        else stats.gpu = gl.getQueryParameter(query, gl.QUERY_RESULT) * 1e-6
        discard()
      }
      if (query || now < next || gl.isContextLost()) return
      next = now + 200
      query = gl.createQuery()
      if (!query) return
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query)
      active = true
    },
    end() {
      if (!active) return
      gl.endQuery(ext.TIME_ELAPSED_EXT)
      active = false
    },
    discard,
  }
}
