import { hillFloor, span } from './hills.ts'

// Compute the four million terrain samples away from the animation thread.
const size = 2048,
  scale = size / span
const pixels = new ImageData(size, size)
for (let row = 0; row < size; row++) {
  const z = (row + 0.5) / scale - span / 2
  for (let col = 0; col < size; col++) {
    const x = (col + 0.5) / scale - span / 2
    const h = hillFloor(x, z)
    const high = Math.min(1, h / 3.6)
    const contour =
      h > 0.22 ? Math.max(0, Math.min(1, 1.65 - 58 * Math.abs(h * 2 - Math.round(h * 2)))) : 0
    const grid = (col + 26) % 50 === 0 || (row + 26) % 50 === 0
    const light = 42 * contour - (grid ? 10 : 0)
    const k = 4 * (row * size + col)
    pixels.data[k] = 111 + 79 * high + light
    pixels.data[k + 1] = 157 + 43 * high + light
    pixels.data[k + 2] = 150 - 23 * high + light
    pixels.data[k + 3] = 255
  }
}

postMessage(pixels, { transfer: [pixels.data.buffer] })
