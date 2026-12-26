/**
 * An unlock pattern (1.3.9): nine dots, 1–9 from the top left, kept as the row they were touched in („1478“). The
 * vault derives the key from that row like from a PIN (`vault.ts`).
 */

/** Fewer dots than this are not a pattern: with three there are only 320. A new one needs more (`LEAST` in `vault.ts`). */
export const PATTERN_MIN = 4

const at = (dot: number) => ({ x: (dot - 1) % 3, y: Math.floor((dot - 1) / 3) })

/** `path` with one more dot; a dot passed on the way that was not used yet comes along, a used one is not taken twice. */
export function extendPattern(path: string, dot: number): string {
  if (dot < 1 || dot > 9 || path.includes(String(dot))) return path
  const last = Number(path.at(-1) ?? 0)
  if (!last) return String(dot)
  const from = at(last)
  const to = at(dot)
  const mid = (from.x + to.x) % 2 === 0 && (from.y + to.y) % 2 === 0 ? ((from.y + to.y) / 2) * 3 + (from.x + to.x) / 2 + 1 : 0
  return path + (mid && !path.includes(String(mid)) ? mid : '') + dot
}

/** The pad in units of its own: 300 × 300, the dots at 50, 150 and 250. */
export const dotPlace = (dot: number) => ({ x: at(dot).x * 100 + 50, y: at(dot).y * 100 + 50 })

/** The dot under a point of the pad (in its units), 0 for none. Not the whole square: a diagonal must pass between two. */
export function dotAt(x: number, y: number, reach = 36): number {
  for (let dot = 1; dot <= 9; dot++) {
    const place = dotPlace(dot)
    if (Math.hypot(place.x - x, place.y - y) <= reach) return dot
  }
  return 0
}

/** The path after a stroke from one point to another: a quick finger skips far between two events, no dot is missed. */
export function strokePattern(path: string, from: { x: number; y: number }, to: { x: number; y: number }): string {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 10))
  let next = path
  for (let i = 1; i <= steps; i++) {
    const dot = dotAt(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps)
    if (dot) next = extendPattern(next, dot)
  }
  return next
}
