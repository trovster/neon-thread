import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Points, ShaderMaterial } from 'three'
import type { Block } from '../sim/City.ts'
import { shared } from './Districts.ts'

/** Bits of light that fly off and fall: sparks from a wall you nearly touched, and the windows of a tower you went through. */
export class Sparks {
  readonly mesh: Points<BufferGeometry, ShaderMaterial>
  private next = 0
  private most: number
  private low = Infinity
  private high = -1
  constructor(most: number) {
    this.most = most; const g = new BufferGeometry()
    // aBorn: when, for how long, how big, and how square.
    for (const [name, size] of [['position', 3], ['aSpeed', 3], ['aTint', 3], ['aBorn', 4]] as const) { const a = new BufferAttribute(new Float32Array(most * size), size); a.setUsage(DynamicDrawUsage); g.setAttribute(name, a) }
    this.mesh = new Points(g, new ShaderMaterial({
      uniforms: { uTime: shared.uTime, uScale: { value: 1 } }, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec3 aSpeed, aTint; attribute vec4 aBorn; uniform float uTime, uScale; varying vec3 vTint; varying float vSquare;
        void main() {
          float t = uTime - aBorn.x, k = t / max(aBorn.y, 0.001); vSquare = aBorn.w; vTint = aTint * (1.0 - k) * 2.4;
          vec3 p = position + aSpeed * (1.0 - exp(-t * 1.6)) / 1.6 + vec3(0.0, -7.0 * t * t, 0.0);
          vec4 q = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * q; gl_PointSize = clamp(aBorn.z * uScale / -q.z, 1.0, 64.0);
          if (t < 0.0 || k >= 1.0 || -q.z < 0.6) gl_Position = vec4(0.0, 0.0, 9.0, 1.0);
        }`,
      fragmentShader: 'varying vec3 vTint; varying float vSquare; void main() { vec2 p = abs(gl_PointCoord - 0.5); float a = mix(smoothstep(0.5, 0.1, length(p)), step(max(p.x * 1.5, p.y), 0.42), vSquare); gl_FragColor = vec4(vTint * a, 1.0); }',
    }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2
  }
  set scale(v: number) { this.mesh.material.uniforms.uScale!.value = v }
  private spark(p: readonly number[], v: readonly number[], c: Color, life: number, size: number, square: number) {
    const i = this.next, a = this.mesh.geometry.attributes as Record<string, BufferAttribute>; this.next = (i + 1) % this.most
    a.position!.set(p, i * 3); a.aSpeed!.set(v, i * 3); a.aTint!.set([c.r, c.g, c.b], i * 3); a.aBorn!.set([shared.uTime.value, life, size, square], i * 4)
    this.low = Math.min(this.low, i); this.high = Math.max(this.high, i)
  }
  /** From the wall beside you. `side` is which side it's on. */
  graze(x: number, y: number, s: number, side: number, speed: number, tight: number) {
    for (let k = 0; k < 14 + tight * 26; k++) this.spark([x, y + (Math.random() - 0.5) * 2, -s + (Math.random() - 0.5) * 5], [-side * Math.random() * 14, (Math.random() - 0.2) * 12, -speed * (0.35 + Math.random() * 0.5)], Math.random() < 0.5 ? HOT : PALE, 0.35 + Math.random() * 0.5, 0.12 + Math.random() * 0.14, 0)
  }
  /** Every lit window of a tower, near the height you hit it. */
  shatter(b: Block, x: number, y: number, speed: number, many: number) {
    for (let k = 0; k < many; k++) {
      const px = x + (Math.random() - 0.5) * b.w, py = y + (Math.random() - 0.4) * 44, pz = -b.s0 - Math.random() * (b.s1 - b.s0) * 0.6, out = 10 + Math.random() * 34, a = Math.random() * 6.283
      this.spark([px, py, pz], [Math.cos(a) * out, (Math.random() - 0.2) * 34, -speed * (0.5 + Math.random() * 0.75) + Math.sin(a) * out], Math.random() < 0.62 ? shared.uWarm.value : shared.uCold.value, 0.7 + Math.random() * 1.1, 0.35 + Math.random() * 0.75, 1)
    }
  }
  /** The end of the ship. */
  burst(x: number, y: number, s: number) { for (let k = 0; k < 260; k++) { const a = Math.random() * 6.283, b = Math.random() * 6.283, v = 6 + Math.random() * 34; this.spark([x, y, -s], [Math.cos(a) * Math.cos(b) * v, Math.sin(b) * v + 4, Math.sin(a) * Math.cos(b) * v - 20], k % 3 ? HOT : PALE, 0.6 + Math.random() * 1.2, 0.2 + Math.random() * 0.4, 0) } }
  flush() {
    if (this.high < 0) return
    for (const a of Object.values(this.mesh.geometry.attributes) as BufferAttribute[]) { a.clearUpdateRanges(); a.addUpdateRange(this.low * a.itemSize, (this.high - this.low + 1) * a.itemSize); a.needsUpdate = true }
    this.low = Infinity; this.high = -1
  }
  clear() { (this.mesh.geometry.attributes.aBorn as BufferAttribute).array.fill(0); (this.mesh.geometry.attributes.aBorn as BufferAttribute).needsUpdate = true }
}
const HOT = new Color('#ffb04a'), PALE = new Color('#ffe9d0')
