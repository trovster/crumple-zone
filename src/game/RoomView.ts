import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight, IcosahedronGeometry, Matrix4, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, TorusGeometry, Vector3,
} from 'three'
import type { Material } from 'three'
import { BIN, RADIUS } from '../sim/Ball.ts'
import { lerp, mulberry32, smooth } from '../sim/Noise.ts'
import type { Vec } from '../sim/Wind.ts'
import { DESK, ZONES, sun } from '../sim/Zones.ts'
import type { Box, Zone, ZoneId } from '../sim/Zones.ts'

export const C = {
  boards: ['#d9a15c', '#d49a54', '#dda765', '#cf944f'], mint: '#a9d8c4', mintDark: '#8fc5b0', brick: '#c96f55', brickDark: '#b9614a', cream: '#f3ead2', wood: '#b57b46', woodLight: '#c98d54', woodDark: '#94602f',
  roof: '#e6efe2', steel: '#6f9d93', white: '#fbf7ea', orange: '#ef7f3f', line: '#fdf6e3', blue: '#3f8fc4', red: '#d4553f', slate: '#33454d', dark: '#24333a', yellow: '#f2c14b', board: '#2c5f50', beige: '#e2d7bd', leaf: '#4f9a63',
}
export const SKY = '#d6f1ea'

/** Collects flat-coloured shapes into one mesh. */
export class Shapes {
  private at: number[] = []
  private paint: number[] = []
  private colour = new Color()
  /** A triangle or a four-sided face, anticlockwise from the front. */
  face(colour: string, ...p: Vec[]) {
    this.colour.set(colour)
    for (let i = 1; i + 1 < p.length; i++) for (const v of [p[0]!, p[i]!, p[i + 1]!]) { this.at.push(...v); this.paint.push(this.colour.r, this.colour.g, this.colour.b) }
    return this
  }
  box([a, b, c, d, e, f]: Box, colour: string, top = colour) {
    return this.face(colour, [b, c, f], [b, c, e], [b, d, e], [b, d, f]).face(colour, [a, c, e], [a, c, f], [a, d, f], [a, d, e])
      .face(top, [a, d, f], [b, d, f], [b, d, e], [a, d, e]).face(colour, [a, c, e], [b, c, e], [b, c, f], [a, c, f])
      .face(colour, [a, c, f], [b, c, f], [b, d, f], [a, d, f]).face(colour, [b, c, e], [a, c, e], [a, d, e], [b, d, e])
  }
  /** A straight bar between two points. */
  bar(from: Vec, to: Vec, thick: number, colour: string) {
    const a = new Vector3(...from), b = new Vector3(...to), along = b.clone().sub(a), length = along.length()
    const box = new BoxGeometry(thick, thick, length)
    box.applyMatrix4(new Matrix4().lookAt(b, a, Math.abs(along.y) > length * 0.99 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).setPosition(a.add(b).multiplyScalar(0.5)))
    return this.add(box, colour)
  }
  add(shape: BufferGeometry, colour: string) {
    const geometry = shape.index ? shape.toNonIndexed() : shape, position = geometry.attributes.position!
    this.colour.set(colour)
    for (let i = 0; i < position.count; i++) { this.at.push(position.getX(i), position.getY(i), position.getZ(i)); this.paint.push(this.colour.r, this.colour.g, this.colour.b) }
    shape.dispose(); geometry.dispose()
    return this
  }
  /** An upright cylinder or cone. */
  drum([x, y, z]: Vec, low: number, top: number, high: number, colour: string, sides = 12) { return this.add(new CylinderGeometry(top, low, high, sides).translate(x, y + high / 2, z), colour) }
  ball([x, y, z]: Vec, r: number, colour: string) { return this.add(new IcosahedronGeometry(r, 1).translate(x, y, z), colour) }
  mesh(material: Material) {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.at), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(this.paint), 3))
    g.computeVertexNormals()
    return new Mesh(g, material)
  }
}
export const low = (options = {}) => new MeshLambertMaterial({ vertexColors: true, flatShading: true, ...options })

/** Brick to waist height, mint above and a cream rail between, with the windows cut out of the left wall. */
function shell(zone: Zone, id: ZoneId) {
  const s = new Shapes(), [x0, x1, , high, z0, z1] = zone.room, out = 0.25, hall = id === 'sports-hall', rail = hall ? 1.5 : 0.86, top = rail + (hall ? 0.12 : 0.07), { sill, lintel, windows } = zone, thick = hall ? 0.026 : 0.012
  s.box([x0, x1, 0, rail, z0 - out, z0], C.brick).box([x0, x1, rail, top, z0 - out, z0 + 0.025], C.cream)
  if (sill > top) s.box([x0, x1, top, sill, z0 - out, z0], C.mint)
  s.box([x0, x1, lintel, high, z0 - out, z0], C.mint)
  const edges = [x0, ...windows.flatMap(w => [w.from, w.to]), x1]
  for (let i = 0; i < edges.length; i += 2) if (edges[i + 1]! > edges[i]!) s.box([edges[i]!, edges[i + 1]!, sill, lintel, z0 - out, z0], C.mint)
  const bar = hall ? 0.04 : 0.02
  for (const { from, to } of windows) {
    s.box([from - 0.06, to + 0.06, sill - (hall ? 0.1 : 0.05), sill, z0 - 0.1, z0 + (hall ? 0.14 : 0.1)], C.cream)
    // The one that the wind comes through is open: WindView hangs it.
    if (zone.winds.some(w => w.source === 'window' && w.at[0] > from && w.at[0] < to)) continue
    const middle = from + (to - from) * 0.34, across = sill + (lintel - sill) * 0.8
    s.box([middle - bar, middle + bar, sill, lintel, z0 - 0.17, z0 - 0.11], C.cream).box([from, to, across - bar, across + bar, z0 - 0.17, z0 - 0.11], C.cream)
  }
  s.box([x0, x1, 0, rail, z1, z1 + out], C.brick).box([x0, x1, rail, top, z1 - 0.025, z1 + out], C.cream).box([x0, x1, top, high, z1, z1 + out], C.mint)
  for (const [a, b, inner] of [[x0 - out, x0, 0.025], [x1, x1 + out, -0.025]] as const) {
    s.box([a, b, 0, rail, z0 - out, z1 + out], C.brickDark).box([Math.min(a, a + inner), Math.max(b, b + inner), rail, top, z0, z1], C.cream).box([a, b, top, high, z0 - out, z1 + out], C.mintDark)
  }
  // A few bricks in another shade, so the walls aren't blank.
  const random = mulberry32(8), tall = hall ? 0.15 : 0.086, long = hall ? 0.4 : 0.24, gap = tall * 0.16
  const spot = (from: number, to: number) => from + Math.floor(random() * ((to - from) / long - 1)) * long + 0.02, row = () => Math.floor(random() * Math.floor(rail / tall)) * tall + gap / 2
  for (let i = 0; i < 60; i++) {
    const x = spot(Math.max(x0, -1), x1), y = row(), z = random() < 0.5 ? z1 - 0.004 : z0 - thick + 0.004
    s.box([x, x + long - gap, y, y + tall - gap, z, z + thick], random() < 0.5 ? '#d4806a' : '#bd644c')
  }
  for (let i = 0; i < 30; i++) { const z = spot(z0, z1), y = row(); s.box([x1 - 0.004, x1 + thick, y, y + tall - gap, z, z + long - gap], random() < 0.5 ? '#c67059' : '#ab5640') }
  s.box([x0 - out, x1 + out, high, high + 0.2, z0 - out, z1 + out], C.roof)
  if (hall) for (let x = x1 - 3; x > x0; x -= 4.1) {
    s.box([x - 0.07, x + 0.07, 7.5, 7.62, z0, z1], C.steel).box([x - 0.07, x + 0.07, 7.88, 8, z0, z1], C.steel)
    for (let i = 0; i < 16; i++) s.bar([x, i % 2 ? 7.9 : 7.6, z0 + i * 1.25], [x, i % 2 ? 7.6 : 7.9, z0 + (i + 1) * 1.25], 0.05, C.steel)
  } else for (let x = x1 - 1.1; x > x0; x -= 1.9) for (const z of z1 - z0 > 4 ? [-1, 1.2] : [0]) s.box([x - 0.55, x + 0.55, high - 0.05, high, z - 0.09, z + 0.09], C.white)
  return s
}
function floor([x0, x1, , , z0, z1]: Box, hall: boolean) {
  const s = new Shapes(), random = mulberry32(2), wide = hall ? 0.5 : 0.2
  for (let z = z0; z < z1 - 1e-6; z += wide) for (let x = x0 - random() * wide * 7; x < x1;) {
    const end = x + (2.4 + random() * 1.8) * wide * 2.4, a = Math.max(x0, x), b = Math.min(x1, end), far = Math.min(z1, z + wide)
    if (b > a) s.face(C.boards[Math.floor(random() * 4)]!, [a, 0, far], [b, 0, far], [b, 0, z], [a, 0, z])
    x = end
  }
  return s
}

