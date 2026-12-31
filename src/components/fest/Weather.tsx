/**
 * What drifts over the page (1.3.18): snow, confetti, small hearts, petals, embers, leaves — tiny, few, and each one a
 * single Web Animation of `transform` alone, so the compositor moves it and scrolling stays smooth. Never a click is
 * caught, never a word is covered for longer than a blink.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { FesttagId } from '../../lib/festtage'
import { weatherCount } from '../../lib/festScene'
import { shapePath, type ShapeName } from '../../lib/shapes'
import { BLUSH, GOLD, HEART, ICE, LEAF, ORANGE, RED } from './art'

interface Drift {
  x: number
  size: number
  /** Seconds for the whole way, and how far along it begins. */
  seconds: number
  along: number
  sway: number
  swings: number
  phase: number
  turn: number
  up: boolean
  look: number
  alpha: number
}

const RISING: FesttagId[] = ['valentin', 'bundesfeier']

function makeDrift(id: FesttagId, w: number, h: number, index: number): Drift {
  const depth = Math.random()
  const snow = id === 'schnee' || id === 'weihnachten'
  // Every fourth flake is a crystal one can see; the rest are dots far behind it.
  const crystal = snow && index % 4 === 0
  const size = snow ? (crystal ? 9 + depth * 5 : 2.6 + depth * 3.6) : id === 'bundesfeier' ? 3 + depth * 3 : 8 + depth * 5
  const speed = snow ? 16 + depth * 30 : id === 'neujahr' ? 24 + depth * 22 : 16 + depth * 16
  return {
    // Spread over the width instead of left to chance: a dozen thrown dice always pile up somewhere.
    x: ((index + 0.15 + Math.random() * 0.7) / weatherCount(w, h)) * w,
    size,
    seconds: (h + 60) / speed,
    along: Math.random(),
    sway: 8 + Math.random() * 18,
    swings: 3 + Math.floor(Math.random() * 4),
    phase: Math.random() * Math.PI * 2,
    turn: snow ? (crystal ? 180 : 0) : id === 'valentin' ? 0 : (Math.random() < 0.5 ? -1 : 1) * (240 + Math.random() * 360),
    up: RISING.includes(id),
    look: index,
    alpha: 0.5 + depth * 0.4,
  }
}

/** The whole way as one animation: fall (or rise), sway and turn in even steps. */
function way(one: Drift, id: FesttagId, h: number): Keyframe[] {
  const steps = one.swings * 8
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps
    const y = one.up ? h + 30 - t * (h + 60) : -30 + t * (h + 60)
    const x = Math.sin(t * one.swings * 2 * Math.PI + one.phase) * one.sway
    const turn = id === 'valentin' ? Math.sin(t * one.swings * 2 * Math.PI) * 14 : t * one.turn
    // Confetti and leaves tumble: they are seen from the side now and then.
    const flat = id === 'neujahr' || id === 'halloween' ? ` scaleY(${(0.55 + 0.45 * Math.cos(t * one.swings * 4 * Math.PI)).toFixed(2)})` : ''
    return { transform: `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${turn.toFixed(1)}deg)${flat}` }
  })
}

const CONFETTI: ShapeName[] = ['squircle', 'gem', 'cookie4', 'clover']
const CONFETTI_COLOUR = [GOLD, RED, LEAF, BLUSH]

