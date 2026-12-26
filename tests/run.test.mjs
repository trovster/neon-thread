import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'

const { server, result: [{ Run, BOOST, FILL, LIVES, NEAR, WORTH }, { Flight, STEP }, { pilot }, { SIDE, EDGE, ROW, START, solid, slid }] } = await modules(['sim/Run', 'sim/Flight', 'sim/Pilot', 'sim/City'])
after(() => server.close())
/** A city with nothing in it but what you put there. */
const bare = (blocks = [], start = 0) => { const run = new Run(1, start); run.city.row = i => blocks.filter(b => Math.floor(b.s0 / ROW) === i); run.flight.x = 0; return run }
const wall = (s0, x = 0, w = 10, more = {}) => ({ kind: 'tower', x, w, s0, s1: s0 + 20, y: 0, h: 80, seed: 0.5, ...more })
const fly = (run, seconds, steer = 0) => { const seen = []; for (let t = 0; t < seconds; t += STEP) { run.step(steer); seen.push(...run.take()) } return seen }

test('full lock takes a quarter of a second, and a fifth to straighten up', () => {
  const f = new Flight(); let n = 0
  while (f.vx < SIDE) { f.step(1); n++ } assert.ok(Math.abs(n * STEP - 0.25) < 0.02, `${n * STEP}`)
  n = 0; while (f.vx > 0) { f.step(0); n++ } assert.ok(Math.abs(n * STEP - 0.2) < 0.02, `${n * STEP}`)
})
test('the edge of the city turns you back without a hit', () => { const run = bare(); fly(run, 20, 1); assert.ok(run.flight.x < EDGE - 4 && run.lives === LIVES) })
test('the pilot flies 30 km from the start of every district without a scratch', () => {
  for (const [n, start] of START.entries()) for (let seed = 1; seed <= 6; seed++) {
    const run = new Run(seed * 77 + n, start); let lives = LIVES
    while (run.flight.s < start + 30000) { run.step(pilot(run.city, run.flight)); assert.ok(run.lives >= lives, `seed ${seed}, district ${n}, ${run.flight.s.toFixed(0)} m`); lives = run.lives }
  }
})
test('each new district is worth a life, and starting in one is not', () => {
  for (const [n, start] of START.entries()) {
    const run = new Run(5, start), seen = []; run.step(0); assert.equal(run.lives, LIVES)
    while (run.flight.s < start + 19100) { run.step(pilot(run.city, run.flight)); for (const m of run.take()) if (m.kind === 'district') seen.push(m.n) }
    assert.deepEqual(seen, [1, 2, 3, 4, 5].map(k => (n + k) % 5)); assert.equal(run.lives, LIVES + 5)
  }
})
test('the same steering gives the same run', () => {
  const go = () => { const run = new Run(9), seen = []; for (let i = 0; i < 120 * 40; i++) { if (i % 600 === 0) run.fire(); run.step(Math.sin(i / 70)); seen.push(...run.take().map(m => m.kind)) } return [run.flight.s, run.flight.x, run.lives, run.beads, seen] }
  assert.deepEqual(go(), go())
})
test('a hit takes one life, however long you are in the tower, and the third ends the run', () => {
  const run = bare([wall(200), wall(500), wall(800)])
  const seen = fly(run, 14)
  assert.deepEqual(seen.filter(m => ['hit', 'over', 'break'].includes(m.kind)).map(m => m.kind), ['hit', 'hit', 'over'])
  assert.equal(run.lives, 0); assert.ok(run.over); const { s } = run.flight; fly(run, 1); assert.equal(run.flight.s, s)
})
test('straight after a hit, nothing else can touch you', () => {
  const run = bare([wall(200), wall(240), wall(280)]); fly(run, 5)
  assert.equal(run.lives, LIVES - 1)
})
test('at full boost, not even a thin sign can slip between two steps', () => {
  for (let offset = 0; offset < 3; offset += 0.13) { const sign = { ...wall(24200 + offset, 0, 5), kind: 'sign', s1: 24201.2 + offset }, run = bare([sign], 24000); run.flight.pace = 1.6; run.boosting = 0; fly(run, 1); assert.ok(sign.broken, `${offset}`) }
})
test('threading a gap fills the boost and ten in a row make a stitch, but not while nothing can hit you', () => {
  const blocks = Array.from({ length: 30 }, (_, k) => wall(200 + k * 80, 8.6)), run = bare(blocks) // 2 m from the wall
  let seen = fly(run, 4); const near = seen.filter(m => m.kind === 'near'); assert.ok(near.length >= 1 && near[0].side === 1 && Math.abs(near[0].gap - 2) < 0.01)
  assert.equal(run.fire(), false, 'not until it is full')
  while (run.boost < 1 && run.time < 60) seen.push(...fly(run, 0.1))
  assert.equal(run.beads, Math.round(1 / FILL)); assert.equal(seen.filter(m => m.kind === 'full').length, 1)
  assert.equal(run.fire(), true); assert.equal(run.fire(), false); const { beads } = run
  fly(run, 1); assert.equal(run.beads, beads)
  run.boosting = -1; run.safe = 0; seen = []; while (run.beads < 10 && run.time < 60) seen.push(...fly(run, 0.1)); assert.equal(run.stitches, 1); assert.equal(seen.filter(m => m.kind === 'stitch').length, 1); assert.ok(run.score > run.flight.s + WORTH - 1)
})
test('further out than that is only a building going by', () => { const seen = fly(bare([wall(200, 5 + 1.6 + NEAR + 0.1)]), 4); assert.deepEqual(seen.map(m => m.kind), ['pass']) })
test('a boost breaks whatever is in the way, and ends in the clear', () => {
  for (let seed = 1; seed < 60; seed++) {
    const run = new Run(seed, 5000); while (run.flight.s < 5600) run.step(pilot(run.city, run.flight))
    run.boost = 1; run.take(); assert.ok(run.fire())
    let t = 0; while (run.boosting >= 0) { run.step(0); t += STEP }
    assert.ok(t >= BOOST - STEP && t < BOOST + 1.3); assert.equal(run.lives, LIVES)
    const { x, s } = run.flight; if (t < BOOST + 1.2) for (let i = Math.floor(s / ROW); i <= Math.floor((s + 60) / ROW); i++) for (const b of run.city.row(i)) if (solid(b) && !b.broken && b.s0 > s && b.s0 < s + 60) assert.ok(Math.abs(b.x + slid(b, s) - x) > b.w / 2 + 1.6)
    fly(run, 0.7); assert.equal(run.lives, LIVES, `seed ${seed}`)
  }
})