/** The furniture, from the same table as the boxes that the ball bounces off. */
function furniture(zone: Zone) {
  const s = new Shapes(), legs = ([a, b, , d, e, f]: Box, thick: number, colour: string) => { for (const x of [a, b - thick]) for (const z of [e, f - thick]) s.box([x, x + thick, 0, d, z, z + thick], colour) }
  for (const { prop, box } of zone.solids) {
    const [a, b, c, d, e, f] = box, x = (a + b) / 2, z = (e + f) / 2
    if (prop === 'desk') {
      for (let i = 0; i < 5; i++) s.box([a, b, d - 0.03, d, e + i * 0.2, e + i * 0.2 + 0.2], [C.wood, C.woodLight][i % 2]!, ['#c78c53', '#cd9359', '#c4884f', '#cb9056', '#c68a51'][i])
      s.box([a + 0.03, b - 0.03, d - 0.1, d - 0.03, e + 0.03, f - 0.03], C.woodDark); legs([a + 0.03, b - 0.03, 0, d - 0.1, e + 0.03, f - 0.03], 0.04, C.steel)
      // The rest of the paper under an exercise book, a pencil, a ruler and a rubber. The logo lies over the book on a wide screen, so it's dark.
      for (let i = 0; i < 6; i++) { const k = (i * 7 % 5 - 2) * 0.002; s.box([-0.15 + k, 0.147 + k, d + i * 0.005, d + i * 0.005 + 0.0044, 0.2 - k, 0.41 - k], i % 2 ? '#efe9da' : C.white) }
      s.box([-0.17, 0.155, d + 0.03, d + 0.0345, 0.185, 0.455], '#f6efdc').box([-0.172, 0.157, d + 0.0345, d + 0.036, 0.183, 0.457], '#26574a').box([-0.172, 0.157, d + 0.0345, d + 0.0363, 0.183, 0.2], '#1d4539')
      s.bar([-0.12, d + 0.005, -0.2], [0.05, d + 0.005, -0.17], 0.008, C.yellow).bar([0.05, d + 0.005, -0.17], [0.066, d + 0.005, -0.1672], 0.005, C.slate).bar([-0.12, d + 0.005, -0.2], [-0.132, d + 0.005, -0.202], 0.0085, '#e88f96')
      s.box([-0.17, 0.16, d, d + 0.003, -0.3, -0.265], '#e8d9a8'); for (let i = 1; i < 30; i++) s.box([-0.17 + i * 0.011, -0.1692 + i * 0.011, d + 0.003, d + 0.0034, -0.3, i % 5 ? -0.292 : -0.285], C.slate)
      s.box([-0.11, -0.065, d, d + 0.013, -0.158, -0.134], '#f0a7a0').box([-0.09, -0.064, d, d + 0.0134, -0.1585, -0.1335], '#6aa7d6')
    } else if (prop === 'pupil') {
      s.box([a + 0.14, b, d - 0.03, d, e, f], C.woodLight, '#d29a5f').box([a + 0.18, b - 0.03, d - 0.13, d - 0.03, e + 0.04, f - 0.04], C.steel); legs([a + 0.17, b - 0.03, 0, d - 0.1, e + 0.05, f - 0.05], 0.03, C.slate)
      s.box([a, a + 0.03, 0.46, 0.7, z - 0.18, z + 0.18], C.blue).box([a, a + 0.32, 0.4, 0.43, z - 0.19, z + 0.19], C.blue); legs([a, a + 0.32, 0, 0.4, z - 0.17, z + 0.17], 0.022, C.slate)
    } else if (prop === 'teacher') {
      s.box([a, b, d - 0.05, d, e, f], C.wood, C.woodLight).box([a + 0.05, b - 0.05, 0, d - 0.05, e + 0.05, e + 0.45], C.woodDark).box([a + 0.05, b - 0.05, 0, d - 0.05, f - 0.12, f - 0.06], C.woodDark).box([b - 0.1, b - 0.06, 0.15, d - 0.05, e + 0.4, f - 0.1], C.woodDark)
      for (const y of [0.1, 0.32, 0.53]) s.box([a + 0.035, a + 0.05, y, y + 0.17, e + 0.09, e + 0.41], C.wood).box([a + 0.02, a + 0.035, y + 0.09, y + 0.11, e + 0.2, e + 0.3], C.yellow)
      // Books, an apple and a globe.
      ;[C.red, C.blue, C.yellow].forEach((colour, i) => s.box([x - 0.14 + i * 0.01, x + 0.1 - i * 0.012, d + i * 0.035, d + i * 0.035 + 0.032, z - 0.1, z + 0.08 - i * 0.02], colour))
      s.ball([x - 0.02, d + 0.14, z - 0.02], 0.037, '#c8402f').bar([x - 0.02, d + 0.17, z - 0.02], [x - 0.015, d + 0.195, z - 0.02], 0.006, C.woodDark)
      s.drum([x, d, f - 0.25], 0.08, 0.05, 0.03, C.woodDark).bar([x, d + 0.03, f - 0.25], [x, d + 0.12, f - 0.25], 0.015, C.yellow).ball([x, d + 0.24, f - 0.25], 0.13, C.blue).ball([x - 0.03, d + 0.27, f - 0.28], 0.105, C.leaf)
    } else if (prop === 'cabinet') {
      s.box([a, b, 0.03, d, e, f], C.steel, '#7fada3')
      for (let i = 0; i < 4; i++) { const y = 0.06 + i * 0.295; s.box([a - 0.012, a, y, y + 0.27, e + 0.02, f - 0.02], '#7fada3').box([a - 0.03, a - 0.012, y + 0.17, y + 0.19, z - 0.09, z + 0.09], C.slate).box([a - 0.016, a - 0.012, y + 0.2, y + 0.245, z - 0.05, z + 0.05], C.cream) }
    } else if (prop === 'armchair') {
      s.box([a, b, 0.1, 0.4, e, f], '#c4653f').box([a, b, 0.4, d, e, e + 0.2], C.orange).box([a, a + 0.16, 0.4, 0.6, e, f], '#db7338').box([b - 0.16, b, 0.4, 0.6, e, f], '#db7338').box([a + 0.16, b - 0.16, 0.4, 0.49, e + 0.2, f + 0.02], '#f59355')
      legs([a + 0.04, b - 0.04, 0, 0.1, e + 0.04, f - 0.04], 0.05, C.woodDark)
    } else if (prop === 'table') {
      s.box([a, b, d - 0.03, d, e, f], C.woodLight); legs([a + 0.02, b - 0.02, 0, d - 0.03, e + 0.02, f - 0.02], 0.03, C.woodDark)
      s.box([a + 0.05, b - 0.08, d, d + 0.012, e + 0.1, e + 0.33], C.red).drum([x + 0.05, d, f - 0.12], 0.034, 0.038, 0.085, C.white)
    } else if (prop === 'counter') {
      s.box([a + 0.04, b, 0, d - 0.04, e, f], C.cream).box([a, b, d - 0.04, d, e - 0.02, f], C.slate)
      for (const at of [e + 0.02, z + 0.01]) s.box([a + 0.025, a + 0.04, 0.08, d - 0.08, at, at + (f - e) / 2 - 0.03], '#fbf3dd').box([a + 0.01, a + 0.025, d - 0.2, d - 0.18, at + 0.1, at + 0.3], C.slate)
      // The kettle, mugs and a biscuit tin.
      s.drum([x, d, e + 0.3], 0.085, 0.06, 0.19, '#dfe5e2').drum([x, d + 0.19, e + 0.3], 0.055, 0.02, 0.03, C.slate).bar([x, d + 0.05, e + 0.2], [x, d + 0.2, e + 0.2], 0.022, C.slate).bar([x, d + 0.2, e + 0.2], [x, d + 0.2, e + 0.26], 0.022, C.slate).bar([x, d + 0.1, e + 0.38], [x, d + 0.17, e + 0.43], 0.025, '#dfe5e2')
      ;[C.red, C.yellow, C.blue].forEach((colour, i) => s.drum([x - 0.1 + (i % 2) * 0.08, d, e + 0.58 + i * 0.12], 0.035, 0.04, 0.09, colour, 10))
      s.drum([x, d, f - 0.2], 0.1, 0.1, 0.11, C.leaf, 16).drum([x, d + 0.11, f - 0.2], 0.105, 0.105, 0.02, C.cream, 16)
      s.box([b - 0.3, b, 1.5, 2.1, e, f], C.cream).box([b - 0.315, b - 0.3, 1.53, 2.07, e + 0.02, z - 0.01], '#fbf3dd').box([b - 0.315, b - 0.3, 1.53, 2.07, z + 0.01, f - 0.02], '#fbf3dd')
    } else if (prop === 'fridge') {
      s.box([a + 0.03, b, 0.02, d, e, f], C.white).box([a, a + 0.03, 0.05, 1.08, e + 0.01, f - 0.01], '#fffdf4').box([a, a + 0.03, 1.1, d - 0.01, e + 0.01, f - 0.01], '#fffdf4').box([a - 0.03, a, 0.7, 1, e + 0.05, e + 0.08], C.steel).box([a - 0.03, a, 1.15, 1.35, e + 0.05, e + 0.08], C.steel)
      s.box([a - 0.004, a, 0.72, 0.93, z, z + 0.15], C.yellow).box([a - 0.004, a, 1.3, 1.42, z + 0.05, z + 0.17], C.red)
    } else if (prop === 'bench') {
      const left = z < 0, back = left ? e : f, n = left ? 1 : -1, part = (y0: number, y1: number, near: number, far: number, x0: number, x1: number, colour: string) => s.box([x0, x1, y0, y1, Math.min(back + n * near, back + n * far), Math.max(back + n * near, back + n * far)], colour)
      s.box([a, b, d - 0.035, d, e, f], C.cream, '#fbf3dd'); for (let i = 0; i <= 3; i++) { const at = a + (b - a - 0.04) * i / 3; s.box([at, at + 0.04, 0, d - 0.035, e, f], C.steel) }
      for (let i = 0; i < 4; i++) {
        // A chunky old computer: the case, the screen, the keys and a chair.
        const m = a + 0.42 + i * (b - a - 0.84) / 3
        part(d, d + 0.1, 0.06, 0.46, m - 0.2, m + 0.2, C.beige); part(d + 0.12, d + 0.46, 0.1, 0.44, m - 0.19, m + 0.19, C.beige); part(d + 0.17, d + 0.41, 0.03, 0.1, m - 0.13, m + 0.13, '#cfc3a6')
        part(d + 0.16, d + 0.42, 0.44, 0.446, m - 0.155, m + 0.155, C.dark); part(d + 0.18, d + 0.4, 0.446, 0.45, m - 0.135, m + 0.135, '#1f5a50')
        for (let k = 0; k < 4; k++) part(d + 0.36 - k * 0.04, d + 0.374 - k * 0.04, 0.45, 0.452, m - 0.12, m - 0.12 + [0.13, 0.2, 0.08, 0.16][(k + i) % 4]!, '#8ff0c0')
        part(d, d + 0.025, 0.5, 0.65, m - 0.19, m + 0.15, '#cfc3a6'); part(d + 0.025, d + 0.031, 0.515, 0.635, m - 0.175, m + 0.135, C.white)
        const seat = 0.98
        s.drum([m, 0.44, back + n * seat], 0.19, 0.19, 0.05, i % 2 ? C.blue : C.red, 14).drum([m, 0.06, back + n * seat], 0.025, 0.025, 0.38, C.slate, 8).drum([m, 0.02, back + n * seat], 0.19, 0.05, 0.05, C.slate, 5)
      }
    } else if (prop === 'aircon') {
      s.box([a, b, c, d, e + 0.1, f], C.white).face(C.white, [a, c, e + 0.1], [a, d, e], [a, d, e + 0.1]).face(C.white, [b, c, e + 0.1], [b, d, e + 0.1], [b, d, e]).face('#e7efe9', [b, d, e], [a, d, e], [a, c, e + 0.1], [b, c, e + 0.1])
      for (let i = 0; i < 3; i++) s.box([a + 0.08, b - 0.08, c - 0.008, c, e + 0.16 + i * 0.05, e + 0.18 + i * 0.05], C.slate)
      s.box([b - 0.2, b - 0.14, c - 0.006, c, f - 0.12, f - 0.08], '#58d68d')
    } else if (prop === 'lab') {
      // A bench of cupboards with a dark top, and its front towards the middle of the room.
      const left = z < 0, front = left ? f : e, n = left ? 1 : -1, doors = Math.round((b - a) / 0.5), wide = (b - a - 0.08) / doors
      const part = (x0: number, x1: number, y0: number, y1: number, out: number, colour: string) => s.box([x0, x1, y0, y1, Math.min(front, front + n * out), Math.max(front, front + n * out)], colour)
      s.box([a + 0.04, b - 0.04, 0, d - 0.05, e + 0.04, f - 0.04], C.wood).box([a, b, d - 0.05, d, e, f], C.slate, '#3f545d')
      for (let i = 0; i < doors; i++) { const m = a + 0.04 + i * wide; part(m + 0.015, m + wide - 0.015, 0.1, d - 0.09, -0.028, C.woodLight); part(m + wide - 0.07, m + wide - 0.05, 0.55, 0.7, -0.012, C.cream) }
      for (let i = 0; i < doors; i++) {
        const m = a + 0.29 + i * wide, colour = [C.leaf, C.orange, '#8a6fc0', C.red, C.blue][(i + (left ? 0 : 3)) % 5]!, kind = (i + (left ? 0 : 1)) % 4
        if (kind === 0) s.drum([m, d, z], 0.085, 0.032, 0.13, colour, 14).drum([m, d + 0.13, z], 0.026, 0.026, 0.07, '#dcefe9', 10).drum([m, d + 0.2, z], 0.034, 0.034, 0.012, '#dcefe9', 10)
        else if (kind === 1) { s.box([m - 0.14, m + 0.14, d, d + 0.02, z - 0.04, z + 0.04], C.woodDark).box([m - 0.14, m + 0.14, d + 0.1, d + 0.115, z - 0.04, z + 0.04], C.woodDark); for (let k = 0; k < 5; k++) s.drum([m - 0.11 + k * 0.055, d + 0.02, z], 0.017, 0.017, 0.16, [C.red, C.yellow, C.leaf, C.blue, '#8a6fc0'][k]!, 8) }
        // A Bunsen burner, and a microscope.
        else if (kind === 2) s.drum([m, d, z], 0.06, 0.05, 0.02, C.dark).drum([m, d + 0.02, z], 0.015, 0.015, 0.14, C.yellow, 8).drum([m, d + 0.16, z], 0.02, 0.028, 0.05, '#5fb4e6', 8).drum([m, d + 0.21, z], 0.028, 0, 0.09, '#8fd0f2', 8)
        else s.box([m - 0.07, m + 0.07, d, d + 0.03, z - 0.09, z + 0.09], C.dark).box([m - 0.055, m + 0.055, d + 0.12, d + 0.135, z - 0.06, z + 0.06], C.dark).bar([m + 0.055, d + 0.02, z], [m + 0.055, d + 0.27, z], 0.035, C.white).bar([m + 0.06, d + 0.26, z], [m - 0.02, d + 0.26, z], 0.035, C.white).bar([m - 0.005, d + 0.16, z], [m - 0.05, d + 0.36, z], 0.042, C.white)
        if (i % 2) s.drum([m, 0.6, front + n * 0.28], 0.17, 0.17, 0.045, C.woodLight, 14).drum([m, 0.03, front + n * 0.28], 0.03, 0.03, 0.57, C.slate, 8).drum([m, 0, front + n * 0.28], 0.18, 0.05, 0.05, C.slate, 5)
      }
    } else if (prop === 'fume') {
      // A fume cupboard: something green behind a glass front, half open, and a duct up to the ceiling.
      s.box([a, b, 0, 0.9, e, f], C.steel).box([a - 0.03, b, 0.9, 0.95, e - 0.02, f + 0.02], C.slate).box([a, b, 0.95, d, e, f], C.white).box([x - 0.16, x + 0.16, d, zone.room[3], z - 0.16, z + 0.16], '#8fb5ad')
      for (const at of [e + 0.02, z + 0.01]) s.box([a - 0.012, a, 0.08, 0.84, at, at + (f - e) / 2 - 0.03], '#7fada3').box([a - 0.028, a - 0.012, 0.7, 0.72, at + 0.2, at + 0.4], C.slate)
      s.box([a - 0.004, a, 1, 1.9, e + 0.1, f - 0.1], C.dark).box([a - 0.012, a - 0.004, 1.35, 1.9, e + 0.1, f - 0.1], '#9fcfcb').box([a - 0.03, a - 0.004, 1.32, 1.355, e + 0.08, f - 0.08], C.cream)
      s.add(new CircleGeometry(0.1, 16).rotateY(-Math.PI / 2).translate(a - 0.006, 1.12, z - 0.12), '#7fe08a').box([a - 0.006, a - 0.004, 1.2, 1.3, z - 0.145, z - 0.095], '#7fe08a')
      s.box([a - 0.006, a, 2, 2.2, z - 0.1, z + 0.1], C.yellow).box([a - 0.008, a, 2.08, 2.17, z - 0.012, z + 0.012], C.dark).box([a - 0.008, a, 2.03, 2.055, z - 0.012, z + 0.012], C.dark)
    } else if (prop === 'lockers') {
      const n = Math.round((b - a) / 0.4)
      s.box([a, b, 0, 0.08, e + 0.03, f], C.slate).box([a, b, 0.08, d, e + 0.012, f], C.slate)
      for (let i = 0; i < n; i++) {
        const from = a + (b - a) * i / n + 0.012, to = a + (b - a) * (i + 1) / n - 0.012, colour = ['#4b9bd0', C.blue, '#4a9c8c', C.yellow][(i * 5 + Math.floor(a)) % 4]!
        s.box([from, to, 0.1, d - 0.015, e, e + 0.014], colour).box([to - 0.06, to - 0.035, 0.9, 1.02, e - 0.014, e], C.cream)
        for (let k = 0; k < 3; k++) s.box([from + 0.09, to - 0.09, 1.5 + k * 0.045, 1.518 + k * 0.045, e - 0.003, e], C.slate)
      }
    } else if (prop === 'pegs') {
      s.box([a, b, 1.42, 1.54, f - 0.03, f], C.woodDark)
      for (let i = 0; i < 8; i++) {
        const at = a + 0.15 + i * (b - a - 0.3) / 7, colour = [C.red, '', C.blue, C.yellow, '', C.orange, C.leaf, ''][i]!
        s.bar([at, 1.47, f - 0.03], [at, 1.45, f - 0.1], 0.02, C.yellow)
        // Coats and a bag, hanging flat against the wall.
        if (colour) s.face(colour, [at - 0.1, 1.36, f - 0.11], [at - 0.19, 0.86, f - 0.13], [at + 0.19, 0.86, f - 0.13], [at + 0.1, 1.36, f - 0.11]).face(colour, [at - 0.1, 1.36, f - 0.11], [at + 0.1, 1.36, f - 0.11], [at, 1.46, f - 0.04]).face(colour, [at - 0.19, 0.86, f - 0.13], [at - 0.1, 1.36, f - 0.11], [at - 0.12, 1.3, f], [at - 0.2, 0.86, f]).face(colour, [at + 0.1, 1.36, f - 0.11], [at + 0.19, 0.86, f - 0.13], [at + 0.2, 0.86, f], [at + 0.12, 1.3, f])
      }
    } else if (prop === 'drum') {
      // The stand. The fan itself is in WindView.
      const n = z < 0 ? 1 : -1, y = zone.winds.find(w => w.at[0] > a && w.at[0] < b)!.at[1]
      for (const at of [a, b - 0.05]) s.box([at, at + 0.05, 0.05, y, z - 0.025, z + 0.025], C.slate).box([at, at + 0.05, 0, 0.05, e - 0.12, f + 0.12], C.slate)
      s.box([a, b, 0.12, 0.17, z - 0.025, z + 0.025], C.slate).box([x - 0.09, x + 0.09, y - 0.09, y + 0.09, z - n * 0.3, z - n * 0.05], C.slate)
    } else if (prop === 'board') {
      const mark = (y0: number, y1: number, z0: number, z1: number, colour: string) => s.box([a - 0.006, a, y0, y1, z0, z1], colour), k = 0.295
      s.box(box, C.white); mark(3.05, 3.1, z - k, z + k, C.red); mark(3.45, 3.5, z - k, z + k, C.red); mark(3.1, 3.45, z - k, z - k + 0.05, C.red); mark(3.1, 3.45, z + k - 0.05, z + k, C.red)
      mark(c, c + 0.05, e, f, C.slate); mark(d - 0.05, d, e, f, C.slate); mark(c, d, e, e + 0.05, C.slate); mark(c, d, f - 0.05, f, C.slate)
      s.add(new TorusGeometry(0.23, 0.012, 6, 20).rotateX(Math.PI / 2).translate(a - 0.375, 3.05, z), C.orange)
      for (let i = 0; i < 12; i++) for (const way of [1, -1]) for (let j = 0; j < 3; j++) { const p = (q: number): Vec => { const t = (i + way * q / 2) * Math.PI / 6, r = 0.23 * (1 - 0.15 * q); return [a - 0.375 + Math.cos(t) * r, 3.05 - q * 0.14, z + Math.sin(t) * r] }; s.bar(p(j), p(j + 1), 0.007, C.white) }
    } else if (prop === 'arm') {
      for (const side of [e, f]) { const wide = z + (side - z) * 2.4; s.bar([b, c + 0.08, wide], [a, c + 0.08, side], 0.09, C.steel).bar([b, 5.2, wide], [a, d + 0.1, side], 0.05, C.steel) }
      s.bar([a, c + 0.08, e], [a, c + 0.08, f], 0.09, C.steel)
    } else if (prop === 'seats') for (let i = 0; i < 6; i++) s.box([a + i * 0.06, b, i * 0.38, i * 0.38 + 0.3, e, f], i % 2 ? C.blue : '#4b9bd0', C.wood).box([a + i * 0.06 + 0.02, b, i * 0.38 + 0.3, i * 0.38 + 0.38, e + 0.05, f - 0.05], C.slate)
    else if (prop === 'mats') [C.blue, C.red, C.blue, C.yellow, C.blue].forEach((colour, i) => s.box([a + 0.02 * (i % 2), b - 0.03 * (i % 2), i * 0.16 + 0.005, i * 0.16 + 0.15, e + 0.04 * (i % 3), f - 0.03 * (i % 2)], colour))
    else if (prop === 'balls') {
      for (const y of [0.12, 0.62]) for (const at of [e, f - 0.04]) s.box([a, b, y, y + 0.04, at, at + 0.04], C.steel)
      legs(box, 0.05, C.steel); for (let i = 0; i < 6; i++) { s.ball([a + 0.22 + i * 0.27, 0.28, z], 0.12, C.orange); if (i !== 4) s.ball([a + 0.22 + i * 0.27, 0.78, z], 0.12, i % 3 ? C.orange : C.yellow) }
    }
  }
  return s
}

