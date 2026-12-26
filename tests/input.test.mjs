import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { modules } from './harness.mjs'

const page = new EventTarget(), send = (to, type, props = {}) => { const e = new Event(type, { cancelable: true }); for (const [k, value] of Object.entries(props)) Object.defineProperty(e, k, { value }); to.dispatchEvent(e) }
Object.assign(globalThis, { addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page), document: new EventTarget(), HTMLButtonElement: class {} })
const { server, result: [{ Input, lean, roll, tipped }] } = await modules(['game/Input'])
after(() => server.close())
const near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`)

let pad, input, calls
beforeEach(() => {
  input?.dispose(); calls = []
  pad = Object.assign(new EventTarget(), { setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, width: 400 }) })
  input = new Input(pad, Object.fromEntries(['go', 'boost', 'pause', 'mute', 'drag', 'tilt'].map(k => [k, (...a) => calls.push([k, ...a].join(' '))])))
  input.flying = true
})
const down = (pointerId, clientX, timeStamp = 0) => send(pad, 'pointerdown', { pointerId, clientX, clientY: 500, button: 0, timeStamp })
const move = (pointerId, clientX) => send(pad, 'pointermove', { pointerId, clientX, clientY: 500 })
const up = (pointerId, timeStamp = 0, type = 'pointerup') => send(pad, type, { pointerId, timeStamp })
const key = (code, type = 'keydown') => send(page, type, { code })

test('holding a side turns that way, and letting go flies straight', () => {
  down(1, 350); assert.equal(input.steer, 1); up(1, 900); assert.equal(input.steer, 0)
  down(2, 60); assert.equal(input.steer, -1); up(2, 900, 'pointercancel'); assert.equal(input.steer, 0)
  assert.deepEqual(calls, [])
})
test('sliding eases off, and turning back is as quick after a long slide', () => {
  down(1, 350); move(1, 304); near(input.steer, 0); move(1, 258); near(input.steer, -1)
  move(1, 20); assert.equal(input.steer, -1); move(1, 66); near(input.steer, 0)
})
test('a press in the middle waits for the slide', () => { near(lean(200, 400), 0); near(lean(210, 400), 0.5); assert.equal(lean(230, 400), 1); assert.equal(lean(170, 400), -1) })
test('the newest finger steers, and the first takes over again', () => { down(1, 350); down(2, 60); assert.equal(input.steer, -1); up(2, 1000); assert.equal(input.steer, 1) })
test('only a quick tap with a second finger boosts', () => {
  down(1, 350, 0); up(1, 100); assert.deepEqual(calls, [])
  down(1, 350, 0); down(2, 60, 200); up(2, 300); assert.deepEqual(calls, ['boost'])
  down(3, 60, 400); up(3, 900); assert.deepEqual(calls, ['boost'])
})
test('away from the flying, a tap goes and a drag looks around', () => {
  input.flying = false
  down(1, 100); assert.equal(input.steer, 0); up(1, 100); assert.deepEqual(calls, ['go'])
  down(1, 100); move(1, 150); up(1, 200); assert.deepEqual(calls, ['go', 'drag 50 0'])
})
test('the last key down wins, and leaving the page lets go of everything', () => {
  key('ArrowLeft'); assert.equal(input.steer, -1); key('KeyD'); assert.equal(input.steer, 1); key('KeyD', 'keyup'); assert.equal(input.steer, -1)
  down(1, 350); send(page, 'blur'); assert.equal(input.steer, 0)
  key('Space'); key('Escape'); key('KeyM'); assert.deepEqual(calls, ['boost', 'pause', 'mute'])
})
test('tilt reads how far the right edge is down, whichever way up the screen is', () => {
  near(roll(0, 20), 20); near(roll(45, 0), 0); near(roll(20, 0, 90), 20); near(roll(20, 0, 270), -20)
  assert.equal(Math.abs(tipped(3)), 0); assert.equal(tipped(22), 1); assert.equal(tipped(-60), -1)
})
