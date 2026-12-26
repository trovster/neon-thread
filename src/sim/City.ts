import { clamp, lerp, mulberry32, smooth, spot } from './Noise.ts'

/** Metres. A row of buildings every 40, in plots 12 wide, out to 120 either side. */
export const ROW = 40
export const PLOT = 12
export const EDGE = 120
/** How far the city can be seen to either side. Nothing past `EDGE` can be reached. */
export const FAR = 420
/** Half the ship, as far as a wall is concerned. The wing tips are forgiven. */
export const HALF = 1.6
/** As fast as the ship goes sideways, in m/s. */
export const SIDE = 55
/** The narrowest gap that isn't a wall: one and a half ships. */
export const NARROW = HALF * 3
/** Where it reaches full speed. */
export const TOP = 14000

export const DISTRICTS = [
  { name: 'Lower Docks', length: 2000 }, { name: 'Glass Mile', length: 3000 }, { name: 'Night Market', length: 4000 },
  { name: 'The Foundry', length: 5000 }, { name: 'Skyline', length: 5000 },
] as const
/** They come round again after Skyline. */
export const LAP = DISTRICTS.reduce((sum, d) => sum + d.length, 0)
export const START = DISTRICTS.map((_, n) => DISTRICTS.slice(0, n).reduce((sum, d) => sum + d.length, 0))

export const speedAt = (s: number) => lerp(70, 150, clamp(s / TOP, 0, 1))
/** Which district `s` is in, and how far into it. */
export function district(s: number) {
  const lap = Math.max(0, Math.floor(s / LAP))
  let into = s - lap * LAP, n = 0
  while (n < DISTRICTS.length - 1 && into >= DISTRICTS[n]!.length) into -= DISTRICTS[n++]!.length
  return { n, lap, into, start: s - into }
}
/** Two seconds of light between one district and the next, in rows. */
const tunnelRows = (start: number) => start <= 0 ? 0 : Math.ceil(2 * speedAt(start) / ROW)
/** 0 outside a tunnel, otherwise how far through it: just over 0, to 1. */
export function tunnel(s: number) {
  const { into, start } = district(s), long = tunnelRows(start) * ROW
  return into < long ? Math.max(1e-6, into / long) : 0
}

/** A tower or a sign can be hit. A roof is below you and a span is above. */
export type Kind = 'tower' | 'roof' | 'sign' | 'span'
export interface Block {
  kind: Kind
  /** The middle, and how wide. */
  x: number; w: number
  s0: number; s1: number
  /** The bottom, and how tall. */
  y: number; h: number
  seed: number
  /** Slides from side to side as you come up to it. */
  slide?: { far: number; phase: number; rate: number }
  /** You went through it. */
  broken?: boolean
  /** The closest you've been to it, once you're alongside. */
  near?: number
  passed?: boolean
}
export const solid = (b: Block) => b.kind === 'tower' || b.kind === 'sign'
/** How far a block has slid when the ship is at `s`. It goes by distance, not time, so a city is always the same. */
export const slid = (b: Block, s: number) => b.slide ? b.slide.far * Math.sin(b.slide.phase + (b.s0 - s) * b.slide.rate) : 0

type Piece = 'clear' | 'street' | 'canyon' | 'post' | 'needle' | 'arch' | 'bridge' | 'tunnel'
/** The safe line goes from x0 to x1 over these rows, and nothing stands within `half` of it. */
interface Move { i0: number; i1: number; x0: number; x1: number; half: number; piece: Piece }

/** How often each district uses each set piece. */
const MIX: Record<'street' | 'canyon' | 'slalom' | 'needle' | 'arch' | 'bridge', readonly number[]> = {
  street: [6, 3, 3, 4, 2], canyon: [0.8, 4, 1, 0.5, 2], slalom: [0.6, 1, 3, 1.5, 2], needle: [0, 1, 1, 2, 2], arch: [1.5, 0.5, 1, 1, 1], bridge: [1.5, 1.5, 1, 1.5, 1],
}
/** The line stays this far inside the edge. */
const INSIDE = EDGE - 34

/**
 * An endless city, built row by row from a seed. It draws a safe line first, which never asks for more turning than the ship has, and
 * then builds round it. So there is always a way through.
 */
export class City {
  readonly seed: number
  private random: () => number
  private moves: Move[] = [{ i0: 0, i1: 7, x0: 0, x1: 0, half: 30, piece: 'clear' }]
  /** Which move each row is in. */
  private row2move: number[] = Array<number>(7).fill(0)
  private rows: Block[][] = []
  constructor(seed: number) { this.seed = seed >>> 0; this.random = mulberry32(this.seed ^ 0x5eed) }

  private move(i: number) {
    while (i >= this.row2move.length) this.plan()
    return this.moves[this.row2move[Math.max(0, i)]!]!
  }
  /** The middle of the safe line. */
  line(s: number) { const m = this.move(Math.floor(s / ROW)); return lerp(m.x0, m.x1, smooth(m.i0 * ROW, m.i1 * ROW, s)) }
  /** Half the width that is kept clear round it. */
  clear(s: number) { return this.move(Math.floor(s / ROW)).half }

