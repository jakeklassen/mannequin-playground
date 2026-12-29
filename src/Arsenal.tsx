import { useMemo } from 'react'
import { DoubleSide, BufferGeometry, Float32BufferAttribute } from 'three'
import { reach } from './actions.ts'

const brass = '#e8a253',
  iron = '#273951',
  leather = '#653f33',
  ivory = '#fff0cd',
  orange = '#ff6125'
const half = Math.PI / 2

// A diamond cross section keeps an edge highlight as the blade swings.
function blade() {
  const vertices: number[] = []
  const ring = (h: number, w: number, d: number) => [
    [w, h, 0],
    [0, h, d],
    [-w, h, 0],
    [0, h, -d],
  ]
  const base = ring(0.134, 0.055, 0.021),
    edge = ring(0.8, 0.038, 0.014)
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    vertices.push(
      ...base[i],
      ...edge[i],
      ...edge[j],
      ...base[i],
      ...edge[j],
      ...base[j],
      ...edge[i],
      0,
      reach,
      0,
      ...edge[j],
    )
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geo.computeVertexNormals()
  return geo
}
export function Sword() {
  const steel = useMemo(blade, [])
  return (
    <>
      <mesh geometry={steel} castShadow>
        <meshStandardMaterial color="#cee5f3" metalness={0.18} roughness={0.27} flatShading />
      </mesh>
      <mesh position-y={-0.012} castShadow>
        <cylinderGeometry args={[0.026, 0.025, 0.27, 10]} />
        <meshStandardMaterial color={leather} />
      </mesh>
      {[-0.13, 0.095].map((y) => (
        <mesh key={y} position-y={y}>
          <cylinderGeometry args={[0.037, 0.037, 0.027, 10]} />
          <meshStandardMaterial color={brass} />
        </mesh>
      ))}
      <mesh position-y={-0.167} scale={[0.053, 0.068, 0.044]} castShadow>
        <octahedronGeometry />
        <meshStandardMaterial color={brass} />
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * 0.089, 0.142, 0]} rotation-z={s * 0.19} castShadow>
            <boxGeometry args={[0.18, 0.041, 0.059]} />
            <meshStandardMaterial color={brass} />
          </mesh>
          <mesh position={[s * 0.167, 0.16, 0]} rotation-z={s * 0.19}>
            <boxGeometry args={[0.032, 0.056, 0.069]} />
            <meshStandardMaterial color={iron} />
          </mesh>
          <mesh position={[0, 0.148, s * 0.042]} rotation-z={Math.PI / 4}>
            <boxGeometry args={[0.042, 0.042, 0.015]} />
            <meshStandardMaterial color={orange} />
          </mesh>
        </group>
      ))}
      <mesh position-y={0.146} rotation-z={Math.PI / 4} castShadow>
        <boxGeometry args={[0.094, 0.094, 0.084]} />
        <meshStandardMaterial color={iron} />
      </mesh>
    </>
  )
}
// The outer side stays open above the toe so the sword can enter from
// over the shoulder without requiring an arm as long as the blade.
export function Scabbard() {
  return (
    <>
      <mesh castShadow position={[0, 0.45, 0.036]}>
        <boxGeometry args={[0.122, 0.53, 0.028]} />
        <meshStandardMaterial color={leather} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} castShadow position={[side * 0.063, 0.45, 0.014]}>
          <boxGeometry args={[0.014, 0.52, 0.063]} />
          <meshStandardMaterial color={iron} />
        </mesh>
      ))}
      <mesh castShadow position-y={0.83} scale-z={0.63}>
        <cylinderGeometry args={[0.032, 0.08, 0.3, 8]} />
        <meshStandardMaterial color={leather} flatShading />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} castShadow position={[side * 0.066, 0.207, 0.014]}>
          <boxGeometry args={[0.022, 0.04, 0.078]} />
          <meshStandardMaterial color={brass} />
        </mesh>
      ))}
      {[0.695, 0.947].map((y) => (
        <mesh key={y} castShadow position-y={y} scale-z={0.65}>
          <cylinderGeometry args={y > 0.9 ? [0.04, 0.048, 0.066, 8] : [0.085, 0.085, 0.036, 8]} />
          <meshStandardMaterial color={brass} flatShading />
        </mesh>
      ))}
    </>
  )
}
function Disc({
  z,
  outer,
  inner,
  depth,
  color,
}: {
  z: number
  outer: number
  inner: number
  depth: number
  color: string
}) {
  return (
    <mesh position-z={z} rotation-x={half} castShadow receiveShadow>
      <cylinderGeometry args={[inner, outer, depth, 24]} />
      <meshStandardMaterial color={color} flatShading roughness={0.58} />
    </mesh>
  )
}
export function Shield() {
  return (
    <>
      {/* The two leather cuffs encircle the taper of the lower arm.
          A separate handle is offset to the curled fingers at the wrist. */}
      {[0.083, -0.039].map((x, i) => (
        <group key={x} position={[x, 0, 0]}>
          <mesh rotation-z={half} castShadow>
            <cylinderGeometry
              args={i ? [0.043, 0.048, 0.046, 14, 1, true] : [0.052, 0.059, 0.053, 14, 1, true]}
            />
            <meshStandardMaterial color={leather} side={DoubleSide} />
          </mesh>
          <mesh position-z={0.057}>
            <boxGeometry args={[0.048, 0.078, 0.05]} />
            <meshStandardMaterial color={leather} />
          </mesh>
          <mesh position-z={i ? -0.046 : -0.056}>
            <boxGeometry args={[0.029, 0.037, 0.009]} />
            <meshStandardMaterial color={brass} />
          </mesh>
        </group>
      ))}
      <group position={[-0.174, 0.004, -0.043]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.023, 0.023, 0.182, 10]} />
          <meshStandardMaterial color={leather} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[0, 0.086 * s, 0.055]}>
            <boxGeometry args={[0.028, 0.023, 0.13]} />
            <meshStandardMaterial color={brass} />
          </mesh>
        ))}
      </group>
      <mesh position-z={0.076}>
        <torusGeometry args={[0.254, 0.009, 6, 24]} />
        <meshStandardMaterial color={brass} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, 0.095 * s, 0.072]}>
          <boxGeometry args={[0.38, 0.038, 0.018]} />
          <meshStandardMaterial color="#865337" />
        </mesh>
      ))}
      <Disc z={0.093} outer={0.287} inner={0.308} depth={0.033} color={iron} />
      <Disc z={0.124} outer={0.31} inner={0.303} depth={0.032} color={brass} />
      <Disc z={0.143} outer={0.277} inner={0.26} depth={0.017} color="#193955" />
      <Disc z={0.154} outer={0.242} inner={0.236} depth={0.009} color="#235678" />
      <Disc z={0.166} outer={0.109} inner={0.092} depth={0.023} color={brass} />
      <Disc z={0.198} outer={0.082} inner={0.045} depth={0.055} color={iron} />
      <Disc z={0.227} outer={0.046} inner={0.041} depth={0.009} color={orange} />
      {Array.from({ length: 8 }, (_, i) => (
        <group key={i} rotation-z={(i * Math.PI) / 4}>
          <mesh position={[0, 0.291, 0.141]}>
            <icosahedronGeometry args={[0.011, 0]} />
            <meshStandardMaterial color={ivory} />
          </mesh>
          <mesh
            position={[0, 0.175, 0.16]}
            rotation-z={Math.PI / 4}
            scale={i % 2 === 0 ? [0.77, 1, 0.75] : [0.49, 0.53, 0.7]}
          >
            <boxGeometry args={[0.07, 0.07, 0.009]} />
            <meshStandardMaterial color={i % 2 === 0 ? ivory : orange} />
          </mesh>
        </group>
      ))}
    </>
  )
}
