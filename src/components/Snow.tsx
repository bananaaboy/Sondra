/**
 * The flakes of December (`lib/snow.ts`): one canvas over the page, under every overlay (z 30: the reader, the full
 * player, popovers and dialogs lie above), `pointer-events: none`. About 30 frames a second, nothing while the page is
 * hidden, nothing for a device that asks for less motion. The colour is the theme's ink, faint — snow that can be seen
 * on paper as well as on the dark page.
 */
import { useEffect, useRef } from 'react'
import { flakeCount, lessMotion, makeFlake, snowing, stepFlake, useSnow, type Flake } from '../lib/snow'

const isDark = () => {
  const set = document.documentElement.getAttribute('data-theme')
  return set ? set === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
}

export function Snow() {
  const choice = useSnow((state) => state.choice)
  const ref = useRef<HTMLCanvasElement>(null)
  const on = snowing(choice) && !lessMotion()

  useEffect(() => {
    const canvas = ref.current
    if (!on || !canvas) return
    const context = canvas.getContext('2d')
    if (!context) return
    let flakes: Flake[] = []
    let w = 0
    let h = 0
    let color = 'rgb(120,120,120)'
    let dark = false
    const size = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      w = window.innerWidth
      h = window.innerHeight
      canvas.width = Math.round(w * ratio)
      canvas.height = Math.round(h * ratio)
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      const wanted = flakeCount(w, h)
      flakes = flakes.filter((flake) => flake.x < w).slice(0, wanted)
      while (flakes.length < wanted) flakes.push(makeFlake(w, h))
      color = getComputedStyle(canvas).color || color
      dark = isDark()
    }
    size()
    let frame = 0
    let last = performance.now()
    let start = last
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw)
      if (now - last < 32) return
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const t = (now - start) / 1000
      context.clearRect(0, 0, w, h)
      context.fillStyle = color
      for (let index = 0; index < flakes.length; index += 1) {
        const flake = stepFlake(flakes[index], dt, t, w, h)
        flakes[index] = flake
        context.globalAlpha = flake.alpha * (dark ? 0.55 : 0.3)
        context.beginPath()
        context.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2)
        context.fill()
      }
    }
    const visible = () => {
      cancelAnimationFrame(frame)
      if (document.visibilityState === 'visible') {
        last = performance.now()
        start = last
        frame = requestAnimationFrame(draw)
      }
    }
    const theme = new MutationObserver(() => {
      color = getComputedStyle(canvas).color || color
      dark = isDark()
    })
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] })
    window.addEventListener('resize', size)
    document.addEventListener('visibilitychange', visible)
    visible()
    return () => {
      cancelAnimationFrame(frame)
      theme.disconnect()
      window.removeEventListener('resize', size)
      document.removeEventListener('visibilitychange', visible)
      context.clearRect(0, 0, w, h)
    }
  }, [on])

  if (!on) return null
  return <canvas ref={ref} aria-hidden data-snow className="pointer-events-none fixed inset-0 z-30 h-full w-full text-ink" />
}
