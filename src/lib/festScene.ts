/**
 * Where the decorations of a Festtag stand (1.3.18: „von der Dekoration her sind sie nicht alle ganz schön auf dem
 * handy und absolut nicht responsive“). Until then they were pictures of a fixed size pushed into two corners, half
 * faded and half behind the first block. Now every one is laid out for the width it gets:
 *
 *  - the **frieze** hangs from the header's rule across the whole width, in a band of its own that scrolls with the
 *    page — garland, bunting, lanterns, a snow drape. How many bows, how many ornaments and how large they are
 *    follows from the width; nothing lies over a heading or is cut off at a side.
 *  - the **ground** is a small scene standing on the footer's rule.
 *  - the **weather** (snow, confetti, petals …) is a handful of tiny things drifting over the page.
 *
 * Pure numbers here, so `verify:festtage` can hold every width against the rules; the drawing is in `components/fest/`.
 */
import type { FesttagId } from './festtage'

/** The size of everything: 1 is a computer's, a phone gets 0.7, a phone lying on its side 0.6 — it has no height to give. */
export const festUnit = (w: number, viewportHeight = 900): number => (viewportHeight < 480 ? 0.6 : Math.min(1.12, Math.max(0.7, 0.58 + w / 3400)))

export interface Swag {
  x0: number
  x1: number
  sag: number
}

/** The line between two nails: a parabola, close enough to a hanging chain. */
export const swagPoint = (swag: Swag, t: number): { x: number; y: number; angle: number } => {
  const span = swag.x1 - swag.x0
  return { x: swag.x0 + span * t, y: 4 * swag.sag * t * (1 - t), angle: Math.atan2(4 * swag.sag * (1 - 2 * t), span) }
}

/** The bows across a width: as many as fit at about `base` each, always filling it from edge to edge. */
export function swagsAcross(w: number, u: number, base: number, sag: number, odd = false): Swag[] {
  let count = Math.max(1, Math.round(w / (base * u)))
  if (odd && count % 2 === 0) count += w / (count + 1) > base * u * 0.6 ? 1 : -1
  const span = w / count
  // A wide bow hangs lower, a narrow one stays flat: the same rope everywhere.
  const depth = sag * u * Math.sqrt(span / (base * u))
  return Array.from({ length: count }, (_, i) => ({ x0: i * span, x1: (i + 1) * span, sag: depth }))
}

export interface Hanger {
  /** Which drawing, by its place in the pattern. */
  kind: string
  x: number
  /** Where its thread is tied. */
  y: number
  /** The length of the thread. */
  drop: number
  size: number
}

/** One entry of a repeating pattern of ornaments: sizes and threads in units. */
export interface Motif {
  kind: string
  size: number
  drop: number
}

/** Ornaments along the bows, evenly spaced, none closer to a side than half its own width. */
export function hangersAlong(swags: Swag[], w: number, u: number, spacing: number, motifs: Motif[]): Hanger[] {
  const hangers: Hanger[] = []
  let n = 0
  for (const swag of swags) {
    const count = Math.max(1, Math.round((swag.x1 - swag.x0) / (spacing * u)))
    for (let i = 0; i < count; i += 1) {
      const motif = motifs[n % motifs.length]
      n += 1
      const at = swagPoint(swag, (i + 0.5) / count)
      const size = motif.size * u
      hangers.push({ kind: motif.kind, x: Math.min(w - size / 2 - 3, Math.max(size / 2 + 3, at.x)), y: at.y, drop: motif.drop * u, size })
    }
  }
  return hangers
}

