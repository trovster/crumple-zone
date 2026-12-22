import { clamp } from './Noise.ts'
import { air } from './Wind.ts'
import type { Vec } from './Wind.ts'
import { HAND } from './Zones.ts'
import type { Zone } from './Zones.ts'

/** Seconds for one step of the game. */
export const STEP = 1 / 60
/** Each step is cut into this many, so that a fast ball can't pass through the side of the bin. */
const PARTS = 8
const DT = STEP / PARTS
const G = 9.81
/** A sheet of A4 weighs 5 g and crumples into a ball this big. */
export const RADIUS = 0.033
const DRAG = 0.5 * 1.2 * 0.5 * Math.PI * RADIUS ** 2 / 0.005
export const BIN = { top: 0.19, foot: 0.15, high: 0.36 }
/** With no pull at all, a throw goes NEAR times as far as the bin, and with a full one FAR times as far. */
export const NEAR = 0.5
export const FAR = 1.6
/** The pull that reaches the bin in still air. */
export const EXACT = (1 - NEAR) / (FAR - NEAR)

export type Hit = 'floor' | 'solid' | 'rim' | 'bin' | 'in'
export interface Ball {
  p: Vec
  v: Vec
  /** Where it was one step ago, to draw it in between. */
  was: Vec
  /** How far it has rolled over, in radians, about an axis that it keeps. */
  turned: number
  spin: number
  axis: Vec
  /** It has gone into the bin, and settles here. */
  slot?: Vec
  /** Seconds that it has hardly moved. After a moment it stays where it is. */
  still: number
  asleep: boolean
}

/** The distance that a throw carries down to the height of the rim, in still air. */
export const reach = (zone: Zone, power: number) => zone.far * (NEAR + (FAR - NEAR) * power)
const speeds = new Map<string, number>()
/** The speed that carries this far in still air. A pull sets the distance, so that a pixel is worth the same all the way along. */
export function speedFor(far: number, loft: number) {
  const key = `${loft}:${Math.round(far * 500)}`
  let speed = speeds.get(key)
  if (speed === undefined) {
    let low = 0.1, high = 40
    for (let i = 0; i < 26; i++) {
      const middle = (low + high) / 2
      if (carry(middle, loft) < far) low = middle; else high = middle
    }
    speeds.set(key, speed = low)
  }
  return speed
}
function carry(speed: number, loft: number) {
  let x = 0, y = HAND, u = Math.cos(loft * Math.PI / 180) * speed, w = Math.sin(loft * Math.PI / 180) * speed
  while (y > BIN.high || w > 0) { const s = Math.hypot(u, w); u -= DRAG * s * u * DT; w -= (DRAG * s * w + G) * DT; x += u * DT; y += w * DT }
  return x
}

export function launch(zone: Zone, power: number, heading: number): Ball {
  const speed = speedFor(reach(zone, power), zone.loft), loft = zone.loft * Math.PI / 180, c = Math.cos(loft) * speed
  return { p: [0, HAND, 0], was: [0, HAND, 0], v: [c * Math.cos(heading), Math.sin(loft) * speed, c * Math.sin(heading)], turned: 0, spin: 9 + power * 7, axis: [Math.sin(heading) * 0.9, 0.42, -Math.cos(heading) * 0.9], still: 0, asleep: false }
}

