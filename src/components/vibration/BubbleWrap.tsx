/**
 * The sheet of bubbles (1.3.18): each one bursts under the finger into a shape, also while it only passes over; when the
 * last is gone the time stands there and a new sheet rolls in. Every bubble is a button — with the keys the arrows
 * walk over the sheet, and Enter or the space bar presses.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { filledShape, shapePath } from '../../lib/shapes'
import type { BurstHandle } from './Burst'

const CELL = 56
const PAD = 14
const seconds = (ms: number) => `${(ms / 1000).toLocaleString('de-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`

export function BubbleWrap({ feel, done, burst, onSaid }: { feel: (power: number) => void; done: () => void; burst: () => BurstHandle | null; onSaid: (text: string) => void }) {
  const stage = useRef<HTMLDivElement>(null)
  const [grid, setGrid] = useState({ columns: 0, rows: 0 })
  const [burstOnes, setBurst] = useState<ReadonlySet<number>>(new Set())
  const [focus, setFocus] = useState(0)
  /** Where the new sheet rolls in from. */
  const [from, setFrom] = useState(0)
  const game = useRef({ gone: new Set<number>(), began: 0, best: 0, timer: 0, held: false })
  const count = grid.columns * grid.rows

  useLayoutEffect(() => {
    const node = stage.current
    if (!node) return undefined
    const measure = () => {
      const columns = Math.max(4, Math.floor((node.clientWidth - 2 * PAD) / CELL))
      const rows = Math.max(3, Math.floor((node.clientHeight - 2 * PAD) / CELL))
      setGrid((was) => {
        if (was.columns === columns && was.rows === rows) return was
        game.current.gone = new Set()
        setBurst(new Set())
        return { columns, rows }
      })
    }
    measure()
    const watcher = new ResizeObserver(measure)
    watcher.observe(node)
    return () => watcher.disconnect()
  }, [])
  useEffect(() => () => window.clearTimeout(game.current.timer), [])

  const middleOf = (index: number) => {
    const node = stage.current
    const width = ((node?.clientWidth ?? 0) - 2 * PAD) / grid.columns
    const height = ((node?.clientHeight ?? 0) - 2 * PAD) / grid.rows
    return { x: PAD + width * ((index % grid.columns) + 0.5), y: PAD + height * (Math.floor(index / grid.columns) + 0.5), reach: Math.min(width, height) / 2 }
  }

  const pop = (index: number) => {
    const it = game.current
    if (index < 0 || index >= count || it.gone.has(index)) return
    if (!it.gone.size) it.began = performance.now()
    it.gone.add(index)
    setBurst(new Set(it.gone))
    feel(0.4 + Math.random() * 0.25)
    const at = middleOf(index)
    burst()?.crumbs(at.x, at.y, 4, 34)
    if (it.gone.size < count) return
    const took = performance.now() - it.began
    const first = !it.best
    const better = first || took < it.best
    if (better) it.best = took
    onSaid(`Alle ${count} in ${seconds(took)}${first ? '' : better ? ' — Bestzeit.' : `, Bestzeit ${seconds(it.best)}`}${first ? '. Geht es schneller?' : ''}`)
    it.timer = window.setTimeout(() => {
      done()
      burst()?.crumbs(at.x, at.y, 20, 150)
      setFrom(index)
      it.gone = new Set()
      it.timer = window.setTimeout(() => setBurst(new Set()), 520)
    }, 180)
  }

  const under = (event: PointerEvent<HTMLDivElement>) => {
    const box = stage.current?.getBoundingClientRect()
    if (!box || !grid.columns) return
    // The browser puts several places into one event; a quick finger would jump over a bubble.
    const places = event.nativeEvent.getCoalescedEvents?.() ?? []
    for (const place of places.length ? places : [event.nativeEvent]) {
      const x = place.clientX - box.left
      const y = place.clientY - box.top
      const column = Math.floor(((x - PAD) / (box.width - 2 * PAD)) * grid.columns)
      const row = Math.floor(((y - PAD) / (box.height - 2 * PAD)) * grid.rows)
      if (column < 0 || column >= grid.columns || row < 0 || row >= grid.rows) continue
      const at = middleOf(row * grid.columns + column)
      if (Math.hypot(at.x - x, at.y - y) < at.reach) pop(row * grid.columns + column)
    }
  }

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: grid.columns, ArrowUp: -grid.columns }[event.key]
    if (!step) return
    event.preventDefault()
    const next = Math.max(0, Math.min(count - 1, focus + step))
    setFocus(next)
    stage.current?.querySelector<HTMLElement>(`[data-bubble="${next}"]`)?.focus()
  }

  return (
    <div
      ref={stage}
      role="group"
      aria-label="Luftpolster"
      data-bubbles={count}
      className="absolute inset-0 grid touch-none select-none"
      style={{ padding: PAD, gridTemplateColumns: `repeat(${Math.max(1, grid.columns)}, 1fr)`, gridTemplateRows: `repeat(${Math.max(1, grid.rows)}, 1fr)` }}
      onPointerDown={(event) => {
        game.current.held = true
        event.currentTarget.setPointerCapture?.(event.pointerId)
        under(event)
      }}
      onPointerMove={(event) => {
        if (game.current.held) under(event)
      }}
      onPointerUp={() => (game.current.held = false)}
      onPointerCancel={() => (game.current.held = false)}
      onKeyDown={keys}
      onContextMenu={(event) => event.preventDefault()}
    >
      {Array.from({ length: count }, (_, index) => {
        const gone = burstOnes.has(index)
        const far = Math.hypot((index % grid.columns) - (from % grid.columns), Math.floor(index / grid.columns) - Math.floor(from / grid.columns))
        return (
          <button
            key={index}
            type="button"
            data-bubble={index}
            data-popped={gone || undefined}
            aria-disabled={gone || undefined}
            tabIndex={index === focus ? 0 : -1}
            aria-label={`Blase ${index + 1}${gone ? ', geplatzt' : ''}`}
            onFocus={() => setFocus(index)}
            // The finger is followed on the sheet; a click with no pointer behind it is a key.
            onClick={(event) => {
              if (event.detail === 0) pop(index)
            }}
            className="relative m-auto grid aspect-square w-[min(100%,64px)] place-items-center rounded-pill"
          >
            <span
              className={`shape-morph absolute inset-[3px] ${gone ? 'scale-[0.72] rotate-[24deg] bg-ink' : 'bg-panel-strong'}`}
              style={{ clipPath: shapePath(gone ? filledShape(index * 5) : 'circle'), transitionDelay: gone ? '0ms' : `${Math.round(far * 32)}ms` }}
            />
            <span aria-hidden className={`absolute top-[20%] left-[22%] h-[14%] w-[24%] -rotate-[32deg] rounded-pill bg-[color-mix(in_oklab,white_78%,var(--color-panel-strong))] transition-opacity duration-150 ${gone ? 'opacity-0' : 'opacity-90'}`} />
          </button>
        )
      })}
    </div>
  )
}