/** What hangs on the walls and stands about where nothing can hit it. */
function dressing(zone: Zone, id: ZoneId) {
  const s = new Shapes(), [, x1, , , z0, z1] = zone.room
  /** Something flat on the far wall, and a picture on the right-hand one. */
  const far = (y0: number, y1: number, a: number, b: number, colour: string, out = 0.02) => s.box([x1 - out, x1, y0, y1, a, b], colour)
  const clock = (y: number, z: number, r = 0.17) => { const face = (q: number, out: number, colour: string) => s.add(new CircleGeometry(q, 20).rotateY(-Math.PI / 2).translate(x1 - out, y, z), colour); face(r, 0.03, C.slate); face(r * 0.86, 0.035, C.white); s.bar([x1 - 0.045, y, z], [x1 - 0.045, y + r * 0.5, z + r * 0.25], r * 0.08, C.slate).bar([x1 - 0.045, y, z], [x1 - 0.045, y + r * 0.04, z - r * 0.7], r * 0.06, C.slate) }
  const door = (z: number, y = 2.05, colour = '#4a9c8c') => { far(0, y + 0.06, z - 0.06, z + 0.96, C.cream, 0.03); far(0.01, y, z, z + 0.9, colour, 0.045); far(1.25, 1.75, z + 0.3, z + 0.6, SKY, 0.05); far(1, 1.04, z + 0.74, z + 0.84, C.yellow, 0.09) }
  const plant = (x: number, y: number, z: number, k: number) => {
    s.drum([x, y, z], 0.09 * k, 0.12 * k, 0.2 * k, C.orange, 10)
    for (let i = 0; i < 9; i++) { const a = i * 2.4, up = 0.34 + (i % 3) * 0.13, out = 0.14 + (i % 4) * 0.045, c = Math.cos(a), t = Math.sin(a), p = (q: number, w: number, h: number): Vec => [x + (c * q - t * w) * k, y + h * k, z + (t * q + c * w) * k]; s.face(i % 2 ? C.leaf : '#3f8655', p(0, 0, 0.18), p(out * 0.7, -0.05, up * 0.8), p(out, 0, up), p(out * 0.7, 0.05, up * 0.8)).face(i % 2 ? C.leaf : '#3f8655', p(out * 0.7, 0.05, up * 0.8), p(out, 0, up), p(out * 0.7, -0.05, up * 0.8), p(0, 0, 0.18)) }
  }
  if (id === 'classroom') {
    // The board: how to do it.
    far(1.02, 2.2, -1.35, 1.35, C.woodDark, 0.03); far(1.06, 2.16, -1.31, 1.31, C.board, 0.035); s.box([x1 - 0.1, x1, 0.99, 1.02, -1.35, 1.35], C.wood).box([x1 - 0.08, x1 - 0.05, 1.02, 1.035, 0.3, 0.4], C.white).box([x1 - 0.09, x1 - 0.03, 1.02, 1.06, -0.7, -0.54], C.blue)
    const chalk = (...p: [number, number][]) => { for (let i = 1; i < p.length; i++) s.bar([x1 - 0.036, p[i - 1]![1], p[i - 1]![0]], [x1 - 0.036, p[i]![1], p[i]![0]], 0.011, '#dcebe2') }
    for (let i = 0; i < 12; i++) { const q = i / 12, z = -1.05 + q * 1.5, y = 1.35 + 2.5 * q * (1 - q) * 0.9; chalk([z, y], [z + 0.045, y + (1 - 2 * q) * 0.055]) }
    chalk([0.42, 1.52], [0.48, 1.16], [0.72, 1.16], [0.78, 1.52]); chalk([0.4, 1.52], [0.8, 1.52]); chalk([-1.2, 1.25], [-1.12, 1.33], [-1.03, 1.27], [-1.08, 1.18], [-1.18, 1.18], [-1.2, 1.25])
    chalk([0.95, 2], [1.2, 2]); chalk([1.13, 2.05], [1.2, 2], [1.13, 1.95]); chalk([0.95, 1.86], [1.12, 1.86]); chalk([1.05, 1.91], [1.12, 1.86], [1.05, 1.81])
    clock(2.62, 0.02); door(2.2)
    plant(3, 0, -2.05, 1.5)
  } else if (id === 'staff-room') {
    far(1.2, 2.15, -1.5, 0.1, C.wood, 0.03); far(1.24, 2.11, -1.46, 0.06, '#d8b07c', 0.034)
    ;[[-1.35, 1.75, 0.3, 0.26, C.white], [-0.95, 1.62, 0.24, 0.38, C.yellow], [-0.6, 1.8, 0.32, 0.22, '#ee8fae'], [-0.55, 1.36, 0.22, 0.3, C.white], [-1.3, 1.34, 0.28, 0.3, '#8cc9e8'], [-0.2, 1.5, 0.2, 0.3, C.white]].forEach(([z, y, w, h, colour]) => { far(y as number, y as number + (h as number), z as number, z as number + (w as number), colour as string, 0.038); far(y as number + (h as number) - 0.03, y as number + (h as number) - 0.01, z as number + (w as number) / 2 - 0.012, z as number + (w as number) / 2 + 0.012, C.red, 0.05) })
    clock(2.6, -0.7); plant(3.45, 0, -2.05, 1.9)
    s.box([0.4, 3.1, 0.001, 0.009, -1.4, -0.95], '#4a9c8c').box([0.46, 3.04, 0.009, 0.0095, -1.34, -1.01], '#62b3a2')
  } else if (id === 'computer-room') {
    far(1.05, 2.2, -1.1, 1.1, C.slate, 0.03); far(1.09, 2.16, -1.06, 1.06, C.white, 0.034)
    ;['#3f8fc4', '#d4553f', '#4f9a63'].forEach((colour, i) => { far(1.9 - i * 0.2, 1.95 - i * 0.2, -0.9, -0.82, colour, 0.036); far(1.905 - i * 0.2, 1.945 - i * 0.2, -0.75, [0.1, -0.15, 0.25][i]!, C.slate, 0.036) })
    far(1.2, 1.75, 0.4, 0.95, '#8cc9e8', 0.036); far(1.25, 1.5, 0.46, 0.62, C.orange, 0.038); far(1.25, 1.64, 0.66, 0.8, C.yellow, 0.038)
    clock(2.58, 0); door(1.35, 2.05, C.blue); plant(3.7, 0.72, -1.95, 0.9)
  } else if (id === 'science-lab') {
    // The periodic table.
    far(1.13, 2.23, -1, 1, C.white, 0.03)
    for (let row = 0; row < 9; row++) for (let i = 0; i < 18; i++) {
      if (row > 6 ? i < 3 || i > 16 : i >= [1, 2, 2, 18, 18, 18, 18][row]! && i < [17, 12, 12, 18, 18, 18, 18][row]!) continue
      const y = 2.1 - row * 0.1 - (row > 6 ? 0.05 : 0), at = -0.945 + i * 0.105
      far(y, y + 0.088, at, at + 0.093, row > 6 ? '#ee8fae' : i === 17 ? '#8a6fc0' : i > 11 ? i - row > 11 ? C.leaf : '#8cc9e8' : i > 1 ? C.yellow : i || !row ? C.orange : C.red, 0.034)
    }
    clock(2.68, 0)
    // The skeleton, on its stand.
    const x = x1 - 0.38, z = -1.33, bone = (y0: number, a: number, y1: number, b: number, thick = 0.03, out = 0) => s.bar([x, y0, z + a], [x - out, y1, z + b], thick, C.cream)
    s.drum([x + 0.1, 0, z], 0.2, 0.17, 0.04, C.slate, 14).bar([x + 0.1, 0.04, z], [x + 0.1, 1.72, z], 0.022, C.slate).bar([x + 0.1, 1.71, z], [x, 1.71, z], 0.022, C.slate)
    s.ball([x, 1.62, z], 0.105, C.cream).box([x - 0.085, x + 0.03, 1.49, 1.55, z - 0.05, z + 0.05], C.cream); for (const k of [-0.042, 0.042]) s.box([x - 0.106, x - 0.06, 1.6, 1.645, z + k - 0.022, z + k + 0.022], C.dark)
    bone(1.5, 0, 0.98, 0, 0.034); bone(1.42, -0.19, 1.42, 0.19)
    for (let i = 0; i < 5; i++) { const y = 1.36 - i * 0.065, half = [0.12, 0.15, 0.16, 0.15, 0.12][i]!; s.box([x - 0.09, x - 0.07, y, y + 0.024, z - half, z + half], C.cream); for (const k of [-half, half - 0.02]) s.box([x - 0.09, x + 0.03, y, y + 0.024, z + k, z + k + 0.02], C.cream) }
    s.box([x - 0.05, x + 0.05, 0.9, 1, z - 0.13, z + 0.13], C.cream)
    for (const k of [-1, 1]) { bone(1.42, k * 0.19, 1.13, k * 0.24); bone(1.13, k * 0.24, 0.86, k * 0.25, 0.026, 0.05); bone(0.92, k * 0.09, 0.5, k * 0.1, 0.036); bone(0.5, k * 0.1, 0.1, k * 0.1); s.box([x - 0.15, x + 0.03, 0.07, 0.1, z + k * 0.1 - 0.03, z + k * 0.1 + 0.03], C.cream) }
  } else if (id === 'corridor') {
    // The fire door at the far end, standing open: that's where the draught gets in. WindView hangs the door itself.
    far(0, 2.16, -0.66, 0.66, C.cream, 0.03); far(0, 2.1, -0.6, 0.6, '#f4fff9', 0.034); far(2.3, 2.52, -0.34, 0.34, '#2f9a5f', 0.05); far(2.36, 2.46, -0.24, 0.02, C.white, 0.054); far(2.36, 2.46, 0.1, 0.24, C.white, 0.054)
    for (const [x, colour] of [[1.05, C.yellow], [3, C.red], [5, C.blue]] as const) s.box([x - 0.24, x + 0.24, 1.35, 2, z0, z0 + 0.02], colour).box([x - 0.2, x + 0.2, 1.4, 1.95, z0 + 0.02, z0 + 0.024], C.white)
    s.box([3.45, 5.8, 0.4, 0.44, z1 - 0.32, z1 - 0.02], C.woodLight).box([3.5, 3.55, 0, 0.4, z1 - 0.3, z1 - 0.05], C.slate).box([5.7, 5.75, 0, 0.4, z1 - 0.3, z1 - 0.05], C.slate)
    for (const x of [4, 4.4, 5.2]) s.box([x, x + 0.2, 0, 0.08, z1 - 0.28, z1 - 0.2], C.slate).box([x, x + 0.2, 0, 0.08, z1 - 0.16, z1 - 0.08], C.slate)
    s.box([-3, 9.8, 0.001, 0.003, -0.52, -0.48], C.yellow).box([-3, 9.8, 0.001, 0.003, 0.48, 0.52], C.yellow)
  } else {
    far(0, 2.3, 4.2, 6.2, C.slate, 0.06); far(0.05, 2.22, 4.28, 5.17, '#4a9c8c', 0.09); far(0.05, 2.22, 5.23, 6.12, '#4a9c8c', 0.09); for (const z of [4.72, 5.68]) far(1.35, 1.95, z - 0.14, z + 0.14, C.cream, 0.1)
    far(4.6, 5.9, 1.9, 5.1, C.slate, 0.12); for (const z of [2.6, 4.4]) far(4.85, 5.5, z - 0.4, z + 0.4, C.dark, 0.13)
    clock(4.6, -3.4, 0.42)
    for (let i = 0; i < 4; i++) { const x = -0.6 + i * 3.4; s.box([x, x + 3, 0.15, 2.9, z1 - 0.06, z1], C.woodDark); for (let y = 0.27; y < 2.9; y += 0.2) s.box([x, x + 3, y, y + 0.035, z1 - 0.2, z1 - 0.16], '#d29a5f') }
  }
  return s
}
/** The lines on the sports hall's floor: basketball in cream, badminton in blue and volleyball in red. */
function court() {
  const s = new Shapes(), y = 0.004, hoop = 6.575
  const box = (a: number, b: number, c: number, d: number, colour: string) => { if (b > a) s.face(colour, [a, y, d], [b, y, d], [b, y, c], [a, y, c]) }
  const arc = (x: number, z: number, r: number, from: number, to: number, colour: string) => {
    const n = Math.ceil((to - from) / 0.1)
    for (let i = 0; i < n; i++) { const p = (k: number, q: number): Vec => { const a = from + (to - from) * k / n; return [x + Math.cos(a) * q, y, z + Math.sin(a) * q] }; s.face(colour, p(i, r), p(i, r - 0.06), p(i + 1, r - 0.06), p(i + 1, r)) }
  }
  box(-4.4, 4.25, -6.4, -6.36, C.blue); box(-4.4, 4.25, 6.36, 6.4, C.blue); box(4.21, 4.25, -6.4, 6.4, C.blue); box(-4.4, 4.25, -1.98, -1.94, C.blue); box(-4.4, 4.25, 1.94, 1.98, C.blue)
  box(-0.2, -0.15, -4.5, 4.5, C.red); box(-4.4, -0.2, -4.5, -4.45, C.red); box(-4.4, -0.2, 4.45, 4.5, C.red)
  box(-4.4, 7.4, -7, -6.94, C.line); box(-4.4, 7.4, 7.44, 7.5, C.line); box(7.34, 7.4, -7, 7.5, C.line); box(1.6, 7.4, -2.45, -2.39, C.line); box(1.6, 7.4, 2.39, 2.45, C.line); box(1.6, 1.66, -2.45, 2.45, C.line)
  arc(1.6, 0, 1.8, Math.PI / 2, Math.PI * 1.5, C.line); arc(hoop, 0, 6.75, Math.PI - 1.4, Math.PI + 1.4, C.line)
  return s
}

