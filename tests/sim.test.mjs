import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { aiming } from './aim.mjs'
import { modules } from './harness.mjs'

const { server, result: [W, Z, B, P, N, I] } = await modules(['sim/Wind', 'sim/Zones', 'sim/Ball', 'sim/Play', 'sim/Noise', 'game/Input'])
after(() => server.close())
const { ZONES, ZONE_IDS } = Z, zones = ZONE_IDS.map(id => [id, ZONES[id]]), { fly, lands, solve, calm, casual, score, random } = aiming({ Ball: B, Noise: N, Play: P })
const speed = v => Math.hypot(...v)

test('wind is strongest at its source, fades with distance and is nought in still air', () => {
  for (const [id, zone] of zones) for (const wind of zone.winds) {
    const t = 3, d = W.facing(wind, t), along = s => speed(W.air([wind], wind.at.map((v, i) => v + d[i] * s), t, 1))
    assert.ok(along(0.01) >= along(1) && along(1) >= along(3) && along(3) > 0, id)
    assert.deepEqual(W.air([wind], [1, 1, 0], t, 0), [0, 0, 0])
    assert.ok(Math.abs(speed(W.air([wind], [1, 1, 0], t, 0.5)) * 2 - speed(W.air([wind], [1, 1, 0], t, 1))) < 1e-9)
  }
})
test('wind never jumps between two steps', () => {
  for (const [id, zone] of zones) for (let i = 0; i < 600; i++) {
    const p = [zone.far * (i % 7) / 7, 0.5 + i % 4 * 0.5, (i % 5 - 2) * 0.4], a = W.air(zone.winds, p, i / 60, 1), b = W.air(zone.winds, p, (i + 1) / 60, 1)
    assert.ok(speed(a.map((v, k) => v - b[k])) < 0.35, id)
  }
})

test('in still air a throw lands within 2 cm of where the pull says', () => {
  for (const [id, zone] of zones) for (const power of [0, 0.2, B.EXACT, 0.7, 1]) {
    const [x, z] = lands(zone, { power, heading: 0 }, 0, 0)
    assert.ok(Math.abs(x + zone.far - B.reach(zone, power)) < 0.02 && Math.abs(z) < 1e-9, `${id} ${power}: ${x}`)
  }
  for (const [id, zone] of zones) assert.ok(fly(zone, calm).in, id)
})
test('nothing gets into the bin except over the rim', () => {
  const zone = ZONES.classroom
  for (let i = 0; i < 4000; i++) {
    const a = random() * 7, high = 0.04 + random() * 0.26, speed = 2 + random() * 12, ball = { ...B.launch(zone, 0.5, 0), p: [zone.far + Math.cos(a) * 0.5, high, Math.sin(a) * 0.5], v: [-Math.cos(a) * speed, (random() - 0.5) * 2, -Math.sin(a) * speed] }
    for (let k = 0; k < 12; k++) { const y = ball.p[1]; B.step(zone, ball, 0, 0); if (y > 0.3) break; assert.ok(Math.hypot(ball.p[0] - zone.far, ball.p[2]) > 0.14, `through the side at ${speed.toFixed(1)} m/s`) }
  }
})

test('a drag and a flick of the same share and angle are the same throw', () => {
  for (const height of [852, 393]) for (const [share, angle] of [[0.4, 0.3], [0.5, -0.2], [1, 0]]) {
    const line = way => { const full = Math.min(P.FULL[way][0], P.FULL[way][1] * height) * share, s = way === 'drag' ? 1 : -1; return P.stroke(way, -s * Math.sin(angle) * full, s * Math.cos(angle) * full, height) }
    const a = line('drag'), b = line('flick')
    assert.ok(Math.abs(a.power - share) < 1e-9 && Math.abs(a.power - b.power) < 1e-9 && Math.abs(a.heading - b.heading) < 1e-9 && Math.abs(a.heading - angle / 2) < 1e-9)
  }
  // The wrong way, or hardly at all, is no throw.
  assert.equal(P.stroke('drag', 0, -100, 852), undefined); assert.equal(P.stroke('flick', 0, 100, 852), undefined); assert.equal(P.stroke('drag', 3, 5, 852), undefined)
})

