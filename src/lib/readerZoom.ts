/**
 * The arithmetic of the reader's zoom (1.3.1: „reinzoomen ist sehr verbuggt … die Animation soll besser und
 * interaktiv sein“), kept apart from React so it can be read and tested on its own.
 *
 * A view is a scale `z` and an offset `t` (px) of a picture drawn as `translate(t) scale(z)` around an origin `o`
 * on the screen: the picture's own point q is on the screen at `o + t + z·q`. In pages the origin is the middle of
 * the window (the layer's `transform-origin: 50% 50%`); in the strip it is where the column's top-left was when the
 * hand began (`transform-origin: 0 0`), and the strip's scale is relative to the zoom it began with.
 */

export const ZOOM_MIN = 0.25
export const ZOOM_MAX = 4

export interface Point {
  x: number
  y: number
}

export const clampZoom = (z: number) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z))
export const roundZoom = (z: number) => Math.round(clampZoom(z) * 100) / 100

/**
 * The offset that keeps the screen point `at` over the same place of the picture when the scale goes from `from`
 * to `to` (both relative to the same origin `o`).
 */
export function offsetAround(t: Point, from: number, to: number, at: Point, o: Point): Point {
  const ratio = to / from
  return { x: at.x - o.x - ratio * (at.x - o.x - t.x), y: at.y - o.y - ratio * (at.y - o.y - t.y) }
}

/**
 * Two fingers: the scale grows with their spread, and the place that was between them at the start follows the
 * point between them now — zooming and moving in one.
 */
export function pinchView(start: { z: number; t: Point; mid: Point; spread: number }, mid: Point, spread: number, o: Point): { z: number; t: Point } {
  const z = start.z * (spread / Math.max(1, start.spread))
  const around = offsetAround(start.t, start.z, z, start.mid, o)
  return { z, t: { x: around.x + mid.x - start.mid.x, y: around.y + mid.y - start.mid.y } }
}

/** Past the ends a hand still moves the picture, but less and less — and on letting go it springs back. */
export function rubberZoom(z: number): number {
  if (z > ZOOM_MAX) return ZOOM_MAX * Math.pow(z / ZOOM_MAX, 0.3)
  if (z < ZOOM_MIN) return ZOOM_MIN * Math.pow(z / ZOOM_MIN, 0.3)
  return z
}

export function rubberOffset(value: number, limit: number): number {
  if (Math.abs(value) <= limit) return value
  const over = Math.abs(value) - limit
  return Math.sign(value) * (limit + over * 0.35)
}

/** Released near 100 %, a pinch lands on 100 % — the size most pages are made for. */
export const snapZoom = (z: number) => (Math.abs(z - 1) < 0.08 ? 1 : z)

/** The settle curve of `--ease-settle` (cubic-bezier(0.16, 1, 0.3, 1)), close enough: an exponential ease-out. */
export const settle = (p: number) => (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p))