  // ---- The line

  /** The furthest the line may move sideways in so many rows: under two thirds of what the ship can do. */
  private reach(rows: number, s: number) {
    const long = rows * ROW, v = speedAt(s + long)
    return Math.min(0.62 * SIDE * long / (1.5 * v), 120 * long ** 2 / (6 * v ** 2))
  }
  /** Adds one bend. `share` is how much of the possible reach it uses. It stops short at the end of a district. */
  private bend(piece: Piece, rows: number, half: number, share: number) {
    const last = this.moves.at(-1)!, i0 = last.i1, s = i0 * ROW, d = district(s), left = (d.start + DISTRICTS[d.n]!.length - s) / ROW
    if (piece !== 'tunnel' && this.moves.length > 1 && last.piece !== 'tunnel' && district(s - 1).start !== d.start) return // the next district starts with its tunnel
    const n = Math.min(rows, left)
    this.moves.push({ i0, i1: i0 + n, x0: last.x1, x1: clamp(last.x1 + share * this.reach(n, s), -INSIDE, INSIDE), half, piece })
    for (let i = 0; i < n; i++) this.row2move.push(this.moves.length - 1)
  }
  /** Adds the next set piece. */
  private plan() {
    const r = this.random, last = this.moves.at(-1)!, s = last.i1 * ROW, d = district(s), hard = clamp(s / TOP, 0, 1), base = lerp(15, 9, hard)
    if (d.into === 0 && s > 0) return this.bend('tunnel', tunnelRows(s), 40, 0)
    // More likely to turn back the further out it is.
    const way = () => r() < 0.5 + last.x1 / INSIDE / 2 ? -1 : 1
    const names = Object.keys(MIX) as (keyof typeof MIX)[]
    let pick = r() * names.reduce((sum, k) => sum + MIX[k][d.n]!, 0)
    const piece = names.find(k => (pick -= MIX[k][d.n]!) < 0) ?? 'street'
    if (piece === 'street') this.bend('street', 2 + Math.floor(r() * 5), base * lerp(0.8, 1.35, r()), way() * lerp(0.45, 1, r()))
    else if (piece === 'canyon') { const half = lerp(13, 8.5, hard); for (let k = 3 + Math.floor(r() * 3); k--;) this.bend('canyon', 2 + Math.floor(r() * 3), half, (r() < 0.5 + this.moves.at(-1)!.x1 / INSIDE / 2 ? -1 : 1) * lerp(0.2, 0.85, r())) }
    else if (piece === 'slalom') {
      let rows = 2, to = way(); while (this.reach(rows, s) < 17) rows++
      for (let k = 4 + Math.floor(r() * 3); k--; to = -to) this.bend('post', rows, lerp(6.5, 5, hard), to * 0.95)
    } else if (piece === 'needle') { this.bend('street', 2, base, way() * 0.4); this.bend('needle', 2, lerp(3.9, 3.2, hard), 0); this.bend('clear', 1, base, 0) }
    else { this.bend(piece, 3, piece === 'arch' ? lerp(10, 7, hard) : base, way() * 0.3); this.bend('street', 1, base, 0) }
  }

  // ---- The buildings

