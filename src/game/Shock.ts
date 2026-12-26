import { AdditiveBlending, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, ShaderMaterial, TorusGeometry } from 'three'
import { smooth } from '../sim/Noise.ts'

/** The cone of air off the nose during a boost, and the ring it snaps into as the ship breaks through. */
export class Shock {
  readonly root = new Group()
  private cones: Mesh<CylinderGeometry, ShaderMaterial>[]
  private ring = new Mesh(new TorusGeometry(1, 0.007, 8, 160), new MeshBasicMaterial({ color: new Color('#d8f2ff').multiplyScalar(2), transparent: true, blending: AdditiveBlending, depthWrite: false }))
  constructor() {
    const cone = (radius: number, long: number, colour: string) => {
      // The point is at the nose, and it opens towards you.
      const g = new CylinderGeometry(0.02, radius, long, 96, 20, true).translate(0, -long / 2, 0).rotateX(-Math.PI / 2)
      return new Mesh(g, new ShaderMaterial({
        transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uTint: { value: new Color(colour) }, uSolid: { value: 0 }, uTime: { value: 0 } },
        vertexShader: 'varying vec3 vN, vV; varying vec2 vUv; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -p.xyz; vUv = uv; gl_Position = projectionMatrix * p; }',
        fragmentShader: /* glsl */`
          varying vec3 vN, vV; varying vec2 vUv; uniform vec3 uTint; uniform float uSolid, uTime;
          void main() {
            float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0), t = 1.0 - vUv.y, s = 0.72 + 0.28 * sin(vUv.x * 160.0 + sin(t * 14.0 - uTime * 9.0) * 2.0);
            gl_FragColor = vec4(uTint * (0.16 + f * 1.7) * s * uSolid * smoothstep(1.0, 0.35, t) * smoothstep(0.0, 0.04, t), 1.0);
          }`,
      }))
    }
    this.cones = [cone(4.6, 7.5, '#9fd4ff'), cone(2.5, 5.5, '#ff9ac8')]
    for (const c of this.cones) c.position.z = -3.4
    this.root.add(...this.cones, this.ring); this.root.visible = false; this.root.traverse(o => { o.renderOrder = 4 })
  }
  /** `t` is the seconds since the boost began, or -1. `left` is how much of it is to come. */
  update(t: number, left: number) {
    this.root.visible = t >= 0; if (t < 0) return
    // It gathers, snaps into the ring at a third of a second, and then trails for as long as the boost lasts.
    const solid = smooth(0, 0.3, t) * smooth(0, 0.3, left) * (t < 0.34 ? 1.5 : 0.62)
    this.cones.forEach((c, i) => { c.material.uniforms.uSolid!.value = solid * (i ? 0.55 : 1); c.material.uniforms.uTime!.value = t; c.scale.set(1, 1, 0.55 + 0.45 * smooth(0, 0.34, t)) })
    const k = (t - 0.3) / 0.75; this.ring.visible = k > 0 && k < 1
    if (this.ring.visible) { this.ring.scale.setScalar(1.5 + 13 * (1 - (1 - k) ** 3)); this.ring.position.z = 2 + k * 5; this.ring.material.opacity = (1 - k) ** 1.5 * 0.8 }
  }
}
