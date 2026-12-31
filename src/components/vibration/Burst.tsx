/**
 * Little shapes and rings that fly off a place (1.3.18). A fixed handful of nodes, used in turn: a shower of knocks
 * makes no new ones. Only `transform` and `opacity` move, so the compositor carries them; with less motion asked for
 * nothing flies at all.
 */
import { forwardRef, useImperativeHandle, useRef } from 'react'
import { calm } from '../../lib/motion'
import { shapePath, type ShapeName } from '../../lib/shapes'

export interface BurstHandle {
  /** A ring that opens at a place, as wide as the knock was hard. */
  ring: (x: number, y: number, power: number) => void
  /** Shapes thrown off a place. */
  crumbs: (x: number, y: number, count: number, reach: number) => void
}

const RINGS = 8
const CRUMBS = 28
const CRUMB_SHAPES: ShapeName[] = ['cookie4', 'flower', 'gem', 'clover', 'cookie7', 'squircle', 'burst']

export const Burst = forwardRef<BurstHandle>(function Burst(_, handle) {
  const rings = useRef<(HTMLSpanElement | null)[]>([])
  const crumbs = useRef<(HTMLSpanElement | null)[]>([])
  const next = useRef({ ring: 0, crumb: 0 })

  useImperativeHandle(handle, () => ({
    ring(x, y, power) {
      const node = rings.current[next.current.ring++ % RINGS]
      if (!node?.animate || calm()) return
      const at = `translate3d(${x - 40}px, ${y - 40}px, 0)`
      node.animate(
        [
          { transform: `${at} scale(0.15)`, opacity: 0.25 + 0.5 * power },
          { transform: `${at} scale(${0.6 + power})`, opacity: 0 },
        ],
        { duration: 360 + 260 * power, easing: 'cubic-bezier(0.16, 0.9, 0.3, 1)' },
      )
    },
    crumbs(x, y, count, reach) {
      if (calm()) return
      const turn = Math.random() * Math.PI * 2
      for (let n = 0; n < count; n += 1) {
        const node = crumbs.current[next.current.crumb++ % CRUMBS]
        if (!node?.animate) return
        const angle = turn + (n / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.5
        const far = reach * (0.55 + Math.random() * 0.45)
        const size = 0.6 + Math.random() * 0.8
        const from = `translate3d(${x - 6}px, ${y - 6}px, 0)`
        const to = `translate3d(${x - 6 + Math.cos(angle) * far}px, ${y - 6 + Math.sin(angle) * far}px, 0)`
        const fallen = `translate3d(${x - 6 + Math.cos(angle) * far * 1.15}px, ${y - 6 + Math.sin(angle) * far * 1.15 + reach * 0.35}px, 0)`
        const spin = (Math.random() - 0.5) * 540
        node.animate(
          [
            { transform: `${from} rotate(0deg) scale(${size})`, opacity: 1, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)' },
            { offset: 0.55, transform: `${to} rotate(${spin * 0.7}deg) scale(${size})`, opacity: 1, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
            { transform: `${fallen} rotate(${spin}deg) scale(${size * 0.4})`, opacity: 0 },
          ],
          { duration: 620 + reach * 2.6 + Math.random() * 180 },
        )
      }
    },
  }))

  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {Array.from({ length: RINGS }, (_, n) => (
        <span key={`r${n}`} ref={(node) => void (rings.current[n] = node)} className="absolute top-0 left-0 size-[80px] rounded-pill border-[3px] border-ink opacity-0" />
      ))}
      {Array.from({ length: CRUMBS }, (_, n) => (
        <span key={`c${n}`} ref={(node) => void (crumbs.current[n] = node)} className="absolute top-0 left-0 size-[12px] opacity-0">
          <span className={`block size-full ${n % 3 === 1 ? 'bg-[color-mix(in_oklab,var(--color-ink)_58%,var(--color-panel-mid))]' : 'bg-ink'}`} style={{ clipPath: shapePath(CRUMB_SHAPES[n % CRUMB_SHAPES.length]) }} />
        </span>
      ))}
    </span>
  )
})
