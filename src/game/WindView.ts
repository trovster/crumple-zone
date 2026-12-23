import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, TorusGeometry, Vector3 } from 'three'
import { clamp, lerp, mulberry32, smooth } from '../sim/Noise.ts'
import { air, beat, facing } from '../sim/Wind.ts'
import type { Vec, Wind } from '../sim/Wind.ts'
import type { Zone } from '../sim/Zones.ts'
import { C, Shapes, low } from './RoomView.ts'

/** A piece of cloth or paper that hangs from its top edge and blows about in the same air as the ball. */
interface Flap {
  /** The middle of its top edge, or how far to the side it's tied to a fan. */
  at: Vec | { on: Wind; side: number; down: number; out: number }
  /** The way its top edge runs. 0 is along the room and 90 across it. A ribbon turns to whichever way the wind blows. */
  run?: number
  wide: number
  long: number
  colour: string
  /** A curtain's other colour, inside its folds. */
  edge?: string
  /** The speed that lifts it halfway to level. */
  heavy: number
  /** Which way is out from the wall, for things that hang on one. */
  wall?: 1 | -1
  /** Curtains hang in folds. */
  folds?: number
  /** Tied to the floor: it lies there until the air stands it up. */
  rises?: true
}
const DOWN = 7
const ACROSS = 6

const paper = (x: number, y: number, z: number, run: number, wide: number, long: number, colour: string, wall: 1 | -1): Flap => ({ at: [x, y, z], run, wide, long, colour, heavy: 4.2, wall })
const ribbons = (on: Wind, sides: number[], down: number, out: number, long: number, colours: string[], heavy = 1.6): Flap[] => sides.map((side, i) => ({ at: { on, side, down, out }, wide: 0.028, long, colour: colours[i % colours.length]!, heavy }))
/** Streamers from the ceiling beside the way a throw goes. They're in view however narrow the screen is. */
const streamers = (y: number, long: number, ...at: [number, number][]): Flap[] => at.map(([x, z], i) => ({ at: [x, y, z], wide: 0.04, long, colour: [C.red, C.yellow, C.blue, C.orange][i % 4]!, heavy: 2.2 }))

function flaps(zone: Zone): Flap[] {
  const [, x1, , high, z0] = zone.room, first = zone.winds[0]!
  switch (first.source) {
    case 'window': {
      const w = zone.windows.find(w => w.from < first.at[0] && w.to > first.at[0])!, curtain = (x: number): Flap => ({ at: [x, zone.lintel + 0.1, z0 + 0.09], run: 0, wide: 0.5, long: 1.75, colour: '#f08a4b', edge: '#e2763a', heavy: 4.6, wall: 1, folds: 3 })
      return [curtain(w.from + 0.12), curtain(w.to - 0.12), paper(x1 - 0.045, 2.15, -1.75, 90, 0.42, 0.56, C.yellow, -1), paper(x1 - 0.045, 2.1, 1.75, 90, 0.36, 0.48, '#8cc9e8', -1), ...streamers(high, 0.85, [2.1, -0.72], [2.75, 0.78], [3.15, -0.35])]
    }
    case 'fan': return [...ribbons(first, [-0.12, 0, 0.12], 0, 0.1, 0.42, [C.red, C.yellow, C.blue]), paper(x1 - 0.045, 2.05, 0.42, 90, 0.38, 0.5, C.yellow, -1), paper(x1 - 0.045, 2.05, -1.95, 90, 0.38, 0.5, '#ee8fae', -1), ...streamers(high, 0.85, [2.3, 0.66], [2.75, -0.75], [3.4, 0.4])]
    case 'aircon': return [...[-0.42, -0.14, 0.14, 0.42].map((x, i): Flap => ({ at: [first.at[0] + x, first.at[1] - 0.1, first.at[2] + 0.02], wide: 0.03, long: 0.46, colour: [C.red, C.yellow, C.blue, C.orange][i]!, heavy: 2.6 })), paper(x1 - 0.045, 2.1, -1.55, 90, 0.4, 0.55, '#8cc9e8', -1), ...streamers(high, 0.6, [2.6, -0.75], [3.3, 0.8], [3.6, -0.42])]
    case 'vent': return [
      ...Array.from({ length: 8 }, (_, i): Flap => { const a = (i + 0.5) * Math.PI / 4; return { at: [first.at[0] + Math.cos(a) * 0.34, 0.02, first.at[2] + Math.sin(a) * 0.34], wide: 0.03, long: 0.5, colour: [C.red, C.yellow, C.blue, C.orange][i % 4]!, heavy: 4, rises: true } }),
      ...streamers(high, 0.85, [1.75, -0.62], [2.1, 0.6], [2.75, -0.7], [3.2, 0.72]),
    ]
    case 'draught': return [
      ...[1.9, 3.9, 6.1, 8.3].map((x, i) => paper(x, 2.35, z0 + 0.03, 0, 0.36, 0.5, [C.cream, C.yellow, '#8cc9e8', '#ee8fae'][i]!, 1)),
      ...streamers(high, 0.75, [2.7, 0.7], [3.4, -0.72], [4.6, 0.75], [5.6, -0.7]), ...[-0.35, 0, 0.35].map((z, i): Flap => ({ at: [9.7, 2.08, z], wide: 0.05, long: 0.7, colour: [C.red, C.yellow, C.blue][i]!, heavy: 1.8 })),
    ]
    case 'drum': return [...zone.winds.flatMap(w => ribbons(w, [-0.36, -0.12, 0.12, 0.36], 0.05, 0.2, 0.8, [C.red, C.yellow, C.white, C.orange], 2)), ...streamers(4.2, 1.1, [2.5, -1.25], [3.4, 1.35], [4.5, -1.2])]
  }
}

