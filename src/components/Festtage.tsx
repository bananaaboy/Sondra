/**
 * Seasonal overlays („Festtage“, extending `Snow` from 1.3.1/1.3.2): one subtle, `pointer-events: none` layer over
 * the sheet (`z-[15]`, anchored directly beneath the sticky `<header>` bottom rule so upper decorations attach cleanly
 * to the header edge and never cover the wordmark, tabs, header menus, sticky toolbars, popovers, reader, player or
 * dialogs), completely absent when `lessMotion()` holds.
 *
 * Every movement uses Web Animations (`element.animate`) strictly on `transform` (`translate3d` / `scale` / `rotate`
 * with concrete pixel/degree values — never `var()` inside keyframes) and concrete numeric `opacity`, so the
 * compositor moves everything without main-thread frame loops. They pause whenever `document.hidden` becomes true —
 * not while scrolling: a paused animation leaves the compositor and costs a style pass per frame.
 *
 * Two layers (1.3.7): the figures that walk or fly through the sheet (ghosts, bats, petals, the pumpkin, the eggs …)
 * sit behind the content (`z-[-1]` inside the isolated shell), so they never cover a heading or a line of text; the
 * light weather (snow, confetti) and the ornaments hanging from the header rule stay in front at `z-[15]`.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { activeFesttag, useFesttage, type FesttagId } from '../lib/festtage'
import { flakeCount, lessMotion, makeFlake } from '../lib/snow'

interface FlakeItem {
  left: number
  size: number
  alpha: number
  fall: number
  fallDelay: number
  sway: number
  swing: number
  swingDelay: number
}

interface ConfettiItem {
  left: number
  width: number
  height: number
  round: boolean
  diamond: boolean
  color: string
  alpha: number
  fall: number
  fallDelay: number
  sway: number
  swing: number
  swingDelay: number
  spin: number
}

interface ActorSpec {
  id: string
  kind: 'star' | 'ghost' | 'bat' | 'spark' | 'heart' | 'petal' | 'bunny'
  variant: number
  alpha: number
  size: number
  flipX?: boolean
  color?: string
  style?: CSSProperties
  keyframes: Keyframe[]
  options: KeyframeAnimationOptions
}

function useViewport(on: boolean): { w: number; h: number } {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    if (!on) return undefined
    let timer = 0
    const change = () => {
      window.clearTimeout(timer)
      // Only a real change of shape counts (a phone's bar coming and going changes the height by a few dozen pixels).
      timer = window.setTimeout(() => {
        setSize((old) =>
          Math.abs(old.w - window.innerWidth) > 40 || Math.abs(old.h - window.innerHeight) > 160
            ? { w: window.innerWidth, h: window.innerHeight }
            : old,
        )
      }, 250)
    }
    window.addEventListener('resize', change)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('resize', change)
    }
  }, [on])
  return size
}

function findShellHeader(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>('#root > div > header') ??
    document.querySelector<HTMLElement>('header.sticky')
  )
}

function readHeaderBottom(): number | null {
  const header = findShellHeader()
  if (!header) return null
  const rect = header.getBoundingClientRect()
  if (rect.height <= 0) return 0
  // Floor rather than round so fractional DPR heights tuck flush behind the 2 px header border rule.
  return Math.max(0, Math.floor(rect.bottom))
}

function useHeaderBottom(on: boolean): number | null {
  const [bottom, setBottom] = useState<number | null>(() => (on ? readHeaderBottom() : null))
  useLayoutEffect(() => {
    if (!on) return undefined
    const measure = () => {
      const next = readHeaderBottom()
      setBottom((old) => (old === next ? old : next))
    }
    measure()
    const header = findShellHeader()
    const observer = header && typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    if (header && observer) observer.observe(header)
    window.addEventListener('resize', measure)
    let alive = true
    void document.fonts?.ready.then(() => {
      if (alive) measure()
    })
    return () => {
      alive = false
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [on])
  return bottom
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const px = (n: number): number => Math.round(n)

/**
 * A flake's whole way as one animation: the fall in even steps with the sway worked into it (1.3.9). Every running
 * animation is ticked by the page's thread with each frame it draws, scrolling included; the fall and the sway as two
 * per flake were the dearest thing on a phone's screen in December.
 */
function fallAndSway(flake: FlakeItem, skyH: number): Keyframe[] {
  // Whole swings, so the end meets the beginning; the way itself is far below the screen's edge there anyway.
  const swings = Math.max(1, Math.round(flake.fall / (flake.swing * 2)))
  const steps = Math.min(96, swings * 8)
  const phase = -(flake.swingDelay / Math.max(0.01, flake.swing * 2)) * 2 * Math.PI
  return Array.from({ length: steps + 1 }, (_, i) => {
    const along = i / steps
    const x = Math.sin(along * swings * 2 * Math.PI + phase) * flake.sway
    return { transform: `translate3d(${x.toFixed(1)}px,${(-30 + along * (skyH + 60)).toFixed(1)}px,0)` }
  })
}

function buildConfetti(w: number, h: number): ConfettiItem[] {
  const rand = mulberry32(20260101)
  const count = Math.round(Math.min(26, Math.max(12, w / 54)))
  const palette = ['var(--fest-gold)', 'var(--fest-red)', 'var(--fest-pine)', 'var(--fest-blush)']
  return Array.from({ length: count }, (_, idx) => {
    const depth = rand()
    const vy = 18 + depth * 18
    const fall = (h + 60) / vy
    const along = rand()
    const swing = 1.8 + rand() * 1.8
    const kind = idx % 3
    return {
      left: px(rand() * Math.max(40, w - 12)),
      width: kind === 2 ? 5 : 6 + Math.round(depth * 3),
      height: kind === 2 ? 5 : kind === 1 ? 6 + Math.round(depth * 3) : 9 + Math.round(depth * 4),
      round: kind === 2,
      diamond: kind === 1,
      color: palette[idx % palette.length],
      alpha: 0.42 + depth * 0.24,
      fall,
      fallDelay: -along * fall,
      sway: 10 + Math.round(rand() * 16),
      swing,
      swingDelay: -rand() * swing,
      spin: idx % 2 === 0 ? 180 : -180,
    }
  })
}

