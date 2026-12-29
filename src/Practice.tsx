import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  MeshStandardMaterial,
  Vector3,
} from 'three'
import { Sword, Shield } from './Arsenal.tsx'
import { reach, target, type Equipment } from './actions.ts'

const up = new Vector3(0, 1, 0)
const orange = '#ff5924'
const slate = '#223549'

// Keep a short, tapering strip at the moving end of the stick.
function SwingTrail({ item }: { item: Equipment }) {
  const ribbon = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(8 * 6), 3))
    const faces = []
    for (let i = 0; i < 14; i += 2) faces.push(i, i + 1, i + 2, i + 2, i + 1, i + 3)
    g.setIndex(faces)
    return g
  }, [])
  const count = useRef(0)
  useFrame(() => {
    const f = item.elapsed
    if (item.action !== 'attack' || f < 0.13 || f > 0.45) {
      count.current = 0
      ribbon.setDrawRange(0, 0)
      return
    }
    const pos = ribbon.getAttribute('position')
    const a = pos.array
    a.copyWithin(6, 0, a.length - 6)
    const { grip, direction } = item
    for (let i = 0; i < 2; i++) {
      const s = i ? reach : reach - 0.18
      pos.setXYZ(i, grip.x + s * direction.x, grip.y + s * direction.y, grip.z + s * direction.z)
    }
    count.current = Math.min(count.current + 1, 8)
    for (let i = 1; i < count.current; i++) {
      for (let j = 0; j < 3; j++) a[6 * i + j] += (a[6 * i + j + 3] - a[6 * i + j]) * 0.23
    }
    pos.needsUpdate = true
    ribbon.setDrawRange(0, (count.current - 1) * 6)
  })
  return (
    <mesh geometry={ribbon} frustumCulled={false}>
      <meshBasicMaterial
        side={DoubleSide}
        transparent
        opacity={0.36}
        depthWrite={false}
        color="#fff4c2"
      />
    </mesh>
  )
}

export function Practice({ item }: { item: Equipment }) {
  const club = useRef<Group>(null!),
    shield = useRef<Group>(null!),
    marker = useRef<Group>(null!),
    post = useRef<Group>(null!),
    flash = useRef<Group>(null!)
  const pad = useRef<MeshStandardMaterial>(null!)
  useFrame(({ clock }) => {
    club.current.position.copy(item.grip)
    if (item.sword) club.current.quaternion.copy(item.swordRotation)
    else club.current.quaternion.setFromUnitVectors(up, item.direction)
    shield.current.position.copy(item.shield)
    shield.current.quaternion.copy(item.shieldRotation)
    marker.current.visible = !item.held && item.action === 'idle'
    marker.current.position.set(
      item.x,
      item.y + 0.27 + 0.045 * Math.sin(clock.elapsedTime * 4),
      item.z,
    )
    marker.current.rotation.y = clock.elapsedTime * 1.9
    const t = item.hitAge
    const bend = item.hitStrength * 0.43 * Math.sin(t * 24) * Math.exp(-8 * t)
    post.current.rotation.set(bend * Math.cos(item.hitYaw), 0, -bend * Math.sin(item.hitYaw))
    pad.current.emissiveIntensity = Math.max(0, 1 - t / 0.14) * 2.7
    flash.current.visible = t < 0.2
    if (flash.current.visible) {
      flash.current.position.copy(item.contact)
      flash.current.rotation.y = item.hitYaw
      flash.current.scale.setScalar(0.3 + 2.8 * t)
    }
  })
  return (
    <>
      <group ref={shield}>{item.sword && <Shield />}</group>
      <group ref={club}>
        {item.sword ? (
          <Sword />
        ) : (
          <>
            <mesh castShadow position-y={0.38}>
              <cylinderGeometry args={[0.044, 0.026, 1.16, 8]} />
              <meshStandardMaterial color="#a3612f" flatShading />
            </mesh>
            <mesh castShadow position-y={-0.045}>
              <cylinderGeometry args={[0.036, 0.035, 0.28, 8]} />
              <meshStandardMaterial color={slate} />
            </mesh>
            {[-0.17, 0.095, 0.865, 0.918].map((y) => (
              <mesh key={y} position-y={y}>
                <cylinderGeometry args={[0.047, 0.047, 0.035, 8]} />
                <meshStandardMaterial color={y === 0.865 ? '#fff0cc' : orange} />
              </mesh>
            ))}
          </>
        )}
      </group>
      <group ref={marker}>
        <mesh>
          <octahedronGeometry args={[0.092]} />
          <meshBasicMaterial color={orange} />
        </mesh>
        <mesh scale={1.26}>
          <octahedronGeometry args={[0.092]} />
          <meshBasicMaterial color="white" wireframe />
        </mesh>
      </group>
      <SwingTrail item={item} />
      <group position={[target.x, 0, target.z]}>
        <mesh rotation-x={-Math.PI / 2} position-y={0.009}>
          <ringGeometry args={[1.36, 1.395, 64]} />
          <meshBasicMaterial color="#eef6f9" />
        </mesh>
        <mesh castShadow receiveShadow position-y={0.076}>
          <cylinderGeometry args={[0.39, 0.5, 0.15, 12]} />
          <meshStandardMaterial color={slate} />
        </mesh>
        <group ref={post} position-y={0.15}>
          <mesh castShadow position-y={0.25}>
            <cylinderGeometry args={[0.126, 0.126, 0.55, 10]} />
            <meshStandardMaterial color="#506078" />
          </mesh>
          <mesh castShadow position-y={0.88}>
            <cylinderGeometry args={[target.radius, target.radius, 1.12, 16]} />
            <meshStandardMaterial
              ref={pad}
              color={orange}
              emissive="#ffab42"
              emissiveIntensity={0}
            />
          </mesh>
          {[0.37, 1.39].map((y) => (
            <mesh key={y} position-y={y}>
              <cylinderGeometry args={[0.335, 0.335, 0.12, 16]} />
              <meshStandardMaterial color={slate} />
            </mesh>
          ))}
          <group rotation-y={-0.68}>
            <mesh position={[0, 0.91, 0.322]}>
              <circleGeometry args={[0.205, 32]} />
              <meshStandardMaterial color="#fff9ef" />
            </mesh>
            <mesh position={[0, 0.91, 0.324]}>
              <circleGeometry args={[0.128, 32]} />
              <meshStandardMaterial color={slate} />
            </mesh>
            <mesh position={[0, 0.91, 0.326]}>
              <circleGeometry args={[0.062, 32]} />
              <meshStandardMaterial color={orange} />
            </mesh>
          </group>
        </group>
      </group>
      <group ref={flash}>
        {Array.from({ length: 9 }, (_, i) => (
          <group key={i} rotation={[i % 2 ? 0.54 : -0.63, 0, (i * 2 * Math.PI) / 9]}>
            <mesh position-y={0.42}>
              <boxGeometry args={[0.035, 0.27, 0.035]} />
              <meshBasicMaterial color={i % 2 ? '#ffad2f' : '#fff9d6'} />
            </mesh>
          </group>
        ))}
      </group>
    </>
  )
}
