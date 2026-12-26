import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, ShaderMaterial, Vector3 } from 'three'

/** Hot, by the ship, then cooler and cooler. One pair for each district you've reached. */
export const THREADS = [
  { name: 'Ember', hot: '#ffb04a', cool: '#ff2f6e' }, { name: 'Glass', hot: '#d8f4ff', cool: '#2f8fff' }, { name: 'Market', hot: '#ff9ae0', cool: '#a03cff' },
  { name: 'Foundry', hot: '#fff0a0', cool: '#ff6a1f' }, { name: 'Skyline', hot: '#c8ffe4', cool: '#12c9a8' },
] as const
interface Look { /** Metres across, at the start and the end. */ wide: readonly [number, number]; /** How bright, and how much wider the glow round it is. */ power: number; halo: number; depth?: boolean }

/** A strip of light through a list of points, turned to face you. The thread, the wing tips and the route are all this. */
export class Ribbon {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>
  private most: number
  constructor(most: number, look: Look) {
    this.most = most
    const g = new BufferGeometry(), index = new Uint32Array((most - 1) * 6)
    for (let i = 0; i < most - 1; i++) index.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2], i * 6)
    g.setIndex(new BufferAttribute(index, 1))
    for (const [name, size] of [['position', 3], ['aAlong', 3], ['aAt', 4]] as const) { const a = new BufferAttribute(new Float32Array(most * 2 * size), size); a.setUsage(DynamicDrawUsage); g.setAttribute(name, a) }
    this.mesh = new Mesh(g, new ShaderMaterial({
      uniforms: { uHot: { value: new Color(THREADS[0].hot) }, uCool: { value: new Color(THREADS[0].cool) }, uWide: { value: look.wide }, uPower: { value: look.power }, uHalo: { value: look.halo } },
      transparent: true, depthWrite: false, depthTest: look.depth ?? true, side: DoubleSide, blending: AdditiveBlending,
      // aAt: which edge, how far along from 0 to 1, how hot it was, and how solid.
      vertexShader: /* glsl */`
        attribute vec3 aAlong; attribute vec4 aAt; uniform vec2 uWide; uniform float uHalo; varying vec4 vAt;
        void main() { vAt = aAt; vec3 side = normalize(cross(aAlong, cameraPosition - position)); gl_Position = projectionMatrix * modelViewMatrix * vec4(position + side * aAt.x * 0.5 * uHalo * mix(uWide.x, uWide.y, aAt.y), 1.0); }`,
      fragmentShader: /* glsl */`
        uniform vec3 uHot, uCool; uniform float uPower, uHalo; varying vec4 vAt;
        void main() {
          float r = abs(vAt.x) * uHalo / (1.0 + 0.6 * vAt.z), core = smoothstep(1.0, 0.45, r), e = 1.0 - abs(vAt.x); vec3 c = mix(uHot, uCool, smoothstep(0.0, 1.0, vAt.y));
          gl_FragColor = vec4((c * core * 1.6 + mix(c, uCool, 0.6) * 0.42 * e * e * e + mix(c, vec3(1.0), 0.6) * smoothstep(0.5, 0.0, r) * (0.7 + 1.6 * vAt.z)) * uPower * vAt.w, 1.0);
        }`,
    }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3
  }
  colour(n: number) { const t = THREADS[n] ?? THREADS[0], u = this.mesh.material.uniforms; u.uHot!.value.set(t.hot); u.uCool!.value.set(t.cool) }
  tint(hot: string, cool: string) { const u = this.mesh.material.uniforms; u.uHot!.value.set(hot); u.uCool!.value.set(cool) }
  /** `heat` and `solid` are 0 to 1 for each point, from the newest to the oldest. */
  set(points: readonly Vector3[], heat: (i: number) => number, solid: (i: number) => number) {
    const n = Math.min(points.length, this.most), { position, aAlong, aAt } = this.mesh.geometry.attributes as Record<string, BufferAttribute>
    this.mesh.visible = n > 1; if (n < 2) return
    for (let i = 0; i < n; i++) {
      const p = points[i]!; A.copy(points[Math.max(0, i - 1)]!).sub(points[Math.min(n - 1, i + 1)]!)
      for (let k = 0; k < 2; k++) { const j = i * 2 + k; position!.setXYZ(j, p.x, p.y, p.z); aAlong!.setXYZ(j, A.x, A.y, A.z); aAt!.setXYZW(j, k * 2 - 1, i / (n - 1), heat(i), solid(i)) }
    }
    this.mesh.geometry.setDrawRange(0, (n - 1) * 6)
    for (const a of [position!, aAlong!, aAt!]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 2 * a.itemSize); a.needsUpdate = true }
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose() }
}
const A = new Vector3()
