// Standard Gamepad layout. The physical locations stay the same across brands.
export const button = {
  south: 1 << 0,
  east: 1 << 1,
  west: 1 << 2,
  north: 1 << 3,
  leftBumper: 1 << 4,
  rightBumper: 1 << 5,
  view: 1 << 8,
  menu: 1 << 9,
  leftStick: 1 << 10,
  rightStick: 1 << 11,
  up: 1 << 12,
  down: 1 << 13,
  left: 1 << 14,
  right: 1 << 15,
}

const xbox = {
  south: 'A',
  east: 'B',
  west: 'X',
  north: 'Y',
  trigger: 'RT',
  leftTrigger: 'LT',
  view: 'View',
  menu: 'Menu',
  attack: 'RB',
  bumpers: 'LB/RB',
}
const sony = {
  south: '×',
  east: '○',
  west: '□',
  north: '△',
  trigger: 'R2',
  leftTrigger: 'L2',
  view: 'Share',
  menu: 'Options',
  attack: 'R1',
  bumpers: 'L1/R1',
}
const nintendo = {
  south: 'B',
  east: 'A',
  west: 'Y',
  north: 'X',
  trigger: 'ZR',
  leftTrigger: 'ZL',
  view: '−',
  menu: '+',
  attack: 'R',
  bumpers: 'L/R',
}

function labels(id: string) {
  if (/playstation|dualsense|dualshock|054c/i.test(id)) return sony
  if (/nintendo|joy-con|057e/i.test(id)) return nintendo
  return xbox
}

type Controller = Pick<Gamepad, 'connected' | 'index' | 'mapping' | 'id' | 'axes' | 'buttons'>
type Pads = readonly (Controller | null)[]

// A circular dead zone preserves shallow diagonals. Saturate a little early
// so sticks with limited travel can still reach full speed.
export function stick(x: number, y: number, curve = 1) {
  const radius = Math.hypot(x, y)
  if (radius <= 0.15) return { x: 0, y: 0 }
  const scale = Math.min(1, (radius - 0.15) / 0.82) ** curve / radius
  return { x: x * scale, y: y * scale }
}

export const moveStick = (x: number, y: number) => stick(x, y, 1.1)

export function gamepadReader() {
  let active = -1,
    held = 0
  return (pads: Pads, focused = true) => {
    let pad: Controller | undefined,
      fallback: Controller | undefined,
      unmapped = false
    for (const p of pads) {
      if (!p?.connected) continue
      if (p.mapping !== 'standard') {
        unmapped = true
        continue
      }
      fallback ??= p
      const used = p.buttons.some((b) => b.pressed) || p.axes.some((v) => Math.abs(v) > 0.2)
      if (used || (p.index === active && !pad)) pad = p
      if (used && p.index === active) break
    }
    pad ??= fallback
    const index = pad?.index ?? -1
    if (active !== index) {
      active = index
      held = 0
    }
    let buttons = 0
    if (pad) for (let i = 0; i < 16; i++) if (pad.buttons[i]?.pressed) buttons |= 1 << i
    const pressed = focused ? buttons & ~held : 0
    held = buttons
    const axis = (i: number) => (focused ? (pad?.axes[i] ?? 0) : 0)
    const rawX = axis(2),
      rawY = axis(3)
    const trigger = focused ? (pad?.buttons[7]?.value ?? 0) : 0
    return {
      labels: pad ? labels(pad.id) : null,
      unmapped: !pad && unmapped,
      pressed,
      leftTrigger: focused && (pad?.buttons[6]?.value ?? 0) > 0.5,
      jumpHeld: focused && !!(buttons & button.south),
      move: moveStick(axis(0), axis(1)),
      rawX,
      rawY,
      look: stick(rawX, rawY, 1.6),
      sprint: Math.min(1, Math.max(0, (trigger - 0.06) / 0.9)),
      zoom: focused ? Number(!!(held & button.down)) - Number(!!(held & button.up)) : 0,
    }
  }
}
export type Pad = ReturnType<ReturnType<typeof gamepadReader>>

export function connectedPads(): Pads {
  try {
    return navigator.getGamepads?.() ?? []
  } catch {
    // Some embedded browser contexts block controller access.
    return []
  }
}
