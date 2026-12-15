/**
 * The scenes of Sondra Wrapped, drawn on a canvas of 1080 × 1920 — the same drawing for the screen, the pictures
 * and the video, so what is saved is what was seen. Each scene is a function of its own time: nothing is kept
 * between frames, so any moment can be drawn again (a picture is the end of its scene).
 *
 * The world is the dark stage of the player and the reader, the one colour on it is `stage-accent`, the shapes
 * are the lock's (`lib/shapes.ts`) and move on a spring — the same spring the lock uses.
 */

import { ART_STEPS, SHAPE_ANGLES, shapeRadii, type ShapeName } from '../../lib/shapes'
import { dayLabel, MONTHS, MONTHS_SHORT, PERSONA, sinceLabel, sizeLabel, timeLabel, type Wrapped } from '../../lib/wrapped'

export const W = 1080
export const H = 1920

export interface Palette {
  stage: string
  soft: string
  line: string
  ink: string
  muted: string
  accent: string
}

export const DEFAULT_PALETTE: Palette = { stage: '#15181a', soft: '#1d2124', line: '#515a5d', ink: '#eef1f0', muted: '#aab5b2', accent: '#8fe0a6' }

/** The stage colours of the theme in use, read from the page. */
export function readPalette(): Palette {
  if (typeof document === 'undefined') return DEFAULT_PALETTE
  const style = getComputedStyle(document.documentElement)
  const get = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  return {
    stage: get('--color-stage', DEFAULT_PALETTE.stage),
    soft: get('--color-stage-soft', DEFAULT_PALETTE.soft),
    line: get('--color-stage-line', DEFAULT_PALETTE.line),
    ink: get('--color-stage-ink', DEFAULT_PALETTE.ink),
    muted: get('--color-stage-muted', DEFAULT_PALETTE.muted),
    accent: get('--color-stage-accent', DEFAULT_PALETTE.accent),
  }
}

const SANS = "'Public Sans', ui-sans-serif, system-ui, sans-serif"
const VALUE = "'Courier Prime', ui-monospace, Menlo, monospace"
const MARK = "'Sondra Wordmark', ui-serif, Georgia, serif"

export interface Scene {
  id: string
  /** For the file name of its picture. */
  name: string
  /** Seconds. */
  duration: number
  /** What it says, for screen readers and checks. */
  text: string
  draw: (c: CanvasRenderingContext2D, t: number, p: Palette) => void
}

/* -- Motion ---------------------------------------------------------------------------------------------------- */

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
/** 0 → 1 between `start` and `start + length` seconds. */
const span = (t: number, start: number, length: number) => clamp((t - start) / length)
const easeOut = (x: number) => 1 - (1 - x) ** 3
/** Overshoots and settles, like `--ease-spring`. */
const spring = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.exp(-6.5 * x) * Math.cos(11 * x))

/* -- Drawing --------------------------------------------------------------------------------------------------- */

function radiiBetween(from: ShapeName, to: ShapeName, k: number): number[] {
  const a = shapeRadii(from)
  const b = shapeRadii(to)
  return a.map((r, index) => r + (b[index] - r) * k)
}

/** A shape at the time `g`: it moves through the lock's shapes, one every `every` seconds. */
function cycling(g: number, offset: number, every = 2.2): number[] {
  const at = g / every + offset
  const index = Math.floor(at)
  const k = spring(clamp((at - index) * 2.2))
  return radiiBetween(ART_STEPS[((index % ART_STEPS.length) + ART_STEPS.length) % ART_STEPS.length], ART_STEPS[(index + 1) % ART_STEPS.length], k)
}

function shape(c: CanvasRenderingContext2D, radii: number[], x: number, y: number, r: number, turn: number, fill: string, alpha = 1): void {
  if (r <= 0 || alpha <= 0) return
  c.save()
  c.globalAlpha *= alpha
  c.fillStyle = fill
  c.beginPath()
  radii.forEach((radius, index) => {
    const angle = SHAPE_ANGLES[index] + turn
    const px = x + Math.cos(angle) * radius * r
    const py = y + Math.sin(angle) * radius * r
    if (index === 0) c.moveTo(px, py)
    else c.lineTo(px, py)
  })
  c.closePath()
  c.fill()
  c.restore()
}

interface TextStyle {
  size: number
  weight?: number
  font?: 'sans' | 'value' | 'mark'
  color: string
  align?: CanvasTextAlign
  alpha?: number
  /** The widest it may be. Words are cut with „…“; a number (`font: 'value'`) is never cut — it gets smaller. */
  max?: number
  /** A number that counts up is sized for where it ends, so it does not shrink while it counts. */
  fitFor?: string
}

/**
 * The size a number is drawn at so it stays within `max` (1.3.5: „die Zahlen sind zu gross fürs Wrapped“ — a five-
 * digit count spilled out of its shape, and the part outside, in the stage's colour on the stage, was gone).
 */
function fittedSize(c: CanvasRenderingContext2D, value: string, style: TextStyle): number {
  if (!style.max || style.font !== 'value') return style.size
  c.save()
  c.font = `${style.weight ?? 600} ${style.size}px ${VALUE}`
  const width = c.measureText(style.fitFor ?? value).width
  c.restore()
  return width <= style.max ? style.size : Math.max(12, Math.floor((style.size * style.max) / width))
}

