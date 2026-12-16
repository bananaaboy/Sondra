/**
 * Seasonal overlays („Festtage“, extending `Snow` from 1.3.1/1.3.2): one subtle, `pointer-events: none` layer over
 * the sheet (`z-30`, under the reader, player, popovers and dialogs), completely absent when `lessMotion()` holds.
 *
 * Every movement uses Web Animations (`element.animate`) strictly on `transform` (`translate3d` / `scale` / `rotate`
 * with concrete pixel/degree values — never `var()` inside keyframes) and concrete numeric `opacity`, so the
 * compositor moves everything without main-thread frame loops. All running animations pause immediately on `scroll`
 * (resuming 250 ms after the last scroll) and whenever `document.hidden` becomes true.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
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
      const x = px(Math.max(10, Math.min(w - a.size - 10, a.xr * w)))
      const y = px(Math.max(12, Math.min(h - a.size - 12, a.yr * h)))
      actors.push({
        id: `star-${idx}`,
        kind: 'star',
        variant: idx % 2,
        alpha: a.alpha,
        size: a.size,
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
    const waveSpan = Math.min(340, Math.max(120, w * 0.34))
    ghostPlans.forEach((g, idx) => {
      const y = px(Math.max(48, Math.min(h - 90, g.yr * h)))
      const rawStart = g.xr * w
      const clampedStart = g.dir > 0
        ? Math.min(w - waveSpan - g.size - 12, Math.max(12, rawStart))
        : Math.max(waveSpan + 12, Math.min(w - g.size - 12, rawStart))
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
        alpha: g.alpha,
        size: g.size,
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
    const batSpan = Math.min(460, Math.max(180, w * 0.48))
    batPlans.forEach((b, idx) => {
      const y = px(Math.max(24, Math.min(h * 0.34, b.yr * h)))
      const xStart = b.dir > 0 ? px(Math.max(16, w * 0.12)) : px(Math.min(w - b.size - 16, w * 0.88))
      const xEnd = b.dir > 0 ? px(Math.min(w - b.size - 16, xStart + batSpan)) : px(Math.max(16, xStart - batSpan))
      const x1 = px(xStart + (xEnd - xStart) * 0.24)
      const x2 = px(xStart + (xEnd - xStart) * 0.52)
      const x3 = px(xStart + (xEnd - xStart) * 0.78)
      const bank = b.dir > 0 ? -8 : 8
      actors.push({
        id: `bat-${idx}`,
        kind: 'bat',
        variant: idx,
        alpha: b.alpha,
        size: b.size,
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
      { xr: 0.14, yr: 0.22, dur: 21000, delay: -16800, size: 42, alpha: 0.76 },
      { xr: 0.84, yr: 0.24, dur: 25000, delay: -7200, size: 38, alpha: 0.72 },
      { xr: 0.26, yr: 0.44, dur: 28000, delay: -22400, size: 36, alpha: 0.68 },
      { xr: 0.74, yr: 0.42, dur: 23000, delay: -12400, size: 44, alpha: 0.76 },
      { xr: 0.12, yr: 0.64, dur: 29000, delay: -4800, size: 34, alpha: 0.66 },
      { xr: 0.88, yr: 0.61, dur: 24000, delay: -19600, size: 40, alpha: 0.72 },
      { xr: 0.46, yr: 0.18, dur: 31000, delay: -26000, size: 38, alpha: 0.7 },
      { xr: 0.62, yr: 0.28, dur: 26000, delay: -14500, size: 35, alpha: 0.68 },
    ]
    plans.forEach((s, idx) => {
      const x = px(Math.max(12, Math.min(w - s.size - 12, s.xr * w)))
      const y = px(Math.max(36, Math.min(h - s.size - 32, s.yr * h)))
      actors.push({
        id: `spark-${idx}`,
        kind: 'spark',
        variant: idx % 2,
        alpha: s.alpha,
        size: s.size,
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
      const x = px(Math.max(10, Math.min(w - p.size - 10, p.xr * w)))
      const y = px(Math.max(120, Math.min(h - 24, p.yr * h)))
      const dy = Math.min(p.rise, Math.max(90, y - 48))
      actors.push({
        id: `heart-${idx}`,
        kind: 'heart',
        variant: idx % 3,
        alpha: p.alpha,
        size: p.size,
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
      { xr: 0.12, yr: 0.12, dx: 64, dy: 240, dur: 19000, delay: -14600, size: 17, alpha: 0.68 },
      { xr: 0.86, yr: 0.11, dx: -58, dy: 250, dur: 23000, delay: -5400, size: 16, alpha: 0.66 },
      { xr: 0.25, yr: 0.18, dx: 72, dy: 230, dur: 26000, delay: -20200, size: 15, alpha: 0.62 },
      { xr: 0.73, yr: 0.16, dx: -66, dy: 240, dur: 22000, delay: -11800, size: 18, alpha: 0.66 },
      { xr: 0.08, yr: 0.36, dx: 54, dy: 210, dur: 25000, delay: -18600, size: 15, alpha: 0.6 },
      { xr: 0.91, yr: 0.38, dx: -54, dy: 220, dur: 27000, delay: -3200, size: 16, alpha: 0.62 },
      { xr: 0.42, yr: 0.1, dx: 58, dy: 250, dur: 24000, delay: -17200, size: 15, alpha: 0.6 },
      { xr: 0.58, yr: 0.14, dx: -52, dy: 230, dur: 28000, delay: -22400, size: 17, alpha: 0.64 },
      { xr: 0.18, yr: 0.52, dx: 48, dy: 190, dur: 21000, delay: -8900, size: 16, alpha: 0.58 },
      { xr: 0.82, yr: 0.5, dx: -48, dy: 195, dur: 26000, delay: -19500, size: 15, alpha: 0.58 },
    ]
    petalPlans.forEach((p, idx) => {
      const x = px(Math.max(12, Math.min(w - 28, p.xr * w)))
      const y = px(Math.max(16, Math.min(h - 140, p.yr * h)))
      const dy = Math.min(p.dy, Math.max(90, h - y - 24))
      actors.push({
        id: `petal-${idx}`,
        kind: 'petal',
        variant: idx % 2,
        alpha: p.alpha,
        size: p.size,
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

    const bunnySize = w < 640 ? 52 : 64
    actors.push({
      id: 'bunny',
      kind: 'bunny',
      variant: 0,
      alpha: 0.84,
      size: bunnySize,
      style: {
        top: 'auto',
        bottom: 0,
        left: px(Math.max(18, w * 0.055)),
        transformOrigin: '50% 100%',
      },
      keyframes: [
        { offset: 0, opacity: 0, transform: 'translate3d(0,76px,0) scale(0.95) rotate(0deg)' },
        { offset: 0.72, opacity: 0, transform: 'translate3d(0,76px,0) scale(0.95) rotate(0deg)', easing: 'ease-out' },
        { offset: 0.76, opacity: 0.95, transform: 'translate3d(0,14px,0) scale(1) rotate(-1deg)', easing: 'ease-in-out' },
        { offset: 0.81, opacity: 1, transform: 'translate3d(0,2px,0) scale(1) rotate(0deg)', easing: 'ease-in-out' },
        { offset: 0.86, opacity: 1, transform: 'translate3d(0,4px,0) scale(1) rotate(3deg)', easing: 'ease-in-out' },
        { offset: 0.91, opacity: 1, transform: 'translate3d(0,2px,0) scale(1) rotate(-2deg)', easing: 'ease-in-out' },
        { offset: 0.96, opacity: 0.9, transform: 'translate3d(0,18px,0) scale(0.98) rotate(0deg)', easing: 'ease-in' },
        { offset: 1, opacity: 0, transform: 'translate3d(0,76px,0) scale(0.95) rotate(0deg)' },
      ],
      options: { duration: 24000, delay: -18400, iterations: Infinity, fill: 'both' },
    })
  }

  return actors
}

function FirBranchSvg({ right = false }: { right?: boolean }) {
  return (
    <svg viewBox="0 0 148 112" className={`h-auto w-full ${right ? '-scale-x-100' : ''}`} fill="none">
      <path d="M-4 4 C28 16 68 25 118 32" stroke="var(--fest-pine)" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M18 11 C38 28 60 44 86 58" stroke="var(--fest-pine)" strokeWidth="1.35" strokeLinecap="round" />
      <path
        d="M8 6 l8 10 M16 8 l6 12 M28 13 l7 11 M40 16 l6 12 M54 19 l6 12 M68 23 l6 11 M82 26 l6 10 M96 29 l6 9 M110 31 l7 7"
        stroke="var(--fest-pine)"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <path
        d="M14 4 l12 -3 M26 11 l13 -4 M42 15 l13 -4 M58 19 l13 -4 M74 22 l12 -3 M90 26 l12 -3 M105 29 l12 -2"
        stroke="var(--fest-pine)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d="M26 18 l-2 12 M38 27 l-1 12 M52 36 l0 11 M66 45 l2 10 M78 53 l4 9"
        stroke="var(--fest-pine)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <line x1="48" y1="20" x2="48" y2="41" stroke="currentColor" strokeWidth="1" opacity="0.7" />
      <circle cx="48" cy="48" r="7.5" fill="var(--fest-red)" />
      <path d="M45.5 45.2 a3 3 0 0 1 2.2 -1" stroke="#ffffff" strokeWidth="1.1" strokeLinecap="round" opacity="0.65" />
      <line x1="94" y1="29" x2="94" y2="54" stroke="currentColor" strokeWidth="1" opacity="0.7" />
      <circle cx="94" cy="60" r="6.2" fill="var(--fest-gold)" />
      <path d="M92 57.6 a2.5 2.5 0 0 1 1.8 -0.8" stroke="#ffffff" strokeWidth="1" strokeLinecap="round" opacity="0.65" />
      <line x1="72" y1="50" x2="72" y2="66" stroke="currentColor" strokeWidth="1" opacity="0.65" />
      <path d="M72 67 L73.9 72.1 L79 74 L73.9 75.9 L72 81 L70.1 75.9 L65 74 L70.1 72.1 Z" fill="var(--fest-gold)" />
    </svg>
  )
}

function CobwebSvg({ right = false }: { right?: boolean }) {
  return (
    <svg viewBox="0 0 144 144" className={`h-auto w-full ${right ? '-scale-x-100' : ''}`} fill="none" stroke="currentColor">
      <g strokeWidth="1.15" strokeLinecap="round">
        <line x1="0" y1="0" x2="136" y2="18" />
        <line x1="0" y1="0" x2="118" y2="54" />
        <line x1="0" y1="0" x2="88" y2="88" />
        <line x1="0" y1="0" x2="52" y2="118" />
        <line x1="0" y1="0" x2="18" y2="136" />
      </g>
      <g strokeWidth="1.05" opacity="0.85">
        <path d="M28 4 Q23 13 24 11 Q17 20 19 19 Q11 26 4 28" />
        <path d="M56 7 Q46 21 48 22 Q36 36 36 36 Q22 46 20 48 Q12 52 7 56" />
        <path d="M88 12 Q74 34 75 35 Q56 56 56 56 Q34 74 33 75 Q20 82 12 88" />
        <path d="M122 16 Q102 45 104 47 Q77 77 77 77 Q46 102 45 104 Q28 114 16 122" />
      </g>
    </svg>
  )
}

function SpiderSvg() {
  return (
    <svg viewBox="0 0 40 144" className="h-auto w-full" fill="none">
      <line x1="20" y1="0" x2="20" y2="114" stroke="currentColor" strokeWidth="1.1" opacity="0.7" />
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
      className="fest-decor bottom-[max(8px,var(--edge-bottom))] left-[max(14px,2.2vw)] w-[48px] sm:w-[62px]"
      style={{ '--fest-a': 0.72 } as CSSProperties}
    >
      <div className="relative">
        <svg viewBox="0 0 68 58" className="block h-auto w-full" fill="none">
          <path d="M32 14 C31 7 35 4 39 5 C37 8 36 11 36 15" stroke="var(--fest-pine)" strokeWidth="3.2" strokeLinecap="round" />
          <ellipse cx="22" cy="34" rx="14" ry="18" fill="var(--fest-orange)" stroke="var(--fest-bat)" strokeWidth="1.1" />
          <ellipse cx="46" cy="34" rx="14" ry="18" fill="var(--fest-orange)" stroke="var(--fest-bat)" strokeWidth="1.1" />
          <ellipse cx="34" cy="34" rx="13" ry="19" fill="var(--fest-orange)" stroke="var(--fest-bat)" strokeWidth="1.15" />
        </svg>
        <span data-fest-glow className="pointer-events-none absolute inset-0">
          <svg viewBox="0 0 68 58" className="block h-auto w-full" fill="var(--fest-gold)">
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
    <svg viewBox="0 0 156 96" className={`h-auto w-full ${right ? '-scale-x-100' : ''}`} fill="none">
      <path d="M-4 8 Q56 42 148 16" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <polygon points="18,17 28,20 20,34" fill="var(--fest-gold)" />
      <polygon points="44,24 55,26 47,40" fill="var(--fest-red)" />
      <polygon points="72,27 83,27 77,42" fill="var(--fest-pine)" />
      <polygon points="100,25 111,23 106,38" fill="var(--fest-gold)" />
      <polygon points="126,20 137,17 134,32" fill="var(--fest-blush)" />
      <line x1="60" y1="26" x2="60" y2="50" stroke="currentColor" strokeWidth="0.9" opacity="0.7" />
      <path d="M60 51 L62.1 56.9 L68 59 L62.1 61.1 L60 67 L57.9 61.1 L52 59 L57.9 56.9 Z" fill="var(--fest-gold)" />
      <line x1="114" y1="22" x2="114" y2="42" stroke="currentColor" strokeWidth="0.9" opacity="0.7" />
      <path d="M114 43 L115.6 47.4 L120 49 L115.6 50.6 L114 55 L112.4 50.6 L108 49 L112.4 47.4 Z" fill="var(--fest-gold)" />
    </svg>
  )
}

function HeartsCornerSvg({ right = false }: { right?: boolean }) {
  return (
    <svg viewBox="0 0 132 112" className={`h-auto w-full ${right ? '-scale-x-100' : ''}`} fill="none">
      <path d="M-4 10 Q48 36 122 14" stroke="var(--fest-blush)" strokeWidth="1.25" strokeLinecap="round" />
      <line x1="30" y1="21" x2="30" y2="46" stroke="var(--fest-blush)" strokeWidth="1" opacity="0.75" />
      <path
        d="M30 62 C30 62 20 55.6 20 49.4 C20 46.4 22.4 44.3 25.1 44.3 C27 44.3 28.6 45.3 30 46.8 C31.4 45.3 33 44.3 34.9 44.3 C37.6 44.3 40 46.4 40 49.4 C40 55.6 30 62 30 62 Z"
        fill="var(--fest-blush)"
      />
      <line x1="68" y1="24" x2="68" y2="56" stroke="var(--fest-red)" strokeWidth="1" opacity="0.7" />
      <path
        d="M68 76 C68 76 55.5 68 55.5 60.4 C55.5 56.6 58.5 54 61.9 54 C64.2 54 66.2 55.2 68 57.1 C69.8 55.2 71.8 54 74.1 54 C77.5 54 80.5 56.6 80.5 60.4 C80.5 68 68 76 68 76 Z"
        fill="var(--fest-red)"
      />
      <line x1="102" y1="19" x2="102" y2="38" stroke="var(--fest-blush)" strokeWidth="1" opacity="0.75" />
      <path
        d="M102 51 C102 51 94 45.8 94 41 C94 38.6 95.9 37 98.1 37 C99.6 37 100.9 37.8 102 39 C103.1 37.8 104.4 37 105.9 37 C108.1 37 110 38.6 110 41 C110 45.8 102 51 102 51 Z"
        stroke="var(--fest-red)"
        strokeWidth="1.4"
      />
    </svg>
  )
}

function BranchCornerSvg({ right = false }: { right?: boolean }) {
  const blossoms = [
    { cx: 42, cy: 20, r: 10 },
    { cx: 92, cy: 28, r: 9 },
    { cx: 64, cy: 48, r: 8.5 },
  ]
  return (
    <svg viewBox="0 0 152 108" className={`h-auto w-full ${right ? '-scale-x-100' : ''}`} fill="none">
      <path d="M-4 8 C34 16 78 24 134 26" stroke="var(--fest-bunny)" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M32 16 C48 28 60 40 78 52" stroke="var(--fest-bunny)" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M22 14 C20 6 28 3 32 11 Z" fill="var(--fest-pine)" />
      <path d="M68 22 C72 13 80 14 78 22 Z" fill="var(--fest-pine)" />
      <path d="M114 25 C120 17 128 19 124 27 Z" fill="var(--fest-pine)" />
      <path d="M46 30 C39 36 42 44 50 38 Z" fill="var(--fest-pine)" />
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
      className="fest-decor bottom-[max(6px,var(--edge-bottom))] right-[max(14px,2.2vw)] w-[58px] sm:w-[76px]"
      style={{ '--fest-a': 0.72 } as CSSProperties}
    >
      <svg viewBox="0 0 82 56" className="block h-auto w-full" fill="none">
        <g transform="rotate(-10 27 32)">
          <path d="M27 10 C36 10 41 24 41 34 C41 44 35 50 27 50 C19 50 13 44 13 34 C13 24 18 10 27 10 Z" fill="var(--fest-egg-a)" />
          <path d="M15 29 L21 25 L27 29 L33 25 L39 29" stroke="var(--color-canvas)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="21" cy="38" r="1.7" fill="var(--color-canvas)" />
          <circle cx="27" cy="38" r="1.7" fill="var(--color-canvas)" />
          <circle cx="33" cy="38" r="1.7" fill="var(--color-canvas)" />
        </g>
        <g transform="rotate(11 54 33)">
          <path d="M54 11 C62.5 11 67.5 24 67.5 34 C67.5 43.5 61.5 49.5 54 49.5 C46.5 49.5 40.5 43.5 40.5 34 C40.5 24 45.5 11 54 11 Z" fill="var(--fest-egg-b)" />
          <line x1="42" y1="28" x2="66" y2="28" stroke="var(--color-canvas)" strokeWidth="1.6" />
          <line x1="42" y1="36" x2="66" y2="36" stroke="var(--color-canvas)" strokeWidth="1.6" />
          <polygon points="54,29.5 56.5,32 54,34.5 51.5,32" fill="var(--color-canvas)" />
        </g>
        <path
          d="M10 54 C11 46 14 42 15 39 M18 54 C19 47 17 44 16 41 M40 54 C40 46 42 42 44 40 M66 54 C67 47 70 43 72 41"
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
    <svg viewBox="0 0 132 138" className={`h-auto w-full ${right ? '-scale-x-100' : ''}`} fill="none">
      <line x1="42" y1="0" x2="42" y2="26" stroke="currentColor" strokeWidth="1.15" opacity="0.75" />
      <rect x="34" y="25" width="16" height="3.2" rx="1.2" fill="currentColor" opacity="0.7" />
      <rect x="23" y="28" width="38" height="44" rx="15" fill="var(--fest-red)" />
      <path d="M33 29 C30 43 30 57 33 71 M51 29 C54 43 54 57 51 71" stroke="#ffffff" strokeWidth="0.9" opacity="0.25" />
      <path d="M39.5 41.5 h5 v6 h6 v5 h-6 v6 h-5 v-6 h-6 v-5 h6 Z" fill="#ffffff" opacity="0.95" />
      <rect x="34" y="72" width="16" height="3.2" rx="1.2" fill="currentColor" opacity="0.7" />
      <path d="M42 75 L42 90 M39.5 75 L38 87 M44.5 75 L46 87" stroke="var(--fest-gold)" strokeWidth="1.15" strokeLinecap="round" />

      <line x1="94" y1="0" x2="94" y2="44" stroke="currentColor" strokeWidth="1.1" opacity="0.7" />
      <rect x="88" y="43" width="12" height="2.6" rx="1" fill="currentColor" opacity="0.7" />
      <rect x="80" y="45.5" width="28" height="33" rx="11" fill="var(--fest-red)" />
      <path d="M92 55.5 h4 v4.5 h4.5 v4 h-4.5 v4.5 h-4 v-4.5 h-4.5 v-4 h4.5 Z" fill="#ffffff" opacity="0.95" />
      <rect x="88" y="78.5" width="12" height="2.6" rx="1" fill="currentColor" opacity="0.7" />
      <path d="M94 81 L94 92 M92 81 L91 90 M96 81 L97 90" stroke="var(--fest-gold)" strokeWidth="1.05" strokeLinecap="round" />
    </svg>
  )
}

function ActorSvg({ actor }: { actor: ActorSpec }) {
  switch (actor.kind) {
    case 'star':
      return (
        <svg viewBox="0 0 24 24" className="h-auto w-full" fill="none">
          <path d="M12 2 L14.1 9.9 L22 12 L14.1 14.1 L12 22 L9.9 14.1 L2 12 L9.9 9.9 Z" fill="var(--fest-gold)" />
          {actor.variant === 0 ? (
            <path d="M6.5 6.5 L9.2 9.2 M17.5 6.5 L14.8 9.2 M6.5 17.5 L9.2 14.8 M17.5 17.5 L14.8 14.8" stroke="var(--fest-gold)" strokeWidth="1.1" strokeLinecap="round" opacity="0.75" />
          ) : null}
        </svg>
      )
    case 'ghost':
      return (
        <svg viewBox="0 0 44 52" className={`h-auto w-full ${actor.flipX ? '-scale-x-100' : ''}`} fill="none">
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
          <svg viewBox="0 0 56 28" className={`h-auto w-full ${actor.flipX ? '-scale-x-100' : ''}`} fill="var(--fest-bat)">
            <path d="M28 11 L25.5 6.5 L24 11 C19 6 10 5 2 10 C8 13 11 16.5 11 20 C15 17 19 17 22.5 19.5 C24.8 18 26.4 19 28 21.5 C29.6 19 31.2 18 33.5 19.5 C37 17 41 17 45 20 C45 16.5 48 13 54 10 C46 5 37 6 32 11 L30.5 6.5 Z" />
          </svg>
        </span>
      )
    case 'spark':
      return (
        <svg viewBox="0 0 48 48" className="h-auto w-full" fill="none">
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
        <svg viewBox="0 0 28 26" className="h-auto w-full" fill="none">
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
        <svg viewBox="0 0 20 20" className="h-auto w-full" fill="none">
          <path
            d={actor.variant === 0 ? 'M10 2 C14.8 6.4 15 13.2 10 18 C5 13.2 5.2 6.4 10 2 Z' : 'M10 2.5 C15 5 15.5 12.5 10 17.5 C6 13.5 5 7 10 2.5 Z'}
            fill="var(--fest-blush)"
          />
          <path d="M10 6 C10.4 10 10.2 13 10 16" stroke="var(--fest-red)" strokeWidth="0.7" opacity="0.45" strokeLinecap="round" />
        </svg>
      )
    case 'bunny':
      return (
        <svg viewBox="0 0 68 72" className="h-auto w-full" fill="none">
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
            d="M14 68 C13 46 21 30 34 30 C47 30 55 46 54 68 Z"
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
          <ellipse cx="22" cy="65.5" rx="5.5" ry="3.6" fill="var(--color-canvas)" stroke="var(--fest-bunny)" strokeWidth="1.5" />
          <ellipse cx="46" cy="65.5" rx="5.5" ry="3.6" fill="var(--color-canvas)" stroke="var(--fest-bunny)" strokeWidth="1.5" />
        </svg>
      )
  }
}

export function Festtage() {
  const choices = useFesttage((state) => state.choices)
  const active = activeFesttag(choices)
  const on = active !== null && !lessMotion()
  const { w, h } = useViewport(on)
  const hasSnow = active === 'schnee' || active === 'weihnachten'

  const flakes = useMemo<FlakeItem[]>(() => {
    if (!on || !hasSnow) return []
    const count = flakeCount(w, h)
    return Array.from({ length: count }, () => {
      const flake = makeFlake(w, h)
      // One fall from above the top to below the bottom, begun somewhere along the way so the sky is full at once.
      const fall = (h + 60) / flake.vy
      const along = (flake.y + 30) / (h + 60)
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
  }, [on, hasSnow, w, h])

  const confetti = useMemo<ConfettiItem[]>(() => {
    if (!on || active !== 'neujahr') return []
    return buildConfetti(w, h)
  }, [on, active, w, h])

  const actors = useMemo<ActorSpec[]>(() => {
    if (!on || active === null) return []
    return buildActors(active, w, h)
  }, [on, active, w, h])

  const sky = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = sky.current
    if (!node || !on) return undefined
    const running: Animation[] = []

    node.querySelectorAll<HTMLElement>('[data-flake]').forEach((fall, index) => {
      const flake = flakes[index]
      const sway = fall.firstElementChild as HTMLElement | null
      if (!flake || !sway || typeof fall.animate !== 'function' || typeof sway.animate !== 'function') return
      running.push(
        fall.animate(
          [{ transform: 'translate3d(0,-30px,0)' }, { transform: `translate3d(0,${Math.round(h + 30)}px,0)` }],
          {
            duration: flake.fall * 1000,
            delay: flake.fallDelay * 1000,
            iterations: Infinity,
            easing: 'linear',
          },
        ),
        sway.animate(
          [
            { transform: `translate3d(${-flake.sway.toFixed(1)}px,0,0)` },
            { transform: `translate3d(${flake.sway.toFixed(1)}px,0,0)` },
          ],
          {
            duration: flake.swing * 1000,
            delay: flake.swingDelay * 1000,
            iterations: Infinity,
            direction: 'alternate',
            easing: 'ease-in-out',
          },
        ),
      )
    })

    node.querySelectorAll<HTMLElement>('[data-fest-confetti]').forEach((fall, index) => {
      const piece = confetti[index]
      const sway = fall.firstElementChild as HTMLElement | null
      if (!piece || !sway || typeof fall.animate !== 'function' || typeof sway.animate !== 'function') return
      running.push(
        fall.animate(
          [{ transform: 'translate3d(0,-30px,0)' }, { transform: `translate3d(0,${Math.round(h + 30)}px,0)` }],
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

    // While the page scrolls or the tab is hidden, all WAAPI animations hold still so the thread stays idle.
    let still = 0
    let paused = false
    if (document.hidden) {
      running.forEach((animation) => animation.pause())
    }
    const scrolled = () => {
      if (!paused) {
        paused = true
        running.forEach((animation) => animation.pause())
      }
      window.clearTimeout(still)
      still = window.setTimeout(() => {
        paused = false
        if (!document.hidden) running.forEach((animation) => animation.play())
      }, 250)
    }
    const visibility = () => {
      if (document.hidden) {
        running.forEach((animation) => animation.pause())
      } else if (!paused) {
        running.forEach((animation) => animation.play())
      }
    }
    window.addEventListener('scroll', scrolled, { passive: true, capture: true })
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('scroll', scrolled, { capture: true })
      document.removeEventListener('visibilitychange', visibility)
      window.clearTimeout(still)
      running.forEach((animation) => animation.cancel())
    }
  }, [on, active, flakes, confetti, actors, h])

  if (!on || active === null) return null

  return (
    <div
      ref={sky}
      aria-hidden
      data-festtag={active}
      data-snow={active === 'schnee' || active === 'weihnachten' ? '' : undefined}
      className="fest-sky pointer-events-none fixed inset-0 z-30 overflow-hidden text-ink"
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
            className="fest-decor left-[var(--edge-left,0px)] top-[var(--edge-top,0px)] w-[82px] origin-top-left sm:w-[122px] lg:w-[146px]"
            style={{ '--fest-a': 0.54 } as CSSProperties}
          >
            <FirBranchSvg />
          </div>
          <div
            data-fest-decor="fir-right"
            data-fest-sway="right"
            className="fest-decor right-[var(--edge-right,0px)] top-[var(--edge-top,0px)] w-[82px] origin-top-right sm:w-[122px] lg:w-[146px]"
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
            className="fest-decor left-[var(--edge-left,0px)] top-[var(--edge-top,0px)] w-[74px] sm:w-[110px] lg:w-[136px]"
            style={{ '--fest-a': 0.42 } as CSSProperties}
          >
            <CobwebSvg />
          </div>
          <div
            data-fest-decor="cobweb-right"
            className="fest-decor right-[var(--edge-right,0px)] top-[var(--edge-top,0px)] w-[74px] sm:w-[110px] lg:w-[136px]"
            style={{ '--fest-a': 0.42 } as CSSProperties}
          >
            <CobwebSvg right />
          </div>
          <div
            data-fest-decor="spider"
            className="fest-decor right-[42px] top-[var(--edge-top,0px)] w-[24px] origin-top sm:right-[74px] sm:w-[30px]"
            style={{ '--fest-a': 0.64 } as CSSProperties}
          >
            <SpiderSvg />
          </div>
          <PumpkinDecor />
        </>
      ) : null}

      {active === 'neujahr' ? (
        <>
          <div
            data-fest-decor="garland-left"
            data-fest-sway="left"
            className="fest-decor left-[var(--edge-left,0px)] top-[var(--edge-top,0px)] w-[84px] origin-top-left sm:w-[124px] lg:w-[152px]"
            style={{ '--fest-a': 0.52 } as CSSProperties}
          >
            <GarlandSvg />
          </div>
          <div
            data-fest-decor="garland-right"
            data-fest-sway="right"
            className="fest-decor right-[var(--edge-right,0px)] top-[var(--edge-top,0px)] w-[84px] origin-top-right sm:w-[124px] lg:w-[152px]"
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
            className="fest-decor left-[var(--edge-left,0px)] top-[var(--edge-top,0px)] w-[74px] origin-top-left sm:w-[112px] lg:w-[132px]"
            style={{ '--fest-a': 0.54 } as CSSProperties}
          >
            <HeartsCornerSvg />
          </div>
          <div
            data-fest-decor="hearts-right"
            data-fest-sway="right"
            className="fest-decor right-[var(--edge-right,0px)] top-[var(--edge-top,0px)] w-[74px] origin-top-right sm:w-[112px] lg:w-[132px]"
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
            className="fest-decor left-[var(--edge-left,0px)] top-[var(--edge-top,0px)] w-[82px] origin-top-left sm:w-[124px] lg:w-[150px]"
            style={{ '--fest-a': 0.56 } as CSSProperties}
          >
            <BranchCornerSvg />
          </div>
          <div
            data-fest-decor="branch-right"
            data-fest-sway="right"
            className="fest-decor right-[var(--edge-right,0px)] top-[var(--edge-top,0px)] w-[82px] origin-top-right sm:w-[124px] lg:w-[150px]"
            style={{ '--fest-a': 0.56 } as CSSProperties}
          >
            <BranchCornerSvg right />
          </div>
          <EggsDecor />
        </>
      ) : null}

      {active === 'bundesfeier' ? (
        <>
          <div
            data-fest-decor="lampion-left"
            data-fest-sway="pendulum-l"
            className="fest-decor left-[max(6px,var(--edge-left,0px))] top-[var(--edge-top,0px)] w-[76px] origin-top sm:w-[108px] lg:w-[128px]"
            style={{ '--fest-a': 0.58 } as CSSProperties}
          >
            <LampionSvg />
          </div>
          <div
            data-fest-decor="lampion-right"
            data-fest-sway="pendulum-r"
            className="fest-decor right-[max(6px,var(--edge-right,0px))] top-[var(--edge-top,0px)] w-[76px] origin-top sm:w-[108px] lg:w-[128px]"
            style={{ '--fest-a': 0.58 } as CSSProperties}
          >
            <LampionSvg right />
          </div>
        </>
      ) : null}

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
    </div>
  )
}
