/**
 * Eight pads from a breath to a thump, to play with several fingers at once (1.3.18). „Aufnehmen“ keeps what is played
 * and plays it round and round; the eight ready ones light the pads they use.
 */
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { haptic, knock, type HapticKind } from '../../lib/haptics'
import { PADS, type Beat } from '../../lib/rhythms'
import { shapePath } from '../../lib/shapes'
import type { BurstHandle } from './Burst'

export interface PadsHandle {
  hit: (pad: number, power?: number) => void
}

/** The pads themselves; `light` is told which one to light, `onPlay` hears what a hand plays. */
export function RhythmPads({ burst, note, onPlay, light }: { burst: () => BurstHandle | null; note: (power: number) => void; onPlay: (pad: number) => void; light: (hit: PadsHandle['hit']) => void }) {
  const stage = useRef<HTMLDivElement>(null)
  const [lit, setLit] = useState<ReadonlySet<number>>(new Set())
  const out = useRef<number[]>([])

  const show = (pad: number, power: number) => {
    setLit((was) => new Set(was).add(pad))
    window.clearTimeout(out.current[pad])
    out.current[pad] = window.setTimeout(() => setLit((was) => new Set([...was].filter((one) => one !== pad))), 130)
    const node = stage.current?.children[pad] as HTMLElement | undefined
    if (node) burst()?.ring(node.offsetLeft + node.offsetWidth / 2, node.offsetTop + node.offsetHeight / 2 - 8, Math.max(0.35, power))
  }
  const hit = (pad: number, power = PADS[pad].power) => {
    const kind: HapticKind | undefined = PADS[pad].kind
    if (kind) haptic(kind)
    else knock(power)
    note(power)
    show(pad, power)
  }
  const latest = useRef(hit)
  latest.current = hit
  useEffect(() => {
    light((pad, power) => latest.current(pad, power))
    const timers = out.current
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [light])

  return (
    <div ref={stage} role="group" aria-label="Felder" data-pads className="absolute inset-0 grid touch-none select-none grid-cols-4 grid-rows-2 gap-[4px] px-[10px] py-[12px]" onContextMenu={(event) => event.preventDefault()}>
      {PADS.map((pad, index) => {
        const on = lit.has(index)
        const press = () => {
          hit(index)
          onPlay(index)
        }
        return (
          <button
            key={pad.name}
            type="button"
            data-pad={index}
            data-lit={on || undefined}
            onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
              // Every finger plays for itself, and a pad sounds when it is touched, not when it is let go.
              event.currentTarget.releasePointerCapture?.(event.pointerId)
              press()
            }}
            onClick={(event) => {
              if (event.detail === 0) press()
            }}
            className="group flex min-w-0 flex-col items-center justify-center gap-[6px] rounded-nav text-ink"
          >
            <span className="relative grid aspect-square w-[min(100%,96px)] place-items-center">
              <span className={`shape-morph absolute inset-0 ${on ? 'scale-[0.86] rotate-[18deg] bg-ink' : 'bg-panel-strong'}`} style={{ clipPath: shapePath(on ? pad.shape : 'squircle') }} />
              {/* As big as the pad is hard. */}
              <span className={`shape-morph relative ${on ? 'bg-on-ink' : 'bg-ink'}`} style={{ width: `${18 + 42 * pad.power}%`, height: `${18 + 42 * pad.power}%`, clipPath: shapePath(pad.shape) }} />
            </span>
            <span className="max-w-full truncate text-small text-prose">{pad.name}</span>
          </button>
        )
      })}
    </div>
  )
}

/** What a hand played, as a rhythm that can go round: from the first knock to the moment „Fertig“ was pressed. */
export function loopOf(played: Beat[], until: number): { loop: number; beats: Beat[] } {
  if (!played.length) return { loop: 0, beats: [] }
  const first = played[0].at
  const beats = played.map((beat) => ({ ...beat, at: Math.round(beat.at - first) }))
  return { loop: Math.max(beats[beats.length - 1].at + 180, Math.round(until - first)), beats }
}