/** The blades of a fan, seen face on, with the middle at the origin and blowing along x. */
function blades(r: number, count: number, colour: string) {
  const s = new Shapes()
  for (let i = 0; i < count; i++) for (const back of [false, true]) {
    const a = i / count * Math.PI * 2, p = (q: number, t: number, x: number): Vec => [x, Math.cos(a + t) * q, Math.sin(a + t) * q], face = [p(r * 0.16, -0.5, -0.02), p(r * 0.9, -0.28, -r * 0.13), p(r * 0.93, 0.5, r * 0.08), p(r * 0.16, 0.5, 0.02)]
    s.face(colour, ...(back ? face.reverse() : face))
  }
  return s.add(new TorusGeometry(r * 0.09, r * 0.09, 6, 10).rotateY(Math.PI / 2), colour)
}
interface Turning { wind: Wind; head: Group; blades: Mesh; fast: number }
function fan(wind: Wind): Turning {
  const drum = wind.source === 'drum', r = drum ? 0.52 : 0.19, head = new Group(), s = new Shapes(), wire = drum ? C.yellow : C.cream, deep = drum ? 0.16 : 0.05
  for (const x of [-deep, deep]) {
    s.add(new TorusGeometry(r, drum ? 0.02 : 0.007, 6, 28).rotateY(Math.PI / 2).translate(x, 0, 0), wire)
    for (const k of [0.4, 0.7]) s.add(new TorusGeometry(r * k, drum ? 0.006 : 0.003, 4, 22).rotateY(Math.PI / 2).translate(x * 1.15, 0, 0), wire)
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; s.bar([x * 1.2, Math.cos(a) * r * 0.12, Math.sin(a) * r * 0.12], [x, Math.cos(a) * r, Math.sin(a) * r], drum ? 0.009 : 0.0045, wire) }
  }
  if (drum) for (let i = 0; i < 24; i++) { const p = (k: number, x: number): Vec => [x, Math.cos(k * Math.PI / 12) * r, Math.sin(k * Math.PI / 12) * r]; s.face(C.yellow, p(i, -deep), p(i, deep), p(i + 1, deep), p(i + 1, -deep)).face('#d9a83a', p(i, deep), p(i, -deep), p(i + 1, -deep), p(i + 1, deep)) }
  else s.box([-0.17, -0.05, -0.05, 0.05, -0.05, 0.05], C.blue)
  const cage = s.mesh(low({ side: DoubleSide })), turning = blades(r * 0.93, drum ? 5 : 4, drum ? C.slate : C.blue).mesh(low({ side: DoubleSide }))
  cage.castShadow = turning.castShadow = true
  head.add(cage, turning); head.position.set(...wind.at)
  return { wind, head, blades: turning, fast: drum ? 16 : 24 }
}

