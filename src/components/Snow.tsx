/**
 * The flakes of December (`lib/snow.ts`): one layer over the page, under every overlay (z 30: the reader, the full
 * player, popovers and dialogs lie above), `pointer-events: none`, nothing for a device that asks for less motion.
 *
 * 1.3.2 („auf Handy und Web langsamer … schneller, aber gleich aussehen“): every flake is a small round element that
 * falls and sways by animations of `transform` alone, with every value in pixels (Web Animations; a `var()` in a keyframe
 * made Chromium restyle every flake on every frame) — the compositor moves them, the page's own thread does nothing
 * per frame. Until 1.3.1 a canvas the size of the window was cleared and drawn thirty times a second; on a throttled
 * phone that cost half of the main thread (measured: 50 % against 9 % without snow). The look is the same: the same
 * flakes (`makeFlake`), the same speeds, the same faint ink, a little fainter on paper than on the dark page.
 * A hidden page runs no animation at all, and the flakes hold still while the page scrolls (1.3.4).
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { flakeCount, lessMotion, makeFlake, snowing, useSnow } from '../lib/snow'

function useViewport(on: boolean): { w: number; h: number } {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    if (!on) return undefined
    let timer = 0
    const change = () => {
      window.clearTimeout(timer)
      // Only a real change of shape counts (a phone's bar coming and going changes the height by a few dozen pixels).
      timer = window.setTimeout(() => {
        setSize((old) => (Math.abs(old.w - window.innerWidth) > 40 || Math.abs(old.h - window.innerHeight) > 160 ? { w: window.innerWidth, h: window.innerHeight } : old))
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

export function Snow() {
  const choice = useSnow((state) => state.choice)
  const on = snowing(choice) && !lessMotion()
  const { w, h } = useViewport(on)
  const flakes = useMemo(() => {
    if (!on) return []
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
  }, [on, w, h])

  const sky = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = sky.current
    if (!node) return undefined
    const running: Animation[] = []
    node.querySelectorAll<HTMLElement>('[data-flake]').forEach((fall, index) => {
      const flake = flakes[index]
      const sway = fall.firstElementChild as HTMLElement | null
      if (!flake || !sway || typeof fall.animate !== 'function') return
      running.push(
        fall.animate([{ transform: 'translate3d(0,-30px,0)' }, { transform: `translate3d(0,${Math.round(h + 30)}px,0)` }], {
          duration: flake.fall * 1000,
          delay: flake.fallDelay * 1000,
          iterations: Infinity,
          easing: 'linear',
        }),
        sway.animate([{ transform: `translate3d(${-flake.sway.toFixed(1)}px,0,0)` }, { transform: `translate3d(${flake.sway.toFixed(1)}px,0,0)` }], {
          duration: flake.swing * 1000,
          delay: flake.swingDelay * 1000,
          iterations: Infinity,
          direction: 'alternate',
          easing: 'ease-in-out',
        }),
      )
    })
    // While the page scrolls the flakes hold still: their animations still cost the page's own thread a style pass
    // per frame (measured, 1.3.4: with snow a scrolled frame on a throttled phone took 20–30 ms longer), and a list
    // that scrolls wants every millisecond. They go on from where they stood a quarter second after the last scroll.
    let still = 0
    let paused = false
    const scrolled = () => {
      if (!paused) {
        paused = true
        running.forEach((animation) => animation.pause())
      }
      window.clearTimeout(still)
      still = window.setTimeout(() => {
        paused = false
        running.forEach((animation) => animation.play())
      }, 250)
    }
    window.addEventListener('scroll', scrolled, { passive: true, capture: true })
    return () => {
      window.removeEventListener('scroll', scrolled, { capture: true })
      window.clearTimeout(still)
      running.forEach((animation) => animation.cancel())
    }
  }, [flakes, h])

  if (!on) return null
  return (
    <div ref={sky} aria-hidden data-snow className="snow-sky pointer-events-none fixed inset-0 z-30 overflow-hidden text-ink">
      {flakes.map((flake, index) => (
        <span key={index} data-flake className="snow-fall" style={{ left: flake.left }}>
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
      ))}
    </div>
  )
}
