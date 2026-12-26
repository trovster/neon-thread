import { AdditiveBlending, BackSide, BoxGeometry, BufferGeometry, CanvasTexture, Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, Points, BufferAttribute, ShaderMaterial, SphereGeometry, SRGBColorSpace } from 'three'
import type { InstancedBufferGeometry as Instanced, Material } from 'three'
import { EDGE, FAR, ROW, district, solid, tunnel } from '../sim/City.ts'
import type { Block, City } from '../sim/City.ts'
import { mulberry32, spot } from '../sim/Noise.ts'
import { SIGNS, SKY, shared } from './Districts.ts'

/** A copy of one shape for each entry of a list that is written again whenever the city moves on by a row. */
class Copies {
  readonly geometry: Instanced
  private arrays: { size: number; data: Float32Array; attribute: InstancedBufferAttribute }[]
  private most: number
  count = 0
  constructor(shape: BufferGeometry, most: number, attributes: Record<string, number>) {
    this.most = most
    this.geometry = new InstancedBufferGeometry(); this.geometry.index = shape.index
    for (const [name, a] of Object.entries(shape.attributes)) this.geometry.setAttribute(name, a)
    this.arrays = Object.entries(attributes).map(([name, size]) => { const data = new Float32Array(most * size), attribute = new InstancedBufferAttribute(data, size); attribute.setUsage(DynamicDrawUsage); this.geometry.setAttribute(name, attribute); return { size, data, attribute } })
    this.geometry.instanceCount = 0
  }
  clear() { this.count = 0 }
  /** One list of numbers for each attribute, in order. */
  add(...values: (readonly number[])[]) { if (this.count >= this.most) return; this.arrays.forEach((a, i) => a.data.set(values[i]!, this.count * a.size)); this.count++ }
  flush() { this.geometry.instanceCount = this.count; for (const a of this.arrays) { a.attribute.clearUpdateRanges(); a.attribute.addUpdateRange(0, this.count * a.size); a.attribute.needsUpdate = true } }
  mesh(material: Material) { const m = new Mesh(this.geometry, material); m.frustumCulled = false; return m }
}