/** What stays still around whatever blows: the open window, and the pole of the desk fan. */
function mounts(zone: Zone) {
  const s = new Shapes(), z0 = zone.room[4]
  for (const wind of zone.winds) {
    const [x, y, z] = wind.at
    if (wind.source === 'fan') s.drum([x, 1.24, z + 0.02], 0.12, 0.1, 0.025, C.blue, 16).bar([x, 1.26, z + 0.06], [x, y, z + 0.06], 0.026, C.cream)
    if (wind.source === 'vent') { s.box([x - 0.42, x + 0.42, 0.001, 0.014, z - 0.42, z + 0.42], C.steel).box([x - 0.37, x + 0.37, 0.014, 0.015, z - 0.37, z + 0.37], C.dark); for (let i = 0; i < 9; i++) s.box([x - 0.345 + i * 0.08, x - 0.295 + i * 0.08, 0.015, 0.022, z - 0.37, z + 0.37], '#8fb5ad') }
    if (wind.source === 'window') {
      const w = zone.windows.find(w => w.from < x && w.to > x)!, half = (w.to - w.from) / 2
      s.bar([w.from - 0.35, zone.lintel + 0.11, z0 + 0.09], [w.to + 0.35, zone.lintel + 0.11, z0 + 0.09], 0.028, C.woodDark)
      // Both halves have swung out.
      for (const [hinge, way] of [[w.from, 1], [w.to, -1]] as const) { const at = (q: number, h: number): Vec => [hinge + way * q * half * 0.34, h, z0 - 0.25 - q * half * 0.94], a = zone.sill + 0.02, b = zone.lintel - 0.02; s.bar(at(0, a), at(1, a), 0.045, C.cream).bar(at(0, b), at(1, b), 0.045, C.cream).bar(at(0, a), at(0, b), 0.045, C.cream).bar(at(1, a), at(1, b), 0.045, C.cream).bar(at(0, a + (b - a) * 0.66), at(1, a + (b - a) * 0.66), 0.03, C.cream) }
    }
  }
  return s
}

const WISPS = 130
const TAIL = 7
const down = new Vector3(0, -1, 0), run = new Vector3(), here = new Vector3(), v = new Vector3(), side = new Vector3()

/** Everything that shows the wind. It all reads the same air that pushes the ball. */
export class WindView {
  readonly root = new Group()
  private zone: Zone
  private flaps: { flap: Flap; lift: number; phase: number; way: Vector3 }[]
  private cloth: Mesh<BufferGeometry, MeshLambertMaterial>
  private wisps: { trail: Vector3[]; age: number; life: number }[]
  private lines: Mesh<BufferGeometry, MeshBasicMaterial>
  private fans: Turning[]
  private door?: Mesh
  private random = mulberry32(21)

