import {
  BoxGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { createRig } from '../src/rig.ts'
import { spawn } from '../src/motion.ts'
import { pace, strideLength, tau } from '../src/gait.ts'

async function mannequins() {
  const { scene: original } = await new GLTFLoader().loadAsync('/mannequin.glb')
  const alternative = clone(original)
  const currentWalk = createRig(original),
    trialWalk = createRig(alternative)
  const prior = { ...spawn('Field'), gait: 1, vz: pace('Field').walk }
  const trial = { ...spawn('Trail'), gait: 1, vz: pace('Trail').walk }
  const scene = new Scene()
  const panel = (2.2 * 800) / 1024
  const camera = new OrthographicCamera(-panel, panel, 1.96, -0.24, 0.1, 40)
  camera.position.x = -6
  camera.lookAt(0, 0, 0)
  original.position.z = -panel / 2
  alternative.position.z = panel / 2
  const sun = new DirectionalLight(0xfff4e3, 2.2)
  sun.position.set(-2, 4, 2)
  const floor = new Mesh(new BoxGeometry(1, 0.6, 5), new MeshBasicMaterial({ color: 0xc6d4e1 }))
  floor.position.y = -0.3
  scene.background = new Color(0xe4edf5)
  scene.add(original, alternative, new HemisphereLight(0xffffff, 0xd8e1ff, 2), sun, floor)
  const renderer = new WebGLRenderer({ canvas: document.querySelector('canvas')!, antialias: true })
  const guides = Array.from(document.querySelectorAll<HTMLElement>('.guide'), (guide, i) => {
    const model = i === 0 ? original : alternative
    const hip = model.getObjectByName('QuickRigCharacter_Hips')!
    const wrist = model.getObjectByName('QuickRigCharacter_RightHand')!
    const label = guide.querySelector('span')!
    const h = new Vector3(),
      w = new Vector3()
    return () => {
      h.setFromMatrixPosition(hip.matrixWorld)
      w.setFromMatrixPosition(wrist.matrixWorld)
      const distance = Math.round((w.z - h.z) * 100)
      label.textContent =
        distance === 0
          ? 'Level with hip'
          : Math.abs(distance) + ' cm ' + (distance > 0 ? 'ahead' : 'behind')
      guide.style.setProperty('--hip', 50 + (100 * (h.z - model.position.z)) / panel + '%')
      guide.style.setProperty('--wrist', 50 + (100 * (w.z - model.position.z)) / panel + '%')
      guide.style.setProperty(
        '--height',
        (100 * (camera.top - w.y)) / (camera.top - camera.bottom) + '%',
      )
    }
  })
  return (field: number, trail: number) => {
    prior.phase = field * tau
    trial.phase = trail * tau
    currentWalk(prior, field)
    trialWalk(trial, trail)
    renderer.render(scene, camera)
    for (const update of guides) update()
  }
}

async function start() {
  const video = document.querySelector('video')!
  const time = document.querySelector<HTMLInputElement>('#time')!
  const clock = document.querySelector('output')!
  const play = document.querySelector<HTMLButtonElement>('#play')!
  const match = document.querySelector<HTMLButtonElement>('#match')!
  const real = document.querySelector<HTMLButtonElement>('#real')!
  const note = document.querySelector('#note')!
  const begin = Number(time.min),
    end = Number(time.max)
  const normal = strideLength(pace('Trail').walk, 'Trail') / pace('Trail').walk
  const oldPeriod = strideLength(pace('Field').walk, 'Field') / pace('Field').walk
  // Three same-foot intervals, estimated from this recording's presentation times.
  const recorded = (end - begin) / 3
  let syncSteps = true
  const render = await mannequins()
  function draw(t: number) {
    const elapsed = Math.max(0, t - begin)
    render(
      (elapsed / (syncSteps ? recorded : oldPeriod)) % 1,
      (elapsed / (syncSteps ? recorded : normal)) % 1,
    )
    time.valueAsNumber = t
    clock.value = t.toFixed(3) + ' s'
  }
  function setTiming(sync: boolean) {
    syncSteps = sync
    match.ariaPressed = String(sync)
    real.ariaPressed = String(!sync)
    note.textContent = sync
      ? 'Both mannequins follow the estimated 0.89 s reference stride. Compare the poses at the same point in each step.'
      : 'Field walks at 1.65 m/s (' +
        oldPeriod.toFixed(3) +
        ' s per stride) and Trail at 1.575 m/s (' +
        normal.toFixed(3) +
        ' s). Watch the knee fold and the rise of the hips.'
    draw(time.valueAsNumber)
  }
  function seek(t: number) {
    video.pause()
    video.currentTime = Math.max(begin, Math.min(t, end))
    draw(video.currentTime)
  }
  function toggle() {
    if (!video.paused) {
      video.pause()
      return
    }
    if (video.currentTime >= end) video.currentTime = begin
    void video.play()
  }
  const markers = document.querySelector<HTMLButtonElement>('#guides')!
  markers.onclick = () => {
    markers.ariaPressed = String(
      !document.querySelector('.screen')!.classList.toggle('hide-guides'),
    )
  }
  play.onclick = toggle
  video.onplay = () => {
    play.textContent = 'Pause'
  }
  video.onpause = () => {
    play.textContent = 'Play'
  }
  video.onerror = () => {
    document.querySelector('#message')!.textContent =
      'Could not load reference/botw/link/walk-right-field.mp4. Open this page on the development server with the local recording available.'
  }
  video.onloadedmetadata = () => seek(time.valueAsNumber)
  video.onseeked = () => draw(video.currentTime)
  time.oninput = () => seek(time.valueAsNumber)
  match.onclick = () => setTiming(true)
  real.onclick = () => setTiming(false)
  const rates = document.querySelectorAll<HTMLButtonElement>('[data-rate]')
  rates.forEach(
    (button) =>
      (button.onclick = () => {
        video.playbackRate = Number(button.dataset.rate)
        rates.forEach((b) => (b.ariaPressed = String(b === button)))
      }),
  )
  document
    .querySelectorAll<HTMLButtonElement>('[data-time]')
    .forEach((b) => (b.onclick = () => seek(Number(b.dataset.time))))
  window.onkeydown = (e) => {
    if (e.code === 'Space') {
      e.preventDefault()
      if (!e.repeat) toggle()
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      seek(time.valueAsNumber + (e.key === 'ArrowLeft' ? -1 : 1) / 60)
    }
  }
  // Use presentation time, since this recording has variable frame intervals.
  const frame: VideoFrameRequestCallback = (_, meta) => {
    if (!video.paused && !video.seeking) {
      if (meta.mediaTime >= end) video.currentTime = begin
      else draw(meta.mediaTime)
    }
    video.requestVideoFrameCallback(frame)
  }
  setTiming(true)
  video.src = '/reference/botw/link/walk-right-field.mp4'
  video.requestVideoFrameCallback(frame)
}
start().catch((error) => {
  document.querySelector('#message')!.textContent = String(error)
})