const HASH = 'float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }'
/** Buildings. The windows, ledges and lit edges are all worked out from the block's seeds. */
const buildings = () => new ShaderMaterial({
  uniforms: shared,
  vertexShader: /* glsl */`
    attribute vec4 aAt; attribute vec3 aSize, aSeed, aSlide; uniform float uShip;
    varying vec3 vWorld, vNormal, vSeed, vSize, vIn; varying float vLit;
    void main() {
      vec3 at = aAt.xyz; at.x += aSlide.x * sin(aSlide.y + (-at.z - aSize.z * 0.5 - uShip) * aSlide.z);
      vIn = (position + vec3(0.5, 0.0, 0.5)) * aSize; vSize = aSize; vSeed = aSeed; vNormal = normal; vLit = aAt.w;
      vWorld = position * aSize + at; gl_Position = projectionMatrix * modelViewMatrix * vec4(vWorld, 1.0);
    }`,
  fragmentShader: /* glsl */`
    varying vec3 vWorld, vNormal, vSeed, vSize, vIn; varying float vLit;
    uniform vec3 uWall, uWarm, uCold, uRim; uniform float uLit, uDim, uRoof; ${SKY} ${HASH}
    void main() {
      vec3 v = vWorld - cameraPosition; float d = length(v); vec3 col = uWall * (0.45 + 0.55 * abs(vNormal.x));
      if (abs(vNormal.y) < 0.5) {
        vec2 p = vec2(abs(vNormal.x) > 0.5 ? vIn.z : vIn.x, vIn.y); float wide = abs(vNormal.x) > 0.5 ? vSize.z : vSize.x;
        vec2 cell = mix(vec2(1.2, 2.5), vec2(2.2, 1.7), step(0.5, vSeed.x)), c = floor(p / cell), f = fract(p / cell), w = fwidth(p / cell);
        float r = hash(c + vSeed.xy * 91.0), row = hash(vec2(c.y, vSeed.y * 77.0)), block = hash(floor(c / vec2(4.0, 6.0)) + vSeed.yz * 33.0);
        float on = step(1.0 - uLit * (0.35 + 1.5 * block), r) * step(0.12, row);
        vec2 e = max(vec2(0.07), w * 0.6), m2 = smoothstep(vec2(0.14, 0.22) - e, vec2(0.14, 0.22) + e, f) * smoothstep(vec2(0.86, 0.78) + e, vec2(0.86, 0.78) - e, f);
        // Windows smaller than a pixel run together into their average, or they would shimmer.
        float tiny = smoothstep(0.45, 1.3, max(w.x, w.y)), m = mix(m2.x * m2.y * on, 0.4 * uLit * (0.35 + 1.5 * block), tiny);
        vec3 light = mix(uWarm, uCold, mix(step(0.62, hash(c.yx + vSeed.z * 19.0)), 0.38, tiny));
        col += light * m * (0.5 + 1.6 * mix(fract(r * 17.0), 0.5, tiny)) * uDim * mix(0.42, 1.15, smoothstep(12.0, 150.0, d));
        col = mix(col, uWall * 0.35, step(0.94, fract(vIn.y / 19.0)) * 0.8);
        float edge = min(p.x, wide - p.x);
        col += uRim * (smoothstep(0.5, 0.0, edge) * step(0.7, vSeed.z) * (1.0 - smoothstep(180.0, 700.0, d)) + vLit * (smoothstep(0.9, 0.0, edge) * 2.4 + 0.5 * smoothstep(0.42, 0.5, abs(fract((p.x + p.y) / 7.0) - 0.5)) + 0.08));
      } else {
        vec2 q = min(vIn.xz, vSize.xz - vIn.xz); float e = min(q.x, q.y);
        col = uWall * (1.1 + 0.9 * fract(vSeed.x * 7.0)) + uRim * (0.1 + 1.5 * uRoof * smoothstep(1.1, 0.2, e) + (0.22 + vLit) * (1.0 - uRoof) * smoothstep(0.5, 0.1, e));
      }
      float fog = clamp(fogged(v) + 0.25 * smoothstep(60.0, 0.0, vWorld.y) * smoothstep(80.0, 500.0, d) * (1.0 - uRoof), 0.0, 1.0);
      gl_FragColor = vec4(mix(col, sky(normalize(v)), fog), 1.0);
    }`,
})
/** Lit panels. `mirror` hangs them upside down under the road, where it's wet. */
const panels = (atlas: CanvasTexture, mirror: boolean) => new ShaderMaterial({
  uniforms: { ...shared, uAtlas: { value: atlas } }, transparent: true, depthWrite: !mirror, blending: mirror ? AdditiveBlending : 1, defines: mirror ? { MIRROR: 1 } : {},
  vertexShader: /* glsl */`
    attribute vec3 aAt, aTint; attribute vec2 aSize; attribute vec4 aCell; varying vec2 vUv, vCell; varying vec3 vWorld, vTint;
    void main() {
      vec3 p = vec3(position.xy * aSize, 0.0) + aAt; vCell = uv; vUv = aCell.xy + uv * aCell.zw; vTint = aTint;
      #ifdef MIRROR
      p.y = -p.y * 1.25; p.x += (uv.x - 0.5) * aSize.x * 0.7;
      #endif
      vWorld = p; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D uAtlas; varying vec2 vUv, vCell; varying vec3 vWorld, vTint; ${SKY}
    void main() {
      vec3 v = vWorld - cameraPosition; float g = texture2D(uAtlas, vUv).r, fog = fogged(v);
      #ifdef MIRROR
      gl_FragColor = vec4(vTint * (0.1 + 0.35 * g) * smoothstep(0.0, 0.35, vCell.x) * smoothstep(1.0, 0.65, vCell.x) * (1.0 - fog) * smoothstep(130.0, 0.0, -vWorld.y), 1.0);
      #else
      gl_FragColor = vec4(mix(vTint * (0.1 + 2.3 * g), sky(normalize(v)), fog), 1.0);
      #endif
    }`,
})
/** Bars of light between two points, always turned to face you: the lamps along the road, and the tunnels. */
const bars = () => new ShaderMaterial({
  uniforms: shared, transparent: true, depthWrite: false, blending: AdditiveBlending,
  vertexShader: /* glsl */`
    attribute vec3 aFrom, aTo; attribute vec4 aTint; varying vec2 vUv; varying vec3 vWorld; varying vec4 vTint;
    void main() { vec3 p = mix(aFrom, aTo, uv.y), side = normalize(cross(aTo - aFrom, cameraPosition - p)); vWorld = p; p += side * (uv.x - 0.5) * aTint.w * 3.0; vUv = uv; vTint = aTint; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
  fragmentShader: /* glsl */`
    varying vec2 vUv; varying vec3 vWorld; varying vec4 vTint; ${SKY}
    void main() { float e = 1.0 - abs(vUv.x * 2.0 - 1.0); gl_FragColor = vec4(vTint.rgb * (smoothstep(0.55, 0.8, e) + 0.22 * e * e) * (1.0 - fogged(vWorld - cameraPosition)), 1.0); }`,
})

/** Eight tall signs and eight wide ones in a writing that doesn't exist. */
function writing() {
  const canvas = document.createElement('canvas'), x = canvas.getContext('2d')!, r = mulberry32(12)
  canvas.width = canvas.height = 1024; x.strokeStyle = '#fff'; x.lineCap = 'square'
  const glyph = (cx: number, cy: number, s: number) => {
    x.lineWidth = s * 0.13; const p = () => [cx + (Math.floor(r() * 3) - 1) * s * 0.36, cy + (Math.floor(r() * 3) - 1) * s * 0.36] as const
    for (let i = 0; i < 4; i++) { const a = p(), b = p(); x.beginPath(); x.moveTo(...a); if (r() < 0.55) x.lineTo(b[0], a[1]); x.lineTo(...b); x.stroke() }
    if (r() < 0.4) x.strokeRect(cx - s * 0.36, cy - s * 0.36, s * 0.72, s * 0.4)
  }
  for (let k = 0; k < 8; k++) {
    const tall = 3 + Math.floor(r() * 3); x.lineWidth = 6; x.strokeRect(k * 128 + 9, 9, 110, 494)
    for (let i = 0; i < tall; i++) glyph(k * 128 + 64, 20 + (i + 0.5) * 472 / tall, Math.min(96, 472 / tall * 0.8))
    const left = (k % 2) * 512, top = 512 + (k >> 1) * 128, wide = 3 + Math.floor(r() * 3); x.lineWidth = 6; x.strokeRect(left + 9, top + 9, 494, 110)
    for (let i = 0; i < wide; i++) glyph(left + 20 + (i + 0.5) * 472 / wide, top + 64, 84)
  }
  const t = new CanvasTexture(canvas); t.colorSpace = SRGBColorSpace; t.anisotropy = 4
  return t
}
const TALL = (k: number) => [k / 8, 0.5, 1 / 8, 0.5] as const
const WIDE = (k: number) => [(k % 2) / 2, 0.5 - ((k >> 1) + 1) / 8, 0.5, 1 / 8] as const

/** Everything you fly past. It is written out again each time the ship reaches the next row. */
export class CityView {
  readonly root = new Group()
  private blocks = new Copies(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), 9000, { aAt: 4, aSize: 3, aSeed: 3, aSlide: 3 })
  private signs = new Copies(new PlaneGeometry(1, 1), 900, { aAt: 3, aTint: 3, aSize: 2, aCell: 4 })
  private bars = new Copies(new PlaneGeometry(1, 1), 1400, { aFrom: 3, aTo: 3, aTint: 4 })
  private sky: Mesh
  private traffic: Points<BufferGeometry, ShaderMaterial>
  private wet: Mesh
  private outer = new Map<number, Block[]>()
  private city?: City

  constructor(cars: number) {
    this.sky = new Mesh(new SphereGeometry(2500, 32, 24), new ShaderMaterial({ uniforms: shared, side: BackSide, depthWrite: false, depthTest: false, vertexShader: 'varying vec3 vAway; void main() { vAway = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: `varying vec3 vAway; ${SKY} void main() { gl_FragColor = vec4(sky(normalize(vAway)), 1.0); }` }))
    this.sky.renderOrder = -3; this.sky.frustumCulled = false
    const atlas = writing(), signs = this.signs.mesh(panels(atlas, false)), lamps = this.bars.mesh(bars())
    this.wet = this.signs.mesh(panels(atlas, true)); this.wet.renderOrder = -1; lamps.renderOrder = 1
    // Cars: strings of lights crossing high above the street and down at road level.
    const g = new BufferGeometry(), r = mulberry32(4), seeds = new Float32Array(cars * 3); for (let i = 0; i < seeds.length; i++) seeds[i] = r()
    g.setAttribute('position', new BufferAttribute(seeds, 3))
    this.traffic = new Points(g, new ShaderMaterial({
      uniforms: { ...shared, uScale: { value: 1 } }, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: /* glsl */`
        uniform float uTime, uShip, uScale; varying vec3 vTint, vWorld; float hash(float n) { return fract(sin(n * 91.17) * 4375.85); }
        void main() {
          float lane = floor(uShip / 110.0) + 1.0 + floor(position.x * 8.0), way = hash(lane) < 0.5 ? -1.0 : 1.0, high = hash(lane + 7.0);
          float x = mod(position.y * ${2 * FAR}.0 + way * uTime * (24.0 + 16.0 * high), ${2 * FAR}.0) - ${FAR}.0;
          vec3 p = vec3(x, high < 0.3 ? 2.5 : 62.0 + high * 90.0 + sin(x * 0.01 + lane) * 5.0, -(lane + hash(lane + 3.0) * 0.6) * 110.0 + (position.z - 0.5) * 5.0);
          vTint = way < 0.0 ? vec3(1.0, 0.78, 0.5) : vec3(1.0, 0.25, 0.2); vWorld = p;
          vec4 q = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * q; gl_PointSize = clamp(1.5 * uScale / -q.z, 1.0, 26.0);
        }`,
      fragmentShader: `varying vec3 vTint, vWorld; ${SKY} void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vTint * 2.2 * smoothstep(0.5, 0.15, d) * (1.0 - fogged(vWorld - cameraPosition)), 1.0); }`,
    }))
    this.traffic.frustumCulled = false; this.traffic.renderOrder = 1
    this.root.add(this.sky, this.wet, this.blocks.mesh(buildings()), signs, lamps, this.traffic)
  }
  set scale(v: number) { this.traffic.material.uniforms.uScale!.value = v }
  follow(x: number, y: number, z: number) { this.sky.position.set(x, y, z) }

  private block(b: Block, seed: number, top = true) {
    const { x, w, y, h, s0, s1 } = b, z = -(s0 + s1) / 2, d = s1 - s0, r = spot(Math.floor(b.seed * 1e6), Math.floor(s0), seed), slide = b.slide ? [b.slide.far, b.slide.phase, b.slide.rate] : [0, 0, 0], lit = b.slide || b.kind === 'sign' ? 1 : 0
    const seeds = [r(), r(), r()]
    this.blocks.add([x, y, z, lit], [w, h, d], seeds, slide)
    if (!top || b.kind !== 'tower') { if (b.kind === 'roof' && r() < 0.5) this.blocks.add([x + (r() - 0.5) * w * 0.4, h, z + (r() - 0.5) * d * 0.4, 0], [w * 0.3, 1 + r() * 2, d * 0.24], seeds, slide); return }
    if (r() < 0.55) this.blocks.add([x, 0, z, lit], [w * 0.62, h * (1.1 + r() * 0.16), d * 0.62], [r(), r(), r()], slide)
    if (r() < 0.22) this.blocks.add([x, 0, z, 0], [0.8, h * 1.45, 0.8], [0, 0, 0], slide)
    // A pipe or two down the front, close to where you pass.
    if (r() < 0.4 && Math.abs(x) < EDGE) this.blocks.add([x + (r() - 0.5) * w * 0.7, 0, -s0 + 0.35, 0], [0.7, h * (0.4 + r() * 0.5), 0.7], [0, 0, 0], slide)
  }
  private sign(b: Block, n: number, seed: number) {
    const r = spot(Math.floor(b.seed * 1e6), 7, seed), tint = SIGNS[n]!, c = tint[Math.floor(r() * tint.length)]!, rgb = [c.r, c.g, c.b], cell = Math.floor(r() * 8), z = -b.s0 + 0.5
    if (b.kind === 'sign') { this.signs.add([b.x, b.y + b.h / 2, -b.s0 + 0.12], rgb, [b.w * 0.94, b.h * 0.96], TALL(cell)); return }
    if (b.slide || b.h < 45 || r() > 0.36) return
    if (r() < 0.72) { const h = Math.min(b.h * 0.6, 16 + r() * 30), w = Math.min(h / 4, b.w * 0.8); this.signs.add([b.x + (r() - 0.5) * (b.w - w) * 0.9, 24 + h / 2 + r() * (b.h - h - 26) * 0.6, z], rgb, [w, h], TALL(cell)) }
    else { const w = b.w * 0.86; this.signs.add([b.x, 30 + r() * (b.h - 38), z], rgb, [w, w / 4], WIDE(cell)) }
  }

  /** Writes out rows `from` to `to`. `above` is for looking down on it: nothing is left empty, and there are no signs or lamps. */
  build(city: City, from: number, to: number, above = false) {
    if (city !== this.city) { this.city = city; this.outer.clear() }
    this.blocks.clear(); this.signs.clear(); this.bars.clear()
    for (const i of this.outer.keys()) if (i < from || i >= to) this.outer.delete(i)
    for (let i = from; i < to; i++) {
      const empty = tunnel(i * ROW) > 0 || i < 0
      if (!empty || above) {
        let outer = this.outer.get(i); if (!outer) this.outer.set(i, outer = city.beyond(i, empty))
        for (const b of outer) this.block(b, city.seed)
      }
      const { n } = district(i * ROW)
      for (const b of i < 0 ? [] : city.row(i)) { if (b.broken) continue; this.block(b, city.seed); if (solid(b) && !above) this.sign(b, n, city.seed) }
      if (!above && i >= 0) this.lamps(city, i, n)
    }
    this.traffic.visible = this.wet.visible = !above
    this.blocks.flush(); this.signs.flush(); this.bars.flush()
  }
  /** Lamps down both sides of the street, which is the way through, and the arches of a tunnel. */
  private lamps(city: City, i: number, n: number) {
    const list = SIGNS[n]!, a = list[0]!, b = list[list.length - 1]!, from = i * ROW
    for (let s = from; s < from + ROW; s += 10) for (const side of [-9, 9]) this.bars.add([city.line(s) + side, 0.6, -s], [city.line(s + 5.5) + side, 0.6, -s - 5.5], [a.r * 1.5, a.g * 1.5, a.b * 1.5, 0.55])
    if (!tunnel(from)) return
    const arch = (k: number) => { const t = Math.PI * k / 14; return [-Math.cos(t) * (EDGE + 4), Math.sin(t) ** 0.8 * 92] as const }, c = new Color()
    for (let k = 0; k <= 14; k++) {
      const [x, y] = arch(k); c.lerpColors(a, b, k / 14)
      this.bars.add([x, y + 1, -from], [x, y + 1, -from - ROW], [c.r * 1.6, c.g * 1.6, c.b * 1.6, 0.9])
      if (k < 14 && i % 2 === 0) { const [p, q] = arch(k + 1); this.bars.add([x, y + 1, -from], [p, q + 1, -from], [c.r * 1.3, c.g * 1.3, c.b * 1.3, 0.9]) }
    }
  }
}
