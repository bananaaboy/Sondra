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
  max?: number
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
  c.font = `${style.weight ?? 600} ${style.size}px ${family}`
  c.fillText(style.max ? fit(c, value, style.max) : value, x, y)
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

/** The ground of every scene: the stage, two large shapes drifting and turning slowly behind. */
function ground(c: CanvasRenderingContext2D, t: number, p: Palette, seed: number): void {
  c.fillStyle = p.stage
  c.fillRect(0, 0, W, H)
  const g = t + seed * 3
  shape(c, cycling(g, seed, 3.4), W * 0.86 + Math.sin(g * 0.4) * 40, H * 0.14 + Math.cos(g * 0.3) * 30, 360, g * 0.08, p.soft)
  shape(c, cycling(g, seed + 3, 4.1), W * 0.08 + Math.cos(g * 0.35) * 40, H * 0.9 + Math.sin(g * 0.45) * 30, 420, -g * 0.06, p.soft)
}

/** The scene's mark: the wordmark left, the year right. */

function mark(c: CanvasRenderingContext2D, p: Palette, year: number): void {
  text(c, 'Sondra', 84, 140, { size: 58, font: 'mark', weight: 400, color: p.ink })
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
      ground(c, t, p, 0)
      const cx = W / 2
      const cy = H * 0.42
      const pops = [0, 0.18, 0.36]
      const sizes = [330, 230, 140]
      const fills = [p.soft, p.line, p.accent]
      pops.forEach((start, index) => {
        const k = spring(span(t, start, 1.1))
        shape(c, cycling(t, index * 2, 1.6), cx, cy, sizes[index] * k, t * (index % 2 ? -0.5 : 0.35), fills[index])
      })
      rising(c, t, 0.7, 'Sondra', cx, H * 0.7, { size: 120, font: 'mark', weight: 400, color: p.ink, align: 'center' })
      rising(c, t, 0.95, 'Wrapped', cx, H * 0.7 + 120, { size: 110, weight: 800, color: p.ink, align: 'center' })
      rising(c, t, 1.25, String(y), cx, H * 0.7 + 260, { size: 150, font: 'value', weight: 700, color: p.accent, align: 'center' })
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

  const big = (id: string, name: string, label: string, value: number, unit: string, under: string, seed: number, glyph: ShapeName) =>
    scenes.push({
      id,
      name,
      duration: 5.4,
      text: `${label}: ${number(value)} ${unit}. ${under}`,
      draw: (c, t, p) => {
        ground(c, t, p, seed)
        mark(c, p, y)
        rising(c, t, 0.1, label, 84, 380, { size: 60, weight: 700, color: p.muted })
        // The number stands on a shape that swells with it.
        const k = easeOut(span(t, 0.3, 1.8))
        const pulse = 1 + Math.sin(t * 2.4) * 0.025
        shape(c, radiiBetween(glyph, ART_STEPS[(seed + 2) % ART_STEPS.length], spring(span(t, 2.2, 1.2))), W / 2, H * 0.46, 420 * spring(span(t, 0.15, 1.2)) * pulse, t * 0.12, p.accent, 0.95)
        const shown = number(value * k)
        const size = shown.length > 6 ? 200 : shown.length > 4 ? 250 : 300
        text(c, shown, W / 2, H * 0.46 + size * 0.34, { size, font: 'value', weight: 700, color: p.stage, align: 'center' })
        rising(c, t, 1.4, unit, W / 2, H * 0.72, { size: 84, weight: 800, color: p.ink, align: 'center' })
        rising(c, t, 2.0, under, W / 2, H * 0.72 + 100, { size: 44, weight: 500, color: p.muted, align: 'center', max: W - 168 })
      },
    })

  const top = (id: string, name: string, label: string, rows: { title: string; count: number }[], unit: [string, string], seed: number) =>
    scenes.push({
      id,
      name,
      duration: 6,
      text: `${label}: ${rows.map((row, index) => `${index + 1}. ${row.title}, ${row.count} ${row.count === 1 ? unit[0] : unit[1]}`).join('; ')}.`,
      draw: (c, t, p) => {
        ground(c, t, p, seed)
        mark(c, p, y)
        rising(c, t, 0.1, label, 84, 380, { size: 72, weight: 800, color: p.ink })
        const most = Math.max(1, ...rows.map((row) => row.count))
        rows.forEach((row, index) => {
          const start = 0.45 + index * 0.22
          const k = spring(span(t, start, 1))
          const rowY = 560 + (5 - rows.length) * 110 + index * 250
          const x = 84 - (1 - easeOut(span(t, start, 0.5))) * 120
          shape(c, shapeRadii(index === 0 ? 'cookie9' : 'squircle'), x + 62, rowY + 36, 62 * k, index === 0 ? t * 0.3 : 0, index === 0 ? p.accent : p.line)
          text(c, String(index + 1), x + 62, rowY + 58, { size: 60, font: 'value', weight: 700, color: index === 0 ? p.stage : p.ink, align: 'center', alpha: k })
          text(c, row.title, x + 160, rowY + 30, { size: 50, weight: 700, color: p.ink, alpha: clamp(k), max: W - 260 })
          const barW = (W - 84 - (x + 160) - 160) * (row.count / most) * easeOut(span(t, start + 0.2, 1))
          roundRect(c, x + 160, rowY + 62, Math.max(24, barW), 26, 13, index === 0 ? p.accent : p.muted, clamp(k) * (index === 0 ? 1 : 0.55))
          text(c, `${row.count}`, x + 160 + Math.max(24, barW) + 22, rowY + 88, { size: 40, font: 'value', weight: 700, color: p.ink, alpha: clamp(k) })
        })
      },
    })

  if (data.episodes > 0) {
    big('geschaut', 'Geschaut', 'Geschaut', data.episodes, data.episodes === 1 ? 'Folge' : 'Folgen', `${timeLabel(data.minutes)} vor dem Bildschirm`, 2, 'cookie4')
    if (data.watchTop.length) top('serien', 'Serien', 'Ihre Serien', data.watchTop, ['Folge', 'Folgen'], 3)
  }
  if (data.chapters > 0) {
    big('gelesen', 'Gelesen', 'Gelesen', data.chapters, data.chapters === 1 ? 'Kapitel' : 'Kapitel', `${number(data.pages)} Seiten umgeblättert`, 4, 'flower')
    if (data.readTop.length) top('manga', 'Manga', 'Ihre Manga', data.readTop, ['Kapitel', 'Kapitel'], 5)
  }

  if (data.busiestMonth !== null) {
    const month = data.busiestMonth
    scenes.push({
      id: 'monate',
      name: 'Monate',
      duration: 6,
      text: `Ihr stärkster Monat war der ${MONTHS[month]}.`,
      draw: (c, t, p) => {
        ground(c, t, p, 6)
        mark(c, p, y)
        rising(c, t, 0.1, 'Ihr stärkster Monat', 84, 380, { size: 60, weight: 700, color: p.muted })
        rising(c, t, 0.3, MONTHS[month], 84, 520, { size: 130, weight: 800, color: p.ink })
        const totals = data.byMonth.map((entry) => entry.watch + entry.read)
        const most = Math.max(1, ...totals)
        const left = 84
        const width = W - 168
        const gap = 18
        const barW = (width - gap * 11) / 12
        const base = H - 360
        const tall = 720
        data.byMonth.forEach((entry, index) => {
          const k = spring(span(t, 0.6 + index * 0.08, 1.1))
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
        ground(c, t, p, 7)
        mark(c, p, y)
        rising(c, t, 0.1, 'Am Stück', 84, 380, { size: 60, weight: 700, color: p.muted })
        const shown = number(data.streak * easeOut(span(t, 0.3, 1.4)))
        text(c, shown, 84, 640, { size: 260, font: 'value', weight: 700, color: p.accent })
        rising(c, t, 0.6, data.streak === 1 ? 'Tag' : 'Tage hintereinander', 84, 760, { size: 70, weight: 800, color: p.ink })
        // One shape per day of the run (at most 35), popping in one after the other.
        const dots = Math.min(35, data.streak)
        const per = 7
        for (let index = 0; index < dots; index += 1) {
          const k = spring(span(t, 0.8 + index * 0.06, 0.8))
          const col = index % per
          const row = Math.floor(index / per)
          shape(c, shapeRadii(ART_STEPS[index % ART_STEPS.length]), 84 + 64 + col * 132, 940 + row * 132, 52 * k, t * 0.2 + index, index === dots - 1 ? p.accent : p.line)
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
        ground(c, t, p, 8)
        mark(c, p, y)
        rising(c, t, 0.1, 'Sie sind', W / 2, 400, { size: 60, weight: 700, color: p.muted, align: 'center' })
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
        rising(c, t, 1.4, persona.name, W / 2, H * 0.82, { size: 110, weight: 800, color: p.ink, align: 'center', max: W - 120 })
        rising(c, t, 1.8, persona.line, W / 2, H * 0.82 + 90, { size: 44, weight: 500, color: p.muted, align: 'center', max: W - 168 })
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
        ground(c, t, p, 1)
        mark(c, p, y)
        rising(c, t, 0.1, 'Und dazu', 84, 380, { size: 72, weight: 800, color: p.ink })
        tiles.forEach((tile, index) => {
          const start = 0.4 + index * 0.3
          const k = spring(span(t, start, 1))
          const top = 520 + index * 400
          roundRect(c, 84, top + (1 - k) * 80, W - 168, 340, 56, p.soft, clamp(k))
          roundRect(c, 84, top + (1 - k) * 80, W - 168, 340, 56, p.line, clamp(k) * 0.3)
          shape(c, shapeRadii(tile.shape), 84 + 170, top + 170, 110 * k, t * 0.25 + index, p.accent)
          text(c, number(tile.value * easeOut(span(t, start, 1.4))), 84 + 170, top + 200, { size: 84, font: 'value', weight: 700, color: p.stage, align: 'center', alpha: clamp(k) })
          text(c, tile.label, 84 + 340, tile.sub ? top + 165 : top + 190, { size: 46, weight: 700, color: p.ink, alpha: clamp(k), max: W - 168 - 380 })
          if (tile.sub) text(c, tile.sub, 84 + 340, top + 225, { size: 36, weight: 500, color: p.muted, alpha: clamp(k), max: W - 168 - 380 })
        })
      },
    })
  }

  const summary = [
    data.episodes > 0 ? { value: number(data.episodes), label: data.episodes === 1 ? 'Folge' : 'Folgen' } : null,
    data.minutes > 0 ? { value: timeLabel(data.minutes), label: 'Sehzeit' } : null,
    data.chapters > 0 ? { value: number(data.chapters), label: 'Kapitel' } : null,
    data.streak > 0 ? { value: number(data.streak), label: data.streak === 1 ? 'Tag am Stück' : 'Tage am Stück' } : null,
    // Downloads counted only part of the year have no room for „seit …“ here; „Und dazu“ says it.
    data.downloads > 0 && !data.downloadsSince ? { value: number(data.downloads), label: data.downloads === 1 ? 'Download' : 'Downloads' } : null,
  ]
    .filter((entry): entry is { value: string; label: string } => entry !== null)
    .slice(0, 4)
  const favourite = data.watchTop[0]?.title ?? data.readTop[0]?.title ?? null
  scenes.push({
    id: 'ende',
    name: 'Ende',
    duration: 6,
    text: `Sondra Wrapped ${y}. ${summary.map((entry) => `${entry.value} ${entry.label}`).join(', ')}.${favourite ? ` Am liebsten: ${favourite}.` : ''} Bis nächstes Jahr.`,
    draw: (c, t, p) => {
      ground(c, t, p, 4)
      const k = spring(span(t, 0.1, 1.2))
      const cardY = 240 + (1 - k) * 160
      // The card stands above the ground: the stage's line laid over its soft tone, and a rim.
      roundRect(c, 72, cardY, W - 144, 1300, 64, p.soft, clamp(k))
      roundRect(c, 72, cardY, W - 144, 1300, 64, p.line, clamp(k) * 0.3)
      shape(c, cycling(t, 5, 2), W - 200, cardY + 170, 110 * k, t * 0.3, p.accent)
      text(c, 'Sondra', 140, cardY + 170, { size: 84, font: 'mark', weight: 400, color: p.ink, alpha: clamp(k) })
      text(c, `Wrapped ${y}`, 140, cardY + 250, { size: 52, font: 'value', weight: 700, color: p.accent, alpha: clamp(k) })
      summary.forEach((entry, index) => {
        const col = index % 2
        const row = Math.floor(index / 2)
        const kk = easeOut(span(t, 0.6 + index * 0.15, 0.7))
        const x = 140 + col * ((W - 280) / 2)
        const top = cardY + 420 + row * 300
        text(c, entry.value, x, top + (1 - kk) * 40, { size: entry.value.length > 7 ? 66 : 96, font: 'value', weight: 700, color: p.ink, alpha: kk, max: (W - 280) / 2 - 30 })
        text(c, entry.label, x, top + 70 + (1 - kk) * 40, { size: 40, weight: 600, color: p.muted, alpha: kk })
      })
      if (favourite) {
        const kk = easeOut(span(t, 1.3, 0.7))
        text(c, 'Am liebsten', 140, cardY + 1060, { size: 38, weight: 600, color: p.muted, alpha: kk })
        text(c, favourite, 140, cardY + 1140, { size: 64, weight: 800, color: p.ink, alpha: kk, max: W - 280 })
      }
      rising(c, t, 1.8, 'Bis nächstes Jahr.', W / 2, H - 200, { size: 56, weight: 700, color: p.ink, align: 'center' })
    },
  })

  return scenes
}

/**
 * The way from one scene into the next: a shape in the accent that fills the picture and shrinks away, turning,
 * in the first half second. Not on the first scene, not in a picture (drawn at the end), not with less motion.
 */
export function wipe(c: CanvasRenderingContext2D, t: number, p: Palette, index: number): void {
  if (index === 0 || t >= 0.55) return
  const k = easeOut(clamp(t / 0.55))
  const name = ART_STEPS[index % ART_STEPS.length]
  shape(c, shapeRadii(name), W / 2, H / 2, H * 0.95 * (1 - k), k * 1.4, p.accent)
}
