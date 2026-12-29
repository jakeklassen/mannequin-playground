import { useEffect, useRef, useState } from 'react'
import type { Playback } from './playback.ts'
import { compare, readModel, type Model } from './transfer.ts'

const sources = [
  ['./quaternius-strides.glb', 'Quaternius'],
  ['./kaykit-runs.glb', 'KayKit'],
] as const
const mannequin = () => readModel('./mannequin.glb', 'Mannequin')

export function TransferControls({ clip, refresh }: { clip: Playback; refresh: () => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(!clip.transfer)
  const input = useRef<HTMLInputElement>(null)
  const target = useRef(false)
  const generation = useRef(0)
  const current = clip.transfer
  async function update(models: Promise<[Model, Model]>, index = 0) {
    const id = ++generation.current
    setBusy(true)
    setError('')
    try {
      const [a, b] = await models
      if (id !== generation.current) return
      const comparison = compare(a, b, index)
      clip.transfer?.dispose()
      clip.transfer = comparison
      clip.turns = 0
      if (clip.slider) clip.slider.value = '0'
      refresh()
    } catch (e) {
      if (id === generation.current)
        setError(e instanceof Error ? e.message : 'Failed to load this clip.')
    } finally {
      if (id === generation.current) setBusy(false)
    }
  }
  useEffect(() => {
    if (!clip.transfer) void update(Promise.all([readModel(...sources[0]), mannequin()]))
    return () => {
      generation.current++
    }
  }, [clip])
  function pick(destination: boolean) {
    target.current = destination
    input.current?.click()
  }
  function load(file: File) {
    const model = readModel(file, file.name)
    if (target.current && current) void update(Promise.all([current.source, model]), current.index)
    else void update(Promise.all([model, current?.target ?? mannequin()]))
  }
  function save() {
    if (!current) return
    const anim = current.result.clip
    const blob = new Blob([JSON.stringify(anim.toJSON())], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = anim.name.replace(/[^a-z0-9_-]/gi, '_') + '.clip.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <section className="transfer" aria-label="Retarget animation">
      <input
        ref={input}
        type="file"
        accept=".glb"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) load(f)
          e.target.value = ''
        }}
      />
      <div className="transfer-row">
        <select
          aria-label="Source library"
          disabled={busy}
          value={current?.source.label ?? sources[0][1]}
          onChange={(e) => {
            const entry = sources.find((s) => s[1] === e.target.value)
            if (entry)
              void update(
                Promise.all([readModel(entry[0], entry[1]), current?.target ?? mannequin()]),
              )
            if (e.target.value === 'open') pick(false)
          }}
        >
          {sources.map(([, name]) => (
            <option key={name}>{name}</option>
          ))}
          {current && !sources.some((s) => s[1] === current.source.label) && (
            <option>{current.source.label}</option>
          )}
          <option value="open">Open source GLB…</option>
        </select>
        {current && (
          <>
            <select
              aria-label="Animation"
              disabled={busy}
              value={current.index}
              onChange={(e) => {
                void update(
                  Promise.resolve([current.source, current.target]),
                  Number(e.target.value),
                )
              }}
            >
              {current.source.asset.animations.map((a, i) => (
                <option key={i} value={i}>
                  {a.name.split('|').at(-1)?.replaceAll('_', ' ') || 'Take ' + (i + 1)}
                </option>
              ))}
            </select>
            <span aria-hidden="true">→</span>
            <select
              aria-label="Target mannequin"
              disabled={busy}
              value={current.target.label}
              onChange={(e) => {
                if (e.target.value === 'open') pick(true)
                else {
                  const targetModel =
                    e.target.value === 'Quaternius' ? readModel(...sources[0]) : mannequin()
                  void update(Promise.all([current.source, targetModel]), current.index)
                }
              }}
            >
              <option>Mannequin</option>
              <option>Quaternius</option>
              {!['Quaternius', 'Mannequin'].includes(current.target.label) && (
                <option>{current.target.label}</option>
              )}
              <option value="open">Open target GLB…</option>
            </select>
            <button
              aria-pressed={clip.compare}
              onClick={() => {
                clip.compare = !clip.compare
                refresh()
              }}
            >
              Compare
            </button>
            <button onClick={save} title="Three.js AnimationClip JSON for the target skeleton">
              Save clip
            </button>
          </>
        )}
      </div>
      {busy ? (
        <output>Mapping joints…</output>
      ) : (
        current && (
          <output>
            {current.result.mapped} joints · {current.result.scale.toFixed(2)}× leg scale ·{' '}
            {current.result.clip.duration.toFixed(2)} s
            {clip.compare ? ' · Source left, target right' : ''}
          </output>
        )
      )}
      {error && <div role="alert">{error}</div>}
    </section>
  )
}
