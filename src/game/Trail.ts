import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, Vector3 } from 'three'

/** Steps of a throw that it can hold: five seconds. */
const LONG = 300
/** Half its width, as a share of how far away it is, so that it looks the same all the way along. */
const WIDE = 0.0026
const along = new Vector3(), side = new Vector3()

/** The solid white line that a throw leaves along its arc. It stays, faintly, until the next one. */
export class Trail {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>
  private points: Vector3[] = []
  constructor() {
    const g = new BufferGeometry(), index: number[] = []
    g.setAttribute('position', new BufferAttribute(new Float32Array(LONG * 6), 3))
    for (let i = 0; i + 1 < LONG; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    g.setIndex(index)
    this.mesh = new Mesh(g, new MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, side: DoubleSide }))
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 4
  }
  clear() { this.points.length = 0; this.mesh.visible = false }
  /** Adds where the ball is now. Call it once for each step of the throw. */
  add(x: number, y: number, z: number) {
    const last = this.points.at(-1)
    if (this.points.length < LONG && !(last && Math.hypot(last.x - x, last.y - y, last.z - z) < 0.004)) this.points.push(new Vector3(x, y, z))
  }
  /** `strength` is how solid it is, 0 to 1. */
  draw(eye: Vector3, strength: number) {
    const { points, mesh } = this, position = mesh.geometry.attributes.position as BufferAttribute, n = points.length
    mesh.visible = n > 2 && strength > 0.01
    if (!mesh.visible) return
    mesh.material.opacity = strength
    for (let i = 0; i < n; i++) {
      const p = points[i]!
      along.copy(points[Math.min(i + 1, n - 1)]!).sub(points[Math.max(i - 1, 0)]!); side.copy(eye).sub(p)
      // It starts as a point at your hand.
      side.cross(along).normalize().multiplyScalar(eye.distanceTo(p) * WIDE * Math.min(1, i / 6))
      position.setXYZ(i * 2, p.x + side.x, p.y + side.y, p.z + side.z); position.setXYZ(i * 2 + 1, p.x - side.x, p.y - side.y, p.z - side.z)
    }
    position.needsUpdate = true
    mesh.geometry.setDrawRange(0, (n - 1) * 6)
  }
}
