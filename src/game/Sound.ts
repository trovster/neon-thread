import { clamp, lerp } from '../sim/Noise.ts'

const LOUD = 0.78
/** Semitones: a climb that never sounds wrong, however long the chain. */
const CLIMB = [0, 3, 5, 7, 10]
/** The bass line's root in each district, in Hz, and its eight steps in semitones. */
const ROOTS = [55, 49, 58.27, 51.91, 61.74]
const LINE = [0, 0, 12, 0, 0, 7, 0, 10]
const between = (a: number, b: number) => a + Math.random() * (b - a)

export interface Air { /** 0 to 1, from the slowest to the fastest. */ speed: number; /** -1 to 1. */ turn: number; boosting: boolean; district: number; /** Flying, rather than on the title or looking back. */ flying: boolean }

/** The engine, the city going by and a slow pulse, all synthesised. There are no recordings to download. */
export class Sound {
  readonly ctx: BaseAudioContext
  private master: GainNode
  private world: GainNode
  private far: GainNode
  private pink: AudioBuffer
  private hum: { a: OscillatorNode; b: OscillatorNode; filter: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode }
  private rush: { filter: BiquadFilterNode; gain: GainNode }
  private beat = 0
  private nextBeat = 0

  /** Create this inside the first press: iOS only lets sound start from a touch. */
  constructor(muted = false, ctx: BaseAudioContext = new AudioContext()) {
    this.ctx = ctx
    this.master = ctx.createGain(); this.master.gain.value = muted ? 0 : LOUD
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -12; limit.ratio.value = 6
    this.master.connect(limit).connect(ctx.destination)
    this.world = ctx.createGain(); this.world.connect(this.master)
    this.far = ctx.createGain(); this.far.connect(this.world); this.echo(this.far, this.world)
    this.pink = this.pinkNoise()

    const a = ctx.createOscillator(), b = ctx.createOscillator(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner()
    a.type = b.type = 'sawtooth'; filter.type = 'lowpass'; filter.Q.value = 2.5; gain.gain.value = 0
    a.connect(filter); b.connect(filter); filter.connect(gain).connect(pan).connect(this.world); a.start(); b.start()
    this.hum = { a, b, filter, gain, pan }
    const source = ctx.createBufferSource(), band = ctx.createBiquadFilter(), air = ctx.createGain()
    source.buffer = this.pink; source.loop = true; band.type = 'bandpass'; band.Q.value = 0.5; air.gain.value = 0
    source.connect(band).connect(air).connect(this.world); source.start()
    this.rush = { filter: band, gain: air }
  }
  private echo(from: AudioNode, to: AudioNode) {
    const { ctx } = this, wet = ctx.createGain(), delay = ctx.createDelay(1), back = ctx.createGain(), dull = ctx.createBiquadFilter()
    wet.gain.value = 0.32; delay.delayTime.value = 0.27; back.gain.value = 0.42; dull.type = 'lowpass'; dull.frequency.value = 2600
    from.connect(wet).connect(delay).connect(dull).connect(to); dull.connect(back).connect(delay)
  }
  /** Paul Kellet's pink noise filter. */
  private pinkNoise() {
    const { ctx } = this, buffer = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate), data = buffer.getChannelData(0)
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
    for (let i = 0; i < data.length; i++) {
      const w = Math.random() * 2 - 1
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926
    }
    const fade = Math.floor(ctx.sampleRate / 4) // blends the end into the start, so the loop has no click
    for (let i = 0; i < fade; i++) data[data.length - fade + i] = lerp(data[data.length - fade + i]!, data[i]!, i / fade)
    return buffer
  }

  setMuted(muted: boolean) { this.master.gain.setTargetAtTime(muted ? 0 : LOUD, this.ctx.currentTime, 0.05) }
  /** Stops the clock too, so nothing piles up while the game is paused. */
  setActive(active: boolean) { if (this.ctx instanceof AudioContext) void (active ? this.ctx.resume() : this.ctx.suspend()).catch(() => {}) }