function buildActors(festtag: FesttagId | null, w: number, h: number): ActorSpec[] {
  if (!festtag || festtag === 'schnee') return []
  const actors: ActorSpec[] = []
  const narrow = w < 640

  if (festtag === 'weihnachten') {
    const anchors = [
      { xr: 0.08, yr: 0.14, size: 22, dur: 20000, delay: -15200, alpha: 0.78 },
      { xr: 0.91, yr: 0.17, size: 18, dur: 24000, delay: -6400, alpha: 0.72 },
      { xr: 0.17, yr: 0.36, size: 16, dur: 27000, delay: -21400, alpha: 0.65 },
      { xr: 0.84, yr: 0.41, size: 20, dur: 22000, delay: -11000, alpha: 0.74 },
      { xr: 0.07, yr: 0.64, size: 17, dur: 26000, delay: -18600, alpha: 0.66 },
      { xr: 0.92, yr: 0.67, size: 21, dur: 23000, delay: -3200, alpha: 0.76 },
      { xr: 0.31, yr: 0.12, size: 15, dur: 29000, delay: -24200, alpha: 0.62 },
      { xr: 0.69, yr: 0.13, size: 18, dur: 25000, delay: -17800, alpha: 0.68 },
    ]
    anchors.forEach((a, idx) => {
      const size = narrow ? px(a.size * 0.82) : a.size
      const x = px(Math.max(10, Math.min(w - size - 10, a.xr * w)))
      const y = px(Math.max(12, Math.min(h - size - 12, a.yr * h)))
      actors.push({
        id: `star-${idx}`,
        kind: 'star',
        variant: idx % 2,
        alpha: a.alpha,
        size,
        keyframes: [
          { offset: 0, opacity: 0, transform: `translate3d(${x}px,${y}px,0) scale(0.35) rotate(-18deg)` },
          { offset: 0.7, opacity: 0, transform: `translate3d(${x}px,${y}px,0) scale(0.35) rotate(-18deg)`, easing: 'ease-out' },
          { offset: 0.77, opacity: 0.95, transform: `translate3d(${x}px,${y}px,0) scale(1) rotate(0deg)`, easing: 'ease-in-out' },
          { offset: 0.84, opacity: 0.65, transform: `translate3d(${x}px,${y}px,0) scale(0.75) rotate(8deg)`, easing: 'ease-in-out' },
          { offset: 0.91, opacity: 1, transform: `translate3d(${x}px,${y}px,0) scale(1.06) rotate(14deg)`, easing: 'ease-in' },
          { offset: 1, opacity: 0, transform: `translate3d(${x}px,${y}px,0) scale(0.35) rotate(24deg)` },
        ],
        options: { duration: a.dur, delay: a.delay, iterations: Infinity, fill: 'both' },
      })
    })
  }

  if (festtag === 'halloween') {
    const ghostPlans = [
      { yr: 0.22, dir: 1, xr: 0.08, dur: 24000, delay: -19400, size: 38, alpha: 0.68 },
      { yr: 0.56, dir: -1, xr: 0.86, dur: 28000, delay: -8400, size: 34, alpha: 0.62 },
      { yr: 0.72, dir: 1, xr: 0.14, dur: 31000, delay: -24800, size: 36, alpha: 0.64 },
      { yr: 0.37, dir: -1, xr: 0.82, dur: 25000, delay: -13600, size: 32, alpha: 0.6 },
      { yr: 0.45, dir: 1, xr: 0.24, dur: 33000, delay: -3800, size: 40, alpha: 0.66 },
      { yr: 0.65, dir: -1, xr: 0.74, dur: 27000, delay: -21100, size: 35, alpha: 0.62 },
    ]
    const waveSpan = narrow ? Math.min(110, Math.max(84, w * 0.28)) : Math.min(340, Math.max(120, w * 0.34))
    ghostPlans.forEach((g, idx) => {
      const size = narrow ? px(g.size * 0.76) : g.size
      const y = px(Math.max(48, Math.min(h - 90, g.yr * h)))
      const rawStart = g.xr * w
      const clampedStart = g.dir > 0
        ? Math.min(w - waveSpan - size - 12, Math.max(10, rawStart))
        : Math.max(waveSpan + 10, Math.min(w - size - 10, rawStart))
      const x0 = px(clampedStart)
      const x1 = px(x0 + g.dir * waveSpan * 0.2)
      const x2 = px(x0 + g.dir * waveSpan * 0.42)
      const x3 = px(x0 + g.dir * waveSpan * 0.64)
      const x4 = px(x0 + g.dir * waveSpan * 0.84)
      const x5 = px(x0 + g.dir * waveSpan)
      actors.push({
        id: `ghost-${idx}`,
        kind: 'ghost',
        variant: idx % 3,
        alpha: narrow ? Number((g.alpha * 0.82).toFixed(2)) : g.alpha,
        size,
        flipX: g.dir < 0,
        keyframes: [
          { offset: 0, opacity: 0, transform: `translate3d(${x0}px,${y}px,0) scale(0.84) rotate(0deg)` },
          { offset: 0.7, opacity: 0, transform: `translate3d(${x0}px,${y}px,0) scale(0.84) rotate(0deg)`, easing: 'ease-out' },
          { offset: 0.76, opacity: 0.9, transform: `translate3d(${x1}px,${y - 14}px,0) scale(1) rotate(-4deg)`, easing: 'ease-in-out' },
          { offset: 0.82, opacity: 1, transform: `translate3d(${x2}px,${y + 12}px,0) scale(1.03) rotate(3deg)`, easing: 'ease-in-out' },
          { offset: 0.88, opacity: 1, transform: `translate3d(${x3}px,${y - 15}px,0) scale(1) rotate(-3deg)`, easing: 'ease-in-out' },
          { offset: 0.94, opacity: 0.76, transform: `translate3d(${x4}px,${y + 10}px,0) scale(0.95) rotate(3deg)`, easing: 'ease-in' },
          { offset: 1, opacity: 0, transform: `translate3d(${x5}px,${y - 4}px,0) scale(0.84) rotate(0deg)` },
        ],
        options: { duration: g.dur, delay: g.delay, iterations: Infinity, fill: 'both' },
      })
    })

    const batPlans = [
      { yr: 0.11, dir: 1, dur: 21000, delay: -16300, size: 42, alpha: 0.66 },
      { yr: 0.21, dir: -1, dur: 25000, delay: -5800, size: 36, alpha: 0.6 },
      { yr: 0.15, dir: 1, dur: 23000, delay: -18900, size: 38, alpha: 0.64 },
      { yr: 0.27, dir: -1, dur: 27000, delay: -10800, size: 34, alpha: 0.58 },
    ]
    const batSpan = narrow ? Math.min(200, Math.max(130, w * 0.44)) : Math.min(460, Math.max(180, w * 0.48))
    batPlans.forEach((b, idx) => {
      const size = narrow ? px(b.size * 0.78) : b.size
      const y = px(Math.max(24, Math.min(h * 0.34, b.yr * h)))
      const xStart = b.dir > 0 ? px(Math.max(14, w * 0.1)) : px(Math.min(w - size - 14, w * 0.9))
      const xEnd = b.dir > 0 ? px(Math.min(w - size - 14, xStart + batSpan)) : px(Math.max(14, xStart - batSpan))
      const x1 = px(xStart + (xEnd - xStart) * 0.24)
      const x2 = px(xStart + (xEnd - xStart) * 0.52)
      const x3 = px(xStart + (xEnd - xStart) * 0.78)
      const bank = b.dir > 0 ? -8 : 8
      actors.push({
        id: `bat-${idx}`,
        kind: 'bat',
        variant: idx,
        alpha: narrow ? Number((b.alpha * 0.85).toFixed(2)) : b.alpha,
        size,
        flipX: b.dir < 0,
        keyframes: [
          { offset: 0, opacity: 0, transform: `translate3d(${xStart}px,${y + 12}px,0) scale(0.8) rotate(${bank}deg)` },
          { offset: 0.74, opacity: 0, transform: `translate3d(${xStart}px,${y + 12}px,0) scale(0.8) rotate(${bank}deg)`, easing: 'ease-out' },
          { offset: 0.79, opacity: 0.95, transform: `translate3d(${x1}px,${y - 16}px,0) scale(1) rotate(${-bank * 0.5}deg)`, easing: 'ease-in-out' },
          { offset: 0.86, opacity: 1, transform: `translate3d(${x2}px,${y + 8}px,0) scale(1.04) rotate(${bank * 0.4}deg)`, easing: 'ease-in-out' },
          { offset: 0.93, opacity: 0.88, transform: `translate3d(${x3}px,${y - 12}px,0) scale(0.98) rotate(${-bank * 0.6}deg)`, easing: 'ease-in' },
          { offset: 1, opacity: 0, transform: `translate3d(${xEnd}px,${y - 24}px,0) scale(0.76) rotate(${bank}deg)` },
        ],
        options: { duration: b.dur, delay: b.delay, iterations: Infinity, fill: 'both' },
      })
    })
  }

  if (festtag === 'neujahr' || festtag === 'bundesfeier') {
    const palette =
      festtag === 'neujahr'
        ? ['var(--fest-gold)', 'var(--fest-red)', 'var(--fest-blush)', 'var(--fest-gold)']
        : ['var(--fest-gold)', 'var(--fest-orange)', 'var(--fest-red)', 'var(--fest-gold)']
    const plans = [
      { xr: 0.11, yr: 0.2, dur: 21000, delay: -16800, size: 40, alpha: 0.72 },
      { xr: 0.87, yr: 0.22, dur: 25000, delay: -7200, size: 36, alpha: 0.68 },
      { xr: 0.19, yr: 0.46, dur: 28000, delay: -22400, size: 34, alpha: 0.64 },
      { xr: 0.81, yr: 0.44, dur: 23000, delay: -12400, size: 42, alpha: 0.72 },
      { xr: 0.1, yr: 0.68, dur: 29000, delay: -4800, size: 34, alpha: 0.62 },
      { xr: 0.9, yr: 0.64, dur: 24000, delay: -19600, size: 38, alpha: 0.68 },
      { xr: 0.38, yr: 0.16, dur: 31000, delay: -26000, size: 36, alpha: 0.64 },
      { xr: 0.66, yr: 0.26, dur: 26000, delay: -14500, size: 34, alpha: 0.64 },
    ]
    plans.forEach((s, idx) => {
      const size = narrow ? px(s.size * 0.74) : s.size
      const x = px(Math.max(10, Math.min(w - size - 10, s.xr * w)))
      const y = px(Math.max(24, Math.min(h - size - 28, s.yr * h)))
      actors.push({
        id: `spark-${idx}`,
        kind: 'spark',
        variant: idx % 2,
        alpha: narrow ? Number((s.alpha * 0.82).toFixed(2)) : s.alpha,
        size,
        color: palette[idx % palette.length],
        keyframes: [
          { offset: 0, opacity: 0, transform: `translate3d(${x}px,${y + 62}px,0) scale(0.18) rotate(0deg)` },
          { offset: 0.7, opacity: 0, transform: `translate3d(${x}px,${y + 62}px,0) scale(0.18) rotate(0deg)`, easing: 'ease-out' },
          { offset: 0.77, opacity: 0.9, transform: `translate3d(${x}px,${y + 8}px,0) scale(0.42) rotate(8deg)`, easing: 'ease-out' },
          { offset: 0.84, opacity: 1, transform: `translate3d(${x}px,${y}px,0) scale(1.06) rotate(18deg)`, easing: 'ease-in-out' },
          { offset: 0.92, opacity: 0.62, transform: `translate3d(${x}px,${y + 12}px,0) scale(1.24) rotate(26deg)`, easing: 'ease-in' },
          { offset: 1, opacity: 0, transform: `translate3d(${x}px,${y + 24}px,0) scale(1.32) rotate(32deg)` },
        ],
        options: { duration: s.dur, delay: s.delay, iterations: Infinity, fill: 'both' },
      })
    })
  }

  if (festtag === 'valentin') {
    const plans = [
      { xr: 0.09, yr: 0.76, rise: 190, drift: 16, dur: 20000, delay: -15400, size: 22, alpha: 0.68 },
      { xr: 0.89, yr: 0.72, rise: 180, drift: -16, dur: 24000, delay: -6400, size: 20, alpha: 0.64 },
      { xr: 0.21, yr: 0.84, rise: 210, drift: -14, dur: 27000, delay: -21000, size: 18, alpha: 0.62 },
      { xr: 0.78, yr: 0.82, rise: 200, drift: 14, dur: 22000, delay: -12000, size: 23, alpha: 0.68 },
      { xr: 0.06, yr: 0.48, rise: 160, drift: 12, dur: 26000, delay: -18200, size: 17, alpha: 0.6 },
      { xr: 0.92, yr: 0.46, rise: 160, drift: -14, dur: 25000, delay: -3200, size: 19, alpha: 0.62 },
      { xr: 0.36, yr: 0.88, rise: 195, drift: 15, dur: 28000, delay: -23400, size: 18, alpha: 0.58 },
      { xr: 0.65, yr: 0.86, rise: 190, drift: -15, dur: 23000, delay: -16600, size: 21, alpha: 0.62 },
    ]
    plans.forEach((p, idx) => {
      const size = narrow ? px(p.size * 0.82) : p.size
      const x = px(Math.max(10, Math.min(w - size - 10, p.xr * w)))
      const y = px(Math.max(120, Math.min(h - 24, p.yr * h)))
      const dy = Math.min(p.rise, Math.max(90, y - 36))
      actors.push({
        id: `heart-${idx}`,
        kind: 'heart',
        variant: idx % 3,
        alpha: p.alpha,
        size,
        keyframes: [
          { offset: 0, opacity: 0, transform: `translate3d(${x}px,${y}px,0) scale(0.75) rotate(0deg)` },
          { offset: 0.68, opacity: 0, transform: `translate3d(${x}px,${y}px,0) scale(0.75) rotate(0deg)`, easing: 'ease-out' },
          { offset: 0.75, opacity: 0.92, transform: `translate3d(${x + p.drift}px,${px(y - dy * 0.25)}px,0) scale(1) rotate(-6deg)`, easing: 'ease-in-out' },
          { offset: 0.84, opacity: 1, transform: `translate3d(${x - p.drift}px,${px(y - dy * 0.58)}px,0) scale(1.04) rotate(7deg)`, easing: 'ease-in-out' },
          { offset: 0.93, opacity: 0.72, transform: `translate3d(${x + px(p.drift * 0.6)}px,${px(y - dy * 0.84)}px,0) scale(0.95) rotate(-5deg)`, easing: 'ease-in' },
          { offset: 1, opacity: 0, transform: `translate3d(${x}px,${px(y - dy)}px,0) scale(0.82) rotate(4deg)` },
        ],
        options: { duration: p.dur, delay: p.delay, iterations: Infinity, fill: 'both' },
      })
    })
  }

  if (festtag === 'ostern') {
    const petalPlans = [
      { xr: 0.12, yr: 0.08, dx: 64, dy: 240, dur: 19000, delay: -14600, size: 17, alpha: 0.68 },
      { xr: 0.86, yr: 0.07, dx: -58, dy: 250, dur: 23000, delay: -5400, size: 16, alpha: 0.66 },
      { xr: 0.25, yr: 0.14, dx: 72, dy: 230, dur: 26000, delay: -20200, size: 15, alpha: 0.62 },
      { xr: 0.73, yr: 0.12, dx: -66, dy: 240, dur: 22000, delay: -11800, size: 18, alpha: 0.66 },
      { xr: 0.08, yr: 0.34, dx: 54, dy: 210, dur: 25000, delay: -18600, size: 15, alpha: 0.6 },
      { xr: 0.91, yr: 0.36, dx: -54, dy: 220, dur: 27000, delay: -3200, size: 16, alpha: 0.62 },
      { xr: 0.42, yr: 0.06, dx: 58, dy: 250, dur: 24000, delay: -17200, size: 15, alpha: 0.6 },
      { xr: 0.58, yr: 0.1, dx: -52, dy: 230, dur: 28000, delay: -22400, size: 17, alpha: 0.64 },
      { xr: 0.18, yr: 0.52, dx: 48, dy: 190, dur: 21000, delay: -8900, size: 16, alpha: 0.58 },
      { xr: 0.82, yr: 0.5, dx: -48, dy: 195, dur: 26000, delay: -19500, size: 15, alpha: 0.58 },
    ]
    petalPlans.forEach((p, idx) => {
      const size = narrow ? px(p.size * 0.85) : p.size
      const x = px(Math.max(12, Math.min(w - 28, p.xr * w)))
      const y = px(Math.max(12, Math.min(h - 140, p.yr * h)))
      const dy = Math.min(p.dy, Math.max(90, h - y - 24))
      actors.push({
        id: `petal-${idx}`,
        kind: 'petal',
        variant: idx % 2,
        alpha: p.alpha,
        size,
        keyframes: [
          { offset: 0, opacity: 0, transform: `translate3d(${x}px,${y}px,0) scale(0.82) rotate(-14deg)` },
          { offset: 0.68, opacity: 0, transform: `translate3d(${x}px,${y}px,0) scale(0.82) rotate(-14deg)`, easing: 'ease-out' },
          { offset: 0.75, opacity: 0.92, transform: `translate3d(${px(x + p.dx * 0.26)}px,${px(y + dy * 0.24)}px,0) scale(1) rotate(20deg)`, easing: 'ease-in-out' },
          { offset: 0.84, opacity: 1, transform: `translate3d(${px(x + p.dx * 0.56)}px,${px(y + dy * 0.56)}px,0) scale(0.98) rotate(-22deg)`, easing: 'ease-in-out' },
          { offset: 0.93, opacity: 0.75, transform: `translate3d(${px(x + p.dx * 0.84)}px,${px(y + dy * 0.84)}px,0) scale(0.94) rotate(26deg)`, easing: 'ease-in' },
          { offset: 1, opacity: 0, transform: `translate3d(${px(x + p.dx)}px,${px(y + dy)}px,0) scale(0.84) rotate(-12deg)` },
        ],
        options: { duration: p.dur, delay: p.delay, iterations: Infinity, fill: 'both' },
      })
    })

    const bunnySize = narrow ? 38 : 54
    actors.push({
      id: 'bunny',
      kind: 'bunny',
      variant: 0,
      alpha: 0.84,
      size: bunnySize,
      style: {
        top: 'auto',
        bottom: 'var(--edge-bottom, 0px)',
        left: `max(${px(narrow ? 4 : Math.max(8, Math.min(18, w * 0.012)))}px, var(--edge-left, 0px))`,
        transformOrigin: '50% 100%',
      },
      keyframes: [
        { offset: 0, opacity: 0, transform: 'translate3d(0,68px,0) scale(0.95) rotate(0deg)' },
        { offset: 0.72, opacity: 0, transform: 'translate3d(0,68px,0) scale(0.95) rotate(0deg)', easing: 'ease-out' },
        { offset: 0.76, opacity: 0.95, transform: 'translate3d(0,12px,0) scale(1) rotate(-1deg)', easing: 'ease-in-out' },
        { offset: 0.81, opacity: 1, transform: 'translate3d(0,1px,0) scale(1) rotate(0deg)', easing: 'ease-in-out' },
        { offset: 0.86, opacity: 1, transform: 'translate3d(0,3px,0) scale(1) rotate(2.5deg)', easing: 'ease-in-out' },
        { offset: 0.91, opacity: 1, transform: 'translate3d(0,1px,0) scale(1) rotate(-2deg)', easing: 'ease-in-out' },
        { offset: 0.96, opacity: 0.9, transform: 'translate3d(0,16px,0) scale(0.98) rotate(0deg)', easing: 'ease-in' },
        { offset: 1, opacity: 0, transform: 'translate3d(0,68px,0) scale(0.95) rotate(0deg)' },
      ],
      options: { duration: 24000, delay: -18400, iterations: Infinity, fill: 'both' },
    })
  }

  return actors
}