function fit(c: CanvasRenderingContext2D, text: string, max: number): string {
  if (c.measureText(text).width <= max) return text
  let cut = text
  while (cut.length > 1 && c.measureText(`${cut}…`).width > max) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

function text(c: CanvasRenderingContext2D, value: string, x: number, y: number, style: TextStyle): void {
  if ((style.alpha ?? 1) <= 0) return
  c.save()
  c.globalAlpha *= style.alpha ?? 1
  c.fillStyle = style.color
  c.textAlign = style.align ?? 'left'
  c.textBaseline = 'alphabetic'
  const family = style.font === 'value' ? VALUE : style.font === 'mark' ? MARK : SANS
  const size = fittedSize(c, value, style)
  c.font = `${style.weight ?? 600} ${size}px ${family}`
  c.fillText(style.max && style.font !== 'value' ? fit(c, value, style.max) : value, x, y)
  c.restore()
}

/** Text that rises into place from `start`. */
function rising(c: CanvasRenderingContext2D, t: number, start: number, value: string, x: number, y: number, style: TextStyle): void {
  const k = easeOut(span(t, start, 0.6))
  text(c, value, x, y + (1 - k) * 46, { ...style, alpha: (style.alpha ?? 1) * k })
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, alpha = 1): void {
  if (w <= 0 || h <= 0) return
  c.save()
  c.globalAlpha *= alpha
  c.fillStyle = fill
  c.beginPath()
  const radius = Math.min(r, w / 2, h / 2)
  if (typeof c.roundRect === 'function') c.roundRect(x, y, w, h, radius)
  else c.rect(x, y, w, h)
  c.fill()
  c.restore()
}

const number = (value: number) => Math.round(value).toLocaleString('de-CH')

/**
 * The ground of a scene: the stage, and behind the words a motion of its own (1.3.5: „zu gleich“ — every scene had
 * the same two drifting shapes). Same shapes, same tones, a different way of moving each.
 */
type GroundKind = 'drift' | 'orbit' | 'rings' | 'rain' | 'grid'

function ground(c: CanvasRenderingContext2D, t: number, p: Palette, seed: number, kind: GroundKind = 'drift'): void {
  c.fillStyle = p.stage
  c.fillRect(0, 0, W, H)
  const g = t + seed * 3
  if (kind === 'drift') {
    shape(c, cycling(g, seed, 3.4), W * 0.86 + Math.sin(g * 0.4) * 40, H * 0.14 + Math.cos(g * 0.3) * 30, 360, g * 0.08, p.soft)
    shape(c, cycling(g, seed + 3, 4.1), W * 0.08 + Math.cos(g * 0.35) * 40, H * 0.9 + Math.sin(g * 0.45) * 30, 420, -g * 0.06, p.soft)
  } else if (kind === 'orbit') {
    // Five shapes on a slow ring around the middle, each turning its own way.
    for (let index = 0; index < 5; index += 1) {
      const angle = g * 0.18 + (index / 5) * Math.PI * 2
      const k = spring(span(t, index * 0.12, 1.2))
      shape(c, cycling(g, seed + index, 3 + index * 0.4), W / 2 + Math.cos(angle) * 520, H * 0.46 + Math.sin(angle) * 760, (120 + index * 26) * k, g * (index % 2 ? 0.2 : -0.15), p.soft)
    }
  } else if (kind === 'rings') {
    // Rings that widen from behind the middle, one after another, like a sound.
    c.save()
    c.strokeStyle = p.soft
    for (let index = 0; index < 4; index += 1) {
      const phase = ((g * 0.22 + index / 4) % 1 + 1) % 1
      c.globalAlpha = (1 - phase) * 0.9
      c.lineWidth = 70 * (1 - phase) + 8
      c.beginPath()
      c.arc(W / 2, H * 0.46, 200 + phase * 1100, 0, Math.PI * 2)
      c.stroke()
    }
    c.restore()
  } else if (kind === 'rain') {
    // Small shapes falling slowly at their own speeds, like pages let go of.
    for (let index = 0; index < 14; index += 1) {
      const speed = 70 + ((index * 37) % 60)
      const x = ((index * 293) % W) + Math.sin(g * 0.6 + index) * 30
      const y = ((index * 211 + g * speed) % (H + 300)) - 150
      shape(c, shapeRadii(ART_STEPS[index % ART_STEPS.length]), x, y, 34 + (index % 4) * 16, g * 0.3 + index, p.soft)
    }
  } else {
    // A field of dots that a wave passes over.
    for (let row = 0; row < 15; row += 1) {
      for (let col = 0; col < 9; col += 1) {
        const x = 60 + col * 120
        const y = 120 + row * 125
        const wave = Math.sin(g * 1.6 - (col + row) * 0.45)
        const r = 7 + Math.max(0, wave) * 16
        c.save()
        c.globalAlpha = 0.5 + Math.max(0, wave) * 0.5
        c.fillStyle = p.soft
        c.beginPath()
        c.arc(x, y, r, 0, Math.PI * 2)
        c.fill()
        c.restore()
      }
    }
  }
}

/** Text that drops in from above and settles with a small bounce. */
function dropping(c: CanvasRenderingContext2D, t: number, start: number, value: string, x: number, y: number, style: TextStyle): void {
  const k = span(t, start, 0.9)
  text(c, value, x, y - (1 - spring(k)) * 140, { ...style, alpha: (style.alpha ?? 1) * clamp(k * 3) })
}

/** Text that grows out of its middle on the spring. */
function popped(c: CanvasRenderingContext2D, t: number, start: number, value: string, x: number, y: number, style: TextStyle): void {
  const k = spring(span(t, start, 0.9))
  if (k <= 0) return
  c.save()
  c.translate(x, y)
  c.scale(k, k)
  text(c, value, 0, 0, { ...style, alpha: (style.alpha ?? 1) * clamp(k * 2) })
  c.restore()
}

/** Text typed letter by letter, with a block that blinks after it until it is done. */
function typed(c: CanvasRenderingContext2D, t: number, start: number, value: string, x: number, y: number, style: TextStyle, perChar = 0.06): void {
  if (t < start) return
  const count = Math.min(value.length, Math.floor((t - start) / perChar) + 1)
  const shown = value.slice(0, count)
  style = { ...style, size: fittedSize(c, value, style), fitFor: undefined, max: undefined }
  text(c, shown, x, y, style)
  // The block blinks a moment after the last letter, then goes: a saved picture has none.
  const done = start + value.length * perChar
  if (count < value.length || (t < done + 1.2 && Math.floor(t * 2.4) % 2 === 0)) {
    c.save()
    c.font = `${style.weight ?? 600} ${style.size}px ${style.font === 'value' ? VALUE : style.font === 'mark' ? MARK : SANS}`
    const width = c.measureText(shown).width
    const from = style.align === 'center' ? x + width / 2 : style.align === 'right' ? x : x + width
    c.restore()
    roundRect(c, from + style.size * 0.08, y - style.size * 0.78, style.size * 0.42, style.size * 0.9, 8, style.color, (style.alpha ?? 1) * 0.85)
  }
}

/** A number whose digits roll like a counter and stop one after the other, from the left. */
function rolling(c: CanvasRenderingContext2D, t: number, start: number, value: string, x: number, y: number, style: TextStyle): void {
  if (t < start) return
  const digits = [...value]
  const shown = digits
    .map((char, index) => {
      if (!/\d/.test(char)) return char
      const stop = start + 0.5 + index * 0.22
      return t >= stop ? char : String((Math.floor(t * 26) + index * 3) % 10)
    })
    .join('')
  text(c, shown, x, y, style)
}

/** The scene's mark: the wordmark left, the year right. */

/**
 * Sondra's sign (`Mark` in `AppShell.tsx`, 1.3.5: „im Wrapped soll das Sondra-Logo vorkommen“): five bars on the
 * chords of a circle, the middle ones pushed aside. `x`, `y` is its middle, `size` its width. `apart` (0 → 1) slides
 * the bars from one straight stack into their place — the sign taking itself apart, as it arrives.
 */
const LOGO_BARS = [
  [9, 5.35, 13.99],
  [7.73, 9.85, 20.95],
  [4.6, 14.35, 22.8],
  [3.33, 18.85, 20.95],
  [9, 23.35, 13.99],
] as const

export function logo(c: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, alpha = 1, apart = 1): void {
  if (size <= 0 || alpha <= 0) return
  const unit = size / 32
  c.save()
  c.globalAlpha *= alpha
  c.fillStyle = color
  LOGO_BARS.forEach(([bx, by, bw], index) => {
    // Stacked, every bar is centred; apart, each sits at its own offset.
    const centred = 16 - bw / 2
    const k = clamp(apart * 1.6 - index * 0.15)
    const left = centred + (bx - centred) * spring(k)
    c.beginPath()
    const rx = x + (left - 16) * unit
    const ry = y + (by - 16) * unit
    if (typeof c.roundRect === 'function') c.roundRect(rx, ry, bw * unit, 3.3 * unit, 1.65 * unit)
    else c.rect(rx, ry, bw * unit, 3.3 * unit)
    c.fill()
  })
  c.restore()
}

function mark(c: CanvasRenderingContext2D, p: Palette, year: number): void {
  logo(c, 84 + 28, 120, 56, p.ink)
  text(c, 'Sondra', 84 + 72, 140, { size: 58, font: 'mark', weight: 400, color: p.ink })
  text(c, `Wrapped ${year}`, W - 84, 140, { size: 34, font: 'value', weight: 400, color: p.muted, align: 'right' })
}

/* -- The scenes ------------------------------------------------------------------------------------------------ */

export function scenesFor(data: Wrapped): Scene[] {
  const y = data.year
  const scenes: Scene[] = []

  scenes.push({
    id: 'start',
    name: 'Start',
    duration: 4.6,
    text: `Sondra Wrapped ${y}. Ihr Jahr in Sondra.`,
    draw: (c, t, p) => {
      ground(c, t, p, 0, 'orbit')
      const cx = W / 2
      const cy = H * 0.42
      const pops = [0, 0.18, 0.36]
      const sizes = [330, 230, 140]
      const fills = [p.soft, p.line, p.accent]
      pops.forEach((start, index) => {
        const k = spring(span(t, start, 1.1))
        shape(c, cycling(t, index * 2, 1.6), cx, cy, sizes[index] * k, t * (index % 2 ? -0.5 : 0.35), fills[index])
      })
      // The sign in the middle of the accent: it lands, then takes itself apart.
      logo(c, cx, cy, 150 * spring(span(t, 0.45, 0.9)), p.stage, 1, span(t, 0.9, 1.1))
      rising(c, t, 0.7, 'Sondra', cx, H * 0.7, { size: 120, font: 'mark', weight: 400, color: p.ink, align: 'center' })
      popped(c, t, 0.95, 'Wrapped', cx, H * 0.7 + 120, { size: 110, weight: 800, color: p.ink, align: 'center' })
      rolling(c, t, 1.1, String(y), cx, H * 0.7 + 260, { size: 150, font: 'value', weight: 700, color: p.accent, align: 'center' })
      rising(c, t, 1.6, 'Ihr Jahr in Sondra', cx, H * 0.7 + 350, { size: 44, weight: 500, color: p.muted, align: 'center' })
    },
  })

  if (data.empty) {
    scenes.push({
      id: 'leer',
      name: 'Noch nichts',
      duration: 5,
      text: `Für ${y} ist noch nichts gezählt. Abgehakte Folgen und fertig gelesene Kapitel zählen ab dem Tag, an dem sie markiert wurden.`,
      draw: (c, t, p) => {
        ground(c, t, p, 1)
        mark(c, p, y)
        shape(c, cycling(t, 4, 1.4), W / 2, H * 0.38, 220 * spring(span(t, 0, 1)), t * 0.4, p.line)
        rising(c, t, 0.4, 'Noch nichts', W / 2, H * 0.62, { size: 110, weight: 800, color: p.ink, align: 'center' })
        rising(c, t, 0.6, `gezählt für ${y}.`, W / 2, H * 0.62 + 110, { size: 64, weight: 600, color: p.ink, align: 'center' })
        rising(c, t, 0.9, 'Was Sie in der Merkliste abhaken', W / 2, H * 0.62 + 230, { size: 40, weight: 500, color: p.muted, align: 'center' })
        rising(c, t, 1.0, 'und in „Lesen“ fertig lesen, zählt hier.', W / 2, H * 0.62 + 286, { size: 40, weight: 500, color: p.muted, align: 'center' })
      },
    })
  }

  /**
   * One large number. „reel“ (episodes): frames run past like a film strip and the digits roll to a stop; „pages“
   * (chapters): pages fan open like a book and the number is typed.
   */
  const big = (id: string, name: string, label: string, value: number, unit: string, under: string, seed: number, glyph: ShapeName, way: 'reel' | 'pages') =>
    scenes.push({
      id,
      name,
      duration: 5.4,
      text: `${label}: ${number(value)} ${unit}. ${under}`,
      draw: (c, t, p) => {
        ground(c, t, p, seed, way === 'reel' ? 'rings' : 'rain')
        mark(c, p, y)
        const cy = H * 0.46
        if (way === 'reel') {
          // The strip: rounded frames sliding left behind the number, faster at first, then at rest.
          const travel = easeOut(span(t, 0, 2.6)) * 1400 + t * 40
          const frameW = 250
          for (let index = -1; index < 7; index += 1) {
            const x = ((index * (frameW + 40) - travel) % (7 * (frameW + 40)) + 7 * (frameW + 40)) % (7 * (frameW + 40)) - frameW
            roundRect(c, x, cy - 190, frameW, 380, 36, p.soft)
            roundRect(c, x + 24, cy - 230, 34, 22, 11, p.line, 0.8)
            roundRect(c, x + frameW - 58, cy + 208, 34, 22, 11, p.line, 0.8)
          }
          rising(c, t, 0.1, label, 84, 380, { size: 60, weight: 700, color: p.muted })
          shape(c, radiiBetween(glyph, 'squircle', spring(span(t, 2.4, 1))), W / 2, cy, 340 * spring(span(t, 0.2, 1.1)) * (1 + Math.sin(t * 2.4) * 0.02), Math.sin(t * 0.8) * 0.12, p.accent, 0.96)
          const shown = number(value)
          // Within the shape (its radius is 340): a long number gets smaller, never wider than the shape.
          const size = fittedSize(c, shown, { size: 270, font: 'value', weight: 700, color: p.stage, max: 520 })
          rolling(c, t, 0.4, shown, W / 2, cy + size * 0.34, { size, font: 'value', weight: 700, color: p.stage, align: 'center' })
          popped(c, t, 1.6, unit, W / 2, H * 0.72, { size: 84, weight: 800, color: p.ink, align: 'center' })
        } else {
          // Pages fanning open from the spine at the bottom, one after the other.
          // Three leaves to each side open out from under the front page, the outer ones first.
          const leaves = [-3, 3, -2, 2, -1, 1, 0]
          leaves.forEach((side, index) => {
            const k = spring(span(t, 0.25 + index * 0.1, 1.1))
            const front = side === 0
            c.save()
            c.translate(W / 2, cy + 300)
            c.rotate(side * 0.19 * k)
            roundRect(c, -200, -560, 400, 520, 40, front ? p.accent : p.soft, front ? 0.96 * clamp(k * 2) : 0.75)
            if (!front) for (let line = 0; line < 5; line += 1) roundRect(c, -140, -480 + line * 70, 280 - (line % 2) * 60, 16, 8, p.line, 0.45 * clamp(k))
            c.restore()
          })
          dropping(c, t, 0.1, label, 84, 380, { size: 60, weight: 700, color: p.muted })
          const shown = number(value)
          // On the front page (400 wide), with room for the cursor after it.
          const size = fittedSize(c, `${shown}█`, { size: 230, font: 'value', weight: 700, color: p.stage, max: 330 })
          typed(c, t, 1.0, shown, W / 2, cy + size * 0.34, { size, font: 'value', weight: 700, color: p.stage, align: 'center' }, 0.12)
          rising(c, t, 1.6, unit, W / 2, H * 0.74, { size: 84, weight: 800, color: p.ink, align: 'center' })
        }
        rising(c, t, 2.0, under, W / 2, (way === 'reel' ? H * 0.72 : H * 0.74) + 100, { size: 44, weight: 500, color: p.muted, align: 'center', max: W - 168 })
      },
    })

  /** A top five. „slide“: rows come in from the left like credits; „stack“: they fall from above onto a shelf and bounce. */
  const top = (id: string, name: string, label: string, rows: { title: string; count: number }[], unit: [string, string], seed: number, way: 'slide' | 'stack') =>
    scenes.push({
      id,
      name,
      duration: 6,
      text: `${label}: ${rows.map((row, index) => `${index + 1}. ${row.title}, ${row.count} ${row.count === 1 ? unit[0] : unit[1]}`).join('; ')}.`,
      draw: (c, t, p) => {
        ground(c, t, p, seed, way === 'slide' ? 'drift' : 'grid')
        mark(c, p, y)
        if (way === 'slide') rising(c, t, 0.1, label, 84, 380, { size: 72, weight: 800, color: p.ink })
        else typed(c, t, 0.1, label, 84, 380, { size: 72, weight: 800, color: p.ink }, 0.05)
        const most = Math.max(1, ...rows.map((row) => row.count))
        rows.forEach((row, index) => {
          // The stack fills from the bottom: the fifth lands first, the first last and hardest.
          const order = way === 'slide' ? index : rows.length - 1 - index
          const start = 0.45 + order * 0.22
          const k = spring(span(t, start, 1))
          const rowY = 560 + (5 - rows.length) * 110 + index * 250 - (way === 'stack' ? (1 - spring(span(t, start, 0.9))) * 900 : 0)
          const x = way === 'slide' ? 84 - (1 - easeOut(span(t, start, 0.5))) * 120 : 84
          shape(c, shapeRadii(index === 0 ? 'cookie9' : 'squircle'), x + 62, rowY + 36, 62 * k, index === 0 ? t * 0.3 : 0, index === 0 ? p.accent : p.line)
          text(c, String(index + 1), x + 62, rowY + 58, { size: 60, font: 'value', weight: 700, color: index === 0 ? p.stage : p.ink, align: 'center', alpha: k })
          text(c, row.title, x + 160, rowY + 30, { size: 50, weight: 700, color: p.ink, alpha: clamp(k), max: W - 260 })
          const barW = (W - 84 - (x + 160) - 160) * (row.count / most) * easeOut(span(t, start + 0.2, 1))
          roundRect(c, x + 160, rowY + 62, Math.max(24, barW), 26, 13, index === 0 ? p.accent : p.muted, clamp(k) * (index === 0 ? 1 : 0.55))
          text(c, `${row.count}`, x + 160 + Math.max(24, barW) + 22, rowY + 88, { size: 40, font: 'value', weight: 700, color: p.ink, alpha: clamp(k), max: 140 })
        })
      },
    })

  if (data.episodes > 0) {
    big('geschaut', 'Geschaut', 'Geschaut', data.episodes, data.episodes === 1 ? 'Folge' : 'Folgen', `${timeLabel(data.minutes)} vor dem Bildschirm`, 2, 'cookie4', 'reel')
    if (data.watchTop.length) top('serien', 'Serien', 'Ihre Serien', data.watchTop, ['Folge', 'Folgen'], 3, 'slide')
  }
  if (data.chapters > 0) {
    big('gelesen', 'Gelesen', 'Gelesen', data.chapters, data.chapters === 1 ? 'Kapitel' : 'Kapitel', `${number(data.pages)} Seiten umgeblättert`, 4, 'flower', 'pages')
    if (data.readTop.length) top('manga', 'Manga', 'Ihre Manga', data.readTop, ['Kapitel', 'Kapitel'], 5, 'stack')
  }

  if (data.busiestMonth !== null) {
    const month = data.busiestMonth
    scenes.push({
      id: 'monate',
      name: 'Monate',
      duration: 6,
      text: `Ihr stärkster Monat war der ${MONTHS[month]}.`,
      draw: (c, t, p) => {
        ground(c, t, p, 6, 'drift')
        mark(c, p, y)
        rising(c, t, 0.1, 'Ihr stärkster Monat', 84, 380, { size: 60, weight: 700, color: p.muted })
        // The month's name is found like a station on a dial: the names run past until the right one stays.
        const settle = span(t, 0.3, 1.6)
        const runner = settle >= 1 ? month : Math.floor((month + 12 * 3) * easeOut(settle)) % 12
        text(c, MONTHS[runner], 84, 520, { size: 130, weight: 800, color: settle >= 1 ? p.ink : p.muted, alpha: clamp(settle * 4) })
        const totals = data.byMonth.map((entry) => entry.watch + entry.read)
        const most = Math.max(1, ...totals)
        const left = 84
        const width = W - 168
        const gap = 18
        const barW = (width - gap * 11) / 12
        const base = H - 360
        const tall = 720
        // A light runs over the months once, and each bar rises as it passes.
        const sweep = span(t, 0.5, 1.4)
        roundRect(c, left + sweep * (width + 60) - 60, base - tall - 40, 40, tall + 40, 20, p.accent, sweep > 0 && sweep < 1 ? 0.25 : 0)
        data.byMonth.forEach((entry, index) => {
          const k = spring(span(t, 0.5 + (index / 12) * 1.4, 1.1))
          const x = left + index * (barW + gap)
          const watchH = (entry.watch / most) * tall * k
          const readH = (entry.read / most) * tall * k
          const on = index === month
          roundRect(c, x, base - watchH, barW, watchH, 16, on ? p.accent : p.line)
          roundRect(c, x, base - watchH - readH - (readH > 0 && watchH > 0 ? 8 : 0), barW, readH, 16, on ? p.ink : p.muted, on ? 1 : 0.6)
          text(c, MONTHS_SHORT[index], x + barW / 2, base + 60, { size: 30, font: 'value', weight: 700, color: on ? p.ink : p.muted, align: 'center' })
          if (on) {
            const s = spring(span(t, 1.8, 1))
            shape(c, shapeRadii('burst'), x + barW / 2, base - watchH - readH - 90, 50 * s, t * 0.8, p.accent)
          }
        })
        if (data.episodes > 0 && data.chapters > 0) {
          const k = span(t, 2.2, 0.6)
          roundRect(c, left, base + 110, 36, 22, 11, p.accent, k)
          text(c, 'Folgen', left + 52, base + 130, { size: 32, weight: 600, color: p.muted, alpha: k })
          roundRect(c, left + 230, base + 110, 36, 22, 11, p.muted, k * 0.6)
          text(c, 'Kapitel', left + 282, base + 130, { size: 32, weight: 600, color: p.muted, alpha: k })
        }
      },
    })
  }

  if (data.streak > 0) {
    scenes.push({
      id: 'am-stueck',
      name: 'Am Stueck',
      duration: 5.4,
      text: `${data.streak} ${data.streak === 1 ? 'Tag' : 'Tage'} am Stück, an ${data.activeDays} Tagen insgesamt.${data.busiestDay && data.busiestDay.count > 1 ? ` Am meisten am ${dayLabel(data.busiestDay.day)}: ${data.busiestDay.count}.` : ''}`,
      draw: (c, t, p) => {
        ground(c, t, p, 7, 'grid')
        mark(c, p, y)
        rising(c, t, 0.1, 'Am Stück', 84, 380, { size: 60, weight: 700, color: p.muted })
        // The count ticks up one day at a time, each tick a small hop.
        const counted = Math.round(data.streak * easeOut(span(t, 0.3, 1.6)))
        const hop = Math.sin(clamp((data.streak * easeOut(span(t, 0.3, 1.6)) % 1)) * Math.PI) * (counted < data.streak ? 14 : 0)
        text(c, number(counted), 84, 640 - hop, { size: 260, font: 'value', weight: 700, color: p.accent, max: W - 168, fitFor: number(data.streak) })
        rising(c, t, 0.6, data.streak === 1 ? 'Tag' : 'Tage hintereinander', 84, 760, { size: 70, weight: 800, color: p.ink })
        // The days of the run as a chain (at most 35), a line drawing itself through them row by row, back and forth.
        const dots = Math.min(35, data.streak)
        const per = 7
        const at = (index: number) => {
          const row = Math.floor(index / per)
          const col = row % 2 ? per - 1 - (index % per) : index % per
          return { x: 84 + 64 + col * 132, y: 940 + row * 132 }
        }
        const drawn = span(t, 0.8, 1.6) * Math.max(0, dots - 1)
        c.save()
        c.strokeStyle = p.line
        c.globalAlpha = 0.7
        c.lineWidth = 18
        c.lineCap = 'round'
        c.lineJoin = 'round'
        c.beginPath()
        for (let index = 0; index <= Math.floor(drawn) && index < dots; index += 1) {
          const point = at(index)
          if (index === 0) c.moveTo(point.x, point.y)
          else c.lineTo(point.x, point.y)
        }
        if (drawn % 1 > 0 && Math.floor(drawn) + 1 < dots) {
          const a = at(Math.floor(drawn))
          const b = at(Math.floor(drawn) + 1)
          c.lineTo(a.x + (b.x - a.x) * (drawn % 1), a.y + (b.y - a.y) * (drawn % 1))
        }
        c.stroke()
        c.restore()
        for (let index = 0; index < dots; index += 1) {
          const k = spring(span(t, 0.8 + (index / Math.max(1, dots - 1)) * 1.6, 0.7))
          const point = at(index)
          shape(c, shapeRadii(ART_STEPS[index % ART_STEPS.length]), point.x, point.y, 50 * k, t * 0.2 + index, index === dots - 1 ? p.accent : p.ink, index === dots - 1 ? 1 : 0.85)
        }
        const below = 940 + Math.ceil(dots / per) * 132 + 60
        rising(c, t, 2.0, `An ${data.activeDays} ${data.activeDays === 1 ? 'Tag' : 'Tagen'} lief etwas.`, 84, below, { size: 44, weight: 600, color: p.ink })
        if (data.busiestDay && data.busiestDay.count > 1) rising(c, t, 2.3, `Am meisten am ${dayLabel(data.busiestDay.day)}: ${data.busiestDay.count}`, 84, below + 70, { size: 40, weight: 500, color: p.muted, max: W - 168 })
      },
    })
  }

  if (data.persona) {
    const persona = PERSONA[data.persona]
    scenes.push({
      id: 'typ',
      name: 'Typ',
      duration: 5.6,
      text: `Sie sind: ${persona.name}. ${persona.line}`,
      draw: (c, t, p) => {
        ground(c, t, p, 8, 'orbit')
        mark(c, p, y)
        rising(c, t, 0.1, 'Sie sind', W / 2, 400, { size: 60, weight: 700, color: p.muted, align: 'center' })
        // A hand sweeps the day once and stops at the busiest hour.
        {
          const busiest = data.byHour.indexOf(Math.max(...data.byHour))
          const sweep = easeOut(span(t, 0.4, 2))
          const angle = ((busiest + 24 * (1 - sweep)) / 24) * Math.PI * 2 - Math.PI / 2
          c.save()
          c.strokeStyle = p.ink
          c.globalAlpha = 0.85 * clamp(span(t, 0.4, 0.3) * 3)
          c.lineWidth = 10
          c.lineCap = 'round'
          c.beginPath()
          c.moveTo(W / 2, H * 0.5)
          c.lineTo(W / 2 + Math.cos(angle) * 470, H * 0.5 + Math.sin(angle) * 470)
          c.stroke()
          c.restore()
        }
        // The day as a clock: one ray per hour, as long as what happened then.
        const cx = W / 2
        const cy = H * 0.5
        const most = Math.max(1, ...data.byHour)
        const turn = (1 - easeOut(span(t, 0.2, 1.6))) * -1.2
        for (let hour = 0; hour < 24; hour += 1) {
          const k = spring(span(t, 0.3 + hour * 0.03, 1))
          const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2 + turn
          const inner = 230
          const length = 36 + (data.byHour[hour] / most) * 170 * k
          c.save()
          c.strokeStyle = data.byHour[hour] === most ? p.accent : p.line
          c.lineCap = 'round'
          c.lineWidth = 26
          c.globalAlpha = clamp(k)
          c.beginPath()
          c.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner)
          c.lineTo(cx + Math.cos(angle) * (inner + length), cy + Math.sin(angle) * (inner + length))
          c.stroke()
          c.restore()
        }
        shape(c, cycling(t, 2, 1.8), cx, cy, 180 * spring(span(t, 0.1, 1)), t * 0.3, p.accent)
        popped(c, t, 2.2, persona.name, W / 2, H * 0.82, { size: 110, weight: 800, color: p.ink, align: 'center', max: W - 120 })
        rising(c, t, 2.5, persona.line, W / 2, H * 0.82 + 90, { size: 44, weight: 500, color: p.muted, align: 'center', max: W - 168 })
      },
    })
  }

  const tiles = [
    data.finishedWatching > 0 ? { value: data.finishedWatching, label: data.finishedWatching === 1 ? 'Serie zu Ende geschaut' : 'Serien zu Ende geschaut', shape: 'cookie7' as ShapeName } : null,
    data.downloads > 0
      ? {
          value: data.downloads,
          label: data.downloads === 1 ? 'Download' : 'Downloads',
          sub: [sinceLabel(data.downloadsSince).trim(), data.bytes > 0 ? sizeLabel(data.bytes) : ''].filter(Boolean).join(' · '),
          shape: 'clover' as ShapeName,
        }
      : null,
    data.pictures > 0 ? { value: data.pictures, label: data.pictures === 1 ? 'Bild aus dem Leser' : 'Bilder aus dem Leser', shape: 'gem' as ShapeName } : null,
  ].filter((tile): tile is { value: number; label: string; sub?: string; shape: ShapeName } => tile !== null)
  if (tiles.length) {
    scenes.push({
      id: 'dazu',
      name: 'Dazu',
      duration: 5,
      text: `Dazu: ${tiles.map((tile) => `${tile.value} ${tile.label}${tile.sub ? ` ${tile.sub}` : ''}`).join(', ')}.`,
      draw: (c, t, p) => {
        ground(c, t, p, 1, 'rings')
        mark(c, p, y)
        dropping(c, t, 0.1, 'Und dazu', 84, 380, { size: 72, weight: 800, color: p.ink })
        tiles.forEach((tile, index) => {
          const start = 0.4 + index * 0.3
          const k = spring(span(t, start, 1))
          const top = 520 + index * 400
          // Each tile turns over like a card, about its middle line.
          const flip = Math.max(0.02, Math.abs(Math.cos((1 - clamp(spring(span(t, start, 0.9)))) * Math.PI * 0.5)))
          c.save()
          c.translate(0, top + 170)
          c.scale(1, flip)
          c.translate(0, -(top + 170))
          roundRect(c, 84, top, W - 168, 340, 56, p.soft, clamp(k))
          roundRect(c, 84, top, W - 168, 340, 56, p.line, clamp(k) * 0.3)
          shape(c, shapeRadii(tile.shape), 84 + 170, top + 170, 110 * k, t * 0.25 + index, p.accent)
          text(c, number(tile.value * easeOut(span(t, start, 1.4))), 84 + 170, top + 200, { size: 84, font: 'value', weight: 700, color: p.stage, align: 'center', alpha: clamp(k), max: 160, fitFor: number(tile.value) })
          text(c, tile.label, 84 + 340, tile.sub ? top + 165 : top + 190, { size: 46, weight: 700, color: p.ink, alpha: clamp(k), max: W - 168 - 380 })
          if (tile.sub) text(c, tile.sub, 84 + 340, top + 225, { size: 36, weight: 500, color: p.muted, alpha: clamp(k), max: W - 168 - 380 })
          c.restore()
        })
      },
    })
  }

  const summary = [
    data.episodes > 0 ? { value: number(data.episodes), label: data.episodes === 1 ? 'Folge' : 'Folgen' } : null,
    data.minutes > 0 ? { value: timeLabel(data.minutes), label: 'Sehzeit' } : null,
    data.chapters > 0 ? { value: number(data.chapters), label: 'Kapitel' } : null,
    data.pages > 0 ? { value: number(data.pages), label: 'Seiten' } : null,
    data.activeDays > 0 ? { value: number(data.activeDays), label: data.activeDays === 1 ? 'Tag mit Sondra' : 'Tage mit Sondra' } : null,
    data.streak > 0 ? { value: number(data.streak), label: data.streak === 1 ? 'Tag am Stück' : 'Tage am Stück' } : null,
    // Downloads counted only part of the year have no room for „seit …“ here; „Und dazu“ says it.
    data.downloads > 0 && !data.downloadsSince ? { value: number(data.downloads), label: data.downloads === 1 ? 'Download' : 'Downloads' } : null,
  ]
    .filter((entry): entry is { value: string; label: string } => entry !== null)
    .slice(0, 6)
  const favourite = data.watchTop[0]?.title ?? data.readTop[0]?.title ?? null
  scenes.push({
    id: 'ende',
    name: 'Ende',
    duration: 6,
    text: `Sondra Wrapped ${y}. ${summary.map((entry) => `${entry.value} ${entry.label}`).join(', ')}.${favourite ? ` Am liebsten: ${favourite}.` : ''} Bis nächstes Jahr.`,
    draw: (c, t, p) => {
      ground(c, t, p, 4, 'drift')
      // A burst of small shapes from the middle that falls and settles behind the card.
      for (let index = 0; index < 26; index += 1) {
        const angle = (index / 26) * Math.PI * 2 + index * 0.37
        const speed = 700 + ((index * 53) % 500)
        const life = span(t, 0.05, 2.6)
        const x = W / 2 + Math.cos(angle) * speed * easeOut(life)
        const fall = H * 0.45 + Math.sin(angle) * speed * easeOut(life) + life * life * 700
        shape(c, shapeRadii(ART_STEPS[index % ART_STEPS.length]), x, fall, (18 + (index % 5) * 8) * (1 - life * 0.4), t * (index % 2 ? 2 : -2) + index, index % 3 ? p.line : p.accent, 1 - life * 0.6)
      }
      const k = spring(span(t, 0.1, 1.2))
      const cardY = 240 + (1 - k) * 160
      // The card stands above the ground: the stage's line laid over its soft tone, and a rim.
      roundRect(c, 72, cardY, W - 144, 1300, 64, p.soft, clamp(k))
      roundRect(c, 72, cardY, W - 144, 1300, 64, p.line, clamp(k) * 0.3)
      shape(c, cycling(t, 5, 2), W - 200, cardY + 170, 110 * k, t * 0.3, p.accent)
      logo(c, W - 200, cardY + 170, 96 * k, p.stage, clamp(k), span(t, 0.5, 1))
      text(c, 'Sondra', 140, cardY + 170, { size: 84, font: 'mark', weight: 400, color: p.ink, alpha: clamp(k) })
      text(c, `Wrapped ${y}`, 140, cardY + 250, { size: 52, font: 'value', weight: 700, color: p.accent, alpha: clamp(k) })
      summary.forEach((entry, index) => {
        const col = index % 2
        const row = Math.floor(index / 2)
        const kk = easeOut(span(t, 0.6 + index * 0.15, 0.7))
        const x = 140 + col * ((W - 280) / 2)
        // Three rows at most, so the favourite below keeps its place (15.12.2026: six numbers, not four).
        const top = cardY + 410 + row * 215
        text(c, entry.value, x, top + (1 - kk) * 40, { size: 96, font: 'value', weight: 700, color: p.ink, alpha: kk, max: (W - 280) / 2 - 64 })
        text(c, entry.label, x, top + 70 + (1 - kk) * 40, { size: 40, weight: 600, color: p.muted, alpha: kk })
      })
      if (favourite) {
        const kk = easeOut(span(t, 1.3, 0.7))
        text(c, 'Am liebsten', 140, cardY + 1090, { size: 38, weight: 600, color: p.muted, alpha: kk })
        text(c, favourite, 140, cardY + 1166, { size: 64, weight: 800, color: p.ink, alpha: kk, max: W - 280 })
      }
      typed(c, t, 1.8, 'Bis nächstes Jahr.', W / 2, H - 200, { size: 56, weight: 700, color: p.ink, align: 'center' }, 0.05)
    },
  })

  return scenes
}

