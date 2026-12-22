import { BackSide, BufferAttribute, BufferGeometry, FrontSide, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Quaternion, Vector3 } from 'three'
import type { Texture } from 'three'
import { RADIUS } from '../sim/Ball.ts'
import type { Ball } from '../sim/Ball.ts'
import { lerp, mulberry32, smooth } from '../sim/Noise.ts'
import { texture } from './Papers.ts'
import type { PaperId } from './Papers.ts'

/** Half of a sheet of A4, in metres. */
const WIDE = 0.105
const LONG = 0.1485

/** The dents and ridges of the ball, as a share of its radius in each direction. It has flat faces with sharp edges between them, and a few deep creases. */
const lump = (() => {
  const random = mulberry32(11), way = () => { const y = random() * 2 - 1, a = random() * 7, r = Math.sqrt(1 - y * y); return new Vector3(Math.cos(a) * r, y, Math.sin(a) * r) }
  const faces = Array.from({ length: 30 }, () => ({ way: way(), far: 0.84 + random() * 0.2 })), creases = Array.from({ length: 15 }, () => ({ way: way(), middle: way(), deep: 0.13 + random() * 0.16 }))
  return (n: Vector3) => {
    let r = 1.16
    for (const f of faces) { const d = n.dot(f.way); if (d > 0.2) r = Math.min(r, f.far / d) }
    for (const c of creases) r -= c.deep * Math.exp(-((n.dot(c.way) / 0.075) ** 2)) * smooth(-0.1, 0.6, n.dot(c.middle))
    return r
  }
})()

/**
 * The sheet as a grid of triangles that can be flat, a ball or anything in between. Crumpling bends it more and more tightly over its middle
 * until the edges meet underneath, so the print ends up where it would on real paper.
 */
class Sheet {
  readonly geometry = new BufferGeometry()
  private corners: { x: number; z: number; share: number; far: number; c: number; s: number; lump: number; crease: number; shift: Vector3 }[] = []
  constructor(across: number, down: number) {
    const uv: number[] = [], index: number[] = [], random = mulberry32(4), n = new Vector3()
    for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) {
      // Not quite a grid, so that the creases don't line up. The edges stay straight.
      const loose = (at: number, of: number) => at === 0 || at === of ? 0 : (random() - 0.5) * 0.7
      const x = ((i + loose(i, across)) / across * 2 - 1) * WIDE, z = ((j + loose(j, down)) / down * 2 - 1) * LONG, far = Math.hypot(x, z), share = Math.max(Math.abs(x) / WIDE, Math.abs(z) / LONG), c = far ? x / far : 1, s = far ? z / far : 0, a = share * 0.96 * Math.PI
      n.set(c * Math.sin(a), Math.cos(a), s * Math.sin(a))
      this.corners.push({
        x, z, share, far, c, s, lump: lump(n) - 1 + (random() - 0.5) * 0.045, crease: Math.abs(Math.sin(x * 61 + z * 37 + 1)) + Math.abs(Math.sin(z * 71 - x * 43)) - 1.2 + (random() - 0.5) * 0.5,
        shift: new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.003),
      })
      uv.push(x / WIDE / 2 + 0.5, 0.5 - z / LONG / 2)
    }
    const at = (i: number, j: number) => j * (across + 1) + i
    for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
      const [a, b, c, d] = [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)]
      index.push(...((i + j) % 2 ? [a, b, c, a, c, d] : [a, b, d, b, c, d]))
    }
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.corners.length * 3), 3))
    this.geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)); this.geometry.setIndex(index)
    this.crumple(0)
  }
  /** 0 is flat, with its middle at the origin, and 1 is a ball around it. Returns how far below the origin it reaches. */
  crumple(t: number) {
    let low = 0
    const position = this.geometry.attributes.position as BufferAttribute, bend = t / RADIUS, gather = smooth(0, 1, t), rough = 4 * t * (1 - t) * 0.011 + t * 0.001, up = RADIUS * smooth(0.2, 1, t)
    this.corners.forEach(({ x, z, share, far, c, s, lump, crease, shift }, i) => {
      if (t < 1e-3) return void position.setXYZ(i, x, 0, z)
      const along = lerp(far, share * 0.96 * Math.PI * RADIUS, gather), a = Math.min(along * bend, 3.05), out = Math.sin(a) / bend, drop = (1 - Math.cos(a)) / bend
      const push = lump * RADIUS * gather * t + crease * rough, side = Math.sin(a) * push
      const y = up - drop + Math.cos(a) * push + shift.y * t
      low = Math.max(low, -y)
      position.setXYZ(i, c * (out + side) + shift.x * t, y, s * (out + side) + shift.z * t)
    })
    position.needsUpdate = true
    this.geometry.computeVertexNormals()
    return low
  }
}

const turn = new Quaternion(), flat = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2), axis = new Vector3(), place = new Vector3(), one = new Vector3(1, 1, 1), matrix = new Matrix4()
/** How a ball that has turned about its axis is lying. A sheet starts with its top edge towards the bin. */
export const lying = (ball: Pick<Ball, 'axis' | 'turned'>) => turn.setFromAxisAngle(axis.set(...ball.axis).normalize(), ball.turned).multiply(flat)
export { flat }

/** The sheet in front of you, and then the ball you throw. */
export class BallView {
  readonly root = new Group()
  private sheet = new Sheet(24, 34)
  private front = new MeshLambertMaterial({ side: FrontSide, flatShading: true, shadowSide: 2 })
  private back = new MeshLambertMaterial({ side: BackSide, flatShading: true })
  private rough = -1
  /** How far it reaches below its middle. */
  low = 0
  constructor() {
    const top = new Mesh(this.sheet.geometry, this.front), under = new Mesh(this.sheet.geometry, this.back)
    top.castShadow = top.receiveShadow = under.receiveShadow = true
    top.frustumCulled = under.frustumCulled = false
    this.root.add(top, under)
  }
  setPaper(id: PaperId) {
    for (const [material, back] of [[this.front, false], [this.back, true]] as const) { material.map?.dispose(); material.map = texture(id, back) as Texture; material.needsUpdate = true }
  }
  get map() { return this.front.map }
  crumple(t: number) { if (t !== this.rough) this.low = this.sheet.crumple(this.rough = t) }
  dispose() { this.root.removeFromParent(); this.sheet.geometry.dispose(); for (const m of [this.front, this.back]) { m.map?.dispose(); m.dispose() } }
}

/** Every ball that has already been thrown, drawn together. */
export class Litter {
  readonly mesh: InstancedMesh<BufferGeometry, MeshLambertMaterial>
  constructor(most: number) {
    const sheet = new Sheet(13, 14)
    sheet.crumple(1)
    this.mesh = new InstancedMesh(sheet.geometry, new MeshLambertMaterial({ flatShading: true, shadowSide: 2 }), most)
    this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.count = 0
  }
  setPaper(map: Texture | null) { this.mesh.material.map = map; this.mesh.material.needsUpdate = true }
  draw(balls: Ball[], between: number) {
    this.mesh.count = balls.length
    balls.forEach((ball, i) => this.mesh.setMatrixAt(i, matrix.compose(place.set(...ball.was).lerp(axis.set(...ball.p), ball.asleep ? 1 : between), lying(ball), one)))
    this.mesh.instanceMatrix.needsUpdate = true
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose() }
}