function FirBranchSvg({ right = false }: { right?: boolean }) {
  return (
    <svg viewBox="0 0 148 86" className={`block h-auto w-full overflow-visible ${right ? '-scale-x-100' : ''}`} fill="none">
      <path d="M-6 -2 C24 10 66 18 122 22" stroke="var(--fest-pine)" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M18 6 C34 24 52 38 74 48" stroke="var(--fest-pine)" strokeWidth="1.35" strokeLinecap="round" />
      <path
        d="M5.3 2.1 l6 9 M13.5 4.7 l6 10 M22.1 7.1 l6 10 M31.2 9.4 l6 10 M40.7 11.5 l6 10 M50.8 13.5 l6 10 M61.4 15.3 l6 9.5 M72.5 16.9 l6 9 M84.1 18.4 l6 8.5 M96.2 19.8 l6 8 M108.8 21 l6 7"
        stroke="var(--fest-pine)"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <path
        d="M13.5 4.7 l10 -3.5 M22.1 7.1 l11 -3.8 M31.2 9.4 l11 -3.8 M40.7 11.5 l11 -3.8 M50.8 13.5 l11 -3.6 M61.4 15.3 l11 -3.4 M72.5 16.9 l11 -3.2 M84.1 18.4 l11 -3 M96.2 19.8 l10 -2.6 M108.8 21 l10 -2.2"
        stroke="var(--fest-pine)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d="M26.8 15.3 l-2 11 M35.1 23 l-1 10.5 M43.8 30 l0 10 M52.9 36.4 l2 9.5 M62.5 42.2 l4 8.5"
        stroke="var(--fest-pine)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <line x1="40.7" y1="11.5" x2="40.7" y2="33.5" stroke="currentColor" strokeWidth="1" opacity="0.7" />
      <circle cx="40.7" cy="40.5" r="7" fill="var(--fest-red)" />
      <path d="M38.4 37.9 a2.8 2.8 0 0 1 2 -0.9" stroke="#ffffff" strokeWidth="1.1" strokeLinecap="round" opacity="0.65" />
      <line x1="84.1" y1="18.4" x2="84.1" y2="37.5" stroke="currentColor" strokeWidth="1" opacity="0.7" />
      <circle cx="84.1" cy="43.5" r="5.8" fill="var(--fest-gold)" />
      <path d="M82.2 41.3 a2.4 2.4 0 0 1 1.7 -0.8" stroke="#ffffff" strokeWidth="1" strokeLinecap="round" opacity="0.65" />
      <line x1="62.5" y1="42.2" x2="62.5" y2="56" stroke="currentColor" strokeWidth="1" opacity="0.65" />
      <path d="M62.5 55.5 L64.3 60.2 L69 62 L64.3 63.8 L62.5 68.5 L60.7 63.8 L56 62 L60.7 60.2 Z" fill="var(--fest-gold)" />
    </svg>
  )
}

