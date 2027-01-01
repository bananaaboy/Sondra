/**
 * How the decorations move (new in 1.3.19). Each thing that moves has one animation of `transform` or `opacity` alone,
 * long enough that it seldom starts over: with CSS every swing was a round of its own, and each round woke the page —
 * a garland of eighteen pennants kept a phone's main thread a quarter busy while nobody touched anything.
 *
 * Every gait is a function of time, so a thing that rests (`lib/pageRest.ts`) is set down exactly where it was, with no
 * animation left behind, and goes on from there.
 */
import { useEffect, type RefObject } from 'react'
import { onPageRest, pageRests } from '../../lib/pageRest'

export interface Gait {
  prop: 'transform' | 'opacity'
  /** One whole run in milliseconds, and how finely it is drawn. */
  ms: number
  steps: number
  at: (t: number) => string
}

const TAU = Math.PI * 2
/** A round of `seconds`, strung together to a run of about half a minute. */
const round = (seconds: number, perRound: number): { ms: number; steps: number; rounds: number } => {
  const rounds = Math.max(1, Math.round(32 / seconds))
  return { ms: rounds * seconds * 1000, steps: rounds * perRound, rounds }
}
/** A pendulum: from `a` to `b` and back. */
const sway = (seconds: number, draw: (k: number) => string): Gait => {
  const { ms, steps, rounds } = round(seconds, 12)
  return { prop: 'transform', ms, steps, at: (t) => draw(0.5 - 0.5 * Math.cos(t * rounds * TAU)) }
}
const lit = (seconds: number, draw: (phase: number) => number): Gait => {
  const { ms, steps, rounds } = round(seconds, 8)
  return { prop: 'opacity', ms, steps, at: (t) => draw((t * rounds) % 1).toFixed(3) }
}
const mix = (a: number, b: number, k: number) => a + (b - a) * k
const ease = (k: number) => 0.5 - 0.5 * Math.cos(Math.min(1, Math.max(0, k)) * Math.PI)
/** Through marks `[time, value]`, gently from one to the next. */
const through = (marks: [number, number][], t: number): number => {
  const next = marks.findIndex(([at]) => at >= t)
  if (next <= 0) return marks[next === 0 ? 0 : marks.length - 1][1]
  const [[t0, v0], [t1, v1]] = [marks[next - 1], marks[next]]
  return mix(v0, v1, ease((t - t0) / (t1 - t0)))
}

const SWINGS: [number, number, number][] = [
  [6.8, -3.2, 3.2],
  [8.6, 2.2, -2.6],
  [7.8, -4.4, 3.6],
]

