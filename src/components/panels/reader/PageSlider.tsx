/**
 * The chapter's pages as one control (1.2.22, „die Slider-Bar geht nicht“): a band of segments — read, here, still to
 * come — that is itself the slider. Before it was an invisible native range laid over the band; on a phone the drag
 * fought the strip's own scrolling (the thumb jumped back to where the scroll said the reader was) and, in the app,
 * hid the bar mid-drag. Now the finger or the mouse is captured, the thumb follows it and says the page, and the
 * reader is told when steering begins and ends. Lying (bottom) or standing (at a side); keys as a slider has them.
 */
import { useRef, useState } from 'react'
import { haptic } from '../../../lib/haptics'

export function PageSlider({
  count,
  page,
  shown,
  vertical,
  reverse,
  disabled,
  onPick,
  onSteer,
}: {
  count: number
  /** The page being read, from 0. */
  page: number
  /** The pages on screen now (two in a spread), for the band's marks. */
  shown: number[]
  vertical: boolean
  /** Lying: manga from the right, page 1 at the right end. Standing: the band is at the left edge (its label goes right). */
  reverse: boolean
  disabled: boolean
  onPick: (index: number) => void
  /** Steering starts (true) and ends (false): the reader holds its bar still meanwhile. */
  onSteer: (on: boolean) => void
}) {
  const track = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState<number | null>(null)
  const last = useRef<number | null>(null)
  const at = held ?? page
  const max = Math.max(1, count)
  const segments = count > 0 && count <= 160
  const fraction = count > 1 ? at / (count - 1) : 0

  const indexAt = (clientX: number, clientY: number) => {
    const rect = track.current?.getBoundingClientRect()
    if (!rect || count < 1) return 0
    let part = vertical ? (clientY - rect.top) / rect.height : (clientX - rect.left) / rect.width
    if (reverse && !vertical) part = 1 - part
    return Math.max(0, Math.min(count - 1, Math.round(part * (count - 1))))
  }
  const pick = (index: number) => {
    if (last.current === index) return
    // A tick for each page the finger passes (not for the press itself, which lands where it lands).
    if (last.current !== null) haptic('tick')
    last.current = index
    setHeld(index)
    onPick(index)
  }
  const holding = useRef(false)
  const end = () => {
    if (!holding.current) return
    holding.current = false
    last.current = null
    setHeld(null)
    onSteer(false)
  }

  const onKey = (event: React.KeyboardEvent) => {
    const forward = vertical ? ['ArrowDown', 'ArrowRight'] : reverse ? ['ArrowLeft', 'ArrowDown'] : ['ArrowRight', 'ArrowUp']
    const back = vertical ? ['ArrowUp', 'ArrowLeft'] : reverse ? ['ArrowRight', 'ArrowUp'] : ['ArrowLeft', 'ArrowDown']
    let next: number | null = null
    if (forward.includes(event.key)) next = page + 1
    else if (back.includes(event.key)) next = page - 1
    else if (event.key === 'PageDown') next = page + 10
    else if (event.key === 'PageUp') next = page - 10
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = count - 1
    if (next === null) return
    event.preventDefault()
    event.stopPropagation()
    onSteer(true)
    onPick(Math.max(0, Math.min(count - 1, next)))
    onSteer(false)
  }

  const mark = (index: number) =>
    index === at || (held === null && shown.includes(index)) ? 'bg-ink' : index < at ? 'bg-ink/55' : 'bg-ink/15'
  const thumbStyle = vertical ? { top: `${fraction * 100}%` } : { [reverse ? 'right' : 'left']: `${fraction * 100}%` }

  return (
    <div
      ref={track}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Seite wählen"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={1}
      aria-valuemax={max}
      aria-valuenow={at + 1}
      aria-valuetext={`Seite ${at + 1} von ${max}`}
      aria-disabled={disabled || undefined}
      data-page-slider
      onKeyDown={disabled ? undefined : onKey}
      onPointerDown={(event) => {
        if (disabled || event.button > 0) return
        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        event.currentTarget.focus({ preventScroll: true })
        holding.current = true
        onSteer(true)
        pick(indexAt(event.clientX, event.clientY))
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
        pick(indexAt(event.clientX, event.clientY))
      }}
      onPointerUp={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
        event.currentTarget.releasePointerCapture(event.pointerId)
        end()
      }}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onClick={(event) => event.stopPropagation()}
      className={`relative flex shrink-0 touch-none select-none items-center justify-center rounded-pill outline-none focus-visible:ring-2 focus-visible:ring-ink ${
        disabled ? 'opacity-50' : 'cursor-pointer'
      } ${vertical ? 'h-full w-[32px] flex-col' : 'h-[32px] w-full min-w-0'}`}
    >
      {segments ? (
        <div
          className={`pointer-events-none flex ${vertical ? 'h-full w-[6px] flex-col' : 'h-[6px] w-full'} ${reverse && !vertical ? 'flex-row-reverse' : ''} ${count > 48 ? 'gap-px' : 'gap-[3px]'}`}
        >
          {Array.from({ length: count }, (_, index) => (
            <span key={index} className={`min-h-0 min-w-0 flex-1 rounded-pill transition-colors ${mark(index)}`} />
          ))}
        </div>
      ) : (
        <div className={`pointer-events-none overflow-hidden rounded-pill bg-ink/15 ${vertical ? 'h-full w-[6px]' : 'h-[6px] w-full'}`}>
          <div className={`rounded-pill bg-ink ${vertical ? 'w-full' : `h-full ${reverse ? 'ml-auto' : ''}`}`} style={vertical ? { height: `${((at + 1) / max) * 100}%` } : { width: `${((at + 1) / max) * 100}%` }} />
        </div>
      )}
      {count > 0 ? (
        <span
          aria-hidden
          className={`pointer-events-none absolute size-[18px] rounded-pill bg-ink shadow-[var(--shadow-lift)] ring-[3px] ring-canvas transition-transform ${held !== null ? 'scale-125' : ''} ${
            vertical ? 'left-1/2 -translate-x-1/2 -translate-y-1/2' : `top-1/2 -translate-y-1/2 ${reverse ? 'translate-x-1/2' : '-translate-x-1/2'}`
          }`}
          style={thumbStyle}
        />
      ) : null}
      {held !== null ? (
        // While held, the page under the finger is said beside it — above a lying band, beside a standing one.
        <span
          aria-hidden
          className={`value pointer-events-none absolute whitespace-nowrap rounded-pill bg-ink px-[10px] py-[4px] text-small text-on-ink shadow-[var(--shadow-lift)] ${
            vertical ? `-translate-y-1/2 ${reverse ? 'left-[40px]' : 'right-[40px]'}` : `bottom-[30px] ${reverse ? 'translate-x-1/2' : '-translate-x-1/2'}`
          }`}
          style={thumbStyle}
        >
          {held + 1} / {max}
        </span>
      ) : null}
    </div>
  )
}
