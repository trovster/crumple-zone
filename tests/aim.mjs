// Finds throws that go in, and imitates people who judge the wind and let go less than perfectly.
export function aiming({ Ball: B, Noise: N, Play: P }) {
  const RAD = Math.PI / 180
  /** Plays a throw to its end. */
  const fly = (zone, { power, heading }, t0 = 0, force = 0) => {
    const ball = B.launch(zone, power, heading), hits = []
    let top = 0, t = 0
    for (; t < 10 && !ball.asleep; t += B.STEP) {
      B.step(zone, ball, t0 + t, force, what => hits.push(what)); top = Math.max(top, ball.p[1])
      if (hits.includes('in')) break
    }
    return { in: hits.includes('in'), hits, top, t, ball }
  }
  /** Where it comes down through the height of the rim, if nothing is in the way. */
  const lands = (zone, { power, heading }, t0, force) => {
    const ball = B.launch(zone, power, heading), empty = { ...zone, far: 1e4, solids: [], room: [-1e4, 1e4, 0, 1e4, -1e4, 1e4] }
    for (let t = 0; t < 8; t += B.STEP) {
      B.step(empty, ball, t0 + t, force)
      const { p, was } = ball
      if (p[1] <= B.BIN.high && was[1] > B.BIN.high) { const k = (was[1] - B.BIN.high) / (was[1] - p[1]); return [was[0] + (p[0] - was[0]) * k - zone.far, was[2] + (p[2] - was[2]) * k] }
    }
  }
  const calm = { power: B.EXACT, heading: 0 }
  /** The throw that comes down in the middle of the bin. */
  const solve = (zone, t0, force) => {
    let { power: p, heading: h } = calm
    for (let i = 0; i < 40; i++) {
      const a = lands(zone, { power: p, heading: h }, t0, force)
      if (!a) return
      if (Math.hypot(...a) < 0.01) return p > 0 && p <= 1 && Math.abs(h) < 35 * RAD ? { power: p, heading: h } : undefined
      const b = lands(zone, { power: p + 0.01, heading: h }, t0, force), c = lands(zone, { power: p, heading: h + 0.01 }, t0, force)
      const xp = (b[0] - a[0]) / 0.01, xh = (c[0] - a[0]) / 0.01, zp = (b[1] - a[1]) / 0.01, zh = (c[1] - a[1]) / 0.01, D = xp * zh - xh * zp
      p = N.clamp(p - 0.8 * (a[0] * zh - xh * a[1]) / D, 0.02, 1.3); h = N.clamp(h - 0.8 * (xp * a[1] - zp * a[0]) / D, -1, 1)
    }
  }
  const random = N.mulberry32(7), normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
  /** Someone who judges the wind to within `wind` and the distance to within `far`, and lets go within `px` of where they meant to. */
  const person = ({ wind, far, px }, way = 'drag', height = 852) => best => {
    const c = 1 + normal() * wind, s = 1 + normal() * far, power = (calm.power + (best.power - calm.power) * c) * s, a = best.heading * c / 0.5, full = Math.min(P.FULL[way][0], P.FULL[way][1] * height), side = way === 'drag' ? 1 : -1
    return P.stroke(way, side * (-Math.sin(a) * power * full + normal() * px), side * (Math.cos(a) * power * full + normal() * px), height) ?? calm
  }
  const good = (way, h) => person({ wind: 0.15, far: 0.02, px: way === 'flick' ? 10 : 5 }, way, h), casual = (way, h) => person({ wind: 0.4, far: 0.05, px: way === 'flick' ? 16 : 9 }, way, h)
  /** The share of throws that go in. */
  const score = (zone, who, force, tries) => {
    let n = 0
    for (let i = 0; i < tries; i++) { const t = random() * 60, best = force ? solve(zone, t, force) : calm; if (best && fly(zone, who(best), t, force).in) n++ }
    return n / tries
  }
  return { fly, lands, solve, calm, good, casual, score, random }
}
