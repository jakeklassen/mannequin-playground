import { useMemo } from 'react'
import { CanvasTexture, SRGBColorSpace, Shape, ExtrudeGeometry, PlaneGeometry } from 'three'
import { divisions, span, heights, hillFloor } from './hills.ts'
import { blocks } from './motion.ts'

function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}
function ground() {
  return paint(4096, 4096, (c) => {
    c.fillStyle = '#b5c1cb'
    c.fillRect(0, 0, 4096, 4096)
    c.translate(2048, 2048)
    c.scale(100, 100)
    for (let i = -20; i <= 20; i++) {
      c.fillStyle = i % 5 ? '#a5b3bf' : '#96a7b6'
      c.fillRect(i, -21, 0.016, 42)
      c.fillRect(-21, i, 42, 0.016)
      for (let j = -20; j <= 20; j++) {
        c.fillStyle = '#738798'
        c.fillRect(i - 0.05, j - 0.009, 0.1, 0.018)
        c.fillRect(i - 0.009, j - 0.05, 0.018, 0.1)
      }
    }
    c.strokeStyle = 'white'
    c.lineWidth = 0.055
    c.beginPath()
    c.arc(0, 2, 1.65, 0, Math.PI * 2)
    c.stroke()
    for (const side of [-1, 1]) {
      c.fillStyle = 'white'
      c.fillRect(2.25 * side, -18, 0.065, 28)
      for (let n = -18; n < 10; n++) c.fillRect(2.25 * side, n, 0.21 * side, 0.045)
    }
    for (const y of [-1, -1.65, -2.3]) {
      c.beginPath()
      c.moveTo(-0.57, y)
      c.lineTo(0, y - 0.27)
      c.lineTo(0.57, y)
      c.lineWidth = 0.15
      c.stroke()
    }
    c.fillStyle = '#ff571b'
    c.fillRect(-2.2, -3.85, 4.4, 0.12)
    c.lineWidth = 0.14
    c.strokeRect(-19.85, -19.85, 39.7, 39.7)
  })
}

