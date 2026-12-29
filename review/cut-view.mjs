import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createRig } from '../src/rig.ts'
import { createStudy, first, last, hz } from './cut-study.mjs'

const find = (selector) => document.querySelector(selector)
const message = find('#message')
async function mount() {
  const canvas = find('canvas')
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  const loader = new GLTFLoader()
  const [{ scene: runner }, { animations }] = await Promise.all(
    ['/mannequin.glb', '/quaternius-gameplay.glb'].map((path) => loader.loadAsync(path)),
  )
  createRig(runner)
  const show = createStudy(runner, animations)
  const stage = new THREE.Scene()
  stage.background = new THREE.Color('#e3e9ed')
  stage.fog = new THREE.Fog('#e3e9ed', 10.5, 19)
  stage.add(runner, new THREE.HemisphereLight(0xffffff, 0xb1bcc9, 1.65))
  const sun = new THREE.DirectionalLight(0xfff2e1, 2.3)
  sun.position.set(-4, 8, 4)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, far: 24 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.set(1536, 1536)
  sun.shadow.normalBias = 0.009
  sun.shadow.bias = -0.00015
  sun.shadow.radius = 4
  const fill = new THREE.DirectionalLight(0xe3f5ff, 1)
  fill.position.set(2, 3, -4)
  stage.add(sun, fill)
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(70, 70),
    new THREE.MeshStandardMaterial({ color: 0xd0d9df, roughness: 1 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  const grid = new THREE.GridHelper(40, 80, 0x80909e, 0x8fa2b2)
  grid.position.y = 0.001
  grid.material.transparent = true
  grid.material.opacity = 0.47
  const marker = new THREE.Mesh(
    new THREE.PlaneGeometry(3, 0.019),
    new THREE.MeshBasicMaterial({ color: 0xef7849 }),
  )
  marker.rotation.x = -Math.PI / 2
  marker.position.y = 0.002
  stage.add(floor, grid, marker)

  const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.01, 80)
  const slider = find('input'),
    clock = find('output'),
    play = find('#play')
  const portrait = matchMedia('(max-width:720px),(orientation:portrait)')
  const params = new URLSearchParams(location.search)
  let at = first,
    rate = 1,
    playing = true,
    angle = 'side',
    dirty = true
  function group(prop, setValue) {
    const buttons = document.querySelectorAll('[data-' + prop + ']')
    for (const button of buttons) {
      button.onclick = () => {
        for (const el of buttons) el.setAttribute('aria-pressed', String(el === button))
        setValue(button.dataset[prop])
        dirty = true
      }
      if (button.dataset[prop] === params.get(prop)) button.click()
    }
  }
  group('angle', (v) => (angle = v))
  group('rate', (v) => (rate = Number(v)))
  function pause(value) {
    playing = !value
    play.textContent = playing ? 'Pause' : 'Play'
  }
  function seek(t) {
    pause(true)
    at = THREE.MathUtils.clamp(t, first, last)
    dirty = true
  }
  if (params.has('tick') && Number.isFinite(Number(params.get('tick'))))
    seek(Number(params.get('tick')))
  play.onclick = () => pause(playing)
  find('#prev').onclick = () => seek(Math.round(at) - 1)
  find('#next').onclick = () => seek(Math.round(at) + 1)
  slider.oninput = () => seek(slider.valueAsNumber)
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return
    if (event.code === 'Space') pause(playing)
    else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft')
      seek(Math.round(at) + (event.key === 'ArrowLeft' ? -1 : 1))
    else return
    event.preventDefault()
  })
  new ResizeObserver(() => {
    dirty = true
  }).observe(canvas)
  let oldWidth = 0,
    oldHeight = 0
  function draw(t) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    const vertical = portrait.matches
    const width = vertical ? w : w / 2,
      height = vertical ? h / 2 : h
    if (!width || !height) return
    if (w !== oldWidth || h !== oldHeight) {
      renderer.setSize(w, h, false)
      oldWidth = w
      oldHeight = h
    }
    const halfH = Math.max(1.25, (1.56 * height) / width)
    const halfW = (halfH * width) / height
    Object.assign(camera, { left: -halfW, right: halfW, top: halfH, bottom: -halfH })
    camera.updateProjectionMatrix()
    renderer.setScissorTest(true)
    for (let i = 0; i < 2; i++) {
      const { z, speed } = show(t, i === 1)
      // Ease off the follow camera before the plant so the grid stands still.
      const d = Math.max(0, -z - 0.77)
      const center = -0.42 - (d < 0.72 ? (d * d) / 1.44 : d - 0.36)
      const az = angle === 'angle' ? 0.72 : 0
      const elevation = angle === 'above' ? 1.25 : angle === 'angle' ? 0.28 : 0.115
      const y = angle === 'above' ? 0.7 : 0.91
      camera.position.set(
        -Math.cos(az) * Math.cos(elevation) * 10,
        y + 10 * Math.sin(elevation),
        center + Math.sin(az) * Math.cos(elevation) * 10,
      )
      camera.lookAt(0, y, center)
      const x = vertical ? 0 : i * width,
        bottom = vertical ? (1 - i) * height : 0
      renderer.setScissor(x, bottom, width, height)
      renderer.setViewport(x, bottom, width, height)
      renderer.render(stage, camera)
      if (!i)
        clock.innerHTML =
          (t >= 0 ? '+' : '') +
          Math.round((1000 * t) / hz) +
          ' ms <span>' +
          speed.toFixed(2) +
          ' m/s</span>'
    }
    slider.valueAsNumber = t
  }
  let previous = performance.now(),
    lastTick
  function frame(now) {
    if (playing) {
      at += Math.min(0.08, (now - previous) / 1000) * hz * rate
      if (at > last + 0.5) at -= last - first + 1
    }
    previous = now
    const tick = Math.max(first, Math.min(last, Math.round(at)))
    if (dirty || lastTick !== tick) draw(tick)
    dirty = false
    lastTick = tick
    requestAnimationFrame(frame)
  }
  draw(Math.round(at))
  message.remove()
  requestAnimationFrame(frame)
}
mount().catch((error) => {
  message.textContent = error.message
  console.error(error)
})