const MOTIFS: Record<FesttagId, Motif[]> = {
  weihnachten: [
    { kind: 'bauble-red', size: 30, drop: 9 },
    { kind: 'star', size: 27, drop: 18 },
    { kind: 'bauble-gold', size: 26, drop: 7 },
    { kind: 'cane', size: 30, drop: 5 },
    { kind: 'bauble-pine', size: 28, drop: 14 },
  ],
  schnee: [
    { kind: 'crystal-a', size: 32, drop: 18 },
    { kind: 'crystal-b', size: 23, drop: 32 },
    { kind: 'crystal-c', size: 27, drop: 14 },
    { kind: 'crystal-b', size: 20, drop: 24 },
  ],
  neujahr: [
    { kind: 'star', size: 24, drop: 26 },
    { kind: 'burst', size: 26, drop: 34 },
  ],
  valentin: [
    { kind: 'heart-red', size: 31, drop: 7 },
    { kind: 'heart-line', size: 22, drop: 17 },
    { kind: 'heart-blush', size: 27, drop: 5 },
    { kind: 'heart-pair', size: 34, drop: 12 },
    { kind: 'heart-small', size: 19, drop: 20 },
  ],
  ostern: [
    { kind: 'egg-stripes', size: 28, drop: 11 },
    { kind: 'egg-dots', size: 24, drop: 21 },
    { kind: 'egg-waves', size: 27, drop: 8 },
  ],
  bundesfeier: [
    { kind: 'lantern-swiss', size: 38, drop: 7 },
    { kind: 'lantern-tall', size: 27, drop: 14 },
    { kind: 'lantern-sun', size: 34, drop: 5 },
    { kind: 'lantern-stripes', size: 30, drop: 12 },
  ],
  halloween: [
    { kind: 'pumpkin', size: 35, drop: 7 },
    { kind: 'ghost', size: 27, drop: 13 },
    { kind: 'bat', size: 36, drop: 6 },
    { kind: 'pumpkin-small', size: 27, drop: 14 },
    { kind: 'moon', size: 25, drop: 9 },
  ],
}

export interface Frieze {
  u: number
  w: number
  /** The height the whole band needs, ornaments included. */
  height: number
  swags: Swag[]
  hangers: Hanger[]
}

const ROPE: Record<FesttagId, { base: number; sag: number; spacing: number; odd?: boolean }> = {
  weihnachten: { base: 300, sag: 22, spacing: 62 },
  schnee: { base: 400, sag: 0, spacing: 104 },
  neujahr: { base: 330, sag: 26, spacing: 150, odd: true },
  valentin: { base: 280, sag: 24, spacing: 54 },
  ostern: { base: 420, sag: 13, spacing: 96 },
  bundesfeier: { base: 310, sag: 20, spacing: 76 },
  halloween: { base: 330, sag: 20, spacing: 72 },
}

/** The band under the header for this width. */
export function frieze(id: FesttagId, w: number, viewportHeight = 900): Frieze {
  const u = festUnit(w, viewportHeight)
  const rope = ROPE[id]
  const swags = swagsAcross(w, u, rope.base, rope.sag, rope.odd)
  let hangers = hangersAlong(swags, w, u, rope.spacing, MOTIFS[id])
  if (id === 'neujahr') {
    // The year hangs in the middle; what would be in its way steps aside.
    const half = yearWidth(u) / 2 + 16 * u
    hangers = hangers.filter((one) => Math.abs(one.x - w / 2) > half + one.size / 2)
  }
  if (id === 'halloween') {
    // The corners belong to the cobwebs.
    const web = cobwebSize(w, u)
    hangers = hangers.filter((one) => one.x - one.size / 2 > web * 0.72 && one.x + one.size / 2 < w - web * 0.72)
  }
  const lowest = Math.max(
    ...hangers.map((one) => one.y + one.drop + one.size * 1.06),
    ...swags.map((one) => one.sag + 14 * u),
    id === 'halloween' ? cobwebSize(w, u) : 0,
    id === 'neujahr' ? swags[0].sag + 46 * u : 0,
  )
  return { u, w, height: Math.ceil(lowest + 4), swags, hangers }
}

/** Four cards with the year, side by side. */
export const YEAR_CARD = 27
export const yearWidth = (u: number): number => (YEAR_CARD * 4 + 5 * 3) * u
export const cobwebSize = (w: number, u: number): number => Math.min(80 * u, w * 0.2)

/** The year to greet: in December the next one, otherwise the one that has begun. */
export const greetedYear = (now = new Date()): number => now.getFullYear() + (now.getMonth() === 11 ? 1 : 0)

/* -- The ground: a scene standing on the footer's rule -------------------------------------------------------------- */

