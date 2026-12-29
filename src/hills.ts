// One height field for the render mesh, the controller and the foot solver.
// The rest area around spawn and the practice post stays level.
export const span = 40.96
export const divisions = 192
const cells = divisions + 1
const mounds = [
  // x, z, horizontal radii, rise in metres
  [0, -10, 9, 7.5, 2.2],
  [-12, -3, 8, 9, 3.7],
  [12, -7, 8, 9, 1.45],
  [-10, -14, 9, 6, 1.65],
  [8, -15, 8, 5, 1.85],
  [-5, 11, 11, 8, 2.6],
  [7, 9, 8, 6, 1.45],
  [14, 4, 6, 6, 1.9],
  [10, 15, 9, 5, 1.15],
]
function elevation(x: number, z: number) {
  let y = 0
  for (const [cx, cz, rx, rz, rise] of mounds) {
    const r2 = ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2
    if (r2 < 1) y += rise * (1 - r2) ** 2
  }
  return y
}
export const heights = Float32Array.from({ length: cells * cells }, (_, i) =>
  elevation(
    ((i % cells) / divisions - 0.5) * span,
    (Math.floor(i / cells) / divisions - 0.5) * span,
  ),
)
const cell = (x: number) => Math.min(divisions - 1e-6, Math.max(0, (x / span + 0.5) * divisions))
export function hillFloor(x: number, z: number) {
  const u = cell(x),
    v = cell(z),
    col = Math.floor(u),
    row = Math.floor(v)
  const f = u - col,
    g = v - row,
    k = row * cells + col
  const a = heights[k],
    b = heights[k + 1],
    c = heights[k + cells],
    d = heights[k + cells + 1]
  // Use the same diagonal as PlaneGeometry.
  return f + g <= 1 ? a + (b - a) * f + (c - a) * g : d + (c - d) * (1 - f) + (b - d) * (1 - g)
}
export function hillGradient(x: number, z: number) {
  return {
    x: (hillFloor(x + 0.12, z) - hillFloor(x - 0.12, z)) / 0.24,
    z: (hillFloor(x, z + 0.12) - hillFloor(x, z - 0.12)) / 0.24,
  }
}
export function hillBoundary(x: number, z: number) {
  return Math.max(Math.abs(x), Math.abs(z)) > 20 ? Infinity : 0
}
