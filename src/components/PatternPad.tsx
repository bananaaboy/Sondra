/**
 * Drawing an unlock pattern (1.3.9): nine shapes, joined by a finger, a pen or a mouse; lifting it hands the pattern
 * over. Without drawing it works too — tapping the dots one after the other, or the keys 1–9, then „Fertig“. A touched
 * dot turns into a shape of its own, as the keys of `PinPad` do. The rules are in `lib/lockPattern.ts`.
 */
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { haptic } from '../lib/haptics'
import { PATTERN_MIN, dotAt, dotPlace, extendPattern, strokePattern } from '../lib/lockPattern'
import { filledShape, shapePath } from '../lib/shapes'

const DOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9]
const ROW = ['oben', 'Mitte', 'unten']
const COLUMN = ['links', 'Mitte', 'rechts']
const placeName = (dot: number) => (dot === 5 ? 'in der Mitte' : `${ROW[Math.floor((dot - 1) / 3)]} ${COLUMN[(dot - 1) % 3]}`)

export function PatternPad({
  value,
  onChange,
  onSubmit,
  disabled,
  wrong,
  opening,
  label,
  min = PATTERN_MIN,
}: {
  value: string
  onChange: (next: string) => void
  onSubmit: (pattern: string) => void
  disabled?: boolean
  wrong?: boolean
  opening?: boolean
  label: string
  /** The fewest dots taken: a new pattern needs more than one that is already set. */
  min?: number
}) {
  const pad = useRef<HTMLDivElement>(null)
  const tail = useRef<SVGLineElement>(null)
  const path = useRef(value)
  path.current = value
  /** The stroke in progress: where it is, and how long the pattern was as it began. */
  const stroke = useRef<{ x: number; y: number; began: number } | null>(null)
  const [short, setShort] = useState(false)
  const [shakes, setShakes] = useState(0)
  useEffect(() => {
    if (wrong) setShakes((count) => count + 1)
  }, [wrong])
  const off = Boolean(disabled || opening)

  const take = (next: string) => {
    if (next === path.current) return
    haptic('tap')
    path.current = next
    setShort(false)
    onChange(next)
  }
  const drawTail = (to: { x: number; y: number } | null) => {
    const line = tail.current
    if (!line) return
    const last = Number(path.current.at(-1) ?? 0)
    if (!to || !last) return void line.setAttribute('visibility', 'hidden')
    const from = dotPlace(last)
    line.setAttribute('x1', String(from.x))
    line.setAttribute('y1', String(from.y))
    line.setAttribute('x2', String(to.x))
    line.setAttribute('y2', String(to.y))
    line.setAttribute('visibility', 'visible')
  }
  const pointOf = (event: { clientX: number; clientY: number }) => {
    const box = pad.current!.getBoundingClientRect()
    return { x: ((event.clientX - box.left) / box.width) * 300, y: ((event.clientY - box.top) / box.height) * 300 }
  }

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (off || !event.isPrimary || event.button !== 0) return
    const point = pointOf(event)
    event.currentTarget.setPointerCapture(event.pointerId)
    const dot = dotAt(point.x, point.y, 46)
    stroke.current = { ...point, began: path.current.length }
    if (dot) take(extendPattern(path.current, dot))
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const now = stroke.current
    if (!now || off) return
    const to = pointOf(event)
    take(strokePattern(path.current, now, to))
    stroke.current = { ...to, began: now.began }
    drawTail(to)
  }
  const up = () => {
    const now = stroke.current
    stroke.current = null
    drawTail(null)
    // A single dot touched is a tap: the pattern goes on with the next one, and „Fertig“ ends it.
    if (!now || off || path.current.length - now.began <= 1) return
    done()
  }
  const done = () => {
    if (off || !path.current) return
    if (path.current.length >= min) return onSubmit(path.current)
    haptic('error')
    setShort(true)
    setShakes((count) => count + 1)
    path.current = ''
    onChange('')
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (off || event.metaKey || event.ctrlKey || event.altKey || (target && /^(input|textarea|select)$/i.test(target.tagName))) return
      if (/^[1-9]$/.test(event.key)) (event.preventDefault(), take(extendPattern(path.current, Number(event.key))))
      else if (event.key === 'Backspace' && path.current) (event.preventDefault(), onChange(path.current.slice(0, -1)))
      else if (event.key === 'Enter' && path.current && !target?.closest('button, a')) (event.preventDefault(), done())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="flex w-full flex-col items-center gap-[14px]" data-pattern-pad>
      <div
        key={shakes}
        ref={pad}
        role="group"
        aria-label={label}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => ((stroke.current = null), drawTail(null), onChange(''))}
        onContextMenu={(event) => event.preventDefault()}
        className={`pin-pattern relative aspect-square select-none ${shakes ? 'pin-shake' : ''} ${off ? 'opacity-60' : ''}`}
        style={{ touchAction: 'none' }}
      >
        <svg viewBox="0 0 300 300" aria-hidden className="pointer-events-none absolute inset-0 size-full text-ink" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
          <polyline points={[...value].map((dot) => `${dotPlace(Number(dot)).x},${dotPlace(Number(dot)).y}`).join(' ')} />
          <line ref={tail} visibility="hidden" opacity="0.5" />
        </svg>
        {DOTS.map((dot) => {
          const index = value.indexOf(String(dot))
          const on = index >= 0
          const place = dotPlace(dot)
          return (
            <button
              key={dot}
              type="button"
              disabled={off}
              aria-label={`Punkt ${dot}, ${placeName(dot)}`}
              aria-pressed={on}
              data-dot={dot}
              // A press with a pointer is the pad's; this is a screen reader or the keyboard.
              onClick={(event) => event.detail === 0 && take(extendPattern(path.current, dot))}
              className="absolute grid size-[23%] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-nav"
              style={{ left: `${place.x / 3}%`, top: `${place.y / 3}%` }}
            >
              <span
                aria-hidden
                className={`shape-morph block ${on ? `size-[54%] bg-ink ${opening ? 'pin-open' : ''}` : 'size-[32%] bg-faint'}`}
                style={{ clipPath: shapePath(on ? filledShape(index) : 'squircle') }}
              />
            </button>
          )
        })}
      </div>
      <div className="flex min-h-[40px] flex-col items-center gap-[6px]">
        {short ? (
          <p role="alert" className="m-0 text-small font-semibold text-ink">
            Mindestens {min} Punkte verbinden.
          </p>
        ) : value && !off ? (
          <span className="flex gap-[8px]">
            <button type="button" onClick={() => onChange('')} className="press rounded-nav px-[14px] py-[9px] text-small font-semibold text-ink hover:bg-panel-soft">
              Neu zeichnen
            </button>
            <button type="button" onClick={done} disabled={value.length < min} className="press rounded-nav bg-ink px-[18px] py-[9px] text-small font-semibold text-on-ink hover:bg-ink-hover disabled:opacity-40">
              Fertig
            </button>
          </span>
        ) : (
          <p className="m-0 text-small text-prose">Verbinden Sie mindestens {min} Punkte.</p>
        )}
      </div>
    </div>
  )
}