/** A wire bin. It's see-through, so that you can see what's in it. */
function bin(zone: Zone) {
  const group = new Group(), canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!, n = 128
  canvas.width = canvas.height = n
  pen.strokeStyle = '#fff'; pen.lineWidth = 17
  for (const s of [1, -1]) for (const k of [-1, 0, 1]) { pen.beginPath(); pen.moveTo(k * n - 20, s > 0 ? -20 : n + 20); pen.lineTo((k + 1) * n + 20, s > 0 ? n + 20 : -20); pen.stroke() }
  const map = new CanvasTexture(canvas)
  map.wrapS = map.wrapT = RepeatWrapping; map.repeat.set(34, 9); map.anisotropy = 8
  const mesh = new Mesh(new CylinderGeometry(BIN.top, BIN.foot, BIN.high, 36, 1, true).translate(0, BIN.high / 2, 0), new MeshLambertMaterial({ color: '#1f2b31', alphaMap: map, transparent: true, alphaTest: 0.25, side: DoubleSide }))
  const solid = new Shapes().add(new TorusGeometry(BIN.top, 0.0085, 8, 40).rotateX(Math.PI / 2).translate(0, BIN.high, 0), '#141d22').add(new TorusGeometry(BIN.foot + 0.002, 0.009, 6, 32).rotateX(Math.PI / 2).translate(0, 0.009, 0), '#141d22').drum([0, 0.001, 0], BIN.foot, BIN.foot, 0.008, '#1b262b', 32).add(new TorusGeometry(BIN.foot + 0.0215, 0.005, 6, 32).rotateX(Math.PI / 2).translate(0, 0.19, 0), '#141d22').mesh(low())
  for (const m of [mesh, solid]) { m.castShadow = m.receiveShadow = true; m.position.x = zone.far }
  mesh.renderOrder = 1
  group.add(solid, mesh)
  return group
}

