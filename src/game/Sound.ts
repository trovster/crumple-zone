import { clamp, lerp } from '../sim/Noise.ts'
import type { Happening } from '../sim/Play.ts'
import type { Source } from '../sim/Wind.ts'

const KEY = 'crumple-zone:muted'
const LOUD = 1.1
export function readMuted() { try { return localStorage.getItem(KEY) === '1' } catch { return false } }
export function saveMuted(muted: boolean) { try { localStorage.setItem(KEY, muted ? '1' : '0') } catch { /* Storage may be disabled. */ } }

const between = (a: number, b: number) => a + Math.random() * (b - a)
/** A burst of filtered noise: how loud, how long, and the pitch it slides between. */
interface Burst { level: number; long: number; from: number; to?: number; q?: number; after?: number; attack?: number; type?: BiquadFilterType; dry?: boolean }

/** The sound of each thing that blows: the pitch of the air in still weather and at full strength, how sharp it is, and the hum of a motor. */
const BLOWS: Record<Source, { type: BiquadFilterType; low: number; high: number; q: number; level: number; motor?: number }> = {
  window: { type: 'bandpass', low: 260, high: 720, q: 0.7, level: 0.2 }, fan: { type: 'bandpass', low: 420, high: 1150, q: 0.6, level: 0.13, motor: 98 },
  aircon: { type: 'bandpass', low: 700, high: 1500, q: 0.45, level: 0.12, motor: 60 }, vent: { type: 'lowpass', low: 220, high: 760, q: 0.9, level: 0.19, motor: 82 }, draught: { type: 'bandpass', low: 380, high: 880, q: 3.2, level: 0.3 }, drum: { type: 'lowpass', low: 260, high: 900, q: 0.6, level: 0.17, motor: 73 },
}

/** Paper, air and an empty room, all synthesised. There are no recordings to download. */
export class Sound {
  readonly ctx: AudioContext
  private master: GainNode
  private dry: GainNode
  private room: ConvolverNode
  private noise: AudioBuffer
  private air: { filter: BiquadFilterNode; gain: GainNode }
  private wind: { filter: BiquadFilterNode; gain: GainNode }
  private motor: { osc: OscillatorNode; gain: GainNode }
  private source: Source = 'window'
  private next = 0

  /** Create this inside the first press: iOS only lets sound start from a touch. */
  constructor(muted = false) {
    const ctx = this.ctx = new AudioContext()
    this.master = ctx.createGain(); this.master.gain.value = muted ? 0 : LOUD
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -10; limit.ratio.value = 6
    this.master.connect(limit).connect(ctx.destination)
    this.dry = ctx.createGain(); this.dry.connect(this.master)
    this.noise = this.makeNoise()
    // The echo tells you how big the room is.
    this.room = ctx.createConvolver()
    const wet = ctx.createGain(); wet.gain.value = 0.55
    this.room.connect(wet).connect(this.master)
    // The ventilation, far away.
    const hum = this.layer('lowpass', 130, 0.6, 0.6)
    hum.gain.gain.setTargetAtTime(0.1, ctx.currentTime, 2)
    this.air = this.layer('bandpass', 900, 0.5)
    this.wind = this.layer('bandpass', 400, 0.7, 0.9)
    const osc = ctx.createOscillator(), gain = ctx.createGain()
    osc.type = 'triangle'; gain.gain.value = 0; osc.connect(gain).connect(this.dry); osc.start()
    this.motor = { osc, gain }
    this.next = ctx.currentTime + 6
  }

