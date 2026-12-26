import { DISTRICTS } from '../sim/City.ts'
import { LIVES } from '../sim/Run.ts'
import { THREADS } from '../game/Thread.ts'
import type { Profile } from '../game/Storage.ts'

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T
const NUMBER = new Intl.NumberFormat('en-GB')
export const metres = (m: number) => `${NUMBER.format(Math.floor(m))} m`
const count = (n: number, one: string, many: string) => n ? `${n} ${n === 1 ? one : many}` : ''
export type Screen = 'title' | 'playing' | 'paused' | 'ending' | 'over'
export interface Result { score: number; best: number; better: boolean; beads: number; stitches: number; where: string; daily: boolean }

/** Everything drawn over the city. */
export class UI {
  readonly root: HTMLElement
  private shown = { score: -1, lives: -1, boost: -1, target: -1, state: '' }
  private timer = 0
  private meter = $('boost').querySelector<SVGCircleElement>('.meter')!
  constructor(root: HTMLElement) { this.root = root }

  screen(name: Screen) {
    this.root.dataset.state = name; $('panel').hidden = name !== 'paused'; $('results').hidden = name !== 'over'
    if (name !== 'playing') this.hint('')
    if (name === 'title' || name === 'over') $('toast').classList.remove('on')
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    if (name === 'paused') $('resume').focus({ preventScroll: true })
  }
  toast(big: string, small = '', seconds = 2.2) {
    const t = $('toast'); t.children[0]!.textContent = big; t.children[1]!.textContent = small; t.classList.add('on')
    clearTimeout(this.timer); this.timer = window.setTimeout(() => t.classList.remove('on'), seconds * 1000)
  }
  hint(text: string) { const h = $('hint'); if (text) h.textContent = text; h.classList.toggle('on', !!text) }

  /** Called every frame, so it only writes what has changed. */
  hud(score: number, target: number, lives: number, boost: number, state: 'filling' | 'full' | 'going') {
    const s = this.shown, whole = Math.floor(score), t = Math.floor(target), b = Math.round(boost * 200)
    if (whole !== s.score) { s.score = whole; $('score').textContent = metres(whole) }
    if (t !== s.target) { s.target = t; $('target').textContent = t ? `Target ${metres(t)}` : '' }
    if (lives !== s.lives) {
      // One ship each. The first three stay when they're gone, and any more come and go.
      const row = $('lives'); s.lives = lives; row.setAttribute('aria-label', lives === 1 ? '1 life left' : `${lives} lives left`)
      while (row.children.length > Math.max(LIVES, lives)) row.lastElementChild!.remove()
      while (row.children.length < lives) row.append(row.firstElementChild!.cloneNode(true));
      [...row.children].forEach((c, i) => c.classList.toggle('gone', i >= lives))
    }
    if (b !== s.boost) { s.boost = b; this.meter.style.strokeDasharray = `${b / 2} 100` }
    if (state !== s.state) { s.state = state; $('boost').dataset.state = state }
  }
  /** What to fly next. Only what you've reached is offered. */
  choices(p: Profile, target: number, pick: (change: Partial<Profile>) => void) {
    for (const mode of ['free', 'daily'] as const) $(mode).setAttribute('aria-pressed', String(p.mode === mode))
    const row = (id: string, on: boolean, count: number, chosen: number, make: (b: HTMLButtonElement, i: number) => void, key: 'from' | 'thread') => {
      const el = $(id); el.hidden = !on; if (!on) return
      el.replaceChildren(...Array.from({ length: count }, (_, i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed', String(i === chosen)); make(b, i); b.addEventListener('click', () => pick({ [key]: i })); return b }))
    }
    row('from', p.mode === 'free' && p.reached > 0, p.reached + 1, p.from, (b, i) => { b.textContent = DISTRICTS[i]!.name }, 'from')
    row('threads', p.reached > 0, p.reached + 1, p.thread, (b, i) => { const t = THREADS[i]!; b.setAttribute('aria-label', `${t.name} thread`); b.style.setProperty('--thread', `linear-gradient(90deg, ${t.cool}, ${t.hot})`) }, 'thread')
    $('record').textContent = target ? `Best ${metres(target)}` : p.mode === 'daily' ? 'The same city for everyone, until midnight' : 'A new city every time'
  }
  result(r: Result) {
    $('flown').textContent = metres(r.score)
    $('verdict').textContent = r.better ? (r.best ? `${r.daily ? 'Your best today' : 'Your best yet'}, by ${metres(r.score - r.best)}` : 'Now beat that') : `Best ${metres(r.best)}`
    $('detail').textContent = [count(r.beads, 'near miss', 'near misses'), count(r.stitches, 'stitch', 'stitches'), r.where].filter(Boolean).join(' · ')
  }
  pressed(id: 'mute' | 'tilt', on: boolean) { $(id).setAttribute('aria-pressed', String(on)); if (id === 'tilt') { this.root.classList.toggle('tilt', on); $('tilt').querySelector('span')!.textContent = on ? 'Tilt is on' : 'Tilt to steer' } }
}
