const ARROWS = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1] } as Record<string, [number, number]>
/** Milliseconds before letting go that say whether the finger was still moving. */
const JUST = 90

export interface Spot { x: number; y: number }
export interface Actions {
  /** A finger or the mouse goes down, moves or comes up. `speed` is how fast it was going then, in pixels a millisecond. */
  press(at: Spot): void
  move(at: Spot): void
  release(speed: number): void
  /** The press was taken away, by a phone call or by switching window. */
  cancel(): void
  throw(): void
  pause(): void
  mute(): void
  photo(): void
  way(): void
  again(): void
}

/** One finger or the mouse, and the keys. */
export class Input {
  private keys = new Set<string>()
  private pointer?: number
  private trace: (Spot & { time: number })[] = []
  private act: Actions
  private controller = new AbortController()

  constructor(surface: HTMLElement, act: Actions) {
    this.act = act
    const options = { signal: this.controller.signal }, once = { KeyP: act.pause, Escape: act.pause, KeyM: act.mute, KeyC: act.photo, KeyF: act.way, KeyN: act.again } as Record<string, () => void>
    addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (once[e.code]) { if (!e.repeat) once[e.code]!() }
      // The arrows and the space bar already work the choices and whichever button has the focus.
      else if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement) && (ARROWS[e.code] || e.code === 'Space')) {
        e.preventDefault()
        if (e.code !== 'Space') this.keys.add(e.code); else if (!e.repeat) act.throw()
      }
    }, options)
    addEventListener('keyup', e => this.keys.delete(e.code), options)
    addEventListener('blur', () => this.drop(), options)
    document.addEventListener('visibilitychange', () => document.hidden && this.drop(), options)

    const spot = (e: PointerEvent) => { const at = { x: e.clientX, y: e.clientY }; this.trace.push({ ...at, time: e.timeStamp }); return at }
    surface.addEventListener('pointerdown', e => {
      if (this.pointer !== undefined || e.button) return
      try { surface.setPointerCapture(e.pointerId) } catch { /* It has already gone. */ }
      this.pointer = e.pointerId; this.trace.length = 0
      act.press(spot(e))
    }, options)
    surface.addEventListener('pointermove', e => { if (this.pointer === e.pointerId) act.move(spot(e)) }, options)
    surface.addEventListener('pointerup', e => {
      if (this.pointer !== e.pointerId) return
      this.pointer = undefined
      const [first] = this.trace.filter(p => e.timeStamp - p.time < JUST)
      act.release(first ? Math.hypot(e.clientX - first.x, e.clientY - first.y) / Math.max(12, e.timeStamp - first.time) : 0)
    }, options)
    for (const type of ['pointercancel', 'lostpointercapture'] as const) surface.addEventListener(type, e => { if (this.pointer === e.pointerId) { this.pointer = undefined; act.cancel() } }, options)
    surface.addEventListener('contextmenu', e => e.preventDefault(), options)
    // iPad Safari ignores user-scalable=no.
    for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, e => e.preventDefault(), { ...options, passive: false })
  }
  /** Which way the arrow keys are held: right and up are positive. */
  get arrows(): [number, number] { return [...this.keys].reduce<[number, number]>(([x, y], k) => [x + ARROWS[k]![0], y + ARROWS[k]![1]], [0, 0]) }
  /** Lets go of everything. */
  drop() { this.keys.clear(); if (this.pointer !== undefined) { this.pointer = undefined; this.act.cancel() } }
  dispose() { this.controller.abort() }
}
