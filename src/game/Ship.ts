import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, Sprite, SpriteMaterial, Vector3 } from 'three'
import type { Material } from 'three'
import { shared } from './Districts.ts'

type P = readonly [number, number, number]
/** Flat triangles from a list of faces, and the same again on the other side. */
function faces(list: readonly (readonly P[])[]) {
  const out: number[] = []
  for (const f of list) for (let i = 1; i < f.length - 1; i++) { out.push(...f[0]!, ...f[i]!, ...f[i + 1]!); for (const [x, y, z] of [f[0]!, f[i + 1]!, f[i]!]) out.push(-x, y, z) }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(out), 3)); g.computeVertexNormals()
  return g
}
// The right half of the ship from the artwork. The nose is at -z.
const HULL: readonly (readonly P[])[] = [
  [[0, 0.12, -5.2], [0, 0.55, -1.2], [0.62, 0.22, -1]], [[0, -0.18, -5.2], [0.62, 0.22, -1], [0, -0.42, -1]], [[0, 0.12, -5.2], [0.62, 0.22, -1], [0, -0.18, -5.2]],
  [[0, 0.55, -1.2], [0, 0.82, 0.6], [0.85, 0.42, 1.2], [0.62, 0.22, -1]], [[0, 0.82, 0.6], [0, 0.62, 3], [0.8, 0.4, 3], [0.85, 0.42, 1.2]],
  [[0.62, 0.22, -1], [0.85, 0.42, 1.2], [0.8, 0.4, 3], [0.9, -0.3, 3], [0.95, -0.25, 1]], [[0, -0.42, -1], [0.62, 0.22, -1], [0.95, -0.25, 1]], [[0, -0.42, -1], [0.95, -0.25, 1], [0.9, -0.3, 3], [0, -0.4, 3]], [[0, 0.62, 3], [0, -0.4, 3], [0.9, -0.3, 3], [0.8, 0.4, 3]],
]
const WING: readonly (readonly P[])[] = [
  [[0.8, 0.3, -0.6], [4.3, -0.25, 2.6], [4.3, -0.25, 3.3], [0.85, 0.32, 2.6]], [[0.8, 0.05, -0.6], [0.85, 0, 2.6], [4.3, -0.33, 3.3], [4.3, -0.33, 2.6]], [[0.8, 0.3, -0.6], [0.8, 0.05, -0.6], [4.3, -0.33, 2.6], [4.3, -0.25, 2.6]], [[0.85, 0.32, 2.6], [4.3, -0.25, 3.3], [4.3, -0.33, 3.3], [0.85, 0, 2.6]],
  [[4.3, -0.25, 2.1], [4.75, -1.05, 3.1], [4.75, -1.05, 3.8], [4.3, -0.25, 3.5]], [[4.25, -0.3, 2.1], [4.25, -0.3, 3.5], [4.7, -1.08, 3.8], [4.7, -1.08, 3.1]],
  [[0.5, 0.6, 1.6], [1, 1.7, 3.1], [1, 1.7, 3.6], [0.55, 0.5, 3]], [[0.55, 0.6, 1.6], [0.6, 0.5, 3], [1.06, 1.7, 3.6], [1.06, 1.7, 3.1]],
]
const TRIM: readonly (readonly P[])[] = [[[0.86, 0.335, -0.45], [4.25, -0.2, 2.62], [4.25, -0.2, 2.76], [0.86, 0.34, -0.1]], [[4.3, -0.2, 3.52], [4.78, -1.05, 3.82], [4.78, -1.05, 3.95], [4.3, -0.2, 3.68]]]
const GLASS: readonly (readonly P[])[] = [[[0, 0.62, -1.5], [0, 0.92, -0.35], [0.34, 0.6, -0.3], [0.26, 0.42, -1.3]], [[0, 0.92, -0.35], [0, 0.86, 0.6], [0.36, 0.62, 0.5], [0.34, 0.6, -0.3]]]
/** Five metres from tip to tip. */
const SCALE = 5 / 9.5

