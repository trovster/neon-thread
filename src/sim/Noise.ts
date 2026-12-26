export const TAU = Math.PI * 2
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** The share of the way to a target that something easing at `rate` covers in `dt` seconds. */
export const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

export function mulberry32(seed: number) {
  return () => {
    let t = seed += 0x6D2B79F5
    t = Math.imul(t ^ t >>> 15, t | 1)
    t ^= t + Math.imul(t ^ t >>> 7, t | 61)
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
/** Random numbers that belong to one spot, so it doesn't matter in which order spots are visited. */
export function spot(x: number, z: number, seed: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ seed
  h = Math.imul(h ^ h >>> 13, 1274126177)
  return mulberry32(h ^ h >>> 16)
}
