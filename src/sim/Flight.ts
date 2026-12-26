import { EDGE, SIDE, speedAt } from './City.ts'
import { clamp, ease } from './Noise.ts'

/** The simulation runs at 120 steps a second. */
export const STEP = 1 / 120
/** Sideways, in m/s²: full lock in a quarter of a second, and straight again in a fifth. */
const TURN = SIDE / 0.25
const STOP = SIDE / 0.2
/** The furthest over it leans, in radians. Only for looks. */
export const LEAN = Math.PI / 3
/** The city's edge pushes back over this many metres. */
const SOFT = 12

/** The ship: how far along, how far across, and how fast it's going sideways. */
export class Flight {
  x: number
  s: number
  vx = 0
  bank = 0
  /** Times the usual speed. */
  pace = 1
  constructor(s = 0, x = 0) { this.s = s; this.x = x }
  /** Forwards, in m/s. */
  get speed() { return speedAt(this.s) * this.pace }
  /** `steer` is -1 for hard left and 1 for hard right. */
  step(steer: number) {
    let to = clamp(steer, -1, 1) * SIDE
    const room = EDGE - 6 - Math.abs(this.x)
    if (to * this.x > 0) to *= clamp(room / SOFT, 0, 1)
    const slowing = to * this.vx < 0 || Math.abs(to) < Math.abs(this.vx), most = (slowing ? STOP : TURN) * STEP
    this.vx += clamp(to - this.vx, -most, most)
    this.x += this.vx * STEP; this.s += this.speed * STEP
    this.bank += (this.vx / SIDE * LEAN - this.bank) * ease(11, STEP)
  }
}
