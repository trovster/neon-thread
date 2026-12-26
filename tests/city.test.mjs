import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'

const { server, result: [{ City, DISTRICTS, LAP, NARROW, HALF, ROW, SIDE, START, district, slid, solid, speedAt, tunnel }] } = await modules(['sim/City'])
after(() => server.close())
const SEEDS = 500, LONG = 30000

test('every city has a way through: nothing solid ever stands on the safe line, wherever it has slid to', () => {
  let narrowest = Infinity
  for (let seed = 0; seed < SEEDS; seed++) {
    const city = new City(seed)
    for (let i = 0; i < LONG / ROW; i++) for (const b of city.row(i)) {
      if (!solid(b)) continue
      const far = b.slide?.far ?? 0
      for (const s of [b.s0, (b.s0 + b.s1) / 2, b.s1]) {
        const room = Math.abs(b.x - city.line(s)) - b.w / 2 - far
        if (room < narrowest) narrowest = room
        assert.ok(room >= NARROW / 2, `seed ${seed}, ${s.toFixed(0)} m: a ${b.kind} leaves ${room.toFixed(2)} m`)
      }
    }
  }
  assert.ok(narrowest < 4, 'the needles are supposed to be tight')
})
test('the safe line never asks for more turning than the ship has', () => {
  for (let seed = 0; seed < SEEDS; seed++) {
    const city = new City(seed)
    for (let s = 0; s < LONG; s += 10) {
      const v = speedAt(s), across = Math.abs(city.line(s + 1) - city.line(s)) * v, turn = Math.abs(city.line(s + 10) - 2 * city.line(s) + city.line(Math.max(0, s - 10))) / 100 * v * v
      assert.ok(across < SIDE * 0.7 && turn < SIDE / 0.25, `seed ${seed}, ${s} m: ${across.toFixed(0)} m/s, ${turn.toFixed(0)} m/s²`)
    }
  }
})
test('two towers side by side never leave a gap that only looks wide enough', () => {
  for (let seed = 0; seed < 60; seed++) {
    const city = new City(seed)
    for (let i = 0; i < LONG / ROW; i++) {
      const walls = city.row(i).filter(b => b.kind === 'tower').sort((a, b) => a.x - b.x)
      walls.slice(1).forEach((b, k) => { const a = walls[k], gap = b.x - b.w / 2 - a.x - a.w / 2 - (a.slide?.far ?? 0) - (b.slide?.far ?? 0); assert.ok(gap < 1e-6 || gap >= NARROW, `seed ${seed}, row ${i}: ${gap.toFixed(2)} m`) })
    }
  }
})
test('a tower slides slowly, and only where it is meant to', () => {
  const city = new City(3); let seen = 0
  for (let i = 0; i < LAP / ROW; i++) for (const b of city.row(i)) if (b.slide) {
    seen++; assert.ok(district(i * ROW).n >= 3)
    for (let s = b.s0 - 900; s < b.s0; s += 7) assert.ok(Math.abs(slid(b, s + 1) - slid(b, s)) * speedAt(s) < 12.5)
  }
  assert.ok(seen > 5)
})
test('districts come round again, each after two seconds of light with nothing in it', () => {
  assert.equal(LAP, 19000)
  const city = new City(8)
  for (const [n, start] of [...START, ...START.map(s => s + LAP)].entries()) {
    const d = district(start + 1); assert.equal(d.n, n % DISTRICTS.length); assert.equal(d.start, start)
    if (!start) { assert.equal(tunnel(1), 0); continue }
    let s = start; while (tunnel(s)) { assert.equal(city.row(Math.floor(s / ROW)).length, 0); s += ROW }
    const seconds = (s - start) / speedAt(start); assert.ok(seconds >= 2 && seconds < 2.7, `${seconds}`)
  }
})
test('the same seed is the same city, in whatever order you look at it', () => {
  const a = new City(41), b = new City(41); for (let i = 200; i >= 0; i--) b.row(i)
  for (let i = 0; i <= 200; i++) assert.deepEqual(a.row(i), b.row(i))
  assert.notDeepEqual(new City(42).row(60), a.row(60)); assert.deepEqual(a.beyond(9), b.beyond(9))
  assert.ok(HALF > 1)
})