// The map uses the same world-space grid as the platform course. Contours
// every half metre make the changing grade legible from the chase camera.
function hillMap() {
  const size = 2048,
    scale = size / span
  return paint(size, size, (c) => {
    const pixels = c.createImageData(size, size)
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
    c.putImageData(pixels, 0, 0)
    c.translate(size / 2, size / 2)
    c.scale(scale, scale)
    c.strokeStyle = '#fff9e8'
    c.lineWidth = 0.065
    c.beginPath()
    c.arc(0, 2, 1.65, 0, Math.PI * 2)
    c.stroke()
    for (const side of [-1, 1]) {
      c.setLineDash([0.52, 0.42])
      c.beginPath()
      c.moveTo(side * 1.55, -0.2)
      c.lineTo(side * 1.55, -18.4)
      c.stroke()
    }
    c.setLineDash([])
    for (const z of [-1, -1.65, -2.3, -8.2, -8.85, -9.5, -15, -15.65]) {
      c.beginPath()
      c.moveTo(-0.57, z)
      c.lineTo(0, z - 0.27)
      c.lineTo(0.57, z)
      c.lineWidth = 0.15
      c.stroke()
    }
    c.strokeStyle = '#ff672a'
    c.lineWidth = 0.14
    c.strokeRect(-19.85, -19.85, 39.7, 39.7)
  })
}
function Hills() {
  const geo = useMemo(() => {
    const mesh = new PlaneGeometry(span, span, divisions, divisions).rotateX(-Math.PI / 2)
    const p = mesh.getAttribute('position')
    heights.forEach((y, i) => p.setY(i, y))
    mesh.computeVertexNormals()
    return mesh
  }, [])
  const map = useMemo(hillMap, [])
  return (
    <mesh geometry={geo} receiveShadow>
      <meshStandardMaterial map={map} roughness={0.95} />
    </mesh>
  )
}
function sign(label: string) {
  return paint(512, 128, (c) => {
    c.fillStyle = '#ffffff'
    c.font = 'bold 106px sans-serif'
    c.textAlign = 'center'
    c.fillText(label, 256, 103)
  })
}
function Platform({ box, index }: { box: number[]; index: number }) {
  const [x, z, w, d, h] = box
  const map = useMemo(() => sign(h.toFixed(2) + ' M'), [h])
  return (
    <group position={[x, 0, z]}>
      <mesh name="solid" position-y={(h - 0.13) / 2} castShadow receiveShadow>
        <boxGeometry args={[w, h - 0.13, d]} />
        <meshStandardMaterial color="#52667b" />
      </mesh>
      <mesh name="solid" position-y={h - 0.065} receiveShadow>
        <boxGeometry args={[w + 0.009, 0.13, d + 0.009]} />
        <meshStandardMaterial color={index < 3 ? '#ff571b' : '#f5f8fa'} />
      </mesh>
      <mesh position={[w / 2 - 0.83, h * 0.42, d / 2 + 0.006]} scale={Math.min(1, h * 1.7)}>
        <planeGeometry args={[1.5, 0.375]} />
        <meshBasicMaterial map={map} transparent />
      </mesh>
    </group>
  )
}
function ridge(layer: number) {
  const shape = new Shape()
  shape.moveTo(-130, -15)
  for (let i = -130; i <= 130; i += 4)
    shape.lineTo(
      i,
      5 +
        layer * 4 +
        Math.sin(i * 0.16 + layer * 5) * 4 +
        Math.sin(i * 7.1 + layer) * 2 +
        Math.cos(i * 0.045) * 3,
    )
  shape.lineTo(130, -15)
  return new ExtrudeGeometry(shape, { depth: 4, bevelEnabled: false })
}
function Platforms() {
  const floor = useMemo(ground, [])
  return (
    <>
      <mesh receiveShadow rotation-x={-Math.PI / 2}>
        <planeGeometry args={[40.96, 40.96]} />
        <meshStandardMaterial map={floor} />
      </mesh>
      {blocks.map((box, i) => (
        <Platform key={i} box={box} index={i} />
      ))}
    </>
  )
}
export function Course({ rolling }: { rolling: boolean }) {
  const hills = useMemo(() => [ridge(0), ridge(1)], [])
  const label = useMemo(() => sign(rolling ? '02' : '01'), [rolling])
  return (
    <>
      <color attach="background" args={['#badbf2']} />
      <fog attach="fog" args={['#d7e8f3', 14, 90]} />
      <hemisphereLight args={['#ecf6ff', '#c8d2ed', 1.6]} />
      <directionalLight
        castShadow
        position={[12, 17, -8]}
        intensity={2.45}
        color="#fff4e1"
        shadow-mapSize={[2048, 2048]}
        shadow-normalBias={0.018}
        shadow-camera-left={-29}
        shadow-camera-right={29}
        shadow-camera-top={29}
        shadow-camera-bottom={-29}
        shadow-camera-far={60}
      />
      {rolling ? <Hills /> : <Platforms />}
      {[0, 1, 2, 3].map((i) => (
        <group key={i} rotation-y={(i * Math.PI) / 2}>
          {hills.map((g, j) => (
            <mesh key={j} geometry={g} position={[0, 0, -51 - j * 21]}>
              <meshBasicMaterial color={j ? '#7c94b2' : '#90a9be'} />
            </mesh>
          ))}
          <mesh position={[0, 0.32, -20.6]}>
            <boxGeometry args={[42, 0.64, 0.5]} />
            <meshStandardMaterial color="#617589" />
          </mesh>
          {[-17, -12, -4, 4, 12, 17].map((x, k) => (
            <group key={x} position={[x, 0, -21]}>
              <mesh position-y={2.4}>
                <boxGeometry args={[0.065, 4.8, 0.065]} />
                <meshStandardMaterial color="#304457" />
              </mesh>
              <mesh position={[0.53, 3.5, 0]}>
                <boxGeometry args={[1, 2.6, 0.04]} />
                <meshStandardMaterial color={k % 2 ? '#ff571b' : '#27374c'} />
              </mesh>
              <mesh position={[0.53, 4.3, 0.025]}>
                <planeGeometry args={[2.3, 0.58]} />
                <meshBasicMaterial transparent map={label} />
              </mesh>
            </group>
          ))}
        </group>
      ))}
    </>
  )
}
