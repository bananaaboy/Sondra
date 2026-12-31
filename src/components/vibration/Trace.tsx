/**
 * What was felt, written down as it comes (1.3.18): a strip that runs like a seismograph, one stroke per knock as tall as
 * it was hard, and beside it how many there were and the hardest. Drawn on one canvas, and only while a stroke is on it.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { calm } from '../../lib/motion'

export interface TraceHandle {
  note: (power: number) => void
}

const SPAN = 4200

export const Trace = forwardRef<TraceHandle>(function Trace(_, handle) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const count = useRef<HTMLSpanElement>(null)
  const most = useRef<HTMLSpanElement>(null)
  const kept = useRef<{ marks: { at: number; power: number }[]; frame: number; count: number; most: number }>({ marks: [], frame: 0, count: 0, most: 0 })

  const draw = () => {
    const state = kept.current
    state.frame = 0
    const node = canvas.current
    const pen = node?.getContext('2d')
    if (!node || !pen) return
    const width = node.clientWidth
    const height = node.clientHeight
    const ratio = Math.min(3, window.devicePixelRatio || 1)
    if (node.width !== Math.round(width * ratio) || node.height !== Math.round(height * ratio)) {
      node.width = Math.round(width * ratio)
      node.height = Math.round(height * ratio)
    }
    pen.setTransform(ratio, 0, 0, ratio, 0, 0)
    pen.clearRect(0, 0, width, height)
    pen.fillStyle = getComputedStyle(node).color
    const now = performance.now()
    const still = calm()
    const middle = height / 2
    pen.globalAlpha = 0.28
    pen.fillRect(0, middle - 1, width, 2)
    state.marks = still ? state.marks.slice(-Math.floor(width / 9)) : state.marks.filter((mark) => now - mark.at < SPAN)
    state.marks.forEach((mark, index) => {
      const age = still ? (state.marks.length - 1 - index) * 9 : ((now - mark.at) / SPAN) * width
      // A stroke shoots up and settles; at the far end it fades.
      const grown = still ? 1 : Math.min(1, (now - mark.at) / 70)
      const tall = Math.max(5, (height - 4) * mark.power * (0.4 + 0.6 * grown))
      const x = width - 4 - age
      pen.globalAlpha = still ? 1 : Math.max(0, Math.min(1, x / 60))
      pen.beginPath()
      pen.roundRect(x - 2, middle - tall / 2, 4, tall, 2)
      pen.fill()
    })
    pen.globalAlpha = 1
    if (!still && state.marks.length) state.frame = requestAnimationFrame(draw)
  }

  useImperativeHandle(handle, () => ({
    note(power) {
      const state = kept.current
      const now = performance.now()
      const last = state.marks.at(-1)
      // Two in the same moment are one stroke, the taller one.
      if (last && now - last.at < 40) {
        if (power <= last.power) return
        last.power = power
      } else {
        state.marks.push({ at: now, power })
        state.count += 1
      }
      state.most = Math.max(state.most, power)
      if (count.current) count.current.textContent = String(state.count)
      if (most.current) most.current.textContent = `${Math.round(state.most * 100)} %`
      if (!state.frame) state.frame = requestAnimationFrame(draw)
    },
  }))

  useEffect(() => {
    const state = kept.current
    const redraw = () => {
      if (!state.frame) state.frame = requestAnimationFrame(draw)
    }
    redraw()
    const watcher = new ResizeObserver(redraw)
    if (canvas.current) watcher.observe(canvas.current)
    return () => {
      watcher.disconnect()
      cancelAnimationFrame(state.frame)
      state.frame = 0
    }
  }, [])

  return (
    <div className="flex items-center gap-[14px]" data-play-trace>
      <canvas ref={canvas} aria-hidden className="h-[44px] min-w-0 flex-1 text-ink" />
      <dl className="m-0 grid shrink-0 grid-cols-[auto_auto] gap-x-[8px] text-small leading-[1.4]">
        <dt className="text-prose">Stösse</dt>
        <dd className="m-0 text-right font-value text-ink" data-play-count>
          <span ref={count}>0</span>
        </dd>
        <dt className="text-prose">Stärkster</dt>
        <dd className="m-0 min-w-[5ch] text-right font-value text-ink">
          <span ref={most}>–</span>
        </dd>
      </dl>
    </div>
  )
})