/** `wide` is the width of the band, for what crosses it. */
export function gait(name: string, wide: number): Gait | null {
  const [kind, number] = name.split(':')
  const n = Number(number ?? 0)
  switch (kind) {
    case 'swing': {
      const [seconds, a, b] = SWINGS[n % SWINGS.length]
      return sway(seconds, (k) => `rotate(${mix(a, b, k).toFixed(2)}deg)`)
    }
    case 'turn':
      return sway(22, (k) => `rotate(${mix(-24, 24, k).toFixed(1)}deg)`)
    case 'flutter':
      return sway(5.2, (k) => `scaleY(${mix(1, 0.9, k).toFixed(3)}) skewX(${mix(-3, 5, k).toFixed(2)}deg)`)
    case 'float':
      return sway(7.2, (k) => `translateY(${mix(-2, -13, k).toFixed(1)}px) rotate(${mix(-1.5, 2, k).toFixed(2)}deg)`)
    case 'flame': {
      const { ms, steps, rounds } = round(1.7, 8)
      return {
        prop: 'transform',
        ms,
        steps,
        at: (t) => {
          const p = t * rounds * TAU
          return `scale(${(1 + 0.025 * Math.sin(p + 2)).toFixed(3)}, ${(1.01 + 0.04 * Math.sin(p)).toFixed(3)}) skewX(${(1.6 * Math.sin(p * 2 + 1)).toFixed(2)}deg)`
        },
      }
    }
    case 'ears':
      return { prop: 'transform', ms: 14_000, steps: 70, at: (t) => `rotate(${through([[0, 0], [0.86, 0], [0.89, -5], [0.92, 4], [0.95, -3], [0.98, 0], [1, 0]], (t * 2) % 1).toFixed(2)}deg)` }
    case 'twinkle':
      return lit(3.3, (p) => 0.625 + 0.375 * Math.cos(p * TAU))
    case 'glow':
      return lit(4.2, (p) => through([[0, 1], [0.3, 0.72], [0.46, 0.95], [0.7, 0.62], [1, 1]], p))
    case 'spider':
      // Percent of its own height: it lets itself down, waits, and climbs up again.
      return { prop: 'transform', ms: 15_000, steps: 40, at: (t) => `translateY(${through([[0, -14], [0.45, 22], [0.6, 22], [1, -14]], t).toFixed(2)}%)` }
    case 'fly': {
      const across = (t: number) => (n === 0 ? mix(-60, wide + 60, t) : mix(wide + 60, -60, t))
      const share = n === 0 ? 0.36 : 0.42
      return {
        prop: 'transform',
        ms: n === 0 ? 21_000 : 27_000,
        steps: 56,
        at: (t) => {
          const way = Math.min(1, t / share)
          return `translate(${across(way).toFixed(1)}px, ${(Math.sin(way * 3 * TAU) * 10).toFixed(1)}px) rotate(${(Math.sin(way * 3 * TAU + 1) * 7).toFixed(1)}deg)`
        },
      }
    }
    case 'wing':
      return { prop: 'transform', ms: 6_240, steps: 96, at: (t) => `scaleY(${(0.775 + 0.225 * Math.cos(t * 12 * TAU)).toFixed(3)})` }
    default:
      return null
  }
}

interface Mover {
  node: HTMLElement | SVGElement
  gait: Gait
  /** Where in its run it begins, 0–1. */
  from: number
}

/** Moves them until the answer is called; they rest whenever the page does. */
export function keepMoving(movers: Mover[]): () => void {
  const things = movers.flatMap(({ node, gait: one, from }) => {
    if (typeof node.animate !== 'function') return []
    const frames = Array.from({ length: one.steps + 1 }, (_, i): Keyframe => ({ [one.prop]: one.at(i / one.steps) }))
    const run = node.animate(frames, { duration: one.ms, iterations: Infinity })
    run.cancel()
    return [{ node, one, run, time: (((from % 1) + 1) % 1) * one.ms }]
  })
  let going = false
  const look = () => {
    const go = !pageRests()
    if (go === going) return
    going = go
    for (const thing of things) {
      if (go) {
        thing.run.play()
        thing.run.currentTime = thing.time
      } else {
        thing.time = Number(thing.run.currentTime ?? thing.time) % thing.one.ms
        thing.node.style[thing.one.prop] = thing.one.at(thing.time / thing.one.ms)
        thing.run.cancel()
      }
    }
  }
  // Until it may move it already stands where it will begin.
  for (const thing of things) thing.node.style[thing.one.prop] = thing.one.at(thing.time / thing.one.ms)
  look()
  const off = onPageRest(look)
  return () => {
    off()
    for (const thing of things) thing.run.cancel()
  }
}

/** Everything in `box` that carries `data-go` (`swing:1`) moves while `on`; `data-go-from` says where it begins. */
export function useGaits(box: RefObject<HTMLElement | null>, on: boolean, drawn: unknown): void {
  useEffect(() => {
    const node = box.current
    if (!node || !on) return undefined
    const movers = [...node.querySelectorAll<HTMLElement>('[data-go]')].flatMap((one) => {
      const found = gait(one.dataset.go ?? '', node.clientWidth)
      return found ? [{ node: one, gait: found, from: Number(one.dataset.goFrom ?? 0) }] : []
    })
    return keepMoving(movers)
  }, [box, on, drawn])
}
