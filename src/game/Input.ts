import { clamp } from '../sim/Noise.ts'

const KEYS: Record<string, number> = { ArrowLeft: -1, KeyA: -1, ArrowRight: 1, KeyD: 1 }
/** Slide this many pixels from full lock to straight ahead. */
const SLIDE = 46
/** A press this close to the middle, as a share of the width, doesn't turn until it slides. */
const MIDDLE = 0.1
/** A press that ends within this many milliseconds, and pixels, is a tap. */
const TAP = 240
const STILL = 12
/** Degrees of tilt ignored around level, and degrees for full tilt. */
const LEVEL = 3
const TIPPED = 22

/** How far the right edge of a device is down, in degrees, as seen on a screen rotated by `angle`. From Embers. */
export function roll(beta: number, gamma: number, angle = 0) {
  const r = Math.PI / 180, a = angle * r, x = Math.cos(beta * r) * Math.sin(gamma * r), y = -Math.sin(beta * r)
  return Math.asin(clamp(x * Math.cos(a) - y * Math.sin(a), -1, 1)) / r
}
/** Degrees away from level to -1 to 1. */
export const tipped = (degrees: number) => Math.sign(degrees) * clamp((Math.abs(degrees) - LEVEL) / (TIPPED - LEVEL), 0, 1)
/** Which way a press turns: hard over on either side of the screen, and gently in the middle. */
export const lean = (x: number, width: number) => { const from = (x / width - 0.5) * 2; return Math.abs(from) < MIDDLE ? from / MIDDLE : Math.sign(from) }

interface Actions {
  /** A tap or a press of Space or Enter, when there's nothing to steer. */
  go(): void
  boost(): void
  pause(): void
  mute(): void
  /** Dragged this many pixels, when there's nothing to steer. */
  drag(dx: number, dy: number): void
  tilt(on: boolean): void
}
interface Finger { id: number; x: number; y: number; /** Where it turned from. */ base: number; turn: number; since: number; moved: boolean; second: boolean }

/**
 * Hold the left or right half of the screen to turn, and slide to ease off. The newest finger steers, so two thumbs can take turns, and a
 * quick tap with a second finger is the boost. Or use the keys, or tilt.
 */
export class Input {
  /** Whether presses steer. Otherwise they are taps and drags. */
  flying = false
  private keys: string[] = []
  private fingers: Finger[] = []
  private tilt?: number
  private act: Actions
  private controller = new AbortController()

  constructor(surface: HTMLElement, act: Actions) {
    this.act = act
    const options = { signal: this.controller.signal }
    addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (KEYS[e.code]) { if (!this.flying && e.target instanceof HTMLButtonElement) return; e.preventDefault(); if (!e.repeat) this.keys.push(e.code) }
      else if (e.repeat) return
      else if (e.code === 'KeyP' || e.code === 'Escape') act.pause()
      else if (e.code === 'KeyM') act.mute()
      else if (e.code === 'Space' && this.flying) { e.preventDefault(); act.boost() }
      // Space and Enter already press whichever button has the focus.
      else if ((e.code === 'Space' || e.code === 'Enter') && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); if (!this.flying) act.go() }
    }, options)
    addEventListener('keyup', e => { this.keys = this.keys.filter(k => k !== e.code) }, options)
    addEventListener('blur', () => this.clear(), options)
    document.addEventListener('visibilitychange', () => document.hidden && this.clear(), options)

    surface.addEventListener('pointerdown', e => {
      if (e.button) return
      surface.setPointerCapture(e.pointerId)
      const box = surface.getBoundingClientRect(), turn = this.flying ? lean(e.clientX - box.left, box.width) : 0
      this.fingers.push({ id: e.pointerId, x: e.clientX, y: e.clientY, base: e.clientX - turn * SLIDE, turn, since: e.timeStamp, moved: false, second: this.fingers.length > 0 })
    }, options)
    surface.addEventListener('pointermove', e => {
      const f = this.fingers.find(f => f.id === e.pointerId); if (!f) return
      const { x, y } = f
      f.moved ||= Math.hypot(e.clientX - x, e.clientY - y) > STILL
      // Past full lock the middle comes along, so that turning back is quick.
      f.base = clamp(f.base, e.clientX - SLIDE, e.clientX + SLIDE); f.turn = (e.clientX - f.base) / SLIDE
      if (!this.flying && f.moved && !f.second) { act.drag(e.clientX - x, e.clientY - y); f.x = e.clientX; f.y = e.clientY }
    }, options)
    const end = (e: PointerEvent) => {
      const f = this.fingers.find(f => f.id === e.pointerId); if (!f) return
      this.fingers = this.fingers.filter(o => o !== f)
      if (e.type !== 'pointerup' || f.moved || e.timeStamp - f.since > TAP * (this.flying ? 1 : 3)) return
      if (!this.flying) act.go(); else if (f.second) act.boost()
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) surface.addEventListener(type, end, options)
    surface.addEventListener('contextmenu', e => e.preventDefault(), options)
  }

  private read = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return
    const first = this.tilt === undefined
    this.tilt = tipped(roll(e.beta, e.gamma, screen.orientation?.angle ?? Number((window as { orientation?: number }).orientation ?? 0)))
    if (first) this.act.tilt(true)
  }
  /** Call this from a tap, because iOS asks for permission then. The first reading turns tilt on, so it stays off without a sensor. */
  async toggleTilt() {
    if (this.tilt !== undefined) { removeEventListener('deviceorientation', this.read); this.tilt = undefined; return this.act.tilt(false) }
    const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined
    if (D?.requestPermission && await D.requestPermission().catch(() => 'denied') !== 'granted') return
    addEventListener('deviceorientation', this.read, { signal: this.controller.signal })
  }

  /** -1 is hard left and 1 is hard right. The last key or finger down wins. */
  get steer() { return this.fingers.at(-1)?.turn ?? KEYS[this.keys.at(-1) ?? ''] ?? this.tilt ?? 0 }
  clear() { this.keys = []; this.fingers = [] }
  dispose() { this.controller.abort(); this.clear() }
}