function CobwebSvg({ right = false }: { right?: boolean }) {
  return (
    <svg viewBox="0 0 128 128" className={`block h-auto w-full overflow-visible ${right ? '-scale-x-100' : ''}`} fill="none" stroke="currentColor">
      <g strokeWidth="1.15" strokeLinecap="round">
        <line x1="-1" y1="-1" x2="117.9" y2="38.3" />
        <line x1="-1" y1="-1" x2="100.3" y2="72.9" />
        <line x1="-1" y1="-1" x2="72.9" y2="100.3" />
        <line x1="-1" y1="-1" x2="38.3" y2="117.9" />
      </g>
      <g strokeWidth="1.05" opacity="0.85">
        <path d="M26 -1 Q21.6 3.4 24.7 8 Q19.5 9.9 21 15.3 Q15.4 15.4 15.3 21 Q9.9 19.5 8 24.7 Q3.4 21.6 -1 26" />
        <path d="M54 -1 Q44.8 7.1 51.4 16.7 Q40.4 20.6 43.7 31.7 Q32.1 32.1 31.7 43.7 Q20.6 40.4 16.7 51.4 Q7.1 44.8 -1 54" />
        <path d="M84 -1 Q69.7 11 79.9 26 Q62.9 32 68 49.4 Q49.9 49.9 49.4 68 Q32 62.9 26 79.9 Q11 69.7 -1 84" />
        <path d="M114 -1 Q94.6 15 108.4 35.2 Q85.3 43.5 92.2 67 Q67.7 67.7 67 92.2 Q43.5 85.3 35.2 108.4 Q15 94.6 -1 114" />
      </g>
    </svg>
  )
}

function SpiderSvg() {
  return (
    <svg viewBox="0 0 40 144" className="block h-auto w-full overflow-visible" fill="none">
      <line x1="20" y1="-6" x2="20" y2="114" stroke="currentColor" strokeWidth="1.1" opacity="0.7" />
      <g stroke="var(--fest-bat)" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 119 L8 112 L5 119" />
        <path d="M16 122 L6 120 L4 128" />
        <path d="M16 125 L7 128 L6 136" />
        <path d="M17 127 L11 134 L12 141" />
        <path d="M23 119 L32 112 L35 119" />
        <path d="M24 122 L34 120 L36 128" />
        <path d="M24 125 L33 128 L34 136" />
        <path d="M23 127 L29 134 L28 141" />
      </g>
      <circle cx="20" cy="119" r="5.6" fill="var(--fest-bat)" />
      <circle cx="20" cy="126.5" r="3.4" fill="var(--fest-bat)" />
      <circle cx="18.6" cy="127.5" r="0.9" fill="var(--color-canvas)" />
      <circle cx="21.4" cy="127.5" r="0.9" fill="var(--color-canvas)" />
    </svg>
  )
}

function PumpkinDecor() {
  return (
    <div
      data-fest-decor="pumpkin"
      className="fest-decor bottom-[calc(var(--edge-bottom,0px)+6px)] left-[max(4px,var(--edge-left,0px))] w-[32px] sm:left-[max(10px,var(--edge-left,0px))] sm:w-[50px]"
      style={{ '--fest-a': 0.72 } as CSSProperties}
    >
      <div className="relative">
        <svg viewBox="0 0 68 53" className="block h-auto w-full" fill="none">
          <path d="M32 14 C31 7 35 4 39 5 C37 8 36 11 36 15" stroke="var(--fest-pine)" strokeWidth="3.2" strokeLinecap="round" />
          <ellipse cx="22" cy="34" rx="14" ry="18" fill="var(--fest-orange)" stroke="var(--fest-bat)" strokeWidth="1.1" />
          <ellipse cx="46" cy="34" rx="14" ry="18" fill="var(--fest-orange)" stroke="var(--fest-bat)" strokeWidth="1.1" />
          <ellipse cx="34" cy="34" rx="13" ry="19" fill="var(--fest-orange)" stroke="var(--fest-bat)" strokeWidth="1.15" />
        </svg>
        <span data-fest-glow className="pointer-events-none absolute inset-0">
          <svg viewBox="0 0 68 53" className="block h-auto w-full" fill="var(--fest-gold)">
            <polygon points="22,29 28,24 29,30" />
            <polygon points="46,29 40,24 39,30" />
            <polygon points="34,32 31.8,36 36.2,36" />
            <path d="M22 39 L26 42 L30 39 L34 42 L38 39 L42 42 L46 39 C43 46 25 46 22 39 Z" />
          </svg>
        </span>
      </div>
    </div>
  )
}

