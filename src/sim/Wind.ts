export type Vec = [number, number, number]
/** What the air comes out of. */
export type Source = 'window' | 'fan' | 'aircon' | 'vent' | 'draught' | 'drum'
export type Rhythm = { kind: 'steady' } | { kind: 'gust'; every: number; /** The share of it that never stops. */ low: number } | { kind: 'sweep'; every: number; /** Degrees to either side. */ to: number }

/** One thing that blows. Distances are in metres, speeds in metres a second and angles in degrees. */
export interface Wind {
  source: Source
  at: Vec
  /** The way it blows: 0 is from you to the bin, and 90 is to the right. */
  to: number
  up: number
  /** The size of the stream where it starts, and how much wider it gets for each metre. */
  wide: number
  spread: number
  speed: number
  /** How far away it is half as fast. */
  reach: number
  rhythm: Rhythm
}

const RAD = Math.PI / 180
/** How hard it is blowing at a moment, 0 to 1, and how far round it has turned, in radians. */
export function beat({ rhythm: r }: Wind, time: number) {
  if (r.kind === 'steady') return { power: 1, turn: 0 }
  const a = time * 2 * Math.PI / r.every
  return r.kind === 'gust' ? { power: r.low + (1 - r.low) * (0.5 - 0.5 * Math.cos(a)), turn: 0 } : { power: 1, turn: r.to * RAD * Math.sin(a) }
}
/** The way it is blowing at a moment. */
export function facing(wind: Wind, time: number): Vec {
  const h = wind.to * RAD + beat(wind, time).turn, u = wind.up * RAD
  return [Math.cos(h) * Math.cos(u), Math.sin(u), Math.sin(h) * Math.cos(u)]
}

/** The speed of the air at a point and a moment. This is all the wind there is: it moves the ball, the wisps and whatever flaps. */
export function air(winds: readonly Wind[], [x, y, z]: Vec, time: number, force: number): Vec {
  const sum: Vec = [0, 0, 0]
  if (!force) return sum
  for (const w of winds) {
    const d = facing(w, time), qx = x - w.at[0], qy = y - w.at[1], qz = z - w.at[2], along = qx * d[0] + qy * d[1] + qz * d[2]
    if (along < 0) continue
    const off = (qx - along * d[0]) ** 2 + (qy - along * d[1]) ** 2 + (qz - along * d[2]) ** 2, wide = w.wide + w.spread * along
    const speed = force * beat(w, time).power * w.speed / (1 + along / w.reach) * Math.exp(-off / wide ** 2)
    sum[0] += speed * d[0]; sum[1] += speed * d[1]; sum[2] += speed * d[2]
  }
  return sum
}
