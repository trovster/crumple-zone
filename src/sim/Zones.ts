import type { Wind } from './Wind.ts'

/** [x from, x to, y from, y to, z from, z to] */
export type Box = [number, number, number, number, number, number]
export type Prop =
  | 'desk' | 'pupil' | 'teacher' | 'cabinet' | 'armchair' | 'table' | 'counter' | 'fridge' | 'bench' | 'aircon' | 'lab' | 'fume' | 'lockers' | 'pegs'
  | 'drum' | 'board' | 'arm' | 'seats' | 'mats' | 'balls'
export interface Zone {
  name: string
  /** How far away the bin is. You stand at x = 0, z = 0 and the bin is straight ahead. */
  far: number
  /** The way a throw leaves your hand, in degrees above level. */
  loft: number
  /** The walls, the floor and the ceiling. The windows are all in the left wall, at the lowest z. */
  room: Box
  windows: { from: number; to: number }[]
  sill: number
  lintel: number
  winds: Wind[]
  solids: { prop: Prop; box: Box }[]
  /** Seconds that an echo lasts. */
  echo: number
}

/** The height you throw from. */
export const HAND = 1.15
/** The desk that the sheet starts on, just below your hand. Every room has one. */
export const DESK: Box = [-0.36, 0.24, 0, 0.72, -0.5, 0.5]
const desk = { prop: 'desk' as const, box: DESK }
/** Windows of one width, evenly spaced, with the sun through one of them on the bin and through another on your desk. */
const windows = (first: number, every: number, wide: number, count: number) => Array.from({ length: count }, (_, i) => ({ from: first + i * every - wide / 2, to: first + i * every + wide / 2 }))