/** A room: flat colours and few shapes, so that the paper is what you look at. */
export class RoomView {
  readonly root = new Group()
  readonly zone: Zone
  private light = new DirectionalLight('#ffe2a8', 2.75)
  private walls: Mesh
  private shafts: Mesh
  private boards: Mesh
  private spot: Mesh<PlaneGeometry, MeshBasicMaterial>

  constructor(id: ZoneId, coarse: boolean) {
    const zone: Zone = this.zone = ZONES[id], hall = id === 'sports-hall'
    const solid = shell(zone, id).mesh(low()), things = furniture(zone).mesh(low()), more = dressing(zone, id).mesh(low()), boards = floor(zone.room, hall).mesh(low())
    for (const m of [solid, things, more]) m.castShadow = m.receiveShadow = true
    this.walls = solid; this.shafts = this.beams(); this.boards = boards
    this.root.add(solid, things, more, boards, bin(zone), this.shafts, new HemisphereLight('#eef9f4', '#d8a878', 2.05))
    if (hall) {
      // Painted on after the boards, one colour over the other.
      const lines = court().mesh(low({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false }))
      lines.renderOrder = 1; lines.receiveShadow = true
      this.root.add(lines)
    }
    this.light.castShadow = true; this.light.shadow.mapSize.setScalar(coarse ? 2048 : 3072)
    this.root.add(this.light, this.light.target)
    this.focus()

    // A soft spot straight below the ball, so that you can judge its height.
    const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!
    canvas.width = canvas.height = 64
    const fade = pen.createRadialGradient(32, 32, 2, 32, 32, 32)
    fade.addColorStop(0, 'rgb(44 34 34 / 1)'); fade.addColorStop(0.5, 'rgb(44 34 34 / 0.45)'); fade.addColorStop(1, 'rgb(44 34 34 / 0)')
    pen.fillStyle = fade; pen.fillRect(0, 0, 64, 64)
    this.spot = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }))
    ;(this.spot.material.map as CanvasTexture).colorSpace = SRGBColorSpace
    this.spot.visible = false
    this.root.add(this.spot)
  }

  /** Faint shafts of light from each window down to the floor. */
  private beams() {
    const s = new Shapes(), { room: [, , , , z0], windows, sill, lintel } = this.zone, { along, fall } = sun(this.zone)
    const land = (x: number, y: number): Vec => [x + along * y / fall, 0.02, z0 + y / fall]
    for (const { from, to } of windows) {
      const [a, b, c, d]: Vec[] = [[from, sill, z0], [to, sill, z0], [to, lintel, z0], [from, lintel, z0]], [e, f, g, h] = [land(from, sill), land(to, sill), land(to, lintel), land(from, lintel)]
      s.face('#fff', a!, b!, f, e).face('#fff', b!, c!, g, f).face('#fff', c!, d!, h, g).face('#fff', d!, a!, e, h)
    }
    const mesh = s.mesh(new MeshBasicMaterial({ color: '#ffdf9e', transparent: true, opacity: 0.045, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }))
    mesh.renderOrder = 2
    return mesh
  }
  /**
   * Spreads the shadow map over the part of the room you can see, or squeezes it onto the sheet on your desk, where every crease needs a crisp one.
   * The desk has the same light in every room, with no walls in its way, so that nothing changes while you choose one. From 0 to 1 the sun moves from there to its place in this room.
   */
  focus(turn = 2) {
    const near = turn <= 1, from = sun(ZONES.classroom), to = sun(this.zone), t = smooth(0, 1, turn), away = new Vector3(-lerp(from.along, to.along, t), lerp(from.fall, to.fall, t), -1).normalize()
    // The floor is mostly outside the small shadow map, which would cut the desk's shadow short.
    this.walls.castShadow = this.boards.receiveShadow = this.shafts.visible = !near
    const { light } = this, { camera } = light.shadow, [x0, x1, , y1, z0, z1] = this.zone.room, at = near ? new Vector3(0, DESK[3], 0) : new Vector3(this.zone.far / 2, 0.5, 0)
    light.target.position.copy(at); light.position.copy(at).addScaledVector(away, 24)
    const right = new Vector3(0, 1, 0).cross(away).normalize(), up = away.clone().cross(right), sides = [Infinity, -Infinity, Infinity, -Infinity]
    if (near) sides.splice(0, 4, -0.5, 0.5, -0.5, 0.5)
    else for (const x of [Math.max(x0, -1.6), Math.min(x1, 9)]) for (const y of [0, Math.min(y1, 5)]) for (const z of [z0, z1]) {
      const p = new Vector3(x, y, z).sub(at), a = p.dot(right), b = p.dot(up)
      sides[0] = Math.min(sides[0]!, a); sides[1] = Math.max(sides[1]!, a); sides[2] = Math.min(sides[2]!, b); sides[3] = Math.max(sides[3]!, b)
    }
    ;[camera.left, camera.right, camera.bottom, camera.top] = sides as [number, number, number, number]
    camera.near = 1; camera.far = 48; camera.updateProjectionMatrix()
    light.shadow.bias = near ? -0.0001 : -0.0004; light.shadow.normalBias = near ? 0.0006 : 0.006; light.shadow.radius = near ? 3 : 1.8
  }
  /** Moves the soft spot below the ball. */
  below([x, y, z]: Vec, on: boolean) {
    const { spot } = this
    spot.visible = on && y > RADIUS + 0.03
    spot.position.set(x, 0.006, z); spot.scale.setScalar(0.12 + y * 0.07); spot.material.opacity = Math.max(0.12, 0.6 - y * 0.2)
  }
  dispose() {
    this.root.removeFromParent()
    this.root.traverse(o => { if (o instanceof Mesh) { o.geometry.dispose(); const m = o.material as MeshLambertMaterial; m.map?.dispose(); m.alphaMap?.dispose(); m.dispose() } })
    this.light.shadow.map?.dispose(); this.light.dispose()
  }
}
