/**
 * Shapes for the lock (1.3.0: „nicht so basic … wie bei Google, wenn sie verschiedene Formen nutzen, wo keine Kreise
 * sind, sondern Formen wie Squircles … animiert, so dass es satisfying ist“). Every shape is a `clip-path: polygon()`
 * with the same number of points, each at the same angle from the centre — so any shape can turn into any other,
 * and the browser draws the way between them (Chrome, Edge, Firefox, Safari and the Android WebView all interpolate
 * polygons with equal point counts; an SVG `d:` would not move in Safari).
 *
 * A shape is a radius for each direction, at most 1. Pure, so the lock, the pad and their checks share it.
 */

export const SHAPE_POINTS = 60

type Radius = (angle: number) => number

/** |x|ⁿ + |y|ⁿ = 1: n = 2 is a circle, 4–5 the squircle of an app icon, below 2 a soft diamond. */
const superellipse =
  (n: number): Radius =>
  (angle) =>
    (Math.abs(Math.cos(angle)) ** n + Math.abs(Math.sin(angle)) ** n) ** (-1 / n)

/** A circle with k soft bumps — the cookies and bursts of Material's shape set. */
const scallop =
  (k: number, depth: number, turn = 0): Radius =>
  (angle) =>
    1 + depth * Math.cos(k * (angle + turn))

/** Petals: bumps that are round at the tip and pinched between (|cos| instead of cos). */
const petals =
  (k: number, depth: number): Radius =>
  (angle) =>
    1 - depth + depth * Math.abs(Math.cos((k / 2) * angle)) ** 0.6

const RADII = {
  circle: () => 1,
  squircle: superellipse(4.6),
  gem: superellipse(1.55),
  cookie4: scallop(4, 0.17, Math.PI / 4),
  cookie5: scallop(5, 0.1, -Math.PI / 2),
  cookie7: scallop(7, 0.075),
  cookie9: scallop(9, 0.06),
  burst: scallop(12, 0.06),
  clover: petals(4, 0.3),
  flower: petals(6, 0.22),
} satisfies Record<string, Radius>

export type ShapeName = keyof typeof RADII

const cache = new Map<ShapeName, string>()
const radiusCache = new Map<ShapeName, number[]>()

/** The angle of each point, from the top, clockwise. */
export const SHAPE_ANGLES = Array.from({ length: SHAPE_POINTS }, (_, index) => (index / SHAPE_POINTS) * 2 * Math.PI - Math.PI / 2)

/**
 * The radius of a shape at each of `SHAPE_ANGLES`, scaled so its widest point touches a box of ±1 — what a
 * canvas needs to draw a shape, or the way between two (Sondra Wrapped).
 */
export function shapeRadii(name: ShapeName): number[] {
  const kept = radiusCache.get(name)
  if (kept) return kept
  const radius = RADII[name]
  const radii = SHAPE_ANGLES.map(radius)
  // The widest point touches the box: every shape fills the same space.
  const most = Math.max(...SHAPE_ANGLES.map((angle, index) => Math.max(Math.abs(Math.cos(angle) * radii[index]), Math.abs(Math.sin(angle) * radii[index]))))
  const scaled = radii.map((r) => r / most)
  radiusCache.set(name, scaled)
  return scaled
}

/** The `clip-path` of a shape, centred in its box and touching its edge. */
export function shapePath(name: ShapeName): string {
  const kept = cache.get(name)
  if (kept) return kept
  const radii = shapeRadii(name)
  const points = SHAPE_ANGLES.map((angle, index) => {
    const r = radii[index]
    return `${(50 + 50 * r * Math.cos(angle)).toFixed(2)}% ${(50 + 50 * r * Math.sin(angle)).toFixed(2)}%`
  })
  const path = `polygon(${points.join(', ')})`
  cache.set(name, path)
  return path
}

/** Each key of the pad has a shape of its own, which it takes when touched. */
export const KEY_SHAPES: Record<string, ShapeName> = {
  '1': 'cookie4',
  '2': 'clover',
  '3': 'gem',
  '4': 'burst',
  '5': 'flower',
  '6': 'cookie7',
  '7': 'cookie5',
  '8': 'cookie9',
  '9': 'clover',
  '0': 'flower',
}

/** What the n-th entered digit looks like — never the same twice in a row. */
const FILLED: ShapeName[] = ['cookie4', 'flower', 'gem', 'burst', 'clover', 'cookie7', 'cookie5', 'cookie9']
export const filledShape = (index: number): ShapeName => FILLED[index % FILLED.length]

/** The lock's large picture: one step along this for every digit. */
export const ART_STEPS: ShapeName[] = ['squircle', 'cookie9', 'flower', 'cookie4', 'burst', 'clover', 'cookie7', 'gem', 'cookie5']

const MARK_SHAPES: ShapeName[] = ['cookie9', 'flower', 'clover', 'gem', 'burst', 'cookie5', 'cookie4', 'cookie7']
/** A shape for a name or a heading: the same words always get the same one, so it is known again on the next visit. */
export const shapeFor = (words: string): ShapeName => MARK_SHAPES[[...words].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7) % MARK_SHAPES.length]