/** How long one scene takes to give way to the next, in seconds. */
export const CROSSING = 0.8

const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2)

/** Adds a shape as a sub-path (no fill), for a clip or a rim. */
function shapePath(c: CanvasRenderingContext2D, radii: number[], x: number, y: number, r: number, turn: number): void {
  if (r <= 0) return
  radii.forEach((radius, index) => {
    const angle = SHAPE_ANGLES[index] + turn
    const px = x + Math.cos(angle) * radius * r
    const py = y + Math.sin(angle) * radius * r
    if (index === 0) c.moveTo(px, py)
    else c.lineTo(px, py)
  })
  c.closePath()
}

/** The region the new scene shows through at `k` (0 → nothing, 1 → all of it), as sub-paths. */
function crossingPath(c: CanvasRenderingContext2D, way: number, k: number, index: number): void {
  if (way === 1) {
    const name = ART_STEPS[index % ART_STEPS.length]
    shapePath(c, shapeRadii(name), W / 2, H / 2, H * 0.9 * k, (1 - k) * 1.2)
  } else if (way === 2) {
    // A sheet that rises from below, its upper edge rounded.
    const top = H - (H + 200) * k
    if (typeof c.roundRect === 'function') c.roundRect(-40, top, W + 80, H + 240, 140)
    else c.rect(-40, top, W + 80, H + 240)
  } else if (way === 3) {
    c.moveTo(W / 2 + k * H * 0.62, H / 2)
    c.arc(W / 2, H / 2, k * H * 0.62, 0, Math.PI * 2)
  } else {
    for (let row = 0; row < 4; row += 1) {
      for (let col = 0; col < 3; col += 1) {
        const order = (row + col) / 5
        const kk = easeOut(clamp((k - order * 0.45) / 0.55))
        shapePath(c, shapeRadii('squircle'), (col + 0.5) * (W / 3), (row + 0.5) * (H / 4), 400 * kk, (1 - kk) * 0.8)
      }
    }
  }
}