function Look({ id, one }: { id: FesttagId; one: Drift }): ReactNode {
  switch (id) {
    case 'schnee':
    case 'weihnachten':
      return one.look % 4 === 0 ? (
        <svg viewBox="0 0 40 40" className="block size-full">
          <g stroke={ICE} strokeWidth="4" strokeLinecap="round" fill="none">
            {[0, 60, 120].map((turn) => (
              <path key={turn} d="M20 2 V38 M20 9 L14 4 M20 9 L26 4 M20 31 L14 36 M20 31 L26 36" transform={`rotate(${turn} 20 20)`} />
            ))}
          </g>
        </svg>
      ) : (
        <span className="block size-full rounded-full" style={{ background: 'var(--fest-flake)' }} />
      )
    case 'neujahr':
      return <span className="block size-full" style={{ background: CONFETTI_COLOUR[one.look % 4], clipPath: shapePath(CONFETTI[(one.look >> 1) % 4]) }} />
    case 'valentin':
      return (
        <svg viewBox="0 0 40 40" className="block size-full">
          <path d={HEART} fill={one.look % 3 === 0 ? RED : BLUSH} />
        </svg>
      )
    case 'ostern':
      return (
        <svg viewBox="0 0 40 40" className="block size-full">
          <path d="M20 3 C34 10 35 28 20 37 C10 28 8 12 20 3 Z" fill={BLUSH} />
        </svg>
      )
    case 'bundesfeier':
      return <span className="block size-full rounded-full" style={{ background: one.look % 3 === 0 ? GOLD : ORANGE, boxShadow: `0 0 ${Math.round(one.size * 1.6)}px ${one.look % 3 === 0 ? GOLD : ORANGE}` }} />
    case 'halloween':
      return (
        <svg viewBox="0 0 40 40" className="block size-full">
          <path d="M20 2 C30 9 34 18 28 27 L21 32 V38 H19 V32 L12 27 C6 18 10 9 20 2 Z" fill={[ORANGE, GOLD, RED][one.look % 3]} />
        </svg>
      )
  }
}

function useSky(): { w: number; h: number } {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    let timer = 0
    const change = () => {
      window.clearTimeout(timer)
      // Only a real change of shape counts: a phone's bar coming and going moves the height by a few dozen pixels.
      timer = window.setTimeout(() => setSize((old) => (Math.abs(old.w - window.innerWidth) > 40 || Math.abs(old.h - window.innerHeight) > 160 ? { w: window.innerWidth, h: window.innerHeight } : old)), 250)
    }
    window.addEventListener('resize', change)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('resize', change)
    }
  }, [])
  return size
}

/** The lower edge of the sticky header: nothing drifts over the wordmark or the tabs. */
function useHeaderBottom(): number {
  const [bottom, setBottom] = useState(0)
  useLayoutEffect(() => {
    const header = document.querySelector<HTMLElement>('#root > div > header') ?? document.querySelector<HTMLElement>('header.sticky')
    if (!header) return undefined
    const measure = () => setBottom(Math.max(0, Math.floor(header.getBoundingClientRect().height)))
    measure()
    const watcher = new ResizeObserver(measure)
    watcher.observe(header)
    return () => watcher.disconnect()
  }, [])
  return bottom
}

export function FestWeather({ id }: { id: FesttagId }) {
  const { w, h } = useSky()
  const top = useHeaderBottom()
  const sky = Math.max(240, h - top)
  const drifts = useMemo(() => Array.from({ length: weatherCount(w, sky) }, (_, i) => makeDrift(id, w, sky, i)), [id, w, sky])
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = box.current
    if (!node) return undefined
    const running = Array.from(node.children).flatMap((child, i) => {
      const one = drifts[i]
      if (!one || typeof child.animate !== 'function') return []
      return [child.animate(way(one, id, sky), { duration: one.seconds * 1000, delay: -one.along * one.seconds * 1000, iterations: Infinity, easing: 'linear' })]
    })
    // A hidden page holds still. Scrolling does not stop it: a paused animation leaves the compositor and then costs
    // a style pass for every scrolled frame.
    const sight = () => running.forEach((one) => (document.hidden ? one.pause() : one.play()))
    if (document.hidden) sight()
    document.addEventListener('visibilitychange', sight)
    return () => {
      document.removeEventListener('visibilitychange', sight)
      running.forEach((one) => one.cancel())
    }
  }, [drifts, id, sky])
  const snow = id === 'schnee' || id === 'weihnachten'
  return (
    <div ref={box} aria-hidden data-fest-weather={id} data-snow={snow ? '' : undefined} className="fest fest-weather pointer-events-none fixed inset-x-0 bottom-0 z-[15] overflow-hidden" style={{ top }}>
      {drifts.map((one, i) => (
        <span key={i} data-flake className="fest-drift" style={{ left: one.x, width: one.size, height: one.size }}>
          <span className="block size-full" style={{ opacity: one.alpha }}>
            <Look id={id} one={one} />
          </span>
        </span>
      ))}
    </div>
  )
}
