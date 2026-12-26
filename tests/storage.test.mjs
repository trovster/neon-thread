import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { modules } from './harness.mjs'

let saved = {}
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => saved[k] ?? null, setItem: (k, v) => { saved[k] = v } } })
const { server, result: [{ readProfile, saveProfile, seedOf, today }] } = await modules(['game/Storage'])
after(() => server.close())
beforeEach(() => { saved = {} })
const fresh = { best: [0, 0, 0, 0, 0], daily: { day: '', best: 0 }, reached: 0, mode: 'free', from: 0, thread: 0, boosted: false }

test('starts fresh, and remembers', () => {
  assert.deepEqual(readProfile(), fresh)
  const p = { ...fresh, best: [4200.5, 0, 900, 0, 0], reached: 2, from: 2, thread: 1, mode: 'daily', daily: { day: '2026-12-26', best: 50 }, boosted: true }
  saveProfile(p); assert.deepEqual(readProfile(), p)
})
test('nonsense starts fresh', () => {
  for (const text of ['', '{', 'null', '7', '[]', '{"best":7,"reached":"x","daily":null,"from":-3,"thread":1e9,"mode":"?"}', '{"best":[null,-5,"9"],"reached":-1}']) { saved['nt:profile'] = text; assert.deepEqual(readProfile(), fresh, text) }
})
test("can't start further in than you've reached", () => { saved['nt:profile'] = '{"reached":1,"from":4,"thread":4}'; const { from, thread } = readProfile(); assert.deepEqual([from, thread], [1, 1]) })
test('no storage at all is fine', () => {
  const kept = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('denied') } })
  assert.deepEqual(readProfile(), fresh); saveProfile(fresh); Object.defineProperty(globalThis, 'localStorage', kept)
})
test("a day's seed is the same for everyone, and new the next day", () => {
  assert.equal(today(new Date(2026, 0, 5)), '2026-01-05'); assert.equal(seedOf('2026-01-05'), seedOf('2026-01-05')); assert.notEqual(seedOf('2026-01-05'), seedOf('2026-01-06'))
  assert.ok(Number.isSafeInteger(seedOf('2026-01-05')))
})
