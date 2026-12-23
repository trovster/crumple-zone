import { IcosahedronGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, NoToneMapping, PCFShadowMap, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer } from 'three'
import { STEP, launch, reach, step } from '../sim/Ball.ts'
import type { Ball } from '../sim/Ball.ts'
import { clamp, lerp, smooth } from '../sim/Noise.ts'
import { NEXT, Play, stroke } from '../sim/Play.ts'
import type { Aim, Way } from '../sim/Play.ts'
import { air } from '../sim/Wind.ts'
import type { Vec } from '../sim/Wind.ts'
import { DESK, HAND, ZONES, ZONE_IDS } from '../sim/Zones.ts'
import type { Zone, ZoneId } from '../sim/Zones.ts'
import { BallView, Litter, flat, lying } from './BallView.ts'
import { Input } from './Input.ts'
import type { Spot } from './Input.ts'
import { PAPERS, PAPER_IDS, sheet } from './Papers.ts'
import type { PaperId } from './Papers.ts'
import { RoomView, SKY } from './RoomView.ts'
import { Sound, readMuted, saveMuted } from './Sound.ts'
import { Trail } from './Trail.ts'
import { WindView } from './WindView.ts'

export interface Options { zone?: ZoneId; paper?: PaperId; way?: Way; /** Holds the wind at one strength. */ wind?: number; /** Skips the opening. */ at?: 'throw'; stats: boolean }
type State = 'making' | 'playing' | 'paused'
/** Where the camera is, what it looks at, and where that sits on the screen. */
interface Shot { eye: Vector3; at: Vector3; fov: number; /** The middle of the picture, in pixels from the middle of the screen. */ dx: number; dy: number }

const CHOICE = 'crumple-zone:choice'
const BEST = 'crumple-zone:best'
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)
/** Seconds for the camera to move between scenes, and for the first sheet to crumple. */
const MOVE = 1.5
const FIRST = 1
/** Pixels a millisecond. Any slower and it's a change of mind, not a flick. */
const FLICK = 0.25
const DOTS = 10
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const v = new Vector3(), w = new Vector3(), tilt = new Quaternion(), matrix = new Matrix4(), still = new Quaternion(), LEVEL = new Vector3(0, 0, 1)

