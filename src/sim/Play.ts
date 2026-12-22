import { RADIUS, STEP, launch, step } from './Ball.ts'
import type { Ball } from './Ball.ts'
import { clamp } from './Noise.ts'
import type { Vec } from './Wind.ts'
import type { Zone } from './Zones.ts'

export type Way = 'drag' | 'flick'
export interface Aim { /** 0 to 1. */ power: number; /** To the right, in radians. */ heading: number }
/** A full line in pixels, and the share of the screen's height it may take. A flick is less accurate than a drag, so its line is longer. */
export const FULL = { drag: [240, 0.6], flick: [380, 0.8] } as const
/** The aim turns this much for each degree that the line does. */
const HEAD = 0.5
/** Lines shorter than this many pixels are a change of mind. */
const LEAST = 14
/** The throw for a line on the screen. A drag is pulled away from the bin and a flick goes towards it, and otherwise they're the same. */
export function stroke(way: Way, dx: number, dy: number, height: number): Aim | undefined {
  const s = way === 'drag' ? 1 : -1, x = -dx * s, y = dy * s, long = Math.hypot(x, y), [most, share] = FULL[way]
  if (long < LEAST || y <= 0) return
  return { power: Math.min(1, long / Math.min(most, share * height)), heading: Math.atan2(x, y) * HEAD }
}

/** Baskets in a row until the wind is at its strongest. */
export const WINDIEST = 8
/** Seconds until the next ball is in your hand, and until a ball that's stuck somewhere counts as a miss. */
export const NEXT = 0.42
const LONGEST = 6
/** Balls left on the floor, and in the bin. */
const FLOOR = 30
const LAYER = 7
const LAYERS = 4

export type Happening = 'throw' | 'floor' | 'solid' | 'rim' | 'bin' | 'in' | 'miss' | 'best' | 'ready'
/** ready: in your hand. flying: on its way. next: it has gone in or missed, and you're picking up another. */
export type Phase = 'ready' | 'flying' | 'next'

export class Play {
  readonly zone: Zone
  phase: Phase = 'ready'
  since = 0
  time = 0
  /** Baskets in a row, and the most there have been in this room. */
  streak = 0
  best: number
  /** How strong the wind is, from 0 to 1. It only changes while the ball is in your hand, and never suddenly. */
  force = 0
  private target = 0
  ball?: Ball
  readonly missed: Ball[] = []
  readonly caught: Ball[] = []
  private baskets = 0
  private happened: { type: Happening; strength: number }[] = []
  private random: () => number
  private fixed?: number

  /** `fixed` holds the wind at one strength, for development. */
  constructor(zone: Zone, best = 0, random: () => number = Math.random, fixed?: number) {
    this.zone = zone; this.best = best; this.random = random; this.fixed = fixed
    this.time = random() * 60
    this.force = this.target = fixed ?? 0
  }
  private say(type: Happening, strength = 1) { this.happened.push({ type, strength }) }
  /** What has happened since the last time you asked. */
  read() { return this.happened.splice(0) }

  throw({ power, heading }: Aim) {
    if (this.phase !== 'ready') return false
    this.ball = launch(this.zone, clamp(power, 0, 1), heading)
    this.phase = 'flying'; this.since = 0
    this.say('throw', power)
    return true
  }
  step() {
    this.time += STEP; this.since += STEP
    if (this.phase !== 'flying') this.force += clamp(this.target - this.force, -STEP * 0.7, STEP * 0.35)
    if (this.phase === 'next' && this.since >= NEXT) { this.phase = 'ready'; this.since = 0; this.say('ready') }
    for (const ball of [...this.missed, ...this.caught]) step(this.zone, ball, this.time, this.force, (what, speed) => { if (speed > 0.5) this.say(what === 'in' ? 'floor' : what, clamp(speed / 7, 0.05, 1) * 0.7) })
    if (this.phase !== 'flying') return
    const ball = this.ball!
    let end: 'in' | 'miss' | undefined
    step(this.zone, ball, this.time, this.force, (what, speed) => {
      if (what === 'in') end = 'in'; else this.say(what, clamp(speed / 7, 0.05, 1))
      // From the floor it can't bounce as high as the rim.
      if (what === 'floor') end ??= 'miss'
    })
    if (ball.asleep || this.since > LONGEST) end ??= 'miss'
    if (end === 'in') this.basket(ball); else if (end) this.miss(ball)
  }
  private basket(ball: Ball) {
    const n = this.baskets++, layer = Math.min(LAYERS - 1, Math.floor(n / LAYER)), i = n % LAYER, a = i * Math.PI / 3 + layer * 0.5, r = i === LAYER - 1 ? 0 : 0.085 + layer * 0.007
    // The last layer is used again and again, so the bin never overflows.
    const slot: Vec = [this.zone.far + Math.cos(a) * r, RADIUS + layer * 0.055 + (i % 2) * 0.012, Math.sin(a) * r], index = layer * LAYER + i
    ball.slot = slot; this.caught[index] = ball
    this.streak++
    this.say('in', clamp(this.streak / WINDIEST, 0, 1))
    if (this.streak > this.best) { this.best = this.streak; this.say('best', this.streak) }
    // A little different each time, so that the same throw never works twice in a row.
    this.end(Math.min(1, this.streak / WINDIEST) * (0.85 + 0.15 * this.random()))
  }
  private miss(ball: Ball) {
    this.missed.push(ball)
    if (this.missed.length > FLOOR) this.missed.shift()
    this.streak = 0
    this.say('miss')
    this.end(0)
  }
  private end(target: number) { this.ball = undefined; this.phase = 'next'; this.since = 0; this.target = this.fixed ?? target }
  /** Clears up all the paper. */
  tidy() { this.missed.length = this.caught.length = this.baskets = 0; this.happened.length = 0 }
}
