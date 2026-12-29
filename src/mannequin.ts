import { Mesh, MeshStandardMaterial, type Object3D } from 'three'

const suit = new MeshStandardMaterial({ color: '#243448', roughness: 0.75 })
const shell = new MeshStandardMaterial({ color: '#ff571d', roughness: 0.53 })
const light = new MeshStandardMaterial({ color: '#f4f7f7' })
export function dressMannequin(scene: Object3D) {
  scene.traverse((o) => {
    if (o instanceof Mesh) {
      o.castShadow = true
      o.frustumCulled = false
      o.material = o.name === 'Torso' ? shell : /Head|Upper_Arm/.test(o.name) ? light : suit
    }
  })
}