  constructor(zone: Zone) {
    this.zone = zone
    // Air that goes straight up blows ribbons outwards from its middle. Anything else turns them its own way.
    const { source, at: [x, , z] } = zone.winds[0]!
    this.flaps = flaps(zone).map((flap, i) => ({ flap, lift: 0, phase: i * 1.7, way: source === 'vent' && Array.isArray(flap.at) ? new Vector3(flap.at[0] - x, 0, flap.at[2] - z).normalize() : new Vector3(1, 0, 0) }))
    const cloth = new BufferGeometry(), each = (DOWN + 1) * (ACROSS + 1), index: number[] = [], paint: number[] = [], colour = new Color()
    this.flaps.forEach(({ flap }, n) => {
      for (let j = 0; j <= DOWN; j++) for (let i = 0; i <= ACROSS; i++) {
        colour.set(i % 2 && flap.edge || flap.colour); paint.push(colour.r, colour.g, colour.b)
        if (i < ACROSS && j < DOWN) { const a = n * each + j * (ACROSS + 1) + i, b = a + ACROSS + 1; index.push(a, b, a + 1, b, b + 1, a + 1) }
      }
    })
    cloth.setAttribute('position', new BufferAttribute(new Float32Array(this.flaps.length * each * 3), 3)); cloth.setAttribute('color', new BufferAttribute(new Float32Array(paint), 3)); cloth.setIndex(index)
    this.cloth = new Mesh(cloth, new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, flatShading: true }))
    this.cloth.castShadow = this.cloth.receiveShadow = true; this.cloth.frustumCulled = false

    this.wisps = Array.from({ length: WISPS }, () => ({ trail: Array.from({ length: TAIL }, () => new Vector3()), age: 1, life: 0 }))
    const lines = new BufferGeometry(), strip: number[] = []
    for (let n = 0; n < WISPS; n++) for (let i = 0; i + 1 < TAIL; i++) { const a = (n * TAIL + i) * 2; strip.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    lines.setAttribute('position', new BufferAttribute(new Float32Array(WISPS * TAIL * 6), 3)); lines.setAttribute('color', new BufferAttribute(new Float32Array(WISPS * TAIL * 8).fill(1), 4)); lines.setIndex(strip)
    this.lines = new Mesh(lines, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide }))
    this.lines.frustumCulled = false; this.lines.renderOrder = 3

    this.fans = zone.winds.filter(w => w.source === 'fan' || w.source === 'drum').map(fan)
    const still = mounts(zone).mesh(low())
    still.castShadow = still.receiveShadow = true
    this.root.add(still, this.cloth, this.lines, ...this.fans.map(f => f.head))
    if (zone.winds[0]!.source === 'draught') {
      const s = new Shapes().box([-0.045, 0, 0.01, 2.08, 0, 1.18], '#3f9b6d').box([-0.05, 0.005, 1.2, 1.8, 0.5, 0.95], '#d6f1ea').box([-0.075, -0.045, 0.96, 1, 0.15, 1.02], C.cream)
      this.door = s.mesh(low()); this.door.castShadow = this.door.receiveShadow = true; this.door.position.set(zone.room[1] - 0.05, 0, -0.6)
      this.root.add(this.door)
    }
  }

  draw(time: number, force: number, dt: number, eye: Vector3) {
    for (const { wind, head, blades, fast } of this.fans) {
      const d = facing(wind, time)
      head.rotation.set(0, Math.atan2(-d[2], d[0]), Math.asin(d[1]), 'YXZ')
      // It idles in still air, so you can see what's about to blow.
      blades.rotation.x += (0.7 + fast * force) * dt
    }
    if (this.door) { const { power } = beat(this.zone.winds[0]!, time); this.door.rotation.y = -0.5 - 0.85 * force * power - 0.03 * Math.sin(time * 5) * force }
    this.blow(time, force, dt, eye); this.drift(time, force, dt, eye)
  }

  private blow(time: number, force: number, dt: number, eye: Vector3) {
    const position = this.cloth.geometry.attributes.position as BufferAttribute
    let n = 0
    for (const f of this.flaps) {
      const { flap } = f, ribbon = flap.run === undefined
      if (Array.isArray(flap.at)) here.set(...flap.at)
      else { const { on, side, down, out } = flap.at, d = facing(on, time); v.set(...d); run.set(-d[2], 0, d[0]).normalize(); here.set(...on.at).addScaledVector(v, out).addScaledVector(run, side); here.y -= down }
      if (!ribbon) { const a = flap.run! * Math.PI / 180; run.set(Math.cos(a), 0, Math.sin(a)) }
      // The air just below its top edge, and a little way out from the wall.
      const near = Array.isArray(flap.at) ? [here.x + (ribbon || flap.run === 0 ? 0 : flap.wall! * 0.15), here.y + flap.long * (flap.rises ? 0.45 : -0.45), here.z + (flap.run === 0 ? flap.wall! * 0.2 : 0)] as Vec : [here.x, here.y, here.z] as Vec
      const w = air(this.zone.winds, near, time, force), flat = Math.hypot(w[0], w[2]), speed = Math.hypot(...w)
      if (ribbon) { if (flat > 0.05) f.way.lerp(v.set(w[0] / flat, 0, w[2] / flat), 1 - Math.exp(-6 * dt)).normalize() }
      else if (flap.run) f.way.set(flap.wall!, 0, 0); else f.way.set(0, 0, flap.wall!)
      const push = ribbon ? Math.hypot(flat, Math.max(0, w[1])) : Math.max(Math.abs(w[0] * f.way.x + w[2] * f.way.z), speed * 0.55), lift = Math.min(1.45, Math.atan((push / flap.heavy) ** 2))
      f.lift += (lift - f.lift) * (1 - Math.exp(-7 * dt))
      const shake = smooth(0.2, 5, speed) * (ribbon ? 0.42 : flap.folds ? 0.2 : 0.26), quick = 7 + speed * 1.5
      for (let j = 0; j <= DOWN; j++) {
        const q = j / DOWN
        if (j) {
          const a = (flap.rises ? Math.PI / 2 : 0) + Math.max(ribbon && !flap.rises ? -2 : 0, f.lift * (flap.folds ? 0.35 + 0.65 * q : 0.7 + 0.3 * q) + shake * Math.sin(time * quick - q * 5 + f.phase) * q)
          v.copy(f.way).multiplyScalar(Math.sin(a) * flap.long / DOWN).addScaledVector(down, Math.cos(a) * flap.long / DOWN)
          here.add(v)
        }
        // A ribbon always shows its face, or it would vanish when the wind blows it across.
        if (ribbon) run.copy(eye).sub(here).cross(j ? v : down).normalize().multiplyScalar(0.72 + 0.28 * Math.sin(time * quick * 0.5 - q * 6 + f.phase))
        for (let i = 0; i <= ACROSS; i++) {
          const u = i / ACROSS - 0.5, fold = flap.folds ? Math.cos(i * Math.PI) * 0.03 + 0.03 : 0, ripple = ribbon ? 0 : shake * 0.05 * Math.sin(time * quick * 0.8 + u * 7 - q * 3 + f.phase) * q
          const out = fold + Math.max(0, ripple), reach = u * flap.wide
          position.setXYZ(n++, here.x + run.x * reach + f.way.x * out, here.y + run.y * reach, here.z + run.z * reach + f.way.z * out)
        }
      }
    }
    position.needsUpdate = true
    this.cloth.geometry.computeVertexNormals()
  }

  /** Short pale lines carried along by the air. Longer and faster means stronger. */
  private drift(time: number, force: number, dt: number, eye: Vector3) {
    const position = this.lines.geometry.attributes.position as BufferAttribute, colour = this.lines.geometry.attributes.color as BufferAttribute, { room, winds } = this.zone, { random } = this, headOn = winds[0]!.source === 'draught'
    this.lines.visible = force > 0.02
    if (!this.lines.visible) return
    this.wisps.forEach((wisp, n) => {
      const { trail } = wisp
      wisp.age += dt
      const head = trail[0]!, w = air(winds, head.toArray(), time, force), speed = Math.hypot(...w)
      if (wisp.age > wisp.life || head.y < 0.03 || head.y > room[3] || head.z < room[4] - 0.05 || head.z > room[5] || head.x < -1.2) {
        if (headOn) {
          // A draught fills the corridor and blows straight at you, so its lines spread out from the far end.
          head.set(1 + random() * 8, 0.15 + random() * (room[3] - 0.3), lerp(room[4] + 0.1, room[5] - 0.1, random()))
        } else {
          // Somewhere new in the stream, mostly near where it crosses the way you throw.
          const wind = winds[n % winds.length]!, d = facing(wind, time), far = random() * Math.min(4.2, wind.reach), a = random() * 7, r = Math.sqrt(random()) * (wind.wide + wind.spread * far) * 0.95
          head.set(...wind.at).addScaledVector(v.set(...d), far).addScaledVector(run.set(-d[2], 0, d[0]).normalize(), Math.cos(a) * r).addScaledVector(v.cross(run), Math.sin(a) * r)
        }
        for (const p of trail) p.copy(head)
        wisp.age = 0; wisp.life = 0.7 + random() * 0.9
      } else {
        head.addScaledVector(v.set(...w), dt)
        // Each point follows the one before it, a fixed moment behind.
        const gap = Math.max(0.004, speed * (headOn ? 0.075 : 0.024))
        for (let i = 1; i < TAIL; i++) { const p = trail[i]!, q = trail[i - 1]!, d = p.distanceTo(q); if (d > gap) p.lerp(q, 1 - gap / d) }
      }
      const show = smooth(0, 0.2, wisp.age / wisp.life) * smooth(1, 0.6, wisp.age / wisp.life) * smooth(0.12, 2, speed) * 0.62 * smooth(0.5, 1.1, eye.distanceTo(head))
      for (let i = 0; i < TAIL; i++) {
        const p = trail[i]!, q = trail[Math.min(i + 1, TAIL - 1)]!, o = trail[Math.max(0, i - 1)]!, fade = 1 - i / (TAIL - 1), k = (n * TAIL + i) * 2
        side.copy(eye).sub(p); const thick = side.length() * 0.0018 * (0.35 + fade * 0.6)
        side.cross(v.copy(o).sub(q)).normalize().multiplyScalar(thick)
        position.setXYZ(k, p.x + side.x, p.y + side.y, p.z + side.z); position.setXYZ(k + 1, p.x - side.x, p.y - side.y, p.z - side.z)
        const alpha = show * clamp(fade * 1.2, 0, 1)
        colour.setW(k, alpha); colour.setW(k + 1, alpha)
      }
    })
    position.needsUpdate = colour.needsUpdate = true
  }
  dispose() { this.root.removeFromParent(); this.root.traverse(o => { if (o instanceof Mesh) { o.geometry.dispose(); (o.material as MeshLambertMaterial).dispose() } }) }
}