  update({ speed, turn, boosting, district, flying }: Air) {
    const t = this.ctx.currentTime, to = (p: AudioParam, v: number, ease = 0.08) => p.setTargetAtTime(v, t, ease), { hum, rush } = this
    // The hum slides up as you bank, and leans to the side you're turning to.
    const pitch = (46 + 30 * speed) * (1 + 0.16 * Math.abs(turn)) * (boosting ? 1.5 : 1)
    to(hum.a.frequency, pitch); to(hum.b.frequency, pitch * 1.507); to(hum.filter.frequency, 170 + 260 * speed + 320 * Math.abs(turn) + (boosting ? 900 : 0)); to(hum.pan.pan, turn * 0.35)
    to(hum.gain.gain, flying ? 0.13 + 0.05 * Math.abs(turn) + (boosting ? 0.07 : 0) : 0, 0.2)
    to(rush.filter.frequency, 380 + 900 * speed + (boosting ? 1500 : 0), 0.15); to(rush.gain.gain, flying ? 0.05 + 0.1 * speed + (boosting ? 0.25 : 0) : 0.015, 0.2)
    const gap = 60 / lerp(84, 122, speed) / 2
    if (this.nextBeat < t) this.nextBeat = t + 0.05
    while (this.nextBeat < t + 0.12) { if (flying) this.bass(this.nextBeat, ROOTS[district]! * 2 ** (LINE[this.beat % LINE.length]! / 12), gap, this.beat % 4 === 0); this.beat++; this.nextBeat += gap }
  }
  private bass(at: number, pitch: number, gap: number, strong: boolean) {
    const osc = this.ctx.createOscillator(), filter = this.ctx.createBiquadFilter(), gain = this.ctx.createGain()
    osc.type = 'sawtooth'; osc.frequency.value = pitch; filter.type = 'lowpass'; filter.Q.value = 6
    filter.frequency.setValueAtTime(strong ? 620 : 380, at); filter.frequency.exponentialRampToValueAtTime(110, at + gap * 0.9)
    gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(strong ? 0.2 : 0.13, at + 0.012); gain.gain.exponentialRampToValueAtTime(0.0008, at + gap * 0.95)
    osc.connect(filter).connect(gain).connect(this.world); osc.onended = () => { osc.disconnect(); filter.disconnect(); gain.disconnect() }
    osc.start(at); osc.stop(at + gap)
  }