function GarlandSvg({ right = false }: { right?: boolean }) {
  return (
    <svg viewBox="0 0 156 76" className={`block h-auto w-full overflow-visible ${right ? '-scale-x-100' : ''}`} fill="none">
      <path d="M-10 44 Q68 48 154 -9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <polygon points="12,43.9 24.7,42.8 19,57" fill="var(--fest-gold)" />
      <polygon points="34.3,41.5 47.2,39 42.5,53.5" fill="var(--fest-red)" />
      <polygon points="60.2,35.7 73.3,31.7 69.5,46.5" fill="var(--fest-pine)" />
      <polygon points="86.5,26.8 99.8,21.2 97,36.5" fill="var(--fest-gold)" />
      <polygon points="113.2,14.8 126.7,7.7 124.5,22.5" fill="var(--fest-blush)" />
      <line x1="53.7" y1="37.5" x2="53.7" y2="57" stroke="currentColor" strokeWidth="0.9" opacity="0.7" />
      <path d="M53.7 57 L55.6 62.2 L60.8 64.1 L55.6 66 L53.7 71.2 L51.8 66 L46.6 64.1 L51.8 62.2 Z" fill="var(--fest-gold)" />
      <line x1="106.5" y1="18.1" x2="106.5" y2="35.5" stroke="currentColor" strokeWidth="0.9" opacity="0.7" />
      <path d="M106.5 35.5 L108 39.6 L112.1 41.1 L108 42.6 L106.5 46.7 L105 42.6 L100.9 41.1 L105 39.6 Z" fill="var(--fest-gold)" />
    </svg>
  )
}

function HeartsCornerSvg({ right = false }: { right?: boolean }) {
  return (
    <svg viewBox="0 0 132 72" className={`block h-auto w-full overflow-visible ${right ? '-scale-x-100' : ''}`} fill="none">
      <path d="M-10 38 Q58 42 132 -9" stroke="var(--fest-blush)" strokeWidth="1.25" strokeLinecap="round" />
      <line x1="25.8" y1="36.4" x2="25.8" y2="52" stroke="var(--fest-blush)" strokeWidth="1" opacity="0.75" />
      <path
        d="M25.8 67 C25.8 67 16.3 60.9 16.3 55 C16.3 52.1 18.6 50.1 21.1 50.1 C22.9 50.1 24.5 51.1 25.8 52.5 C27.1 51.1 28.7 50.1 30.5 50.1 C33 50.1 35.3 52.1 35.3 55 C35.3 60.9 25.8 67 25.8 67 Z"
        fill="var(--fest-blush)"
      />
      <line x1="62.3" y1="27.3" x2="62.3" y2="45" stroke="var(--fest-red)" strokeWidth="1" opacity="0.7" />
      <path
        d="M62.3 64 C62.3 64 50.8 56.6 50.8 49.5 C50.8 46 53.6 43.6 56.7 43.6 C58.8 43.6 60.7 44.7 62.3 46.5 C63.9 44.7 65.8 43.6 67.9 43.6 C71 43.6 73.8 46 73.8 49.5 C73.8 56.6 62.3 64 62.3 64 Z"
        fill="var(--fest-red)"
      />
      <line x1="95.4" y1="13.1" x2="95.4" y2="25" stroke="var(--fest-blush)" strokeWidth="1" opacity="0.75" />
      <path
        d="M95.4 37.5 C95.4 37.5 87.9 32.6 87.9 28 C87.9 25.7 89.7 24.2 91.8 24.2 C93.2 24.2 94.4 25 95.4 26.1 C96.4 25 97.6 24.2 99 24.2 C101.1 24.2 102.9 25.7 102.9 28 C102.9 32.6 95.4 37.5 95.4 37.5 Z"
        stroke="var(--fest-red)"
        strokeWidth="1.4"
      />
    </svg>
  )
}

function BranchCornerSvg({ right = false }: { right?: boolean }) {
  const blossoms = [
    { cx: 36, cy: 10, r: 9.5 },
    { cx: 86, cy: 17, r: 8.8 },
    { cx: 58, cy: 37, r: 8.2 },
  ]
  return (
    <svg viewBox="0 0 148 70" className={`block h-auto w-full overflow-visible ${right ? '-scale-x-100' : ''}`} fill="none">
      <path d="M-6 -2 C28 10 72 18 130 20" stroke="var(--fest-bunny)" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M25 7.1 C39 19.5 52 32.5 68 44" stroke="var(--fest-bunny)" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M16 5 C19 -2 27 -1 26 7 Z" fill="var(--fest-pine)" />
      <path d="M58 13.5 C63 5.5 71 7.5 68 15.2 Z" fill="var(--fest-pine)" />
      <path d="M106 18.8 C112 11 120 13 116 19.8 Z" fill="var(--fest-pine)" />
      <path d="M39.5 20.3 C32 26.5 34.5 33.5 43.5 26.5 Z" fill="var(--fest-pine)" />
      {blossoms.map((b, i) => (
        <g key={i} transform={`translate(${b.cx} ${b.cy})`}>
          {[0, 72, 144, 216, 288].map((deg) => (
            <ellipse
              key={deg}
              cx="0"
              cy={-b.r * 0.52}
              rx={b.r * 0.34}
              ry={b.r * 0.48}
              fill="var(--fest-blush)"
              transform={`rotate(${deg})`}
            />
          ))}
          <circle cx="0" cy="0" r={b.r * 0.24} fill="var(--fest-gold)" />
        </g>
      ))}
    </svg>
  )
}

function EggsDecor() {
  return (
    <div
      data-fest-decor="eggs"
      className="fest-decor bottom-[calc(var(--edge-bottom,0px)+6px)] right-[max(6px,var(--edge-right,0px))] w-[40px] sm:right-[max(12px,var(--edge-right,0px))] sm:w-[60px]"
      style={{ '--fest-a': 0.72 } as CSSProperties}
    >
      <svg viewBox="0 0 82 52" className="block h-auto w-full" fill="none">
        <g transform="translate(0 1.2) rotate(-10 27 33)">
          <path d="M27 11 C36 11 41 25 41 35 C41 45 35 51 27 51 C19 51 13 45 13 35 C13 25 18 11 27 11 Z" fill="var(--fest-egg-a)" />
          <path d="M15 30 L21 26 L27 30 L33 26 L39 30" stroke="var(--color-canvas)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="21" cy="39" r="1.7" fill="var(--color-canvas)" />
          <circle cx="27" cy="39" r="1.7" fill="var(--color-canvas)" />
          <circle cx="33" cy="39" r="1.7" fill="var(--color-canvas)" />
        </g>
        <g transform="translate(0 1.5) rotate(11 54 34)">
          <path d="M54 12 C62.5 12 67.5 25 67.5 35 C67.5 44.5 61.5 50.5 54 50.5 C46.5 50.5 40.5 44.5 40.5 35 C40.5 25 45.5 12 54 12 Z" fill="var(--fest-egg-b)" />
          <line x1="42" y1="29" x2="66" y2="29" stroke="var(--color-canvas)" strokeWidth="1.6" />
          <line x1="42" y1="37" x2="66" y2="37" stroke="var(--color-canvas)" strokeWidth="1.6" />
          <polygon points="54,30.5 56.5,33 54,35.5 51.5,33" fill="var(--color-canvas)" />
        </g>
        <path
          d="M10 53 C11 45 14 40 15 37 M18 53 C19 46 17 42 16 39 M40 53 C40 45 42 41 44 38 M66 53 C67 46 70 42 72 39"
          stroke="var(--fest-pine)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    </div>
  )
}

