/**
 * The pit of shapes (1.3.18, „Vibration ausprobieren“): a handful of round bodies in a box that fall, roll, knock into
 * each other and tell how hard. Pure — no drawing, no clock, no buzz —, so it can be checked and runs the same everywhere.
 *
 * Bodies are circles: the shapes (`shapes.ts`) are close enough to round that nobody sees a gap, and circles never
 * jam. Each step is cut into short ones: everything moves, what overlaps is pushed apart, and the speed is what is left
 * of the way — so what is held up from below has none, and a pile lies still instead of boiling. The bounce comes after.
 */

export interface Body {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  /** Turned by how much, and how fast (radians, radians a second). */
  angle: number
  spin: number
  /** Held by a finger: it goes where the finger is and pushes the rest aside. */
  hold: { x: number; y: number } | null
  /** It has fallen in: from now on the lid is closed over it, whichever way the phone is turned. */
  inside?: boolean
}

export interface Hit {
  /** Where, for a ring drawn there. */
  x: number
  y: number
  /** 0 (hardly) to 1 (thrown with all one's might). */
  power: number
  /** Which bodies; the second is missing for a wall. */
  a: number
  b?: number
}

export interface Box {
  width: number
  height: number
}

/** Speeds are pixels a second. */
const STEPS = 6
const PASSES = 3
const BOUNCE = 0.42
const TOP_SPEED = 2600
/** Below this a touch is lying there, not a knock. */
const KNOCK = 90
const HARDEST = 1500
/** How much two that touch hold on to each other. */
const GRIP = 0.35

const powerOf = (speed: number) => Math.min(1, (speed - KNOCK) / (HARDEST - KNOCK)) ** 0.7
/** By weight (the area); one that is held does not give way. */
const give = (body: Body | undefined) => (!body || body.hold ? 0 : 1 / (body.r * body.r))

interface Touch {
  a: number
  b?: number
  /** From `a` to what it touches. */
  nx: number
  ny: number
  /** How fast they closed before anything was settled. */
  closing: number
}

/** Moves everything by `dt` seconds under `gravity` (pixels a second squared) and answers the knocks, hardest first. */
export function stepPit(bodies: Body[], box: Box, gravity: { x: number; y: number }, dt: number): Hit[] {
  const hits: Hit[] = []
  const h = Math.min(dt, 0.04) / STEPS
  for (let step = 0; step < STEPS; step += 1) {
    const from = bodies.map((body) => {
      if (body.hold) {
        // Towards the finger, quickly but not at once: so a throw has the speed of the hand.
        body.vx = (body.hold.x - body.x) * 22
        body.vy = (body.hold.y - body.y) * 22
      } else {
        body.vx += gravity.x * h
        body.vy += gravity.y * h
      }
      const speed = Math.hypot(body.vx, body.vy)
      // Air, a little, so that nothing rolls forever; and never faster than one can follow.
      const keep = Math.exp(-0.35 * h) * (speed > TOP_SPEED ? TOP_SPEED / speed : 1)
      body.vx *= keep
      body.vy *= keep
      const at = { x: body.x, y: body.y, vx: body.vx, vy: body.vy }
      body.x += body.vx * h
      body.y += body.vy * h
      return at
    })

    const touches = new Map<string, Touch>()
    const note = (a: number, b: number | undefined, side: string, nx: number, ny: number) => {
      const key = `${a}${side}${b ?? ''}`
      const known = touches.get(key)
      if (known) {
        known.nx = nx
        known.ny = ny
        return
      }
      const other = b === undefined ? { vx: 0, vy: 0 } : from[b]
      touches.set(key, { a, b, nx, ny, closing: (from[a].vx - other.vx) * nx + (from[a].vy - other.vy) * ny })
    }

    for (let pass = 0; pass < PASSES; pass += 1) {
      for (let i = 0; i < bodies.length; i += 1)
        for (let j = i + 1; j < bodies.length; j += 1) {
          const a = bodies[i]
          const b = bodies[j]
          const dx = b.x - a.x
          const dy = b.y - a.y
          const far = Math.hypot(dx, dy) || 0.01
          const deep = a.r + b.r - far
          const sum = give(a) + give(b)
          if (deep <= 0 || sum === 0) continue
          const nx = dx / far
          const ny = dy / far
          note(i, j, '-', nx, ny)
          a.x -= (nx * deep * give(a)) / sum
          a.y -= (ny * deep * give(a)) / sum
          b.x += (nx * deep * give(b)) / sum
          b.y += (ny * deep * give(b)) / sum
        }
      bodies.forEach((body, i) => {
        if (body.x < body.r) {
          note(i, undefined, 'l', -1, 0)
          body.x = body.r
        } else if (body.x > box.width - body.r) {
          note(i, undefined, 'r', 1, 0)
          body.x = box.width - body.r
        }
        if (body.y > box.height - body.r) {
          note(i, undefined, 'b', 0, 1)
          body.y = box.height - body.r
        } else if (body.y >= body.r) {
          body.inside = true
        } else if (body.inside) {
          note(i, undefined, 't', 0, -1)
          body.y = body.r
        }
      })
    }

    // What is left of the way is the speed. A push apart alone never makes anything faster than it came.
    bodies.forEach((body, i) => {
      const was = Math.hypot(from[i].vx, from[i].vy)
      body.vx = (body.x - from[i].x) / h
      body.vy = (body.y - from[i].y) / h
      const now = Math.hypot(body.vx, body.vy)
      const most = Math.max(was, 260)
      if (now > most) {
        body.vx *= most / now
        body.vy *= most / now
      }
    })

    for (const { a, b, nx, ny, closing } of touches.values()) {
      const body = bodies[a]
      const other = b === undefined ? undefined : bodies[b]
      const sum = give(body) + give(other)
      if (sum === 0) continue
      const rx = body.vx - (other?.vx ?? 0)
      const ry = body.vy - (other?.vy ?? 0)
      let push = 0
      if (closing > KNOCK) {
        // The bounce: away from each other with a part of the speed they came with.
        const missing = rx * nx + ry * ny + BOUNCE * closing
        push = Math.max(0, missing) / sum
        const spot = other ? { x: body.x + nx * body.r, y: body.y + ny * body.r } : { x: nx < 0 ? 0 : nx > 0 ? box.width : body.x, y: ny < 0 ? 0 : ny > 0 ? box.height : body.y }
        hits.push({ ...spot, power: powerOf(closing), a, b })
      }
      // Along the touch, a quarter turned from the normal. The turning counts at the rim, so things roll instead of
      // sliding, and rubbing turns both. (A disc turns more easily than it moves: that is the 3.)
      const slide = rx * -ny + ry * nx + body.spin * body.r + (other ? other.spin * other.r : 0)
      const press = Math.max(push, Math.max(closing, 0) / sum)
      const hold = Math.max(-GRIP * press, Math.min(GRIP * press, slide / (3 * sum)))
      body.vx -= (push * nx + hold * -ny) * give(body)
      body.vy -= (push * ny + hold * nx) * give(body)
      body.spin -= (2 * hold * give(body)) / body.r
      if (other) {
        other.vx += (push * nx + hold * -ny) * give(other)
        other.vy += (push * ny + hold * nx) * give(other)
        other.spin -= (2 * hold * give(other)) / other.r
      }
      // Soft ground: what only rolls or leans a little stops.
      if (closing < KNOCK)
        for (const one of [body, other])
          if (one && !one.hold && Math.hypot(one.vx, one.vy) < 70) {
            const soft = Math.exp(-7 * h)
            one.vx *= soft
            one.vy *= soft
            one.spin *= soft
          }
    }
    for (const body of bodies) {
      body.spin *= Math.exp(-0.9 * h)
      body.angle += body.spin * h
    }
  }
  return hits.sort((a, b) => b.power - a.power)
}