  /** A burst of filtered noise that swells and dies away. */
  private puff(to: AudioNode, at: number, length: number, level: number, type: BiquadFilterType, from: number, end: number, q = 0.8, attack = 0.25) {
    const { ctx } = this, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
    source.buffer = this.pink; filter.type = type; filter.Q.value = q
    filter.frequency.setValueAtTime(from, at); filter.frequency.exponentialRampToValueAtTime(end, at + length)
    gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(level, at + length * attack); gain.gain.exponentialRampToValueAtTime(0.0008, at + length)
    source.connect(filter).connect(gain).connect(to); source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect() }
    source.start(at, Math.random() * 3); source.stop(at + length + 0.02)
  }
  private tone(to: AudioNode, at: number, from: number, end: number, length: number, level: number, attack = 0.01, type: OscillatorType = 'sine') {
    const osc = this.ctx.createOscillator(), gain = this.ctx.createGain()
    osc.type = type; osc.frequency.setValueAtTime(from, at); osc.frequency.exponentialRampToValueAtTime(end, at + length)
    gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(level, at + attack); gain.gain.exponentialRampToValueAtTime(0.0006, at + length)
    osc.connect(gain).connect(to); osc.onended = () => { osc.disconnect(); gain.disconnect() }
    osc.start(at); osc.stop(at + length + 0.02)
  }
  private side(value: number, seconds: number) {
    const p = this.ctx.createStereoPanner(); p.pan.value = clamp(value, -1, 1); p.connect(this.world)
    setTimeout(() => p.disconnect(), seconds * 1000 + 600)
    return p
  }

  /** A building going by, on its own side. */
  pass(side: number, gap: number, speed: number) { const near = clamp(1 - gap / 22, 0, 1); this.puff(this.side(side * 0.9, 0.4), this.ctx.currentTime, 0.34 - speed * 0.12, 2.4 * near ** 1.6, 'bandpass', 700 + 700 * near, 190, 0.7, 0.35) }
  /** Each one in a row is a step higher. */
  chime(chain: number, side: number) {
    const t = this.ctx.currentTime, k = Math.min(chain - 1, 14), f = 523.25 * 2 ** ((CLIMB[k % CLIMB.length]! + 12 * Math.floor(k / CLIMB.length)) / 12), p = this.ctx.createStereoPanner(); p.pan.value = side * 0.4; p.connect(this.far)
    this.tone(p, t, f, f, 0.55, 0.26); this.tone(p, t, f * 2.76, f * 2.76, 0.22, 0.08); setTimeout(() => p.disconnect(), 1500)
  }
  stitch() { const t = this.ctx.currentTime; for (const [i, n] of [0, 7, 12, 15, 19].entries()) this.tone(this.far, t + i * 0.07, 261.63 * 2 ** (n / 12), 261.63 * 2 ** (n / 12), 1.4, 0.12, 0.02, 'triangle') }
  full() { const t = this.ctx.currentTime; for (const [i, n] of [0, 7, 12].entries()) this.tone(this.far, t + i * 0.09, 392 * 2 ** (n / 12), 392 * 2 ** (n / 12), 0.4, 0.12, 0.01, 'triangle') }
  /** Everything drops away for a moment, and then it goes. */
  boost() {
    const t = this.ctx.currentTime, { gain } = this.world
    gain.cancelScheduledValues(t); gain.setValueAtTime(gain.value, t); gain.linearRampToValueAtTime(0.06, t + 0.05); gain.setValueAtTime(0.06, t + 0.3); gain.linearRampToValueAtTime(1, t + 0.36)
    this.tone(this.master, t, 150, 27, 1.1, 0.8, 0.02); this.puff(this.master, t + 0.3, 1.8, 0.9, 'lowpass', 5200, 260, 0.6, 0.04); this.tone(this.master, t + 0.3, 62, 40, 1.4, 0.5, 0.01)
  }
  crash(last = false) {
    const t = this.ctx.currentTime
    this.tone(this.world, t, 130, 34, last ? 1.3 : 0.6, 0.8, 0.004); this.puff(this.world, t, last ? 1.6 : 0.8, 1.1, 'lowpass', 5200, 140, 0.6, 0.01); this.glass(last ? 16 : 9)
    if (last) this.tone(this.far, t + 0.1, 220, 41, 1.8, 0.24, 0.05, 'sawtooth')
  }
  /** A tower going to bits as you go through it. */
  smash() { this.puff(this.world, this.ctx.currentTime, 0.4, 0.6, 'lowpass', 3800, 200, 0.6, 0.02); this.glass(5) }
  private glass(many: number) { const t = this.ctx.currentTime; for (let i = 0; i < many; i++) { const f = between(1800, 5200); this.tone(this.far, t + Math.random() ** 1.5 * 0.5, f, f * 0.96, between(0.08, 0.3), 0.045) } }
  district(n: number) { const t = this.ctx.currentTime, f = ROOTS[n]! * 4; this.puff(this.world, t, 2.2, 0.5, 'bandpass', 300, 2600, 0.7, 0.7); for (const k of [1, 1.5, 2, 3]) this.tone(this.far, t + 0.1, f * k, f * k, 2.6, 0.07, 0.6, 'triangle') }
  dispose() { if (this.ctx instanceof AudioContext) void this.ctx.close() }
}