export interface Figure {
  kind: string
  /** Its left edge, in px. */
  x: number
  w: number
  flip?: boolean
}

type Cast = { kind: string; w: number; gap?: number; flip?: boolean }[]

/** Two groups per Festtag: the first always stands there, the second only where there is room for both. */
const CASTS: Record<FesttagId, [Cast, Cast]> = {
  weihnachten: [
    [{ kind: 'fir', w: 58 }, { kind: 'fir-lit', w: 92, gap: -10 }, { kind: 'parcels', w: 74, gap: 6 }],
    [{ kind: 'fir', w: 78 }, { kind: 'fir', w: 52, gap: -8, flip: true }],
  ],
  schnee: [
    [{ kind: 'fir-snow', w: 60 }, { kind: 'snowman', w: 74, gap: 10 }, { kind: 'fir-snow', w: 46, gap: 8 }],
    [{ kind: 'fir-snow', w: 72 }, { kind: 'fir-snow', w: 50, gap: -6, flip: true }],
  ],
  neujahr: [
    [{ kind: 'rocket', w: 26 }, { kind: 'clover', w: 66, gap: 14 }, { kind: 'clock', w: 72, gap: 12 }],
    [{ kind: 'rocket', w: 30 }, { kind: 'rocket', w: 22, gap: 8, flip: true }],
  ],
  valentin: [
    [{ kind: 'tulips', w: 62 }, { kind: 'letter', w: 92, gap: 12 }, { kind: 'balloons', w: 58, gap: 10 }],
    [{ kind: 'balloons', w: 66 }, { kind: 'tulips', w: 56, gap: 10 }],
  ],
  ostern: [
    [{ kind: 'eggs', w: 84 }, { kind: 'bunny', w: 76, gap: 2 }, { kind: 'tulips', w: 58, gap: 4 }],
    [{ kind: 'tulips', w: 64 }, { kind: 'eggs', w: 72, gap: 6, flip: true }],
  ],
  bundesfeier: [
    [{ kind: 'fir', w: 48 }, { kind: 'fire', w: 92, gap: 8 }, { kind: 'fir', w: 62, gap: 6, flip: true }],
    [{ kind: 'alp', w: 220 }],
  ],
  halloween: [
    [{ kind: 'pumpkin-big', w: 84 }, { kind: 'pumpkin-low', w: 56, gap: -6 }, { kind: 'ghost-big', w: 60, gap: 14 }],
    [{ kind: 'tree-bare', w: 92 }, { kind: 'stone', w: 50, gap: 2 }],
  ],
}

const castWidth = (cast: Cast): number => cast.reduce((sum, one) => sum + one.w + (one.gap ?? 0), 0)

/** Who stands where on the footer's rule: one group in the middle on a phone, one at each side where both fit. */
export function ground(id: FesttagId, w: number): { u: number; figures: Figure[] } {
  const u = Math.min(1.1, Math.max(0.78, 0.68 + w / 3600))
  const [main, second] = CASTS[id]
  const place = (cast: Cast, from: number): Figure[] => {
    let x = from
    return cast.map((one) => {
      x += (one.gap ?? 0) * u
      const figure = { kind: one.kind, x, w: one.w * u, ...(one.flip ? { flip: true } : {}) }
      x += one.w * u
      return figure
    })
  }
  const mainW = castWidth(main) * u
  const secondW = castWidth(second) * u
  if (w < mainW + secondW + 120 * u) {
    // Too narrow even for the first group: everyone shrinks together, nobody is cut.
    const fit = Math.min(1, w / mainW)
    return { u: u * fit, figures: place(main, 0).map((one) => ({ ...one, x: (w - mainW * fit) / 2 + one.x * fit, w: one.w * fit })) }
  }
  return { u, figures: [...place(second, 0), ...place(main, w - mainW)] }
}

/** How many tiny things drift over the page. A phone gets a dozen: each one costs a little in every frame. */
export const weatherCount = (w: number, h: number): number => Math.round(w < 640 ? Math.min(14, Math.max(9, (w * h) / 26_000)) : Math.min(38, Math.max(16, (w * h) / 34_000)))