/**
 * Draws scene `index` at its time `t` and, while it arrives, the scene it follows behind it: the new one grows
 * through a shape over the old one, which goes on moving and darkens a little (1.3.5: „die Übergänge sind nicht
 * smooth“ — before, the old scene cut to a full sheet of the accent colour, which then opened onto the new one: a
 * flash at every step). A thin rim of the accent marks the edge. Without `from` (the first scene, a picture), the
 * scene alone.
 */
export function drawCrossing(
  c: CanvasRenderingContext2D,
  scene: Scene,
  t: number,
  p: Palette,
  index: number,
  from?: { scene: Scene; t: number } | null,
): void {
  if (!from || t >= CROSSING) {
    scene.draw(c, t, p)
    return
  }
  const k = easeInOut(clamp(t / CROSSING))
  from.scene.draw(c, Math.min(from.scene.duration, from.t + t), p)
  c.save()
  c.globalAlpha = 0.45 * k
  c.fillStyle = p.stage
  c.fillRect(0, 0, W, H)
  c.restore()
  const way = index % 4
  c.save()
  c.beginPath()
  crossingPath(c, way, k, index)
  c.clip()
  scene.draw(c, t, p)
  c.restore()
  c.save()
  c.beginPath()
  crossingPath(c, way, k, index)
  c.strokeStyle = p.accent
  c.globalAlpha = 1 - k
  c.lineWidth = 12
  c.lineJoin = 'round'
  c.stroke()
  c.restore()
}
