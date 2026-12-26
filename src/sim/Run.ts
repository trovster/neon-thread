import { City, HALF, ROW, district, slid, solid, speedAt } from './City.ts'
import type { Block } from './City.ts'
import { Flight, STEP } from './Flight.ts'
import { ease } from './Noise.ts'

/** To start with. Each new district is worth another. */
export const LIVES = 3
/** Metres from the side of the ship to a wall that count as threading it. */
export const NEAR = 3
/** How much of the boost each one fills. */
export const FILL = 1 / 5
/** This many in a row is a stitch, and worth this many metres. */
export const STITCH = 10
export const WORTH = 500
/** Seconds of boost, and how much faster it is. */
export const BOOST = 3
const FASTER = 1.6
/** It can run on this much longer, until the way ahead is clear. */
const OVERRUN = 1.2
/** Seconds that nothing can hit you: after a hit, and after a boost. */
const SAFE = 1.5
const SAFE_AFTER = 0.8
/** How much of the ship is in front of its middle, and behind. */
const NOSE = 2
const TAIL = 2
/** Metres between points of the thread. */
const POINT = 4

/** One point of the thread. */
export interface Point { x: number; s: number; /** 0 to 1: how lately you threaded a gap. */ heat: number; /** You threaded one just here. */ bead: boolean }
export type Moment =
  | { kind: 'pass'; block: Block; side: number; gap: number }
  | { kind: 'near'; block: Block; side: number; gap: number; chain: number }
  | { kind: 'stitch' | 'full' | 'boost' | 'calm' }
  | { kind: 'hit' | 'over' | 'break'; block: Block }
  | { kind: 'district'; n: number; lap: number }

/** One go, from the first metre until you run out of lives. The same seed and the same steering always give the same run. */
export class Run {
  readonly city: City
  readonly flight: Flight
  readonly start: number
  lives = LIVES
  /** 0 to 1. It can only be used at 1. */
  boost = 0
  /** Seconds since the boost began, or -1. */
  boosting = -1
  /** Seconds left that nothing can hit you. */
  safe = 0
  beads = 0
  chain = 0
  stitches = 0
  heat = 0
  over = false
  /** Seconds flown, and seconds since it ended. */
  time = 0
  age = 0
  readonly path: Point[] = []
  private moments: Moment[] = []
  private place: number

  constructor(seed: number, start = 0) {
    this.city = new City(seed); this.start = start; this.flight = new Flight(start, this.city.line(start))
    this.place = district(start).start
    this.path.push({ x: this.flight.x, s: start, heat: 0, bead: false })
  }
  /** What you've flown, and what your stitches were worth. */
  get score() { return this.flight.s - this.start + this.stitches * WORTH }
  get untouchable() { return this.boosting >= 0 || this.safe > 0 }
  /** Everything that has happened since you last asked. */
  take() { return this.moments.splice(0) }

  /** Uses the boost, if it's full. */
  fire() {
    if (this.over || this.boost < 1 || this.boosting >= 0) return false
    this.boost = 0; this.boosting = 0; this.moments.push({ kind: 'boost' })
    return true
  }
  /** Whether nothing stands straight ahead for so many seconds. */
  private open(seconds: number) {
    const { x, s } = this.flight, to = s + speedAt(s) * FASTER * seconds
    for (let i = Math.floor(s / ROW); i <= Math.floor(to / ROW); i++) for (const b of this.city.row(i)) if (solid(b) && !b.broken && b.s1 > s && b.s0 < to && Math.abs(b.x + slid(b, s) - x) < b.w / 2 + HALF + 1) return false
    return true
  }

  step(steer: number) {
    if (this.over) { this.age += STEP; return }
    const { flight, city } = this
    this.time += STEP; this.safe = Math.max(0, this.safe - STEP); this.heat *= 1 - ease(0.7, STEP)
    if (this.boosting >= 0 && (this.boosting += STEP) >= BOOST && (this.boosting > BOOST + OVERRUN || this.open(0.8))) {
      this.boosting = -1; this.safe = Math.max(this.safe, SAFE_AFTER); this.moments.push({ kind: 'calm' })
    }
    flight.pace += ((this.boosting >= 0 ? FASTER : 1) - flight.pace) * ease(7, STEP)
    const from = flight.s
    flight.step(steer)
    const to = flight.s, { x } = flight
    for (let i = Math.max(0, Math.floor((from - TAIL) / ROW)); i <= Math.floor((to + NOSE) / ROW); i++) for (const b of city.row(i)) {
      if (b.broken || b.passed || !solid(b) || b.s0 >= to + NOSE) continue
      const off = x - b.x - slid(b, to), gap = Math.abs(off) - b.w / 2 - HALF, side = off > 0 ? -1 : 1
      if (b.s1 > from - TAIL) {
        if (gap <= 0) { this.touch(b); if (this.over) return }
        else b.near = Math.min(b.near ?? Infinity, gap)
      }
      if (b.s1 <= to - TAIL && !b.broken) {
        b.passed = true; const closest = b.near ?? gap
        this.moments.push({ kind: 'pass', block: b, side, gap: closest })
        if (closest < NEAR && !this.untouchable) this.thread(b, side, closest)
      }
    }
    const l = this.path.at(-1)!
    if (to - l.s >= POINT) this.path.push({ x, s: to, heat: this.heat, bead: false })
    const d = district(to)
    if (d.start !== this.place) { this.place = d.start; this.lives++; this.moments.push({ kind: 'district', n: d.n, lap: d.lap }) }
  }

  private thread(block: Block, side: number, gap: number) {
    this.beads++; this.chain++; this.heat = 1
    this.path.push({ x: this.flight.x, s: this.flight.s, heat: 1, bead: true })
    this.moments.push({ kind: 'near', block, side, gap, chain: this.chain })
    if (this.chain % STITCH === 0) { this.stitches++; this.moments.push({ kind: 'stitch' }) }
    const before = this.boost
    this.boost = this.boost + FILL > 0.999 ? 1 : this.boost + FILL // fifths don't quite add up to 1
    if (this.boost === 1 && before < 1) this.moments.push({ kind: 'full' })
  }
  private touch(block: Block) {
    block.broken = true
    if (this.untouchable) { this.moments.push({ kind: 'break', block }); return }
    this.lives--; this.boost = 0; this.chain = 0; this.heat = 0
    if (this.lives) { this.safe = SAFE; this.moments.push({ kind: 'hit', block }); return }
    this.over = true; this.path.push({ x: this.flight.x, s: this.flight.s, heat: 0, bead: false }); this.moments.push({ kind: 'over', block })
  }
}