export function halo() {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const x = c.getContext('2d')!, g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, '#fff'); g.addColorStop(0.25, 'rgb(255 255 255 / 0.35)'); g.addColorStop(1, 'rgb(255 255 255 / 0)')
  x.fillStyle = g; x.fillRect(0, 0, 128, 128)
  return new CanvasTexture(c)
}

export class Ship {
  readonly root = new Group()
  private body = new Group()
  /** Everything it's painted with, and how solid that is to begin with. */
  private skin: { material: Material; solid: number }[] = []
  private flames: Sprite[] = []
  private above = new HemisphereLight('#ffffff', '#3a4a80', 1.5)
  private left = new DirectionalLight('#ffffff', 3)
  private right = new DirectionalLight('#7fb4ff', 1.1)
  constructor() {
    const paint = (color: string) => new MeshStandardMaterial({ color, metalness: 0.08, roughness: 0.5, flatShading: true, transparent: true, side: DoubleSide })
    const hull = paint('#c3cdee'), wing = paint('#e6ebfb'), dark = paint('#15161f'), glass = new MeshStandardMaterial({ color: '#0b1a2c', metalness: 0.9, roughness: 0.1, emissive: '#155a78', emissiveIntensity: 0.5, transparent: true, side: DoubleSide })
    this.body.add(new Mesh(faces(HULL), hull), new Mesh(faces(WING), wing), new Mesh(faces(GLASS), glass), new Mesh(faces(TRIM), new MeshBasicMaterial({ color: new Color('#ff4f8a').multiplyScalar(2.2), side: DoubleSide })))
    const map = halo()
    for (const x of [-0.45, 0.45]) {
      const pipe = new Mesh(new CylinderGeometry(0.42, 0.34, 1.2, 14, 1, true).rotateX(Math.PI / 2), dark), fire = new Mesh(new CircleGeometry(0.36, 20), new MeshBasicMaterial({ color: new Color('#ffc890').multiplyScalar(3.2) }))
      pipe.position.set(x, 0.08, 3.2); fire.position.set(x, 0.08, 3.72)
      const flame = new Sprite(new SpriteMaterial({ map, color: '#ff9a5a', blending: AdditiveBlending, depthWrite: false, opacity: 0.8 })); flame.position.set(x, 0.08, 4.1); this.flames.push(flame)
      this.body.add(pipe, fire, flame)
    }
    const seen = new Set<Material>(); this.body.traverse(o => { if (o instanceof Mesh || o instanceof Sprite) seen.add(o.material as Material) })
    for (const material of seen) { material.transparent = true; this.skin.push({ material, solid: material.opacity }) }
    this.body.scale.setScalar(SCALE)
    this.left.position.set(-0.7, 0.9, 0.7); this.right.position.set(0.9, 0.3, 0.2)
    this.root.add(this.body, this.above, this.left, this.right)
    this.body.rotation.order = 'YXZ'
  }
  /** `solid` is 0 to 1: it fades in and out while nothing can hit you. `power` is how hard the engines burn. */
  update(x: number, y: number, s: number, bank: number, yaw: number, solid: number, power: number) {
    this.big = 1; this.root.position.set(x, y, -s); this.body.rotation.set(0.05, -yaw, -bank)
    for (const m of this.skin) m.material.opacity = m.solid * solid
    for (const f of this.flames) f.scale.setScalar(1.5 + power * 1.6 + Math.sin(shared.uTime.value * 47 + f.position.x * 9) * 0.12)
    this.above.color.copy(shared.uGlow.value); this.left.color.copy(shared.uGlow.value).lerp(WHITE, 0.45)
  }
  /** Times its real size, to be seen from high above. */
  set big(n: number) { this.body.scale.setScalar(SCALE * n) }
  set visible(on: boolean) { this.body.visible = on }
  /** A point on the ship, in the ship's own units, to where it is in the world. */
  at(x: number, y: number, z: number, out: Vector3) { this.root.updateMatrixWorld(); return this.body.localToWorld(out.set(x, y, z)) }
}
const WHITE = new Color('#ffffff')
