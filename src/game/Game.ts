import { AdditiveBlending, BufferAttribute, BufferGeometry, PerspectiveCamera, Points, PointsMaterial, Scene, Vector3, WebGLRenderer } from 'three'
import { DISTRICTS, ROW, START, district } from '../sim/City.ts'
import { LEAN, STEP } from '../sim/Flight.ts'
import { BOOST, Run } from '../sim/Run.ts'
import type { Moment } from '../sim/Run.ts'
import { pilot } from '../sim/Pilot.ts'
import { clamp, ease, lerp, smooth } from '../sim/Noise.ts'
import { Haptics } from '../Haptics.ts'
import { UI, metres } from '../ui/UI.ts'
import type { Screen } from '../ui/UI.ts'
import { CityView } from './CityView.ts'
import { paint, paintAbove, shared } from './Districts.ts'
import { Input } from './Input.ts'
import { Post } from './Post.ts'
import { Ship, halo } from './Ship.ts'
import { Shock } from './Shock.ts'
import { Sound } from './Sound.ts'
import { Sparks } from './Sparks.ts'
import { readMuted, readProfile, saveMuted, saveProfile, seedOf, today } from './Storage.ts'
import { Ribbon, THREADS } from './Thread.ts'

export interface Options { seed?: number; from?: number; bot: boolean; stats: boolean; touch: boolean }
/** How high the ship flies. It only matters for looks. */
const HEIGHT = 26
/** Rows drawn behind and in front. */
const BEHIND = 2
const AHEAD = 22
/** Metres of thread behind the ship, and seconds that a wing tip's line lasts. */
const THREAD = 400
const TIP = 1
/** Past this much bank, the wing tips leave lines. */
const VORTEX = 25 / 60 * LEAN
/** After the last hit: seconds until it goes dark, and until it starts to follow the thread to the ship. */
const ENDS = 0.55
const REST = 1
/** Looking down on the route: metres of it on screen, and how far from straight down. */
const SPAN = 780
const TIPPED = 17 * Math.PI / 180
const FEEL = { near: [18], hit: [160, 40, 80, 40, 50], over: [300, 50, 140, 60, 90, 70, 50], full: [30, 50, 30], boost: [30, 22] }

export class Game {
  readonly renderer: WebGLRenderer
  state: Screen = 'title'
  run!: Run
  sound?: Sound
  /** Set while the artwork script is taking pictures: it calls tick() itself. */
  stopped = false
  private scene = new Scene()
  readonly camera = new PerspectiveCamera(62, 1, 0.3, 6000)
  private post: Post
  readonly city: CityView
  readonly ship = new Ship()
  private shock = new Shock()
  private sparks: Sparks
  readonly thread = new Ribbon(130, { wide: [0.3, 0.5], power: 1, halo: 4.6 })
  private tips = [-1, 1].map(() => { const r = new Ribbon(70, { wide: [0.07, 0.22], power: 0.7, halo: 2.2 }); r.tint('#f4fbff', '#b8dcff'); return r })
  readonly route = new Ribbon(6000, { wide: [5.6, 4.6], power: 0.8, halo: 11, depth: false })
  private beads = new Points(new BufferGeometry(), new PointsMaterial({ map: halo(), color: '#ffe0b0', size: 74, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending }))
  private input: Input
  private ui: UI
  private haptics: Haptics
  private options: Options
  private profile = readProfile()
  private muted = readMuted()
  private calm = matchMedia('(prefers-reduced-motion: reduce)')
  private coarse: boolean

  private before = { x: 0, s: 0, bank: 0 }
  private view = { x: 0, yaw: 0, roll: 0, rush: 0, jolt: 0, solid: 1, set: false }
  private row = NaN
  private trail = Array.from({ length: 130 }, () => new Vector3())
  private ends: { at: Vector3; strength: number; time: number }[][] = [[], []]
  /** Looking down: the middle of the picture, and whether it's still following the thread by itself. */
  private above = { span: SPAN, s: 0, from: 0, to: 0, time: 0, gliding: false, on: false }
  private beaten = false
  private dark = 0
  private darken = 1
  private after?: () => void
  private accumulator = 0
  private last = 0
  private width = 1
  private height = 1
  private ratio: number
  private slow = { time: 0, frames: 0 }
  private stats?: HTMLElement
  private lock?: WakeLockSentinel
  private controller = new AbortController()

