import { createOrbit, type CameraSettings } from './camera.ts'
import { button, type Pad } from './gamepad.ts'
import type { PanProbe } from './panProbe.ts'

export function controls(canvas: HTMLCanvasElement, reset: () => void, probe: PanProbe) {
  const keys = new Set<string>()
  let attack = false,
    interact = false,
    click = false,
    originX = 0,
    originY = 0
  let jump = false,
    dragging = false
  const { view, move: pan, recenter: center } = createOrbit()
  function recenter(angle = 0) {
    probe.stop()
    center(angle)
  }
  let lastX = 0,
    lastY = 0,
    dx = 0,
    dy = 0
  function down(e: KeyboardEvent) {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return
    if (e.code === 'Space') {
      e.preventDefault()
      jump = true
    }
    if (e.code === 'KeyE') interact = true
    if (e.code === 'KeyJ') attack = true
    if (e.code === 'KeyR') reset()
    keys.add(e.code)
  }
  function up(e: KeyboardEvent) {
    keys.delete(e.code)
  }
  function clear() {
    probe.stop()
    keys.clear()
    interact = attack = click = false
    jump = false
    dragging = false
    dx = dy = 0
  }
  function drag(e: PointerEvent) {
    canvas.setPointerCapture(e.pointerId)
    dragging = true
    click = e.button === 0
    lastX = originX = e.clientX
    lastY = originY = e.clientY
  }
  function upPointer() {
    if (dragging && click) attack = true
    click = false
  }
  function release() {
    dragging = false
  }
  function move(e: PointerEvent) {
    if (dragging) {
      if (Math.hypot(e.clientX - originX, e.clientY - originY) > 5) click = false
      // Keep fractional CSS pixels and consume pointer travel once per frame.
      dx += e.clientX - lastX
      dy += e.clientY - lastY
      lastX = e.clientX
      lastY = e.clientY
    }
  }
  function zoom(e: WheelEvent) {
    view.distance = Math.min(10, Math.max(2.6, view.distance + e.deltaY * 0.004))
  }
  window.addEventListener('keydown', down)
  window.addEventListener('keyup', up)
  window.addEventListener('blur', clear)
  canvas.addEventListener('pointerdown', drag)
  canvas.addEventListener('pointerup', upPointer)
  canvas.addEventListener('lostpointercapture', release)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('wheel', zoom)
  return {
    view,
    recenter,
    read(dt: number, pad: Pad, heading: number, settings: CameraSettings) {
      if (pad.pressed & button.rightStick && !pad.leftTrigger) recenter(heading - Math.PI)
      const yaw = view.yaw,
        pitch = view.pitch
      const look = probe.input(pad.look, dragging || !!(dx || dy || pad.pressed))
      pan(dt, look, dx, dy, settings)
      probe.record(
        dt,
        pad.rawX,
        pad.rawY,
        yaw - view.yaw,
        view.pitch - pitch,
        dragging && !look.x && !look.y,
      )
      dx = dy = 0
      view.distance = Math.min(10, Math.max(2.6, view.distance + pad.zoom * dt * 5))
      const key = (s: string) => Number(keys.has(s))
      const x = key('KeyD') - key('KeyA') + pad.move.x,
        z = key('KeyS') - key('KeyW') + pad.move.y
      const trigger = jump || !!(pad.pressed & button.south)
      const strike = attack || !!(pad.pressed & button.rightBumper)
      const use = interact || !!(pad.pressed & button.north)
      jump = attack = interact = false
      return {
        strike,
        use,
        x,
        z,
        trigger,
        jumpHeld: keys.has('Space') || pad.jumpHeld,
        sprint: keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1 : pad.sprint,
        walk: keys.has('KeyC'),
      }
    },
    dispose() {
      probe.reset()
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', clear)
      canvas.removeEventListener('pointerdown', drag)
      canvas.removeEventListener('pointerup', upPointer)
      canvas.removeEventListener('lostpointercapture', release)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('wheel', zoom)
    },
  }
}