function LampionSvg({ right = false }: { right?: boolean }) {
  return (
    <svg viewBox="0 0 124 80" className={`block h-auto w-full overflow-visible ${right ? '-scale-x-100' : ''}`} fill="none">
      <line x1="34" y1="-12" x2="34" y2="18" stroke="currentColor" strokeWidth="1.15" opacity="0.75" />
      <rect x="27" y="17" width="14" height="3" rx="1.1" fill="currentColor" opacity="0.7" />
      <rect x="17" y="20" width="34" height="36" rx="13" fill="var(--fest-red)" />
      <path d="M26 21 C23.5 33 23.5 43 26 55 M42 21 C44.5 33 44.5 43 42 55" stroke="#ffffff" strokeWidth="0.9" opacity="0.25" />
      <path d="M31.8 30.5 h4.4 v5.3 h5.3 v4.4 h-5.3 v5.3 h-4.4 v-5.3 h-5.3 v-4.4 h5.3 Z" fill="#ffffff" opacity="0.95" />
      <rect x="27" y="56" width="14" height="3" rx="1.1" fill="currentColor" opacity="0.7" />
      <path d="M34 59 L34 72 M31.8 59 L30.5 69.5 M36.2 59 L37.5 69.5" stroke="var(--fest-gold)" strokeWidth="1.1" strokeLinecap="round" />

      <line x1="84" y1="-12" x2="84" y2="30" stroke="currentColor" strokeWidth="1.1" opacity="0.7" />
      <rect x="78.5" y="29" width="11" height="2.6" rx="1" fill="currentColor" opacity="0.7" />
      <rect x="71" y="31.5" width="26" height="28.5" rx="10" fill="var(--fest-red)" />
      <path d="M82.2 39.8 h3.6 v4.2 h4.2 v3.6 h-4.2 v4.2 h-3.6 v-4.2 h-4.2 v-3.6 h4.2 Z" fill="#ffffff" opacity="0.95" />
      <rect x="78.5" y="60" width="11" height="2.6" rx="1" fill="currentColor" opacity="0.7" />
      <path d="M84 62.5 L84 73.5 M82.2 62.5 L81.2 71.5 M85.8 62.5 L86.8 71.5" stroke="var(--fest-gold)" strokeWidth="1" strokeLinecap="round" />
    </svg>
  )
}

function ActorSvg({ actor }: { actor: ActorSpec }) {
  switch (actor.kind) {
    case 'star':
      return (
        <svg viewBox="0 0 24 24" className="block h-auto w-full" fill="none">
          <path d="M12 2 L14.1 9.9 L22 12 L14.1 14.1 L12 22 L9.9 14.1 L2 12 L9.9 9.9 Z" fill="var(--fest-gold)" />
          {actor.variant === 0 ? (
            <path d="M6.5 6.5 L9.2 9.2 M17.5 6.5 L14.8 9.2 M6.5 17.5 L9.2 14.8 M17.5 17.5 L14.8 14.8" stroke="var(--fest-gold)" strokeWidth="1.1" strokeLinecap="round" opacity="0.75" />
          ) : null}
        </svg>
      )
    case 'ghost':
      return (
        <svg viewBox="0 0 44 52" className={`block h-auto w-full ${actor.flipX ? '-scale-x-100' : ''}`} fill="none">
          <path
            d="M22 4 C11.5 4 7 12.2 7 22 L7 43 Q11.5 39 14.5 43 Q18.5 47 22 43 Q25.5 39 29.5 43 Q33.5 47 37 43 L37 22 C37 12.2 32.5 4 22 4 Z"
            fill="var(--fest-ghost)"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeLinejoin="round"
          />
          <path d="M7.5 24 Q2.5 21 5 17.5" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
          <path d="M36.5 24 Q41.5 21 39 17.5" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
          <ellipse cx="18.3" cy="18.5" rx="2.1" ry="2.7" fill="var(--color-canvas)" />
          <ellipse cx="27.9" cy="18.5" rx="2.1" ry="2.7" fill="var(--color-canvas)" />
          {actor.variant === 0 ? (
            <circle cx="23.1" cy="24.5" r="1.5" fill="var(--color-canvas)" />
          ) : (
            <path d="M20.1 24.2 Q23.1 26.5 26.1 24.2" stroke="var(--color-canvas)" strokeWidth="1.4" strokeLinecap="round" />
          )}
        </svg>
      )
    case 'bat':
      return (
        <span data-fest-wing className="block w-full">
          <svg viewBox="0 0 56 28" className={`block h-auto w-full ${actor.flipX ? '-scale-x-100' : ''}`} fill="var(--fest-bat)">
            <path d="M28 11 L25.5 6.5 L24 11 C19 6 10 5 2 10 C8 13 11 16.5 11 20 C15 17 19 17 22.5 19.5 C24.8 18 26.4 19 28 21.5 C29.6 19 31.2 18 33.5 19.5 C37 17 41 17 45 20 C45 16.5 48 13 54 10 C46 5 37 6 32 11 L30.5 6.5 Z" />
          </svg>
        </span>
      )
    case 'spark':
      return (
        <svg viewBox="0 0 48 48" className="block h-auto w-full" fill="none">
          <g stroke={actor.color ?? 'var(--fest-gold)'} strokeWidth="1.5" strokeLinecap="round">
            <line x1="24" y1="6" x2="24" y2="16" />
            <line x1="24" y1="32" x2="24" y2="42" />
            <line x1="6" y1="24" x2="16" y2="24" />
            <line x1="32" y1="24" x2="42" y2="24" />
            <line x1="11.5" y1="11.5" x2="18.2" y2="18.2" />
            <line x1="29.8" y1="29.8" x2="36.5" y2="36.5" />
            <line x1="36.5" y1="11.5" x2="29.8" y2="18.2" />
            <line x1="18.2" y1="29.8" x2="11.5" y2="36.5" />
          </g>
          <g fill={actor.color ?? 'var(--fest-gold)'}>
            <circle cx="24" cy="4" r="1.4" />
            <circle cx="24" cy="44" r="1.4" />
            <circle cx="4" cy="24" r="1.4" />
            <circle cx="44" cy="24" r="1.4" />
            {actor.variant === 0 ? (
              <>
                <circle cx="9.8" cy="9.8" r="1.2" />
                <circle cx="38.2" cy="9.8" r="1.2" />
                <circle cx="9.8" cy="38.2" r="1.2" />
                <circle cx="38.2" cy="38.2" r="1.2" />
              </>
            ) : null}
          </g>
        </svg>
      )
    case 'heart':
      return (
        <svg viewBox="0 0 28 26" className="block h-auto w-full" fill="none">
          <path
            d="M14 23.2 C14 23.2 3 16.4 3 9.2 C3 5.5 5.9 3 9.2 3 C11.3 3 13.1 4.1 14 5.7 C14.9 4.1 16.7 3 18.8 3 C22.1 3 25 5.5 25 9.2 C25 16.4 14 23.2 14 23.2 Z"
            fill={actor.variant === 2 ? 'none' : actor.variant === 1 ? 'var(--fest-red)' : 'var(--fest-blush)'}
            stroke={actor.variant === 2 ? 'var(--fest-red)' : 'none'}
            strokeWidth={actor.variant === 2 ? '1.6' : undefined}
          />
        </svg>
      )
    case 'petal':
      return (
        <svg viewBox="0 0 20 20" className="block h-auto w-full" fill="none">
          <path
            d={actor.variant === 0 ? 'M10 2 C14.8 6.4 15 13.2 10 18 C5 13.2 5.2 6.4 10 2 Z' : 'M10 2.5 C15 5 15.5 12.5 10 17.5 C6 13.5 5 7 10 2.5 Z'}
            fill="var(--fest-blush)"
          />
          <path d="M10 6 C10.4 10 10.2 13 10 16" stroke="var(--fest-red)" strokeWidth="0.7" opacity="0.45" strokeLinecap="round" />
        </svg>
      )
    case 'bunny':
      return (
        <svg viewBox="0 0 68 70" className="block h-auto w-full" fill="none">
          <path
            d="M23 32 C17 17 17 5 23 4 C29 3 31 15 30 30"
            fill="var(--color-canvas)"
            stroke="var(--fest-bunny)"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M23 27 C20 17 20 9 23.5 8.5 C26.5 8 28 16 27.5 26 Z" fill="var(--fest-blush)" opacity="0.6" />
          <path
            d="M38 30 C39 14 43 4 49 6 C54 8 50 20 44 33"
            fill="var(--color-canvas)"
            stroke="var(--fest-bunny)"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M40.5 27 C41.5 16 44.5 9.5 47.5 10.5 C50 11.5 47.5 19.5 43.5 28 Z" fill="var(--fest-blush)" opacity="0.6" />
          <path
            d="M14 72 C13 48 21 30 34 30 C47 30 55 48 54 72 Z"
            fill="var(--color-canvas)"
            stroke="var(--fest-bunny)"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="27.5" cy="45.5" r="2.1" fill="var(--fest-bunny)" />
          <circle cx="40.5" cy="45.5" r="2.1" fill="var(--fest-bunny)" />
          <polygon points="34,52.5 31.8,49.5 36.2,49.5" fill="var(--fest-blush)" />
          <path d="M34 52.5 L34 55.2 M31 55.2 Q34 57.5 37 55.2" stroke="var(--fest-bunny)" strokeWidth="1.35" strokeLinecap="round" />
          <path d="M18 50 L25 51 M17 54 L25 53.5 M50 50 L43 51 M51 54 L43 53.5" stroke="var(--fest-bunny)" strokeWidth="1" strokeLinecap="round" opacity="0.65" />
          <ellipse cx="22" cy="67.5" rx="5.5" ry="3.6" fill="var(--color-canvas)" stroke="var(--fest-bunny)" strokeWidth="1.5" />
          <ellipse cx="46" cy="67.5" rx="5.5" ry="3.6" fill="var(--color-canvas)" stroke="var(--fest-bunny)" strokeWidth="1.5" />
        </svg>
      )
  }
}

