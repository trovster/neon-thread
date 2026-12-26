import { Color } from 'three'
import { DISTRICTS, district, tunnel } from '../sim/City.ts'
import { lerp, smooth } from '../sim/Noise.ts'

const COLOURS = ['lo', 'mid', 'hi', 'wall', 'warm', 'cold', 'rim', 'glow'] as const
const NUMBERS = ['horizon', 'fog', 'lit', 'dim', 'roof'] as const
type Tint = typeof COLOURS[number]
type Amount = typeof NUMBERS[number]
/** The sky below, at and above the horizon; the walls, their two kinds of window and their lit edges; and the light on the ship. */
export type Palette = Record<Tint, Color> & Record<Amount, number>
const palette = (colours: Record<Tint, string>, numbers: Partial<Record<Amount, number>> = {}): Palette => ({
  ...Object.fromEntries(COLOURS.map(k => [k, new Color(colours[k])])) as Record<Tint, Color>, horizon: 0.08, fog: 0.0024, lit: 0.3, dim: 1, roof: 0, ...numbers,
})

/** In the order of `DISTRICTS`. */
const PALETTES = [
  palette({ lo: '#2a0d3a', mid: '#e0546a', hi: '#57154e', wall: '#14122b', warm: '#ffb27a', cold: '#5fe0ff', rim: '#ff4f8a', glow: '#ffb0a0' }, { horizon: 0.1 }),
  palette({ lo: '#040a1e', mid: '#2b6fd6', hi: '#071033', wall: '#0a1430', warm: '#e8f4ff', cold: '#7cc4ff', rim: '#4f9fff', glow: '#a8d0ff' }, { horizon: 0.02, lit: 0.36 }),
  palette({ lo: '#1a0733', mid: '#8a2fd0', hi: '#240a48', wall: '#170a2e', warm: '#ff8ad8', cold: '#7dffb0', rim: '#ff3f9e', glow: '#e0a8ff' }),
  palette({ lo: '#2a0d08', mid: '#ff7a2f', hi: '#54180f', wall: '#1c0d12', warm: '#ffc06a', cold: '#ff6a3a', rim: '#ffb23f', glow: '#ffc090' }, { horizon: 0.12, lit: 0.22 }),
  palette({ lo: '#03141a', mid: '#20c7b4', hi: '#07384a', wall: '#04141c', warm: '#ffe08a', cold: '#9ff5ea', rim: '#ffd24a', glow: '#b8fff2' }, { lit: 0.36 }),
]
/** The colours of the signs in each. */
export const SIGNS = [['#35d6ff', '#35d6ff', '#ff3f9e', '#ffb23f'], ['#ffffff', '#4fb8ff', '#9fdcff'], ['#ff3f9e', '#7dff9a', '#ff7ad0', '#4dffd0'], ['#ffb23f', '#ff7a2f', '#ffd27a'], ['#ffd24a', '#ffe9a0', '#4dffe0']].map(l => l.map(c => new Color(c)))
/** The city from above, at the end of a run: all blue, so that the thread is the only warm thing in it. */
export const ABOVE = palette({ lo: '#060b1c', mid: '#0b1838', hi: '#0b1838', wall: '#10224a', warm: '#4f8fe0', cold: '#ffb07a', rim: '#2f6cc8', glow: '#a8c8ff' }, { horizon: 0, fog: 0.00016, lit: 0.05, dim: 1.1, roof: 0.55 })
if (PALETTES.length !== DISTRICTS.length) throw new Error('A palette for each district')

/** What every material shares. */
export const shared = {
  uTime: { value: 0 }, uShip: { value: 0 },
  uLo: { value: new Color() }, uMid: { value: new Color() }, uHi: { value: new Color() }, uWall: { value: new Color() }, uWarm: { value: new Color() }, uCold: { value: new Color() }, uRim: { value: new Color() }, uGlow: { value: new Color() },
  uHorizon: { value: 0 }, uFog: { value: 0 }, uLit: { value: 0 }, uDim: { value: 1 }, uRoof: { value: 0 },
}
const COLOUR_OF = { lo: shared.uLo, mid: shared.uMid, hi: shared.uHi, wall: shared.uWall, warm: shared.uWarm, cold: shared.uCold, rim: shared.uRim, glow: shared.uGlow }
const NUMBER_OF = { horizon: shared.uHorizon, fog: shared.uFog, lit: shared.uLit, dim: shared.uDim, roof: shared.uRoof }
const blend = (a: Palette, b: Palette, t: number) => { for (const k of COLOURS) COLOUR_OF[k].value.lerpColors(a[k], b[k], t); for (const k of NUMBERS) NUMBER_OF[k].value = lerp(a[k], b[k], t) }
/** The colours at `s`. They change over inside the tunnel of light. */
export function paint(s: number) { const { n } = district(s), into = tunnel(s); blend(PALETTES[(n + PALETTES.length - 1) % PALETTES.length]!, PALETTES[n]!, into ? smooth(0.1, 0.8, into) : 1) }
export const paintAbove = () => blend(ABOVE, ABOVE, 0)

/** GLSL: the sky's colour in a direction, and how much of it hides something `v` away. */
export const SKY = /* glsl */`
  uniform vec3 uLo, uMid, uHi; uniform float uHorizon, uFog;
  vec3 sky(vec3 d) { float y = d.y; return y < uHorizon ? mix(uLo, uMid, smoothstep(uHorizon - 0.42, uHorizon, y)) : mix(uMid, uHi, smoothstep(uHorizon, uHorizon + 0.55, y)); }
  float fogged(vec3 v) { float d = length(v); return max(1.0 - exp(-pow(d * uFog, 1.35)), smoothstep(740.0, 880.0, d) * step(0.001, uFog)); }`
