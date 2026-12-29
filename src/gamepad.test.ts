import assert from 'node:assert/strict'
import { test } from 'node:test'
import { button, gamepadReader, stick } from './gamepad.ts'

function gamepad(index = 0) {
  return {
    index,
    id: 'Test controller',
    mapping: 'standard' as GamepadMappingType,
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
  }
}

test('radial dead zone removes drift and keeps shallow diagonals and full travel', () => {
  assert.deepEqual(stick(0.1, 0.1), { x: 0, y: 0 })
  const diagonal = stick(0.6, 0.1)
  assert.ok(Math.abs(diagonal.x / diagonal.y - 6) < 1e-8)
  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.y) - stick(Math.hypot(0.6, 0.1), 0).x) < 1e-8)
  const full = stick(-1, 1)
  assert.ok(Math.abs(Math.hypot(full.x, full.y) - 1) < 1e-8)
  assert.ok(full.x < 0 && full.y > 0)
})

test('partial travel walks, full travel runs and the trigger blends into sprint', () => {
  const read = gamepadReader(),
    p = gamepad()
  p.axes[1] = -0.5
  const half = read([p])
  assert.ok(Math.abs(-half.move.y * 4.2 - 1.65) < 0.05)
  assert.equal(half.sprint, 0)
  p.axes[1] = -1
  p.axes[2] = 0.5
  p.buttons[7].value = 0.51
  const moving = read([p])
  assert.equal(moving.move.y, -1)
  assert.ok(moving.look.x > 0 && moving.look.x < 0.4)
  assert.equal(moving.sprint, 0.5)
  p.buttons[7].value = 1
  assert.equal(read([p]).sprint, 1)
})

test('holding jump or menu produces a single press while zoom remains continuous', () => {
  const read = gamepadReader(),
    p = gamepad()
  p.buttons[0].pressed = p.buttons[9].pressed = p.buttons[12].pressed = true
  assert.equal(read([p]).pressed, button.south | button.menu | button.up)
  const held = read([p])
  assert.equal(held.pressed, 0)
  assert.equal(held.zoom, -1)
  p.buttons[0].pressed = false
  read([p])
  p.buttons[0].pressed = true
  assert.equal(read([p]).pressed, button.south)
})

test('lost focus silences input and held actions do not fire on focus return', () => {
  const read = gamepadReader(),
    p = gamepad()
  p.axes[0] = p.axes[2] = p.buttons[7].value = 1
  p.buttons[0].pressed = p.buttons[13].pressed = true
  const inactive = read([p], false)
  assert.deepEqual(
    [inactive.move.x, inactive.look.x, inactive.sprint, inactive.zoom, inactive.pressed],
    [0, 0, 0, 0, 0],
  )
  assert.equal(read([p]).pressed, 0)
  assert.equal(read([p]).move.x, 1)
})

test('the active standard pad survives sparse slots, switching, and reconnects', () => {
  const read = gamepadReader(),
    first = gamepad(),
    second = gamepad(2)
  first.id = 'DualSense'
  const pads = [first, null, second]
  assert.equal(read(pads).labels?.trigger, 'R2')
  second.axes[1] = 1
  assert.equal(read(pads).move.y, 1)
  second.axes[1] = 0
  assert.equal(read(pads).labels?.trigger, 'RT')
  first.buttons[8].pressed = true
  assert.equal(read(pads).pressed, button.view)
  second.connected = false
  first.connected = false
  const disconnected = read(pads)
  assert.equal(disconnected.labels, null)
  assert.deepEqual(disconnected.move, { x: 0, y: 0 })
  second.connected = true
  second.mapping = ''
  assert.ok(read(pads).unmapped)
  first.connected = true
  assert.equal(read(pads).pressed, button.view)
})

test('pickup and attack use distinct presses and device-specific prompts', () => {
  for (const [id, top, attack] of [
    ['Xbox', 'Y', 'RB'],
    ['DualSense', '△', 'R1'],
    ['Nintendo', 'X', 'R'],
  ]) {
    const read = gamepadReader(),
      p = gamepad()
    p.id = id
    p.buttons[3].pressed = true
    const pick = read([p])
    assert.equal(pick.pressed, button.north)
    assert.equal(pick.labels?.north, top)
    assert.equal(pick.labels?.attack, attack)
    for (let i = 0; i < 3; i++) {
      p.buttons[5].pressed = true
      assert.equal(read([p]).pressed, button.rightBumper)
      assert.equal(read([p]).pressed, 0)
      p.buttons[5].pressed = false
      assert.equal(read([p]).pressed, 0)
    }
  }
})

test('left stick click compares the turn once without interrupting movement', () => {
  const pad = gamepad(),
    read = gamepadReader()
  pad.axes[0] = -1
  pad.buttons[10].pressed = true
  const first = read([pad])
  assert.equal(first.pressed, button.leftStick)
  assert.equal(first.move.x, -1)
  assert.equal(read([pad]).pressed, 0)
})