  private layer(type: BiquadFilterType, frequency: number, q: number, rate = 1) {
    const { ctx } = this, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
    source.buffer = this.noise; source.loop = true; source.playbackRate.value = rate
    filter.type = type; filter.frequency.value = frequency; filter.Q.value = q; gain.gain.value = 0
    source.connect(filter).connect(gain).connect(this.dry)
    source.start(0, Math.random() * 3)
    return { filter, gain }
  }
  private makeNoise() {
    const { ctx } = this, buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), data = buffer.getChannelData(0)
    // Between white and pink: papery, without the hiss.
    let last = 0
    for (let i = 0; i < data.length; i++) { const w = Math.random() * 2 - 1; last = last * 0.86 + w * 0.32; data[i] = last * 0.75 + w * 0.12 }
    const fade = Math.floor(ctx.sampleRate / 4)
    for (let i = 0; i < fade; i++) data[data.length - fade + i] = lerp(data[data.length - fade + i]!, data[i]!, i / fade)
    return buffer
  }
  /** Moves to another room, with its own echo and its own wind. */
  enter(source: Source, echo: number) {
    const { ctx } = this, rate = ctx.sampleRate, buffer = ctx.createBuffer(2, Math.floor(rate * echo), rate), small = Math.min(1, echo / 1.9)
    for (let side = 0; side < 2; side++) {
      const data = buffer.getChannelData(side)
      let dull = 0
      for (let i = 0; i < data.length; i++) {
        const t = i / rate / echo, soft = Math.exp(-t * 2.8)
        dull += ((Math.random() * 2 - 1) - dull) * (0.12 + 0.6 * soft) // The far end of an echo is duller.
        data[i] = dull * Math.exp(-t * 6.4) * Math.min(1, i / rate / 0.006) * 0.5
      }
      for (const [at, level] of [[0.021, 0.5], [0.037, 0.4], [0.058, 0.35], [0.094, 0.25]] as const) data[Math.floor((at * (0.25 + 0.75 * small) + side * 0.003) * rate)]! += level
    }
    this.room.buffer = buffer
    const { type, q, motor } = BLOWS[this.source = source]
    this.wind.filter.type = type; this.wind.filter.Q.value = q
    if (motor) this.motor.osc.frequency.value = motor
  }

  private burst({ level, long, from, to = from, q = 0.8, after = 0, attack = 0.008, type = 'bandpass', dry }: Burst) {
    const { ctx } = this, t = ctx.currentTime + after, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
    source.buffer = this.noise; filter.type = type; filter.Q.value = q
    filter.frequency.setValueAtTime(from, t); filter.frequency.exponentialRampToValueAtTime(to, t + long)
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(level, t + attack); gain.gain.exponentialRampToValueAtTime(0.0008, t + long)
    source.connect(filter).connect(gain); gain.connect(this.dry)
    if (!dry) gain.connect(this.room)
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect() }
    source.start(t, Math.random() * 3); source.stop(t + long + 0.02)
  }
  private tone(from: number, to: number, long: number, level: number, after = 0, type: OscillatorType = 'sine') {
    const { ctx } = this, t = ctx.currentTime + after, osc = ctx.createOscillator(), gain = ctx.createGain()
    osc.type = type; osc.frequency.setValueAtTime(from, t); osc.frequency.exponentialRampToValueAtTime(to, t + long)
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(level, t + 0.006); gain.gain.exponentialRampToValueAtTime(0.0008, t + long)
    osc.connect(gain); gain.connect(this.dry); gain.connect(this.room)
    osc.onended = () => { osc.disconnect(); gain.disconnect() }
    osc.start(t); osc.stop(t + long + 0.02)
  }
  /** Lots of tiny crackles. */
  private rustle(count: number, over: number, level: number, dry = true) {
    for (let i = 0; i < count; i++) this.burst({ level: level * between(0.3, 1), long: between(0.015, 0.06), from: between(1800, 6500), q: 1.6, after: Math.random() * over, attack: 0.002, dry })
  }

  setMuted(muted: boolean) { this.master.gain.setTargetAtTime(muted ? 0 : LOUD, this.ctx.currentTime, 0.05) }
  /** Stops the clock too, so nothing piles up while the tab is hidden or the game is paused. */
  setActive(active: boolean) { void (active ? this.ctx.resume() : this.ctx.suspend()).catch(() => {}) }

  /** A choice, or a button. */
  tap() { this.rustle(3, 0.05, 0.16) }
  /** A sheet scrunching up in your hand. */
  crumple(long: number) {
    this.rustle(Math.round(34 + long * 34), long * 0.85, 0.3)
    this.burst({ level: 0.26, long: long * 0.7, from: 1300, to: 3400, q: 0.7, attack: long * 0.25, dry: true }); this.burst({ level: 0.2, long: long * 0.45, from: 2600, to: 1500, q: 0.9, after: long * 0.4, attack: 0.05, dry: true })
  }
  /** A fresh sheet on the desk. */
  turnOver() { this.rustle(16, 0.45, 0.16); this.burst({ level: 0.16, long: 0.5, from: 500, to: 1300, q: 0.7, attack: 0.2, dry: true }) }

  happen(what: Happening, strength: number) {
    if (what === 'throw') { this.burst({ level: 0.22 + 0.3 * strength, long: 0.24 + 0.2 * strength, from: 420, to: 1500 + 900 * strength, q: 0.9, attack: 0.05 }); this.rustle(3, 0.06, 0.12) }
    else if (what === 'floor' || what === 'solid') { this.tone(what === 'floor' ? 135 : 170, 80, 0.09, 0.2 * strength); this.burst({ level: 0.5 * strength, long: 0.1, from: 2300, to: 900, q: 0.7 }); this.rustle(Math.ceil(7 * strength), 0.09, 0.3 * strength, false) }
    // The rim rings, because the bin is made of wire.
    else if (what === 'rim' || what === 'bin') { for (const [f, l] of [[823, 0.09], [1318, 0.05], [2140, 0.03]] as const) this.tone(f, f * 0.995, 0.3, l * (0.3 + strength), 0, 'triangle'); this.burst({ level: 0.4 * strength, long: 0.07, from: 2600, to: 1200, q: 0.8 }) }
    else if (what === 'in') {
      this.rustle(16, 0.2, 0.34, false); this.burst({ level: 0.36, long: 0.16, from: 1900, to: 600, q: 0.7 }); this.tone(196, 120, 0.12, 0.16)
      // Two notes that climb with your streak.
      const f = 392 * 2 ** (Math.round(strength * 12) / 12); this.tone(f, f, 0.3, 0.07, 0.05, 'triangle'); this.tone(f * 1.5, f * 1.5, 0.42, 0.06, 0.14, 'triangle')
    }
  }
  /** Beating your best. */
  cheer() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.5, 0.075, 0.2 + i * 0.085, 'triangle')); this.rustle(24, 0.7, 0.12, false) }

  /** The rush of the ball, and how hard the wind is blowing where you'd throw, 0 to 1. */
  update(speed: number, blow: number, force: number) {
    const t = this.ctx.currentTime, rush = clamp((speed - 2) / 9, 0, 1), { low, high, level, motor } = BLOWS[this.source]
    this.air.gain.gain.setTargetAtTime(speed ? 0.01 + 0.13 * rush * rush : 0, t, 0.09)
    this.air.filter.frequency.setTargetAtTime(480 + 1500 * rush, t, 0.12)
    this.wind.gain.gain.setTargetAtTime(level * (blow * 0.85 + force * 0.15), t, 0.15)
    this.wind.filter.frequency.setTargetAtTime(low + (high - low) * blow, t, 0.2)
    this.motor.gain.gain.setTargetAtTime(motor ? 0.006 + 0.02 * force : 0, t, 0.3)
    if (t < this.next) return
    this.next = t + between(9, 26)
    if (Math.random() < 0.45) { this.tone(95, 60, 0.3, 0.09); this.burst({ level: 0.05, long: 0.25, from: 400, to: 200, q: 0.7 }) } // A door, somewhere.
    else { const f = between(2300, 3000), n = Math.floor(between(2, 5)); for (let i = 0; i < n; i++) this.tone(f * between(0.95, 1.15), f * between(0.8, 1.2), between(0.05, 0.13), 0.011, i * 0.16) } // A bird outside.
  }
  dispose() { void this.ctx.close() }
}