  row(i: number) { return this.rows[i] ??= i < 0 ? [] : this.build(i) }
  private build(i: number): Block[] {
    const m = this.move(i), at = i * ROW, blocks: Block[] = []
    if (m.piece === 'tunnel') return blocks
    const r = spot(i, 1, this.seed), hard = clamp(at / TOP, 0, 1), { n } = district(at)
    const put = (kind: Kind, a: number, b: number, s0: number, s1: number, h: number, y = 0) => { const block: Block = { kind, x: (a + b) / 2, w: b - a, s0, s1, y, h, seed: r() }; blocks.push(block); return block }
    /** What has to stay clear between two distances. A bend never doubles back, so its ends are its limits. */
    const zone = (s0: number, s1: number) => { const a = this.line(s0), b = this.line(Math.min(s1, m.i1 * ROW - 0.01)); return [Math.min(a, b) - m.half, Math.max(a, b) + m.half] as const }
    const tall = () => 48 + r() ** 2 * 150
    /** Puts a tower against the clear zone, on one side of it. `off` moves it further away. */
    const beside = (side: number, w: number, s0: number, s1: number, h: number, off = 0) => { const [a, b] = zone(s0, s1); return side < 0 ? put('tower', a - off - w, a - off, s0, s1, h) : put('tower', b + off, b + off + w, s0, s1, h) }
    const last = i === m.i1 - 1, middle = i === m.i0 + 1

    if (m.piece === 'canyon') for (const side of [-1, 1]) { const s0 = at + r() * 6; beside(side, 14 + r() * 8, s0, s0 + 26 + r() * 6, 70 + r() * 120, r() * 1.4) }
    else if (m.piece === 'post' && last) beside(m.x1 > m.x0 ? -1 : 1, 16 + r() * 7, at + 21, at + 37, tall())
    else if (m.piece === 'needle' && last) for (const side of [-1, 1]) beside(side, 24, at + 10, at + 28, 90 + r() * 70)
    else if ((m.piece === 'arch' || m.piece === 'bridge') && middle) {
      const arch = m.piece === 'arch', h = 60 + r() * 60, y = arch ? 39 : 44 + r() * 8, s0 = at + 12, s1 = at + (arch ? 26 : 32)
      const a = beside(-1, 12, s0, s1, arch ? y + 11 : h), b = beside(1, 12, s0, s1, arch ? y + 11 : h)
      put('span', a.x + a.w / 2, b.x - b.w / 2, s0 + (arch ? 0 : 6), s1 - (arch ? 0 : 6), arch ? 11 : 6, y)
    } else if (m.piece === 'street') {
      const side = r() < 0.5 ? -1 : 1, what = r()
      if (what < [0, 0, 0, 0.26, 0.16][n]!) { // slides, but never into the clear zone
        const far = 6 + r() * 4, w = 9 + r() * 4, b = beside(side, w, at + 8, at + 24, tall(), far + 0.6)
        b.slide = { far, phase: r() * 6.283, rate: 12 / far / speedAt(at) }
      } else if (n === 2 && what < 0.36 || n === 4 && what > 0.8) { // a sign that sticks out over the way
        const w = 4 + r() * 4, b = beside(side, 11, at + 10, at + 30, tall(), w + 0.4), x = b.x - side * b.w / 2
        put('sign', Math.min(x, x - side * w), Math.max(x, x - side * w), at + 13, at + 14.2, 27, 14)
      } else if (what < lerp(0.62, 0.85, hard)) beside(side, 9 + r() * 5, at + 6 + r() * 6, at + 22 + r() * 14, tall(), r() * 1.6)
    }

    // Everything else. The street winds through the city, so towers are further apart near the line.
    const taken = blocks.filter(solid).map(b => { const more = b.slide ? b.slide.far + NARROW : 0; return [b.x - b.w / 2 - more, b.x + b.w / 2 + more] as const })
    const near = lerp(0.01, 0.045, hard), far = m.piece === 'canyon' ? 0.62 : lerp(0.2, 0.32, hard)
    for (let a = -EDGE; a < EDGE; a += PLOT) {
      const slack = r() * 3.4, w = PLOT - slack, x0 = a + r() * slack, x1 = x0 + w, long = 15 + r() * 14, s0 = at + r() * (ROW - long - 1), s1 = s0 + long, pick = r()
      if (taken.some(([p, q]) => x1 > p && x0 < q)) continue
      const away = Math.abs((x0 + x1) / 2 - this.line(at + ROW / 2)) - m.half
      if (pick < lerp(near, far, smooth(8, 66, away)) && m.piece !== 'clear') {
        const [p, q] = zone(s0, s1), left = Math.min(x1, p), right = Math.max(x0, q)
        // What doesn't fit beside the clear zone is cut off, unless there'd be nothing worth keeping.
        const [t0, t1] = x1 <= p || x0 >= q ? [x0, x1] : left - x0 > x1 - right ? [x0, left] : [right, x1]
        if (t1 - t0 >= 5) { put('tower', t0, t1, s0, s1, tall()); continue }
      }
      // The street itself is open down to the road, so that you can see where it goes.
      if (pick > 0.2 && away > -m.half + 13) put('roof', x0, x1, s0, s1, 4 + r() * 13)
    }
    // A gap you'd never fit through isn't left open.
    const walls = blocks.filter(b => b.kind === 'tower' && !b.slide).sort((a, b) => a.x - b.x)
    walls.forEach((b, k) => { const next = walls[k + 1]; if (!next) return; const gap = next.x - next.w / 2 - b.x - b.w / 2; if (gap > 0 && gap < NARROW + 0.4) { b.x += gap / 2; b.w += gap } })
    return blocks
  }

  /** The rest of the city, which can't be reached. `whole` fills the middle as well, for rows that were never built. */
  beyond(i: number, whole = false): Block[] {
    const r = spot(i, 2, this.seed), at = i * ROW, blocks: Block[] = [], wide = 24, line = this.line(at + ROW / 2)
    for (let a = -FAR; a < FAR; a += wide) {
      const w = 14 + r() * 9, x = a + w / 2 + r() * (wide - w), long = 20 + r() * 14, s0 = at + r() * (ROW - long), h = r() < 0.6 ? 40 + r() ** 2 * 190 : 6 + r() * 16, seed = r()
      const inside = Math.abs(x) - w / 2 < EDGE
      if (inside && (!whole || Math.abs(x - line) < 24)) continue
      blocks.push({ kind: h > 30 ? 'tower' : 'roof', x, w, s0, s1: s0 + long, y: 0, h, seed })
    }
    return blocks
  }
}