export function Festtage() {
  const choices = useFesttage((state) => state.choices)
  const active = activeFesttag(choices)
  const on = active !== null && !lessMotion()
  const { w, h } = useViewport(on)
  const headerBottom = useHeaderBottom(on)
  const skyTop = headerBottom ?? 0
  const skyH = Math.max(240, h - skyTop)
  const hasSnow = active === 'schnee' || active === 'weihnachten'

  const flakes = useMemo<FlakeItem[]>(() => {
    if (!on || !hasSnow) return []
    const count = flakeCount(w, skyH)
    return Array.from({ length: count }, () => {
      const flake = makeFlake(w, skyH)
      // One fall from above the top to below the bottom, begun somewhere along the way so the sky is full at once.
      const fall = (skyH + 60) / flake.vy
      const along = (flake.y + 30) / (skyH + 60)
      const swing = 1 / flake.freq
      return {
        left: flake.x,
        size: flake.r * 2,
        alpha: flake.alpha,
        fall,
        fallDelay: -along * fall,
        sway: flake.sway / (2 * Math.PI * flake.freq),
        swing: swing / 2,
        swingDelay: -(flake.phase / (2 * Math.PI)) * swing,
      }
    })
  }, [on, hasSnow, w, skyH])

  const confetti = useMemo<ConfettiItem[]>(() => {
    if (!on || active !== 'neujahr') return []
    return buildConfetti(w, skyH)
  }, [on, active, w, skyH])

  const actors = useMemo<ActorSpec[]>(() => {
    if (!on || active === null) return []
    return buildActors(active, w, skyH)
  }, [on, active, w, skyH])

  const sky = useRef<HTMLDivElement>(null)
  const edge = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const behind = sky.current
    const rim = edge.current
    if (!behind || !rim || !on) return undefined
    // Both layers are searched as one: the behind layer holds flakes, confetti and actors, the rim the ornaments.
    const node = {
      querySelectorAll: <E extends Element>(selector: string): E[] => [
        ...Array.from(behind.querySelectorAll<E & Element>(selector)),
        ...Array.from(rim.querySelectorAll<E & Element>(selector)),
      ],
      querySelector: <E extends Element>(selector: string): E | null =>
        behind.querySelector<E & Element>(selector) ?? rim.querySelector<E & Element>(selector),
    }
    const running: Animation[] = []

    node.querySelectorAll<HTMLElement>('[data-flake]').forEach((fall, index) => {
      const flake = flakes[index]
      if (!flake || typeof fall.animate !== 'function') return
      running.push(
        fall.animate(fallAndSway(flake, skyH), {
          duration: flake.fall * 1000,
          delay: flake.fallDelay * 1000,
          iterations: Infinity,
          easing: 'linear',
        }),
      )
    })

    node.querySelectorAll<HTMLElement>('[data-fest-confetti]').forEach((fall, index) => {
      const piece = confetti[index]
      const sway = fall.firstElementChild as HTMLElement | null
      if (!piece || !sway || typeof fall.animate !== 'function' || typeof sway.animate !== 'function') return
      running.push(
        fall.animate(
          [{ transform: 'translate3d(0,-30px,0)' }, { transform: `translate3d(0,${Math.round(skyH + 30)}px,0)` }],
          {
            duration: piece.fall * 1000,
            delay: piece.fallDelay * 1000,
            iterations: Infinity,
            easing: 'linear',
          },
        ),
        sway.animate(
          [
            { transform: `translate3d(${-piece.sway}px,0,0) rotate(0deg) scaleY(1)` },
            { transform: `translate3d(${piece.sway}px,0,0) rotate(${piece.spin}deg) scaleY(0.55)` },
          ],
          {
            duration: piece.swing * 1000,
            delay: piece.swingDelay * 1000,
            iterations: Infinity,
            direction: 'alternate',
            easing: 'ease-in-out',
          },
        ),
      )
    })

    node.querySelectorAll<HTMLElement>('[data-fest-actor-idx]').forEach((el) => {
      const idx = Number(el.dataset.festActorIdx)
      const actor = actors[idx]
      if (!actor || typeof el.animate !== 'function') return
      running.push(el.animate(actor.keyframes, actor.options))
      if (actor.kind === 'bat') {
        const wing = el.querySelector<HTMLElement>('[data-fest-wing]')
        if (wing && typeof wing.animate === 'function') {
          running.push(
            wing.animate([{ transform: 'scale(1,1)' }, { transform: 'scale(1.06,0.68)' }], {
              duration: 280 + actor.variant * 25,
              delay: -(actor.variant * 70),
              iterations: Infinity,
              direction: 'alternate',
              easing: 'ease-in-out',
            }),
          )
        }
      }
    })

    node.querySelectorAll<HTMLElement>('[data-fest-sway]').forEach((el) => {
      if (typeof el.animate !== 'function') return
      const kind = el.dataset.festSway
      if (kind === 'left') {
        running.push(
          el.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(2.2deg)' }], {
            duration: 10500,
            iterations: Infinity,
            direction: 'alternate',
            easing: 'ease-in-out',
          }),
        )
      } else if (kind === 'right') {
        running.push(
          el.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(-2.2deg)' }], {
            duration: 11200,
            delay: -2800,
            iterations: Infinity,
            direction: 'alternate',
            easing: 'ease-in-out',
          }),
        )
      } else if (kind === 'pendulum-l') {
        running.push(
          el.animate([{ transform: 'rotate(-2.4deg)' }, { transform: 'rotate(2.4deg)' }], {
            duration: 8200,
            delay: -1500,
            iterations: Infinity,
            direction: 'alternate',
            easing: 'ease-in-out',
          }),
        )
      } else if (kind === 'pendulum-r') {
        running.push(
          el.animate([{ transform: 'rotate(2.4deg)' }, { transform: 'rotate(-2.4deg)' }], {
            duration: 8800,
            delay: -4100,
            iterations: Infinity,
            direction: 'alternate',
            easing: 'ease-in-out',
          }),
        )
      }
    })

    const spider = node.querySelector<HTMLElement>('[data-fest-decor="spider"]')
    if (spider && typeof spider.animate === 'function') {
      running.push(
        spider.animate(
          [
            { transform: 'translate3d(0,-54px,0) rotate(0deg)' },
            { transform: 'translate3d(0,-8px,0) rotate(1.8deg)' },
            { transform: 'translate3d(0,-28px,0) rotate(-1.8deg)' },
            { transform: 'translate3d(0,-2px,0) rotate(1.2deg)' },
            { transform: 'translate3d(0,-54px,0) rotate(0deg)' },
          ],
          {
            duration: 14500,
            delay: -4200,
            iterations: Infinity,
            easing: 'ease-in-out',
          },
        ),
      )
    }

    const glow = node.querySelector<HTMLElement>('[data-fest-glow]')
    if (glow && typeof glow.animate === 'function') {
      running.push(
        glow.animate([{ opacity: 0.45 }, { opacity: 1 }, { opacity: 0.6 }, { opacity: 0.92 }, { opacity: 0.45 }], {
          duration: 4800,
          iterations: Infinity,
          easing: 'ease-in-out',
        }),
      )
    }

    // A hidden tab holds every animation still. Scrolling does not: a paused WAAPI animation leaves the compositor,
    // and every flake then cost a main-thread style pass per scrolled frame (measured 1.3.7: pausing on scroll took
    // the throttled frame budget from ~1.4 s to ~2.4 s per scroll gesture). Running, they stay on the compositor.
    if (document.hidden) {
      running.forEach((animation) => animation.pause())
    }
    const visibility = () => {
      if (document.hidden) {
        running.forEach((animation) => animation.pause())
      } else {
        running.forEach((animation) => animation.play())
      }
    }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      running.forEach((animation) => animation.cancel())
    }
  }, [on, active, flakes, confetti, actors, skyH])

  if (!on || active === null) return null

  const top = headerBottom !== null ? headerBottom : 'var(--edge-top, 0px)'
  return (
    <>
    {/* Behind the page (1.3.7): the wandering figures (stars, ghosts, bats, sparks, hearts, petals, the bunny, the
        pumpkin, the eggs) pass under every block, heading and button, so they never stand on text — a tinted block
        hides them, the gaps between show them. The shell is `isolate`, so `z-[-1]` is above its canvas and below
        everything in it. */}
    <div
      ref={sky}
      aria-hidden
      data-fest-behind={active}
      className="fest-sky pointer-events-none fixed inset-x-0 bottom-0 z-[-1] overflow-hidden text-ink"
      style={{ top }}
    >
      {actors.map((actor, index) => (
        <span
          key={actor.id}
          data-fest-actor={actor.kind}
          data-fest-actor-idx={index}
          className="fest-actor"
          style={{ width: actor.size, ...actor.style }}
        >
          <span className="fest-tint" style={{ '--fest-a': actor.alpha } as CSSProperties}>
            <ActorSvg actor={actor} />
          </span>
        </span>
      ))}
      {active === 'halloween' ? <PumpkinDecor /> : null}
      {active === 'ostern' ? <EggsDecor /> : null}
    </div>

    {/* Above the page: what hangs from the header's rule, and the flakes and confetti — a few pixels each, they never
        hide a word. */}
    <div
      ref={edge}
      aria-hidden
      data-festtag={active}
      data-snow={hasSnow ? '' : undefined}
      className="fest-sky pointer-events-none fixed inset-x-0 bottom-0 z-[15] overflow-hidden text-ink"
      style={{ top }}
    >
      {hasSnow
        ? flakes.map((flake, index) => (
            <span key={`flake-${index}`} data-flake className="snow-fall" style={{ left: flake.left }}>
              <span
                className="snow-flake"
                style={
                  {
                    width: flake.size,
                    height: flake.size,
                    '--snow-a': flake.alpha,
                  } as CSSProperties
                }
              />
            </span>
          ))
        : null}

      {active === 'neujahr'
        ? confetti.map((piece, index) => (
            <span
              key={`confetti-${index}`}
              data-fest-confetti
              data-fest-actor="confetti"
              className="snow-fall"
              style={{ left: piece.left }}
            >
              <span
                className="fest-tint"
                style={
                  {
                    width: piece.width,
                    height: piece.height,
                    background: piece.color,
                    borderRadius: piece.round ? '999px' : '1px',
                    clipPath: piece.diamond ? 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)' : undefined,
                    '--fest-a': piece.alpha,
                  } as CSSProperties
                }
              />
            </span>
          ))
        : null}

      {active === 'weihnachten' ? (
        <>
          <div
            data-fest-decor="fir-left"
            data-fest-sway="left"
            className="fest-decor left-[var(--edge-left,0px)] top-0 w-[74px] origin-top-left sm:w-[122px] lg:w-[146px]"
            style={{ '--fest-a': 0.54 } as CSSProperties}
          >
            <FirBranchSvg />
          </div>
          <div
            data-fest-decor="fir-right"
            data-fest-sway="right"
            className="fest-decor right-[var(--edge-right,0px)] top-0 w-[74px] origin-top-right sm:w-[122px] lg:w-[146px]"
            style={{ '--fest-a': 0.54 } as CSSProperties}
          >
            <FirBranchSvg right />
          </div>
        </>
      ) : null}

      {active === 'halloween' ? (
        <>
          <div
            data-fest-decor="cobweb-left"
            className="fest-decor left-[var(--edge-left,0px)] top-0 w-[66px] sm:w-[110px] lg:w-[136px]"
            style={{ '--fest-a': 0.42 } as CSSProperties}
          >
            <CobwebSvg />
          </div>
          <div
            data-fest-decor="cobweb-right"
            className="fest-decor right-[var(--edge-right,0px)] top-0 w-[66px] sm:w-[110px] lg:w-[136px]"
            style={{ '--fest-a': 0.42 } as CSSProperties}
          >
            <CobwebSvg right />
          </div>
          <div
            data-fest-decor="spider"
            className="fest-decor right-[calc(32px+var(--edge-right,0px))] top-0 w-[24px] origin-top sm:right-[calc(60px+var(--edge-right,0px))] sm:w-[28px] lg:right-[calc(74px+var(--edge-right,0px))] lg:w-[30px]"
            style={{ '--fest-a': 0.64 } as CSSProperties}
          >
            <SpiderSvg />
          </div>
        </>
      ) : null}

      {active === 'neujahr' ? (
        <>
          <div
            data-fest-decor="garland-left"
            data-fest-sway="left"
            className="fest-decor left-[var(--edge-left,0px)] top-0 w-[74px] origin-top-left sm:w-[124px] lg:w-[152px]"
            style={{ '--fest-a': 0.52 } as CSSProperties}
          >
            <GarlandSvg />
          </div>
          <div
            data-fest-decor="garland-right"
            data-fest-sway="right"
            className="fest-decor right-[var(--edge-right,0px)] top-0 w-[74px] origin-top-right sm:w-[124px] lg:w-[152px]"
            style={{ '--fest-a': 0.52 } as CSSProperties}
          >
            <GarlandSvg right />
          </div>
        </>
      ) : null}

      {active === 'valentin' ? (
        <>
          <div
            data-fest-decor="hearts-left"
            data-fest-sway="left"
            className="fest-decor left-[var(--edge-left,0px)] top-0 w-[66px] origin-top-left sm:w-[112px] lg:w-[132px]"
            style={{ '--fest-a': 0.54 } as CSSProperties}
          >
            <HeartsCornerSvg />
          </div>
          <div
            data-fest-decor="hearts-right"
            data-fest-sway="right"
            className="fest-decor right-[var(--edge-right,0px)] top-0 w-[66px] origin-top-right sm:w-[112px] lg:w-[132px]"
            style={{ '--fest-a': 0.54 } as CSSProperties}
          >
            <HeartsCornerSvg right />
          </div>
        </>
      ) : null}

      {active === 'ostern' ? (
        <>
          <div
            data-fest-decor="branch-left"
            data-fest-sway="left"
            className="fest-decor left-[var(--edge-left,0px)] top-0 w-[74px] origin-top-left sm:w-[124px] lg:w-[150px]"
            style={{ '--fest-a': 0.56 } as CSSProperties}
          >
            <BranchCornerSvg />
          </div>
          <div
            data-fest-decor="branch-right"
            data-fest-sway="right"
            className="fest-decor right-[var(--edge-right,0px)] top-0 w-[74px] origin-top-right sm:w-[124px] lg:w-[150px]"
            style={{ '--fest-a': 0.56 } as CSSProperties}
          >
            <BranchCornerSvg right />
          </div>
        </>
      ) : null}

      {active === 'bundesfeier' ? (
        <>
          <div
            data-fest-decor="lampion-left"
            data-fest-sway="pendulum-l"
            className="fest-decor left-[max(2px,var(--edge-left,0px))] top-0 w-[60px] origin-top sm:left-[max(6px,var(--edge-left,0px))] sm:w-[106px] lg:w-[126px]"
            style={{ '--fest-a': 0.58 } as CSSProperties}
          >
            <LampionSvg />
          </div>
          <div
            data-fest-decor="lampion-right"
            data-fest-sway="pendulum-r"
            className="fest-decor right-[max(2px,var(--edge-right,0px))] top-0 w-[60px] origin-top sm:right-[max(6px,var(--edge-right,0px))] sm:w-[106px] lg:w-[126px]"
            style={{ '--fest-a': 0.58 } as CSSProperties}
          >
            <LampionSvg right />
          </div>
        </>
      ) : null}

    </div>
    </>
  )
}