/** Every room you can throw in. It's drawn from the same table as the walls and furniture you hit. */
export const ZONES = {
  classroom: {
    name: 'Classroom', far: 2.6, loft: 52, room: [-3.2, 3.4, 0, 3.2, -2.4, 3.6], windows: windows(-1.2, 2.6, 1.7, 2), sill: 0.95, lintel: 2.95, echo: 0.45,
    winds: [{ source: 'window', at: [1.4, 1.8, -2.4], to: 90, up: -4, wide: 0.8, spread: 0.1, speed: 6.5, reach: 6, rhythm: { kind: 'gust', every: 6, low: 0.2 } }],
    solids: [
      desk, { prop: 'teacher', box: [2.35, 2.95, 0, 0.76, 1.25, 2.65] },
      ...[[0.35, -2.15], [0.35, 1.45], [0.35, 2.6], [1.45, 1.75], [1.45, 2.75]].map(([x, z]) => ({ prop: 'pupil' as const, box: [x!, x! + 0.5, 0, 0.7, z!, z! + 0.72] as Box })),
    ],
  },
  'staff-room': {
    name: 'Staff room', far: 3, loft: 52, room: [-3.2, 3.8, 0, 3.2, -2.4, 2.7], windows: windows(-1.5, 3, 1.7, 2), sill: 0.95, lintel: 2.95, echo: 0.35,
    winds: [{ source: 'fan', at: [1.8, 1.5, 1.6], to: -90, up: 12, wide: 0.35, spread: 0.22, speed: 10, reach: 3, rhythm: { kind: 'sweep', every: 7, to: 40 } }],
    solids: [
      desk, { prop: 'cabinet', box: [1.56, 2.04, 0, 1.24, 1.5, 2.1] }, { prop: 'armchair', box: [0.75, 1.6, 0, 0.82, -2.3, -1.45] }, { prop: 'armchair', box: [2.1, 2.95, 0, 0.82, -2.3, -1.45] },
      { prop: 'table', box: [1.68, 2.02, 0, 0.44, -2.1, -1.55] }, { prop: 'counter', box: [3.25, 3.8, 0, 0.9, 0.75, 2.05] }, { prop: 'fridge', box: [3.2, 3.8, 0, 1.6, 2.08, 2.68] },
    ],
  },
  'computer-room': {
    name: 'Computer room', far: 3.2, loft: 52, room: [-3.2, 4, 0, 3, -2.4, 2.5], windows: windows(-1.6, 3.2, 1.8, 2), sill: 1, lintel: 2.85, echo: 0.3,
    winds: [{ source: 'aircon', at: [2, 2.8, 0.9], to: -90, up: -60, wide: 0.6, spread: 0.18, speed: 10, reach: 4, rhythm: { kind: 'steady' } }],
    solids: [desk, { prop: 'aircon', box: [1.4, 2.6, 2.68, 3, 0.85, 1.5] }, { prop: 'bench', box: [0.5, 3.9, 0, 0.72, -2.38, -1.65] }, { prop: 'bench', box: [0.5, 3.9, 0, 0.72, 1.75, 2.48] }],
  },
  'science-lab': {
    name: 'Science lab', far: 3.6, loft: 52, room: [-3.2, 4.4, 0, 3.2, -2.4, 2.7], windows: windows(-1.8, 3.6, 1.8, 2), sill: 1.05, lintel: 2.95, echo: 0.5,
    winds: [{ source: 'vent', at: [1.6, 0, 0], to: 0, up: 90, wide: 0.65, spread: 0.12, speed: 11, reach: 4, rhythm: { kind: 'gust', every: 5, low: 0.35 } }],
    solids: [desk, { prop: 'lab', box: [0.6, 4.3, 0, 0.9, -2.38, -1.75] }, { prop: 'lab', box: [0.9, 3, 0, 0.9, 1.4, 2.05] }, { prop: 'fume', box: [3.75, 4.4, 0, 2.3, 1.3, 2.6] }],
  },
  corridor: {
    name: 'Corridor', far: 4, loft: 44, room: [-3.2, 10, 0, 3.4, -1.5, 1.5], windows: windows(0, 2, 1.25, 5), sill: 1, lintel: 3, echo: 0.9,
    winds: [{ source: 'draught', at: [11, 1.2, 0], to: 180, up: 0, wide: 2.5, spread: 0, speed: 2.5, reach: 1000, rhythm: { kind: 'gust', every: 8, low: 0.3 } }],
    solids: [desk, { prop: 'lockers', box: [0.8, 3.2, 0, 1.75, 1.12, 1.5] }, { prop: 'pegs', box: [3.5, 5.7, 1.35, 1.6, 1.4, 1.5] }, { prop: 'lockers', box: [6, 9.2, 0, 1.75, 1.12, 1.5] }],
  },
  'sports-hall': {
    name: 'Sports hall', far: 4.8, loft: 52, room: [-4.4, 7.8, 0, 8, -7, 13], windows: windows(0, 4.8, 4, 2), sill: 4, lintel: 7, echo: 1.9,
    winds: [
      { source: 'drum', at: [1.6, 1.8, -3], to: 90, up: 10, wide: 0.6, spread: 0.18, speed: 11, reach: 4, rhythm: { kind: 'steady' } },
      { source: 'drum', at: [3.6, 1.6, 3], to: -90, up: 10, wide: 0.6, spread: 0.18, speed: 7, reach: 4, rhythm: { kind: 'steady' } },
    ],
    solids: [
      desk, { prop: 'drum', box: [1.05, 2.15, 0, 2.35, -3.45, -3] }, { prop: 'drum', box: [3.05, 4.15, 0, 2.15, 3, 3.45] },
      { prop: 'board', box: [6.95, 7, 2.9, 3.95, -0.9, 0.9] }, { prop: 'arm', box: [7, 7.8, 3.3, 3.55, -0.3, 0.3] },
      { prop: 'seats', box: [6.85, 7.8, 0, 2.3, -6.9, -1.7] }, { prop: 'mats', box: [6.7, 7.7, 0, 0.8, 1.6, 3.4] }, { prop: 'balls', box: [5.4, 7.2, 0, 1.15, 5.2, 5.75] },
    ],
  },
} satisfies Record<string, Zone>
export type ZoneId = keyof typeof ZONES
export const ZONE_IDS = Object.keys(ZONES) as ZoneId[]

/** How far the sunlight moves along the room and falls for every metre it crosses. It shines through a window onto the bin, and through another onto your desk and hand. */
export function sun({ far, room, windows, sill, lintel }: Zone) {
  const across = -room[4], middle = windows.map(w => (w.from + w.to) / 2).reduce((a, b) => Math.abs(b - far + 0.9) < Math.abs(a - far + 0.9) ? b : a)
  return { along: (far - middle) / across, fall: (sill + (lintel - sill) * 0.25) / across }
}