/** Lying still: nothing moves that one could see. Whoever asks waits until it held for a while. */
export const pitRests = (bodies: Body[]): boolean => bodies.every((body) => !body.hold && Math.hypot(body.vx, body.vy) < 9 && Math.abs(body.spin) < 0.3)

/** A blow from one point: the nearer, the harder; away from it, and a little upwards. */
export function blowPit(bodies: Body[], at: { x: number; y: number }, strength = 1): void {
  for (const body of bodies) {
    const dx = body.x - at.x
    const dy = body.y - at.y
    const far = Math.max(24, Math.hypot(dx, dy))
    const push = strength * Math.min(1500, 150000 / far)
    body.vx += (dx / far) * push
    body.vy += (dy / far) * push - 260 * strength
    body.spin += (dx >= 0 ? 1 : -1) * push * 0.01
  }
}

/** Everything thrown up at once, each its own way; `random` so that a check can know the way. */
export function shakePit(bodies: Body[], random: () => number = Math.random): void {
  for (const body of bodies) {
    body.vx += (random() - 0.5) * 1500
    body.vy -= 520 + random() * 620
    body.spin += (random() - 0.5) * 22
  }
}

/** The bodies for a box: as many as fill about two fifths of it, in three sizes, waiting above it to fall in. */
export function fillPit(box: Box, random: () => number = Math.random): Body[] {
  const unit = Math.min(1.15, Math.max(0.8, Math.sqrt((box.width * box.height) / 110_000)))
  const count = Math.min(15, Math.max(7, Math.round((box.width * box.height * 0.36) / (Math.PI * (30 * unit) ** 2))))
  return Array.from({ length: count }, (_, index) => {
    const r = [38, 30, 23][index % 3] * unit
    return {
      x: r + random() * (box.width - 2 * r),
      y: -r - index * 34 - random() * 30,
      vx: (random() - 0.5) * 120,
      vy: 0,
      r,
      angle: (random() - 0.5) * 1.2,
      spin: (random() - 0.5) * 4,
      hold: null,
    }
  })
}
