import { DISTRICTS } from '../sim/City.ts'
import { clamp } from '../sim/Noise.ts'
import { THREADS } from './Thread.ts'

/** Everything it remembers. Storage may be full or turned off, so nothing depends on it. */
const read = (key: string) => { try { return localStorage.getItem(`nt:${key}`) } catch { return null } }
const write = (key: string, value: string | number) => { try { localStorage.setItem(`nt:${key}`, String(value)) } catch { /* Playing on is fine. */ } }

export interface Profile {
  /** The best from each district's start, in metres. */
  best: number[]
  /** The best in one day's city. */
  daily: { day: string; best: number }
  /** The furthest district flown into. */
  reached: number
  /** What to fly next: today's city or your own, from which district, with which thread. */
  mode: 'free' | 'daily'
  from: number
  thread: number
  /** How to boost has sunk in. */
  boosted: boolean
}
const metres = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0
const whole = (v: unknown, most: number) => Math.floor(clamp(metres(v), 0, most))
/** Anything that isn't a sensible value starts fresh. */
export function readProfile(): Profile {
  let saved: Record<string, unknown> = {}
  try { const v: unknown = JSON.parse(read('profile') ?? '{}'); if (v && typeof v === 'object') saved = v as typeof saved } catch { /* Bad data starts fresh. */ }
  const best = Array.isArray(saved.best) ? saved.best as unknown[] : [], daily = (saved.daily && typeof saved.daily === 'object' ? saved.daily : {}) as Record<string, unknown>, reached = whole(saved.reached, DISTRICTS.length - 1)
  return {
    best: DISTRICTS.map((_, n) => metres(best[n])), daily: { day: typeof daily.day === 'string' ? daily.day : '', best: metres(daily.best) }, reached,
    mode: saved.mode === 'daily' ? 'daily' : 'free', from: whole(saved.from, reached), thread: whole(saved.thread, Math.min(reached, THREADS.length - 1)), boosted: saved.boosted === true,
  }
}
export const saveProfile = (p: Profile) => write('profile', JSON.stringify(p))
export const readMuted = () => read('muted') === '1'
export const saveMuted = (muted: boolean) => write('muted', muted ? 1 : 0)

/** Today, where you are, and the seed that everyone flies on it. */
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const seedOf = (day: string) => [...day].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261)