  constructor(root: HTMLElement, options: Options) {
    this.options = options; this.ui = new UI(root)
    const canvas = root.querySelector('canvas')!, coarse = this.coarse = options.touch || matchMedia('(pointer: coarse)').matches
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); this.renderer.info.autoReset = false
    this.ratio = Math.min(devicePixelRatio, coarse ? 1.6 : 1.75)
    this.post = new Post(coarse ? 2 : 4); this.city = new CityView(coarse ? 160 : 320); this.sparks = new Sparks(coarse ? 1200 : 2600)
    this.scene.add(this.city.root, this.ship.root, this.shock.root, this.sparks.mesh, this.thread.mesh, ...this.tips.map(t => t.mesh), this.route.mesh, this.beads)
    this.beads.frustumCulled = false; this.beads.renderOrder = 4

    const { signal } = this.controller, pad = root.querySelector<HTMLElement>('#pad')!, button = (id: string, act: () => void) => { const b = document.getElementById(id)!; b.addEventListener('click', act, { signal }); if (id !== 'boost') this.haptics.button(b); return b }
    this.haptics = new Haptics(pad)
    for (const id of ['fly', 'again']) button(id, () => this.fly())
    for (const mode of ['free', 'daily'] as const) button(mode, () => this.pick({ mode }))
    for (const id of ['home', 'leave']) button(id, () => this.leave())
    button('resume', () => this.resume()); button('restart', () => this.fly()); button('share', () => void this.share())
    button('mute', () => this.mute()); button('pause', () => this.pause()); button('tilt', () => void this.input.toggleTilt())
    const boost = button('boost', () => {}); boost.addEventListener('pointerdown', () => this.boost(), { signal })
    this.input = new Input(pad, {
      // Not straight away at the end, or the last frantic tap would skip it.
      go: () => { if (this.state === 'title' || (this.state === 'over' && this.above.time > 0.7)) this.fly() }, boost: () => this.boost(), pause: () => this.pause(), mute: () => this.mute(),
      drag: (dx, dy) => this.drag(dx, dy), tilt: on => this.ui.pressed('tilt', on),
    })
    addEventListener('wheel', e => this.drag(-(e.deltaX || e.deltaY), e.deltaX ? 0 : e.deltaY), { signal, passive: true })
    for (const type of ['gesturestart', 'gesturechange']) addEventListener(type, e => e.preventDefault(), { signal, passive: false })
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'playing') this.pause(); else this.sound?.setActive(!document.hidden && this.state !== 'paused') }, { signal })
    if (options.stats) { this.stats = document.createElement('output'); this.stats.className = 'stats'; root.append(this.stats) }
    this.ui.pressed('mute', this.muted)

    const sizer = new ResizeObserver(() => this.resize()); sizer.observe(canvas); signal.addEventListener('abort', () => sizer.disconnect())
    this.resize()
    this.title()
    if (options.bot || options.from !== undefined) this.start()
    this.last = performance.now()
    this.renderer.setAnimationLoop(now => this.frame(now))
  }

  // ---- Screens

  private show(state: Screen) { this.state = state; this.input.flying = state === 'playing'; this.input.clear(); this.ui.screen(state) }
  /** The start and the seed of what's chosen. */
  private get chosen() {
    const { profile: p, options: o } = this, daily = p.mode === 'daily' && o.seed === undefined && o.from === undefined
    return { daily, start: o.from !== undefined ? o.from * 1000 : daily ? 0 : START[p.from]!, seed: o.seed ?? (daily ? seedOf(today()) : Math.floor(Math.random() * 2 ** 31)) }
  }
  /** Links that jump ahead or fly by themselves don't change your bests, or what you've reached. */
  private get counts() { const { seed, from, bot } = this.options; return seed === undefined && from === undefined && !bot }
  private get target() { const { profile: p } = this; return !this.counts ? 0 : this.chosen.daily ? (p.daily.day === today() ? p.daily.best : 0) : p.best[p.from]! }
  /** The ship flies itself behind the logo. */
  private title() {
    this.begin(); this.show('title'); this.offer()
  }
  private offer() { this.ui.choices(this.profile, this.target, change => this.pick(change)) }
  private pick(change: Partial<typeof this.profile>) {
    const from = this.profile.from, mode = this.profile.mode
    Object.assign(this.profile, change); saveProfile(this.profile); this.offer(); this.thread.colour(this.profile.thread)
    if (this.profile.from !== from || this.profile.mode !== mode) this.cut(() => this.begin())
  }
  private begin() {
    const { seed, start } = this.chosen
    this.run = new Run(seed, start); this.before = { x: this.run.flight.x, s: start, bank: 0 }
    this.accumulator = 0; this.row = NaN; this.view.set = false; this.view.rush = this.view.jolt = 0; this.view.solid = 1; this.above.on = false; this.beaten = !this.target
    this.ends = [[], []]; this.sparks.clear(); this.ship.visible = true; this.thread.colour(this.profile.thread); this.shock.update(-1, 0)
    this.route.mesh.visible = this.beads.visible = false
  }
  /** Straight into a new run. */
  private fly() { if (this.after) return; this.rouse(); this.cut(() => this.start()) }
  private start() {
    this.begin(); this.show('playing')
    const { n } = district(this.run.start)
    this.ui.toast(DISTRICTS[n]!.name, this.chosen.daily ? "Today's city" : '')
  }
  /** Sound and the screen lock both have to be asked for from a tap. */
  private rouse() {
    try { this.sound ??= new Sound(this.muted); this.sound.setActive(true) } catch { /* Sound is optional. */ }
    if (this.lock && !this.lock.released) return
    navigator.wakeLock?.request('screen').then(lock => { this.lock = lock }, () => {})
  }
  private boost() { if (this.state === 'playing' && this.run.fire() && !this.profile.boosted) { this.profile.boosted = true; saveProfile(this.profile) } }
  private pause() {
    if (this.state === 'paused') return this.resume()
    if (this.state !== 'playing') return
    this.show('paused'); this.haptics.stop(); this.sound?.setActive(false); void this.lock?.release()
  }
  private resume() { if (this.state === 'paused' && !this.after) { this.show('playing'); this.rouse() } }
  private leave() { this.cut(() => { this.sound?.setActive(true); void this.lock?.release(); this.title() }) }
  /** Fades to black, changes everything, and fades up again. */
  private cut(then: () => void) { if (this.after) return; this.after = then; this.darken = 0 }
  private mute() { this.muted = !this.muted; saveMuted(this.muted); this.sound?.setMuted(this.muted); this.ui.pressed('mute', this.muted) }

  // ---- What happens in the run

  private hear(m: Moment) {
    const { run, sound, haptics, ui } = this, { x, s, speed } = run.flight, playing = this.state === 'playing'
    if (m.kind === 'pass') { if (playing && m.gap < 22) sound?.pass(m.side, m.gap, clamp(speed / 200, 0, 1)); return }
    if (m.kind === 'break' || m.kind === 'hit' || m.kind === 'over') {
      this.sparks.shatter(m.block, x + (m.block.x - x) * 0.5, HEIGHT, speed, (this.coarse ? 130 : 260) * (m.kind === 'break' ? 0.8 : 1)); this.row = NaN
      if (!playing) return
      if (m.kind === 'break') { sound?.smash(); this.view.jolt = Math.max(this.view.jolt, 0.5); return }
      this.view.jolt = 1.6; sound?.crash(m.kind === 'over'); haptics.play(FEEL[m.kind])
      if (m.kind === 'hit') return ui.toast(run.lives === 1 ? 'Last life' : `${run.lives} lives left`, '', 1.4)
      this.sparks.burst(x, HEIGHT, s); this.ship.visible = false; this.finish(); return
    }
    if (!playing) return
    if (m.kind === 'near') {
      const wall = x + m.side * (m.gap + 1.6)
      this.sparks.graze(wall, HEIGHT, s, m.side, speed, 1 - m.gap / 3); sound?.chime(m.chain, m.side); haptics.play(FEEL.near)
    } else if (m.kind === 'stitch') { sound?.stitch(); ui.toast('Stitch', '+500 m', 1.6) }
    else if (m.kind === 'full') { sound?.full(); haptics.play(FEEL.full); if (!this.profile.boosted) ui.hint(this.coarse ? 'Boost is ready. Tap with another finger' : 'Boost is ready. Press Space') }
    else if (m.kind === 'boost') { sound?.boost(); ui.hint('') }
    else if (m.kind === 'district') {
      sound?.district(m.n)
      const fresh = this.counts && m.lap === 0 && m.n > this.profile.reached
      ui.toast(DISTRICTS[m.n]!.name, fresh ? `Extra life · New thread: ${THREADS[m.n]!.name}` : 'Extra life', 3)
      if (fresh) { this.profile.reached = m.n; saveProfile(this.profile) }
    }
  }
  /** The third hit. */
  private finish() {
    const { run, profile: p } = this, { daily } = this.chosen, best = this.target, better = run.score > best, { n } = district(run.flight.s)
    if (better && this.counts) { if (daily) p.daily = { day: today(), best: run.score }; else p.best[p.from] = run.score; saveProfile(p) }
    this.ui.result({ score: run.score, best, better, beads: run.beads, stitches: run.stitches, where: DISTRICTS[n]!.name, daily })
    this.show('ending'); this.haptics.loop()
  }

  // ---- Each frame

  private resize() {
    const { clientWidth, clientHeight } = this.renderer.domElement
    if (!clientWidth || !clientHeight) return
    this.width = clientWidth; this.height = clientHeight
    const ratio = Math.min(this.ratio, 2300 / Math.max(this.width, this.height))
    this.renderer.setPixelRatio(ratio); this.renderer.setSize(this.width, this.height, false)
    this.post.size(this.width * ratio, this.height * ratio); this.camera.aspect = this.width / this.height
    if (this.run && (this.state === 'paused' || this.stopped)) this.draw(0)
  }
  /** If the device can't keep up, drop the glow, and then draw fewer pixels. */
  private pace(ms: number) {
    const s = this.slow
    if (ms > 250) { s.time = s.frames = 0; return }
    s.time += ms; s.frames++
    if (s.time < 2500) return
    if (s.time / s.frames > 20) { if (this.ratio > 1.25) { this.ratio -= 0.25; this.resize() } else if (this.post.glow) this.post.glow = false; else if (this.ratio > 0.75) { this.ratio -= 0.25; this.resize() } }
    s.time = s.frames = 0
  }
  private frame(now: number) {
    const ms = now - this.last, dt = Math.min(0.1, ms / 1000)
    this.last = now
    if (this.state !== 'paused' || this.after) { this.pace(ms); this.tick(dt) }
    if (this.stats) {
      const { triangles, calls } = this.renderer.info.render, f = this.run.flight
      this.stats.textContent = `${(1000 / ms).toFixed(0)} fps  ${this.renderer.domElement.width}×${this.renderer.domElement.height}${this.post.glow ? '' : '  no glow'}\n${f.s.toFixed(0)} m  ${f.speed.toFixed(0)} m/s  seed ${this.run.city.seed}\n${(triangles / 1000).toFixed(0)}k in ${calls}`
    }
  }
  tick(dt: number) {
    shared.uTime.value += dt
    this.dark = this.darken > this.dark ? Math.min(1, this.dark + dt * 3) : Math.max(0, this.dark - dt * 7)
    if (this.after && this.dark === 0) { const then = this.after; this.after = undefined; this.darken = 1; then(); return this.draw(dt) }
    const { run } = this
    if (this.state !== 'over' && !(this.state === 'paused')) {
      const bot = this.options.bot || this.state === 'title'
      this.accumulator += dt
      while (this.accumulator >= STEP) {
        const { flight } = run; this.before = { x: flight.x, s: flight.s, bank: flight.bank }
        run.step(bot ? pilot(run.city, flight) : this.input.steer); this.accumulator -= STEP
      }
      for (const m of run.take()) this.hear(m)
      if (bot && this.options.bot && run.boost === 1) this.boost()
      if (this.state === 'playing') this.teach()
      if (this.state === 'ending' && run.age > ENDS) this.cut(() => this.survey())
    }
    this.draw(dt)
  }
  /** What to do, for as long as it's news. */
  private teach() {
    const { run, ui, profile } = this
    if (!this.beaten && run.score > this.target) { this.beaten = true; ui.toast('New best') }
    if (profile.boosted || run.boost === 1) return
    ui.hint(run.time < 4 ? (this.coarse ? 'Hold left or right to turn' : 'Turn with ← and →') : run.time < 9 && !run.beads ? 'Fly close to the walls to charge your boost' : '')
  }

  private draw(dt: number) {
    if (this.above.on) this.overlook(dt); else this.chase(dt)
    this.sparks.flush()
    this.sound?.update({ speed: clamp((this.run.flight.speed - 70) / 80, 0, 1), turn: this.run.flight.vx / 55, boosting: this.run.boosting >= 0, district: district(this.run.flight.s).n, flying: this.state === 'playing' })
    this.renderer.info.reset()
    this.post.render(this.renderer, this.scene, this.camera, this.dark ** 1.5)
    this.ui.root.classList.add('ready')
  }

  /** Behind the ship. */
  private chase(dt: number) {
    const { run, view, camera, ship } = this, { flight } = run, first = !view.set, t = run.over ? 1 : this.accumulator / STEP, calm = this.calm.matches
    const x = lerp(this.before.x, flight.x, t), s = lerp(this.before.s, flight.s, t), bank = lerp(this.before.bank, flight.bank, t), time = shared.uTime.value
    const row = Math.floor(s / ROW); if (row !== this.row) { this.row = row; this.city.build(run.city, row - BEHIND, row + AHEAD) }
    paint(s); shared.uShip.value = s

    const boosting = run.boosting >= 0, narrow = smooth(1.15, 0.5, camera.aspect)
    view.rush += ((boosting ? 1 : 0) - view.rush) * ease(boosting ? 5 : 2.4, dt); view.jolt *= 1 - ease(5, dt)
    // It lags behind on a turn, so the ship slides across the picture.
    const loose = lerp(5.6, 1.5, narrow)
    view.x = first ? x : clamp(view.x + (x - view.x) * ease(5, dt), x - loose, x + loose)
    // On the title it sits back, and the ship flies between the logo and the buttons.
    const rest = this.state === 'title' ? 1 : 0, back = 11 + narrow * 6 + rest * 7 + view.rush * (calm ? 0 : 5), up = 3.7 + narrow * 2.2 + rest * 1.6 + view.rush * 0.8, far = 46
    const yaw = Math.atan2(x + flight.vx * 0.3 - view.x, far + back) * 0.8, roll = calm ? 0 : bank / 3
    view.yaw = first ? yaw : view.yaw + (yaw - view.yaw) * ease(6, dt); view.roll = first ? roll : view.roll + (roll - view.roll) * ease(8, dt)
    const shake = calm ? 0 : view.jolt * 0.03 + view.rush * 0.0035
    camera.position.set(view.x, HEIGHT + up, -s + back)
    camera.rotation.set(Math.atan2(-up + 1.4 + narrow * 1.2, far) - 0.03 - rest * 0.07 + Math.sin(time * 71) * shake, -view.yaw + Math.sin(time * 57) * shake, -view.roll + Math.sin(time * 43) * shake * 0.5, 'YXZ')
    this.lens(62 + narrow * 13 + view.rush * (calm ? 0 : 21), 0.3)
    this.city.follow(camera.position.x, camera.position.y, camera.position.z)

    const y = HEIGHT + Math.sin(time * 1.9) * 0.08
    // In and out twice a second while nothing can hit you, and solid again as that runs out.
    view.solid += ((run.safe > 0 && !boosting ? 0.5 + 0.5 * Math.cos(run.safe * Math.PI * 4) : 1) - view.solid) * ease(20, dt)
    ship.update(x, y, s, bank, Math.atan2(flight.vx, flight.speed) * 1.1, view.solid, view.rush)
    this.shock.root.position.set(x, y, -s); this.shock.update(run.boosting, BOOST - run.boosting + 0.4)
    this.spin(y, s, bank, !run.over)

    if (this.state === 'playing') this.ui.hud(run.score, this.target, run.lives, boosting ? 1 - run.boosting / (BOOST + 0.4) : run.boost, boosting ? 'going' : run.boost === 1 ? 'full' : 'filling')
    if (boosting && this.state === 'playing') this.haptics.loop(FEEL.boost); else this.haptics.loop()
    view.set = true
  }
  private lens(fov: number, near: number) { const { camera } = this; camera.fov = fov; camera.near = near; camera.updateProjectionMatrix(); camera.updateMatrixWorld(); this.sparks.scale = this.city.scale = this.renderer.domElement.height / 2 / Math.tan(fov * Math.PI / 360) }

  /** Pays out the thread, and a line from each wing tip in a hard turn. */
  private spin(y: number, s: number, bank: number, flying: boolean) {
    const { run, trail, ship } = this, { path } = run, time = shared.uTime.value, heats: number[] = [], solid = run.over ? smooth(ENDS + 0.2, 0, run.age) : 1
    let n = 0
    if (flying) { ship.at(0, 0.08, 3.9, trail[n++]!); heats.push(run.heat) }
    for (let i = path.length - 1; i >= 0 && n < trail.length; i--) { const p = path[i]!; if (p.s > s - 2.4) continue; if (p.s < s - THREAD) break; trail[n++]!.set(p.x, y - 0.04, -p.s); heats.push(p.bead ? 1.6 : p.heat) }
    this.thread.set(trail.slice(0, n), i => heats[i]!, i => solid * smooth(n - 1, n * 0.6, i))
    this.tips.forEach((tip, k) => {
      const list = this.ends[k]!, side = k ? 1 : -1, strength = flying ? smooth(VORTEX, VORTEX * 1.7, Math.abs(bank)) : 0
      ship.at(side * 4.74, -1, 3.7, V)
      // Two lines wound round each other. The winding opens out behind the wing.
      const turn = V.z * 0.9 + k * Math.PI; list.unshift({ at: new Vector3(V.x + Math.cos(turn) * 0.05, V.y + Math.sin(turn) * 0.05, V.z), strength, time })
      while (list.length > 70 || (list.length && time - list.at(-1)!.time > TIP)) list.pop()
      tip.mesh.visible = list.some(p => p.strength > 0); if (tip.mesh.visible) tip.set(list.map(p => p.at), () => 0, i => list[i]!.strength * (1 - (time - list[i]!.time) / TIP) ** 2)
    })
  }

  /** For the artwork: `span` metres of the city from above at `s`, with nobody in it. */
  scenery(s: number, span: number) { this.run = new Run(this.run.city.seed, s); this.survey(); Object.assign(this.above, { gliding: false, s, span }); this.ship.visible = this.route.mesh.visible = this.beads.visible = false; this.draw(0) }

  // ---- Looking back

  /** Swaps the street for the city from above, with the whole run drawn through it. */
  private survey() {
    const { run, above, ship } = this, { path } = run, every = Math.max(3, Math.ceil(path.length / 5800)), points = path.filter((_, i) => (path.length - 1 - i) % every === 0).reverse()
    paintAbove(); this.route.colour(this.profile.thread)
    this.route.set(points.map(p => new Vector3(p.x, HEIGHT, -p.s)), i => points[i]!.heat * 0.25, () => 1)
    const beads = path.filter((p, i) => p.bead || i === path.length - 1), g = this.beads.geometry
    g.setAttribute('position', new BufferAttribute(new Float32Array(beads.flatMap(p => [p.x, HEIGHT, -p.s])), 3)); this.beads.visible = true; g.setDrawRange(0, beads.length)
    this.thread.mesh.visible = this.shock.root.visible = false; for (const t of this.tips) t.mesh.visible = false
    this.sparks.clear(); ship.visible = true
    // Clear of the results: they're above and below on a wide screen, and take more of a tall one.
    const wide = this.camera.aspect >= 1, to = run.flight.s - SPAN * (wide ? 0.36 : 0.06), from = Math.min(to, run.start + SPAN * (wide ? 0.36 : 0.22))
    // It opens where you set off, and ends with the ship. With *Reduce motion* it opens there.
    Object.assign(above, { on: true, span: SPAN, s: this.calm.matches ? to : from, from, to, time: 0, gliding: true }); this.row = NaN
    this.show('over')
  }
  /** Follows a drag along the route, or across the screen's own way round. */
  private drag(dx: number, dy: number) {
    if (this.state !== 'over') return
    const { above, run } = this, wide = this.camera.aspect >= 1, per = above.span / (wide ? this.width : this.height)
    above.gliding = false; above.s = clamp(above.s + (wide ? -dx : dy) * per, run.start - 100, run.flight.s + 100)
  }
  /** Straight down but for a slight lean. The route runs to the right on a wide screen, and up on a tall one. */
  private overlook(dt: number) {
    const { above, camera, run, ship } = this, wide = camera.aspect >= 1, fov = 34, tan = Math.tan(fov / 2 * Math.PI / 180)
    above.time += dt
    if (above.gliding && !this.calm.matches && this.state === 'over') { const long = clamp((above.to - above.from) / 420, 3, 18), t = clamp((above.time - REST) / long, 0, 1); above.s = lerp(above.from, above.to, t * t * (3 - 2 * t)) }
    const row = Math.floor(above.s / ROW), half = Math.ceil((above.span * 0.62 + 160) / ROW); if (row !== this.row) { this.row = row; this.city.build(run.city, row - half, row + half, true) }
    const away = above.span / 2 / tan / (wide ? camera.aspect : 1), low = this.state === 'over' && wide ? 0.05 * above.span / camera.aspect : 0, line = run.city.line(Math.max(0, above.s)) * 0.6
    // `low` moves the route up, clear of the results.
    V.set(line + low, 0, -above.s); camera.up.set(wide ? -1 : 0, 0, wide ? 0 : -1)
    camera.position.set(V.x + (wide ? Math.sin(TIPPED) * away : 0), Math.cos(TIPPED) * away, V.z + (wide ? 0 : Math.sin(TIPPED) * away)); camera.lookAt(V); camera.up.set(0, 1, 0)
    this.lens(fov, 20); this.city.follow(camera.position.x, camera.position.y, camera.position.z)
    const { x, s, bank, vx, speed } = run.flight, turn = Math.atan2(vx, speed), nose = 30
    ship.update(x + Math.sin(turn) * nose, HEIGHT, s + Math.cos(turn) * nose, bank * 0.5, turn, 1, 0.6)
    // Lifted straight towards you, so it clears the towers and still sits at the end of the route.
    ship.root.position.lerp(camera.position, 0.4); ship.big = 15 * 0.6
  }
  /** The picture on screen with the logo and the distance on it, to share or keep. */
  private async share() {
    const { renderer, run } = this, view = renderer.domElement, logo = document.querySelector<HTMLImageElement>('#title img')!, c = document.createElement('canvas'), x = c.getContext('2d')!
    if (this.above.gliding) { this.above.gliding = false; this.above.s = this.above.to } // the picture has the ship in it
    this.draw(0); c.width = view.width; c.height = view.height; x.drawImage(view, 0, 0)
    const u = Math.min(c.width, c.height * 1.4) / 100, wide = u * 34, tall = wide * logo.naturalHeight / logo.naturalWidth
    x.drawImage(logo, u * 4, u * 4, wide, tall); x.fillStyle = '#f2f6ff'; x.shadowColor = '#060818'; x.shadowBlur = u * 2; x.textAlign = 'right'; x.textBaseline = 'bottom'
    x.font = `700 ${u * 8}px Barlow, sans-serif`; x.fillText(metres(run.score), c.width - u * 4, c.height - u * 8)
    x.font = `500 ${u * 3.4}px Barlow, sans-serif`; x.fillText(this.chosen.daily ? `Today's city, ${today()}` : 'neon-thread.games.trovster.com', c.width - u * 4, c.height - u * 4)
    const blob = await new Promise<Blob | null>(done => c.toBlob(done, 'image/jpeg', 0.9)); if (!blob) return
    const file = new File([blob], 'neon-thread.jpg', { type: blob.type }), text = `I threaded ${metres(run.score)} of the city.`
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }).catch(() => {}); return }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }

  dispose() {
    this.controller.abort(); this.renderer.setAnimationLoop(null); this.input.dispose(); this.sound?.dispose(); this.haptics.stop(); void this.lock?.release(); this.stats?.remove(); this.post.dispose(); this.renderer.dispose()
  }
}
const V = new Vector3()
