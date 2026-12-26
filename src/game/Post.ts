import { BufferAttribute, BufferGeometry, HalfFloatType, LinearFilter, Mesh, NoToneMapping, OrthographicCamera, ShaderMaterial, Vector2, WebGLRenderTarget } from 'three'
import type { IUniform, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import { shared } from './Districts.ts'

const LEVELS = 6
const vertexShader = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }'
const pass = (fragmentShader: string, uniforms: Record<string, IUniform>) => new ShaderMaterial({ vertexShader, fragmentShader: 'varying vec2 vUv;\n' + fragmentShader, uniforms, depthTest: false, depthWrite: false })
const target = () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })

/** The glow round anything bright, from half size down, and then the final colour. The glow is from Embers. */
export class Post {
  private scene: WebGLRenderTarget
  private down = Array.from({ length: LEVELS }, target)
  private up = Array.from({ length: LEVELS - 1 }, target)
  private triangle: Mesh
  private flat = new OrthographicCamera()
  /** Turned off on a device that can't keep up. The thread has a soft edge of its own. */
  glow = true
  private shrink = pass(/* glsl */`
    uniform sampler2D uFrom; uniform vec2 uTexel; uniform float uFirst;
    vec3 at(vec2 o) { vec3 c = min(texture2D(uFrom, vUv + o * uTexel).rgb, 12.0); return uFirst > 0.5 ? c * smoothstep(0.55, 1.5, max(c.r, max(c.g, c.b))) : c; }
    void main() { gl_FragColor = vec4(at(vec2(0)) * 0.25 + (at(vec2(-1, -1)) + at(vec2(1, -1)) + at(vec2(-1, 1)) + at(vec2(1, 1))) * 0.1875, 1.0); }`,
    { uFrom: { value: null }, uTexel: { value: new Vector2() }, uFirst: { value: 0 } })
  private grow = pass(/* glsl */`
    uniform sampler2D uFrom, uAdd; uniform vec2 uTexel;
    vec3 at(float x, float y) { return texture2D(uFrom, vUv + vec2(x, y) * uTexel).rgb; }
    void main() { gl_FragColor = vec4(texture2D(uAdd, vUv).rgb + (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)) * 0.16667 + (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0)) * 0.08333, 1.0); }`,
    { uFrom: { value: null }, uAdd: { value: null }, uTexel: { value: new Vector2() } })
  private finish = pass(/* glsl */`
    uniform sampler2D uScene, uBloom; uniform float uTime, uDark, uAspect, uStrength;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = texture2D(uScene, vUv).rgb + texture2D(uBloom, vUv).rgb * uStrength;
      vec2 e = (vUv - 0.5) * vec2(min(1.0, uAspect), min(1.0, 1.0 / uAspect)); c *= 1.0 - dot(e, e) * 0.9;
      c *= uDark * 0.92;
      c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0); // ACES
      c = pow(c, vec3(1.0 / 2.2)) + (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.012; // hides banding in the haze
      gl_FragColor = vec4(c, 1.0);
    }`, { uScene: { value: null }, uBloom: { value: null }, uTime: shared.uTime, uDark: { value: 1 }, uAspect: { value: 1 }, uStrength: { value: 0 } })

  constructor(samples: number) {
    this.scene = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples, minFilter: LinearFilter, magFilter: LinearFilter })
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
    this.triangle = new Mesh(g); this.triangle.frustumCulled = false
  }
  size(width: number, height: number) {
    const w = Math.max(1, Math.floor(width)), h = Math.max(1, Math.floor(height)), half = (n: number, by: number) => Math.max(1, Math.round(n / by))
    this.scene.setSize(w, h)
    for (const list of [this.down, this.up]) list.forEach((t, i) => t.setSize(half(w, 2 ** (i + 1)), half(h, 2 ** (i + 1))))
    this.finish.uniforms.uAspect!.value = w / h
  }
  private run(renderer: WebGLRenderer, material: ShaderMaterial, to: WebGLRenderTarget | null) { this.triangle.material = material; renderer.setRenderTarget(to); renderer.render(this.triangle, this.flat) }

  /** `dark` fades the whole picture: 1 is normal and 0 is black. */
  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, dark = 1) {
    renderer.toneMapping = NoToneMapping
    renderer.setRenderTarget(this.scene); renderer.clear(); renderer.render(scene, camera)
    const u = this.finish.uniforms; u.uScene!.value = this.scene.texture; u.uDark!.value = dark; u.uStrength!.value = this.glow ? 0.16 : 0
    if (this.glow) {
      let from = this.scene
      this.down.forEach((to, i) => { const s = this.shrink.uniforms; s.uFrom!.value = from.texture; s.uTexel!.value.set(1 / from.width, 1 / from.height); s.uFirst!.value = i ? 0 : 1; this.run(renderer, this.shrink, to); from = to })
      for (let i = LEVELS - 2; i >= 0; i--) { const s = this.grow.uniforms, to = this.up[i]!; s.uFrom!.value = from.texture; s.uAdd!.value = this.down[i]!.texture; s.uTexel!.value.set(1 / from.width, 1 / from.height); this.run(renderer, this.grow, to); from = to }
      u.uBloom!.value = from.texture
    }
    this.run(renderer, this.finish, null)
  }
  dispose() { for (const t of [this.scene, ...this.down, ...this.up]) t.dispose(); for (const m of [this.shrink, this.grow, this.finish]) m.dispose() }
}