for (const [id, zone] of zones) test(`${zone.name}: every wind can be beaten, and has to be allowed for`, () => {
  let ignored = 0, tries = 0
  const period = Math.max(...zone.winds.map(w => w.rhythm.every ?? 1))
  for (const force of [0.25, 0.5, 0.75, 1]) for (let i = 0; i < 12; i++) {
    const t = period * i / 12, best = solve(zone, t, force)
    assert.ok(best, `no throw at ${t.toFixed(1)} s, ${force}`)
    const { in: scored, hits, top } = fly(zone, best, t, force)
    assert.ok(scored && !hits.includes('solid'), `${id} ${t.toFixed(1)} s, ${force}: ${hits}`)
    assert.ok(top < zone.room[3] - 0.05)
    if (force === 1) { tries++; if (fly(zone, calm, t, 1).in) ignored++ }
  }
  assert.ok(ignored <= tries * 0.1, `ignoring the wind got ${ignored} of ${tries}`)
})
test('a casual player has a fair chance', () => {
  const easy = score(ZONES.classroom, casual('drag'), 0, 600), hard = score(ZONES['sports-hall'], casual('drag'), 1, 120), flick = score(ZONES.classroom, casual('flick'), 0, 600)
  assert.ok(easy >= 0.65, `calm Classroom ${easy}`); assert.ok(flick >= 0.55, `flicking ${flick}`); assert.ok(hard >= 0.04, `windiest Sports hall ${hard}`)
})

/** Plays until the ball is in your hand again. */
const turn = (play, aim) => { const seen = []; assert.ok(play.throw(aim)); for (let i = 0; i < 900 && play.phase !== 'ready'; i++) { play.step(); seen.push(...play.read()) } assert.equal(play.phase, 'ready'); return seen.map(e => e.type) }
test('a basket adds one and makes it windier, and a miss resets both', () => {
  const play = new P.Play(ZONES.classroom, 2, N.mulberry32(3)), wait = () => { for (let i = 0; i < 240; i++) play.step() }
  let last = 0
  for (let n = 1; n <= 10; n++) {
    const seen = turn(play, solve(play.zone, play.time, play.force))
    assert.ok(seen.includes('in') && seen.includes('ready')); assert.equal(play.streak, n); assert.equal(play.best, Math.max(2, n)); assert.equal(seen.includes('best'), n > 2)
    wait()
    assert.ok(play.force > (n < 7 ? last : 0.74) && play.force <= 1); last = play.force
  }
  assert.ok(turn(play, { power: 0, heading: 0.3 }).includes('miss'))
  wait()
  assert.equal(play.streak, 0); assert.equal(play.best, 10); assert.equal(play.force, 0); assert.equal(play.missed.length, 1); assert.equal(play.caught.length, 10)
})
test('the wind keeps its strength while the ball is in the air', () => {
  const play = new P.Play(ZONES.classroom, 0, N.mulberry32(5))
  turn(play, calm); play.throw(calm)
  const { force } = play
  for (let i = 0; i < 30; i++) { play.step(); assert.equal(play.force, force) }
  assert.equal(play.throw(calm), false)
})
test('a flick counts even if the game stutters, but not if the finger stops first', () => {
  const at = (time, y) => ({ x: 0, y, time }), quick = [0, 20, 40, 60, 80, 100].map(t => at(t, -t * 1.5))
  assert.ok(I.pace(quick, at(108, -150)) > 1); assert.ok(I.pace(quick.slice(0, 3), at(48, -60)) > 1)
  assert.ok(I.pace([at(0, 0), at(108, -150)], at(116, -150)) > 1, 'one long stutter')
  assert.equal(I.pace(quick, at(400, -150)), 0); assert.equal(I.pace([at(0, 0)], at(300, 0)), 0)
})
test('the bin never overflows and the floor holds 30', () => {
  const play = new P.Play(ZONES.classroom, 0, N.mulberry32(6), 0)
  for (let i = 0; i < 40; i++) turn(play, calm)
  for (let i = 0; i < 300; i++) play.step()
  assert.equal(play.streak, 40); assert.equal(play.caught.length, 28)
  for (const { p, asleep } of play.caught) assert.ok(asleep && p[1] < B.BIN.high && Math.hypot(p[0] - play.zone.far, p[2]) < B.BIN.top, String(p))
  for (let i = 0; i < 40; i++) turn(play, { power: i / 40, heading: 0.5 })
  assert.equal(play.missed.length, 30)
})
test('1,000 random throws all stop within 10 s, inside the room', () => {
  for (let i = 0; i < 1000; i++) {
    const zone = zones[i % zones.length][1], ball = B.launch(zone, random(), (random() - 0.5) * 1.5), [x0, x1, y0, y1, z0, z1] = zone.room, start = random() * 60, force = random()
    let t = 0
    for (; t < 10 && !ball.asleep; t += B.STEP) {
      B.step(zone, ball, start + t, force)
      const [x, y, z] = ball.p
      assert.ok(x > x0 && x < x1 && y > y0 && y < y1 && z > z0 && z < z1, `${zone.name}: ${ball.p}`)
    }
    assert.ok(ball.asleep, `${zone.name}: still moving at ${ball.p}, ${ball.v}`)
  }
})
