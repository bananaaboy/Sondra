/**
 * The wheel of „Vibration ausprobieren“ (1.3.18): pushed, it runs, clicks past every field, gets slower and drops into
 * the middle of one. Pure, like the pit.
 */

export const FIELDS = 8
export const FIELD = (2 * Math.PI) / FIELDS

export interface Wheel {
  /** Turned by, in radians; it never wraps, so its way stays countable. */
  angle: number
  speed: number
  resting: boolean
}

/** Which field stands at the top. */
export const fieldAt = (angle: number): number => ((Math.round(-angle / FIELD) % FIELDS) + FIELDS) % FIELDS

export function spinWheel(wheel: Wheel, speed: number): void {
  wheel.speed = Math.max(-26, Math.min(26, speed))
  wheel.resting = false
}

/** Slower than this it no longer gets over the next peg: it falls back into its field. */
const CATCH = 1.1
/** Past the peg at each border: how many since the last step. */
const pegs = (from: number, to: number) => Math.abs(Math.floor(to / FIELD + 0.5) - Math.floor(from / FIELD + 0.5))

/** Moves the wheel on by `dt` seconds; `ticks` is how many pegs went by, `landed` true in the step it came to rest. */
export function stepWheel(wheel: Wheel, dt: number): { ticks: number; landed: boolean } {
  if (wheel.resting) return { ticks: 0, landed: false }
  const from = wheel.angle
  const h = Math.min(dt, 0.04) / 4
  for (let n = 0; n < 4; n += 1) {
    if (Math.abs(wheel.speed) > CATCH) {
      wheel.speed *= Math.exp(-0.42 * h)
      wheel.speed -= Math.sign(wheel.speed) * Math.min(Math.abs(wheel.speed), 0.9 * h)
    } else {
      // Caught: a spring to the middle of the field it is in, which swings once and lies.
      const middle = Math.round(wheel.angle / FIELD) * FIELD
      wheel.speed += (-90 * (wheel.angle - middle) - 9 * wheel.speed) * h
      if (Math.abs(wheel.speed) < 0.03 && Math.abs(wheel.angle - middle) < 0.004) {
        wheel.angle = middle
        wheel.speed = 0
        wheel.resting = true
        return { ticks: pegs(from, middle), landed: true }
      }
      // The spring alone must not throw it back into running.
      wheel.speed = Math.max(-CATCH, Math.min(CATCH, wheel.speed))
    }
    wheel.angle += wheel.speed * h
  }
  return { ticks: pegs(from, wheel.angle), landed: false }
}