export class Game {
  readonly renderer: WebGLRenderer
  play!: Play
  state: State = 'making'
  sound?: Sound
  room!: RoomView
  wind!: WindView
  private scene = new Scene()
  private camera = new PerspectiveCamera(40, 1, 0.03, 60)
  private ball = new BallView()
  private litter = new Litter(60)
  private trail = new Trail()
  private dots = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshBasicMaterial({ color: '#fffdf4', transparent: true, depthWrite: false }), DOTS)
  private input: Input
  private root: HTMLElement
  private zone: ZoneId
  private paper: PaperId
  private way: Way
  private best = readBest()
  private fixed?: number
  private muted = readMuted()
  private calm = matchMedia('(prefers-reduced-motion: reduce)')
  private coarse = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch')

  /** The line being drawn on the screen, and the throw it stands for. */
  private grip?: Spot
  private aim?: Aim
  /** The aim set with the arrow keys, which stays until you use a finger or the mouse. */
  private keyed?: Aim
  /** How far the ball has moved in your hand, which follows the line smoothly. */
  private held = new Vector3()
  /** The last ball you threw, which the trail and the camera follow. */
  private flown?: Ball
  private thrown = 0
  private faint = 0
  /** Seconds since the first sheet started to crumple, on your desk. */
  private first = 9
  private beaten = false
  private note = { text: '', until: 0 }

  /** Where the sun is: 0 over the desk, and 1 or more in the room. */
  private turned = NaN
  private from?: Shot
  private moving = 1
  private shot?: Shot
  private look = { yaw: 0, pitch: 0 }
  private free = { x: 0, y: 0, wide: 1, high: 1 }

  private pictured = false
  private shown = false
  private accumulator = 0
  private last = 0
  private clock = 0
  private width = 1
  private height = 1
  private ratio: number
  private slow = { time: 0, frames: 0 }
  private stats?: HTMLElement
  private lock?: WakeLockSentinel
  private controller = new AbortController()

  constructor(root: HTMLElement, options: Options) {
    this.root = root
    const canvas = root.querySelector('canvas')!
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.toneMapping = NoToneMapping
    this.renderer.setClearColor(SKY, 1)
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = PCFShadowMap
    this.ratio = Math.min(devicePixelRatio, 2)
    if (this.coarse) root.classList.add('touched')

    const kept = readChoice()
    this.zone = options.zone ?? kept.zone ?? 'classroom'; this.paper = options.paper ?? kept.paper ?? 'lined'; this.way = options.way ?? kept.way ?? 'flick'; this.fixed = options.wind
    this.dots.frustumCulled = false; this.dots.renderOrder = 4
    this.scene.add(this.ball.root, this.litter.mesh, this.trail.mesh, this.dots)
    this.choices(); this.setPaper(); this.enter()

    const { signal } = this.controller, on = (id: string, act: () => void) => byId(id).addEventListener('click', e => {
      // After a click or a tap, Space throws again instead of pressing the button.
      if (e.detail) byId(id).blur()
      this.wake(); act()
    }, { signal })
    byId('choose').addEventListener('submit', e => { e.preventDefault(); this.wake(); this.start() }, { signal })
    on('pause', () => this.pause()); on('resume', () => this.pause()); on('again', () => this.make()); on('mute', () => this.mute()); on('photo', () => this.photo()); on('way', () => this.swap())
    this.input = new Input(canvas, {
      press: at => { this.wake(); if (this.state === 'playing') { this.grip = at; this.keyed = this.aim = undefined } },
      move: at => {
        if (!this.grip) return
        // A flick that dips first starts from its lowest point.
        if (this.way === 'flick' && at.y > this.grip.y) this.grip = at
        this.aim = stroke(this.way, at.x - this.grip.x, at.y - this.grip.y, this.height)
      },
      release: speed => { const { aim } = this; this.grip = this.aim = undefined; if (aim && this.state === 'playing' && (this.way === 'drag' || speed > FLICK)) this.launch(aim) },
      cancel: () => { this.grip = this.aim = undefined },
      throw: () => { this.wake(); if (this.state === 'playing') this.launch(this.keyed ??= { power: 0.3, heading: 0 }) },
      pause: () => this.pause(), mute: () => this.mute(), photo: () => { if (this.state !== 'making') this.photo() }, way: () => { if (this.state !== 'making') this.swap() }, again: () => this.make(),
    })
    addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && !this.coarse) { this.coarse = true; root.classList.add('touched') } }, { signal, passive: true })
    document.addEventListener('visibilitychange', () => {
      this.sound?.setActive(!document.hidden && this.state !== 'paused')
      if (document.hidden && this.play.phase === 'flying') this.pause()
      if (!document.hidden) this.stayAwake()
    }, { signal })
    if (options.stats) { this.stats = document.createElement('output'); this.stats.className = 'stats'; root.append(this.stats) }
    byId('mute').setAttribute('aria-pressed', String(this.muted))
    this.showWay()

    const sizer = new ResizeObserver(() => { this.resize(); if (this.state === 'paused') this.draw(0) })
    sizer.observe(canvas); signal.addEventListener('abort', () => sizer.disconnect())
    this.resize()
    if (options.at) { this.start(); this.first = 9; this.moving = 1; this.shot = undefined }
    this.last = performance.now()
    this.renderer.setAnimationLoop(now => this.frame(now))
  }

  // Choosing

  private choices() {
    const option = (group: 'paper' | 'zone', id: string, name: string, checked: boolean, body: HTMLElement) => {
      const label = document.createElement('label'), input = Object.assign(document.createElement('input'), { type: 'radio', name: group, value: id, checked })
      label.append(input, body)
      if (group === 'paper') { input.setAttribute('aria-label', name); label.title = name } else label.append(name)
      input.addEventListener('change', () => { if (group === 'paper') { this.paper = id as PaperId; this.setPaper() } else { this.zone = id as ZoneId; this.enter() } this.wake(); this.sound?.tap(); this.keep() }, { signal: this.controller.signal })
      this.root.querySelector(`.${group}s div`)!.append(label)
    }
    for (const id of PAPER_IDS) {
      const swatch = document.createElement('span'), paper = PAPERS[id]
      if ('ink' in paper) swatch.style.background = paper.ink
      else {
        // A corner of the real thing.
        const crop = document.createElement('canvas'), size = id === 'news' ? 420 : 190
        crop.width = 96; crop.height = 96
        crop.getContext('2d')!.drawImage(sheet(id), id === 'news' ? 60 : id === 'lined' ? 70 : 10, id === 'news' ? 190 : 110, size, size, 0, 0, 96, 96)
        swatch.style.backgroundImage = `url(${crop.toDataURL()})`
      }
      option('paper', id, paper.name, id === this.paper, swatch)
    }
    for (const id of ZONE_IDS) {
      const body = document.createElement('span')
      body.append(Object.assign(new Image(), { alt: '', width: 132, height: 92 }), document.createElement('b'))
      option('zone', id, ZONES[id].name, id === this.zone, body)
    }
    this.badges()
  }
  /** Your best streak on the picture of each room. */
  private badges() { this.root.querySelectorAll('.zones b').forEach((b, i) => { const best = this.best[ZONE_IDS[i]!]; b.textContent = best ? `Best ${best}` : '' }) }
  private setPaper() { this.ball.setPaper(this.paper); this.litter.setPaper(this.ball.map) }
  /** Goes into the chosen room. */
  private enter() {
    const zone: Zone = ZONES[this.zone]
    this.room?.dispose(); this.wind?.dispose()
    this.room = new RoomView(this.zone, this.coarse); this.wind = new WindView(zone)
    this.scene.add(this.room.root, this.wind.root)
    this.turned = NaN
    this.play = new Play(zone, this.best[this.zone], Math.random, this.fixed)
    this.clear(); this.beaten = false
    this.sound?.enter(zone.winds[0]!.source, zone.echo)
    this.score()
  }
  private clear() { this.play.tidy(); this.trail.clear(); this.flown = undefined; this.held.set(0, 0, 0); this.grip = this.aim = this.keyed = undefined }
  private keep() { try { localStorage.setItem(CHOICE, `${this.zone},${this.paper},${this.way}`) } catch { /* Storage may be disabled. */ } }
  /** Crumples the sheet and picks it up. */
  private start() {
    if (this.state !== 'making') return
    ;(document.activeElement as HTMLElement | null)?.blur()
    this.clear()
    this.first = 0
    this.sound?.crumple(FIRST)
    this.go('playing', true)
  }
  /** Back to the desk, for another paper or room. */
  private make() {
    if (this.state === 'making') return
    // A throw that's on its way still counts.
    while (this.play.phase === 'flying') this.play.step()
    this.happen(false)
    this.clear(); this.badges()
    this.sound?.setActive(true); this.sound?.turnOver()
    this.go('making', true)
  }

  // Throwing

  private launch(aim: Aim) {
    if (this.first < FIRST || !this.play.throw(aim)) return
    this.flown = this.play.ball
    this.trail.clear(); this.trail.add(0, HAND, 0); this.faint = 1
    this.thrown++
  }
  private swap() {
    if (this.play.phase === 'flying') return
    this.way = this.way === 'drag' ? 'flick' : 'drag'
    this.grip = this.aim = undefined
    this.keep(); this.showWay(); this.sound?.tap()
    this.say(this.way === 'drag' ? 'Drag back and let go' : 'Flick up, towards the bin')
  }
  private showWay() { byId('way').setAttribute('aria-label', this.way === 'drag' ? 'Throwing by dragging back. Change to flicking' : 'Throwing by flicking. Change to dragging back'); this.root.dataset.way = this.way }
  /** Everything the play has reported since the last frame. */
  private happen(aloud = true) {
    for (const { type, strength } of this.play.read()) {
      if (aloud) this.sound?.happen(type, strength)
      if (type === 'in' || type === 'miss') {
        if (type === 'miss') this.beaten = false
        this.score(type === 'in')
        if (aloud) this.sound?.crumple(NEXT)
        if (aloud && type === 'in' && this.play.streak === 1 && this.thrown < 12) this.say('Now it’s getting windy. Allow for it')
      }
      if (type === 'best') {
        this.best[this.zone] = strength
        try { localStorage.setItem(BEST, JSON.stringify(this.best)) } catch { /* Storage may be disabled. */ }
        // Only the first time in a streak, and not for your first ever basket.
        if (!this.beaten && strength > 1 && aloud) { this.sound?.cheer(); this.say('Your best yet!') }
        this.beaten = true; this.score(true)
      }
    }
  }
  private score(up = false) {
    const box = byId('score'), { streak, best } = this.play
    box.querySelector('b')!.textContent = String(streak); box.querySelector('small')!.textContent = best ? `Best ${best}` : ''
    box.classList.toggle('best', this.beaten && streak > 1)
    if (up && !this.calm.matches) { box.classList.remove('up'); void box.offsetWidth; box.classList.add('up') }
  }

  // Everything around the game

  private go(state: State, travel = false) {
    this.state = state; this.root.dataset.state = state
    if (travel && this.shot) { this.from = { ...this.shot, eye: this.shot.eye.clone(), at: this.shot.at.clone() }; this.moving = 0 }
    this.space(); this.stayAwake()
  }
  /** Starts the sound. iOS only allows it during a press. */
  private wake() {
    try {
      if (!this.sound) { this.sound = new Sound(this.muted); this.sound.enter(this.play.zone.winds[0]!.source, this.play.zone.echo) }
      if (this.state !== 'paused') this.sound.setActive(true)
    } catch { /* Sound is optional. */ }
  }
  private pause() {
    if (this.state === 'paused') { byId('resume').blur(); this.go('playing'); this.sound?.setActive(true); return }
    if (this.state !== 'playing') return
    this.input.drop()
    this.go('paused')
    this.sound?.setActive(false)
    void this.lock?.release()
    byId('resume').focus({ preventScroll: true })
  }
  private mute() {
    this.muted = !this.muted
    saveMuted(this.muted); this.sound?.setMuted(this.muted); byId('mute').setAttribute('aria-pressed', String(this.muted))
  }
  /** Saves the view. The lettering and buttons aren't on the canvas, so they stay out of the picture. */
  private photo() {
    // Draw the same frame again, because the browser empties the canvas once it has been shown.
    this.renderer.render(this.scene, this.camera)
    this.renderer.domElement.toBlob(blob => { if (blob) void save(blob) })
    const flash = this.root.querySelector('.flash')!
    flash.classList.add('on'); setTimeout(() => flash.classList.remove('on'), 60)
  }
  private stayAwake() {
    if (this.state !== 'playing' || (this.lock && !this.lock.released)) return
    navigator.wakeLock?.request('screen').then(lock => { this.lock = lock }, () => {})
  }
  private say(text: string) { this.note = { text, until: this.clock + 2.6 } }
  private hint() {
    let text = ''
    if (this.state === 'playing' && this.first > FIRST && !this.aim) {
      if (this.clock < this.note.until) text = this.note.text
      else if (this.play.phase === 'ready' && this.thrown < 3) text = (this.way === 'drag' ? 'Drag back and let go' : 'Flick up, towards the bin') + (this.coarse ? '' : ', or use the arrow keys and Space')
    }
    const hint = byId('hint')
    if (text && hint.textContent !== text) hint.textContent = text
    hint.classList.toggle('off', !text)
  }

  /** The part of the screen that's free for the sheet. */
  private space() {
    const box = this.renderer.domElement.getBoundingClientRect(), panel = this.root.querySelector('.make .panel')!.getBoundingClientRect(), title = this.root.querySelector('.make header')!.getBoundingClientRect()
    // On a short screen the title is beside the sheet instead of above the panel.
    if (this.width > this.height) { const x = this.height < 520 ? title.right - box.left : 0; this.free = { x, y: 0, wide: panel.left - box.left - x, high: this.height } }
    else this.free = { x: 0, y: title.bottom - box.top, wide: this.width, high: panel.top - title.bottom }
  }
  private resize() {
    const { clientWidth, clientHeight } = this.renderer.domElement
    if (!clientWidth || !clientHeight) return
    this.width = clientWidth; this.height = clientHeight
    this.renderer.setPixelRatio(Math.min(this.ratio, 2560 / this.width))
    this.renderer.setSize(this.width, this.height, false)
    this.camera.aspect = this.width / this.height
    this.space()
  }
  /** Draws fewer pixels if the device can't keep up. */
  private pace(ms: number) {
    const s = this.slow
    if (ms > 250) { s.time = s.frames = 0; return }
    s.time += ms; s.frames++
    if (s.time < 3000) return
    if (s.time / s.frames > 21 && this.ratio > 1) { this.ratio = Math.max(1, this.ratio - 0.25); this.resize() }
    s.time = s.frames = 0
  }

  // Every frame

  private frame(now: number) {
    const ms = now - this.last, dt = Math.min(0.1, ms / 1000)
    this.last = now
    if (this.state === 'paused') return
    this.pace(ms)
    if (this.state === 'playing') this.playing(dt)
    this.hum()
    this.hint()
    this.draw(dt)
    if (this.stats) {
      const { triangles, calls } = this.renderer.info.render, { phase, force, streak } = this.play
      this.stats.textContent = `${(1000 / ms).toFixed(0)} fps  ${this.renderer.domElement.width}×${this.renderer.domElement.height}  ${(triangles / 1000).toFixed(0)}k tris  ${calls} calls\n${phase}  wind ${force.toFixed(2)}  streak ${streak}`
    }
  }
  private playing(dt: number) {
    const { play, input } = this, [x, y] = input.arrows
    this.first += dt
    if ((x || y) && play.phase !== 'flying') { this.keyed ??= { power: 0.3, heading: 0 }; this.keyed.heading = clamp(this.keyed.heading + x * dt * 0.22, -0.7, 0.7); this.keyed.power = clamp(this.keyed.power + y * dt * 0.24, 0, 1) }
    this.accumulator += dt
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP
      play.step()
      if (this.flown && !this.flown.asleep) this.trail.add(...this.flown.p)
    }
    this.happen()
  }
  private hum() {
    const { play } = this, { zone, time, force } = play, making = this.state === 'making'
    // What it's like halfway along the throw, against the strongest it can be there.
    const blow = making ? 0 : zone.winds.reduce((most, one) => Math.max(most, Math.hypot(...air([one], [clamp(one.at[0], 0, zone.far), clamp(one.at[1] - 0.2, 1, 2), 0], time, force)) / one.speed * 1.6), 0)
    this.sound?.update(play.phase === 'flying' ? Math.hypot(...play.ball!.v) : 0, clamp(blow, 0, 1), making ? 0 : force)
  }

  private draw(dt: number) {
    const { play, ball, camera, room } = this, between = this.accumulator / STEP, playing = this.state !== 'making'
    this.clock += dt
    if (!this.pictured) { this.pictured = true; this.pictures() }
    if (!playing) play.time += dt

    // The sheet, or the ball it has become.
    const aim = play.phase === 'flying' ? undefined : this.aim ?? this.keyed, pull = this.aim ? aim!.power : 0, s = this.way === 'drag' ? -1 : 0.7
    this.held.lerp(v.set(s * pull * 0.2, s * pull * 0.05, s * Math.sin((this.aim?.heading ?? 0) * 2) * pull * 0.16), ease(18, dt))
    const flying = playing && play.phase === 'flying' ? play.ball! : undefined
    if (flying) {
      ball.crumple(1)
      ball.root.position.set(...flying.was).lerp(v.set(...flying.p), between)
      ball.root.quaternion.copy(lying(flying))
    } else {
      const t = !playing ? 0 : this.first < FIRST * 1.5 ? smooth(0, FIRST, this.first) : play.phase === 'next' ? smooth(0, NEXT * 0.95, play.since) : 1
      ball.crumple(t)
      if (this.first < FIRST * 1.5 || !playing) {
        const up = playing ? smooth(FIRST * 0.45, FIRST * 1.45, this.first) : 0
        ball.root.position.set(0, lerp(DESK[3] + 0.0012 + ball.low, HAND, up), 0)
        ball.root.quaternion.copy(flat)
      } else {
        // The next one comes up from the pile, facing you until it's a ball.
        const low = 1 - smooth(0, NEXT, play.phase === 'next' ? play.since : 9)
        ball.root.position.set(-0.05 * low, HAND - 0.3 * low, 0.06 * low).add(this.held)
        ball.root.position.y += Math.sin(this.clock * 1.7) * 0.003 * (this.calm.matches ? 0 : 1)
        ball.root.quaternion.copy(tilt.setFromAxisAngle(LEVEL, 0.7 * low + this.held.x * 2)).multiply(flat)
      }
    }
    this.litter.draw([...play.missed, ...play.caught], between)
    const { x, y, z } = ball.root.position
    room.below([x, y, z], !!flying)

    // The camera.
    const target = playing ? this.behind(dt) : this.above()
    this.moving = Math.min(1, this.moving + dt / (this.calm.matches ? 0.5 : MOVE))
    // The sun moves from its place over the desk to the room's own as you leave, and back again as you return.
    const turn = Math.min(2, playing ? this.first / (FIRST * 0.5) : 3 * (1 - this.moving))
    if (turn !== this.turned) { this.turned = turn; room.focus(turn) }
    if (this.from && this.moving < 1) {
      const t = smooth(0, 1, this.moving), { from } = this
      // Keep the ball in sight while you pick it up.
      if (playing) from.at.lerp(ball.root.position, ease(8, dt))
      target.eye.lerpVectors(from.eye, target.eye, t); target.at.lerpVectors(from.at, target.at, playing ? smooth(0.45, 1, this.moving) : t)
      for (const k of ['fov', 'dx', 'dy'] as const) target[k] = lerp(from[k], target[k], t)
    }
    this.shot = target
    camera.position.copy(target.eye); camera.lookAt(target.at)
    camera.fov = target.fov
    camera.setViewOffset(this.width, this.height, -target.dx, -target.dy, this.width, this.height)
    camera.updateMatrixWorld()
    this.wind.draw(play.time, playing ? play.force : 0, dt, camera.position)
    // Solid while it's on its way, and then faint.
    if (this.flown?.asleep || play.phase !== 'flying') this.faint = Math.max(0.42, this.faint - dt * 0.9)
    this.trail.draw(camera.position, this.faint * 0.92)
    this.preview(aim && playing && (this.way === 'drag' || this.keyed) && play.phase === 'ready' ? aim : undefined)
    this.renderer.render(this.scene, camera)
    if (!this.shown) { this.shown = true; window.loaded(1); byId('splash').classList.add('gone') }
  }
  /** The first third of the throw, as it would be in still air. */
  private preview(aim?: Aim) {
    const { dots } = this
    dots.visible = !!aim
    if (!aim) return
    const { zone } = this.play, ball = launch(zone, aim.power, aim.heading), end = reach(zone, aim.power) / 3, path: Vector3[] = [new Vector3(0, HAND, 0)]
    while (Math.hypot(ball.p[0], ball.p[2]) < end && path.length < 60) { step(zone, ball, 0, 0); path.push(new Vector3(...ball.p)) }
    for (let i = 0; i < DOTS; i++) {
      const at = (i + 1) / DOTS * (path.length - 1), k = Math.min(path.length - 2, Math.floor(at)), p = v.lerpVectors(path[k]!, path[k + 1]!, at - k)
      dots.setMatrixAt(i, matrix.compose(p, still, w.setScalar(p.distanceTo(this.camera.position) * 0.0052 * (1 - i / DOTS * 0.45))))
    }
    dots.instanceMatrix.needsUpdate = true
  }

  /** Over the desk. */
  private above(): Shot {
    const { free } = this, fov = 34, room = 1.18
    // The whole sheet has to fit in the free space, with a little to spare.
    const each = Math.max(0.297 * room / free.high, 0.21 * room / free.wide), back = each * this.height / (2 * Math.tan(fov * Math.PI / 360)), at = new Vector3(0, DESK[3], 0)
    return { eye: v.set(-0.2, 1, 0).normalize().multiplyScalar(back).add(at).clone(), at, fov, dx: free.x + free.wide / 2 - this.width / 2, dy: free.y + free.high / 2 - this.height / 2 }
  }
  /** Behind you and a little to one side, so that an arc looks like one. It stands still, and turns to keep the ball in view. */
  private behind(dt: number): Shot {
    const { play, look } = this, narrow = smooth(1.15, 0.55, this.camera.aspect), short = this.height < 520 ? 1 : 0, far = play.zone.far
    const eye = new Vector3(-0.7 - narrow * 0.1, 1.58 + narrow * 0.06, 0.15), fov = lerp(short ? 42 : 47, 64, narrow), half = Math.tan(fov * Math.PI / 360), wide = half * this.camera.aspect
    // The ball in your hand is most of the way down the screen, with the bin above it.
    const pitch = -Math.atan((eye.y - HAND) / -eye.x) + Math.atan(half * (short ? 0.68 : 0.64)), yaw = Math.atan2(-eye.z, far - eye.x) - narrow * 0.035
    const { flown } = this, watch = flown && !this.calm.matches && (play.phase !== 'ready' || (play.since < 0.35 && !this.grip))
    let turnTo = yaw, tipTo = pitch
    if (watch) {
      const p: Vec = [lerp(flown.was[0], flown.p[0], this.accumulator / STEP), lerp(flown.was[1], flown.p[1], this.accumulator / STEP), lerp(flown.was[2], flown.p[2], this.accumulator / STEP)]
      const ball = { yaw: Math.atan2(p[2] - eye.z, p[0] - eye.x), pitch: Math.atan2(p[1] - eye.y, Math.hypot(p[0] - eye.x, p[2] - eye.z)) }, side = Math.atan(wide * 0.45), over = Math.atan(half * 0.55), under = Math.atan(half * 0.72)
      turnTo = clamp(yaw, ball.yaw - side, ball.yaw + side); tipTo = clamp(pitch, ball.pitch - over, ball.pitch + under)
    }
    const k = this.shot && this.moving >= 1 ? ease(watch ? 9 : 5, dt) : 1
    look.yaw += (turnTo - look.yaw) * k; look.pitch += (tipTo - look.pitch) * k
    const c = Math.cos(look.pitch)
    return { eye, at: new Vector3(Math.cos(look.yaw) * c, Math.sin(look.pitch), Math.sin(look.yaw) * c).multiplyScalar(2).add(eye), fov, dx: 0, dy: 0 }
  }

  /** Small pictures of the rooms for the chooser. They are drawn in a corner of the game's own canvas, just before the next frame covers them. */
  private pictures() {
    const { renderer } = this, canvas = renderer.domElement, images = this.root.querySelectorAll<HTMLImageElement>('.zones img'), wide = 132, high = 92, ratio = renderer.getPixelRatio(), camera = new PerspectiveCamera(58, wide / high, 0.05, 60)
    renderer.setScissorTest(true); renderer.setViewport(0, 0, wide, high); renderer.setScissor(0, 0, wide, high)
    ZONE_IDS.forEach((id, i) => {
      const scene = new Scene(), room = new RoomView(id, true), wind = new WindView(ZONES[id]), { far } = ZONES[id]
      scene.add(room.root, wind.root)
      camera.position.set(-1.35 - far * 0.12, 1.95, 0.25); camera.lookAt(far * 0.8, 0.95 + far * 0.06, 0)
      for (let t = 0; t < 1; t += 0.05) wind.draw(1.5 + t, 0.8, 0.05, camera.position)
      renderer.render(scene, camera)
      const copy = document.createElement('canvas')
      copy.width = wide * ratio; copy.height = high * ratio
      copy.getContext('2d')!.drawImage(canvas, 0, canvas.height - copy.height, copy.width, copy.height, 0, 0, copy.width, copy.height)
      images[i]!.src = copy.toDataURL()
      room.dispose(); wind.dispose()
    })
    renderer.setScissorTest(false); renderer.setViewport(0, 0, canvas.clientWidth, canvas.clientHeight)
  }

  dispose() {
    this.controller.abort(); this.renderer.setAnimationLoop(null)
    this.input.dispose(); this.sound?.dispose(); void this.lock?.release(); this.stats?.remove(); this.ball.dispose(); this.litter.dispose(); this.room.dispose(); this.wind.dispose(); this.renderer.dispose()
    for (const group of this.root.querySelectorAll('fieldset div')) group.replaceChildren()
  }
}

function readChoice(): { zone?: ZoneId; paper?: PaperId; way?: Way } {
  try {
    const [zone, paper, way] = (localStorage.getItem(CHOICE) ?? '').split(',')
    return { zone: ZONE_IDS.find(id => id === zone), paper: PAPER_IDS.find(id => id === paper), way: (['drag', 'flick'] as const).find(id => id === way) }
  } catch { return {} }
}
function readBest(): Partial<Record<ZoneId, number>> {
  try {
    const kept = JSON.parse(localStorage.getItem(BEST) ?? '{}') as Record<string, unknown> | null
    return Object.fromEntries(ZONE_IDS.flatMap(id => { const n = kept?.[id]; return typeof n === 'number' && Number.isInteger(n) && n > 0 ? [[id, n]] : [] }))
  } catch { return {} }
}
async function save(blob: Blob) {
  const file = new File([blob], 'crumple-zone.png', { type: blob.type })
  // On an iPhone or iPad only the share sheet can save to Photos.
  if ('standalone' in navigator && navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }) } catch (error) { if ((error as Error).name === 'AbortError') return }
  }
  const url = URL.createObjectURL(file)
  Object.assign(document.createElement('a'), { href: url, download: file.name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