/** Moves the ball on by one step, and says what it touched and how hard. */
export function step(zone: Zone, ball: Ball, time: number, force: number, hit: (what: Hit, speed: number) => void = () => {}) {
  ball.was = [...ball.p]
  if (ball.asleep) return
  for (let i = 0; i < PARTS && !ball.asleep; i++) part(zone, ball, time + i * DT, force, hit)
}
function part(zone: Zone, ball: Ball, time: number, force: number, hit: (what: Hit, speed: number) => void) {
  const { p, v } = ball, w = ball.slot ? [0, 0, 0] : air(zone.winds, p, time, force), rx = w[0]! - v[0], ry = w[1]! - v[1], rz = w[2]! - v[2], rush = DRAG * Math.hypot(rx, ry, rz) * DT
  v[0] += rush * rx; v[1] += rush * ry - G * DT; v[2] += rush * rz
  for (let i = 0; i < 3; i++) p[i]! += v[i]! * DT
  ball.turned += ball.spin * DT
  let touching = false
  /** Pushes it out along a direction, and bounces it if it was going the other way. */
  const push = (x: number, y: number, z: number, deep: number, what: Hit, bounce: number, rub: number) => {
    p[0] += x * deep; p[1] += y * deep; p[2] += z * deep
    touching = true
    const into = v[0] * x + v[1] * y + v[2] * z
    if (into >= 0) return
    // It's paper, so a gentle touch doesn't bounce at all and soon stops it.
    const soft = -into < 0.3, slide = Math.hypot(v[0] - into * x, v[1] - into * y, v[2] - into * z), keep = soft ? Math.max(0, 1 - 3.5 * DT / (slide || 1)) : rub, back = soft ? 0 : -into * bounce
    v[0] = (v[0] - into * x) * keep + back * x; v[1] = (v[1] - into * y) * keep + back * y; v[2] = (v[2] - into * z) * keep + back * z
    // On the ground it rolls as fast as it moves.
    ball.spin = soft ? slide * keep / RADIUS : ball.spin * 0.6
    if (!soft) hit(what, -into)
  }

  if (ball.slot) {
    // Down among the others.
    const [x, y, z] = ball.slot, near = clamp(1 - (p[1] - y) / 0.2, 0, 1) * 9 * DT
    p[0] += (x - p[0]) * near; p[2] += (z - p[2]) * near
    if (p[1] < y) push(0, 1, 0, y - p[1], 'in', 0.2, 0.5)
  }
  const [x0, x1, , y1, z0, z1] = zone.room
  if (p[1] < RADIUS) push(0, 1, 0, RADIUS - p[1], 'floor', 0.35, 0.8)
  if (p[1] > y1 - RADIUS) push(0, -1, 0, p[1] - y1 + RADIUS, 'solid', 0.4, 0.8)
  if (p[0] > x1 - RADIUS) push(-1, 0, 0, p[0] - x1 + RADIUS, 'solid', 0.4, 0.8)
  if (p[0] < x0 + RADIUS) push(1, 0, 0, x0 + RADIUS - p[0], 'solid', 0.4, 0.8)
  if (p[2] < z0 + RADIUS) push(0, 0, 1, z0 + RADIUS - p[2], 'solid', 0.4, 0.8)
  if (p[2] > z1 - RADIUS) push(0, 0, -1, p[2] - z1 + RADIUS, 'solid', 0.4, 0.8)
  for (const { box: [a, b, c, d, e, f] } of zone.solids) {
    const x = p[0] - clamp(p[0], a, b), y = p[1] - clamp(p[1], c, d), z = p[2] - clamp(p[2], e, f), away = Math.hypot(x, y, z)
    if (away > 0 && away < RADIUS) push(x / away, y / away, z / away, RADIUS - away, 'solid', 0.35, 0.8)
  }

  // The bin: its rim, and then its side from either direction.
  const x = p[0] - zone.far, z = p[2], r = Math.hypot(x, z) || 1e-9, out = r - BIN.top, over = p[1] - BIN.high, near = Math.hypot(out, over)
  if (over > 0) { if (near < RADIUS) push(out / near * x / r, over / near, out / near * z / r, RADIUS - near, 'rim', 0.3, 0.9) }
  else {
    const side = BIN.foot + (BIN.top - BIN.foot) * p[1] / BIN.high
    if (r < side) {
      if (!ball.slot && over < -RADIUS) hit('in', Math.hypot(...v))
      if (r > side - RADIUS) push(-x / r, 0, -z / r, r - side + RADIUS, 'bin', 0.3, 0.9)
    } else if (r < side + RADIUS) push(x / r, 0, z / r, side + RADIUS - r, 'bin', 0.3, 0.9)
  }

  ball.still = touching && Math.hypot(...v) < 0.16 ? ball.still + DT : 0
  if (ball.still > 0.2) { ball.asleep = true; ball.spin = 0; v.fill(0) }
}
