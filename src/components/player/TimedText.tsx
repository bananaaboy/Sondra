/**
 * Text drawn over the player by Sondra itself (1.3.10): two subtitles at once, and the lyrics of a song running along.
 * Both read the clock of the element every frame while they are shown, and draw only when a line changes.
 */
import { useEffect, useRef, useState } from 'react'

import { lineAt, linesAt, type TextLine } from '../../lib/timedText'

const SIZE = { klein: 'clamp(12px, 2.1cqw, 26px)', mittel: 'clamp(14px, 2.8cqw, 36px)', gross: 'clamp(17px, 3.7cqw, 48px)' } as const

function useFrame(tick: () => void) {
  const last = useRef(tick)
  last.current = tick
  useEffect(() => {
    let frame = 0
    const run = () => {
      last.current()
      frame = requestAnimationFrame(run)
    }
    run()
    return () => cancelAnimationFrame(frame)
  }, [])
}

function CaptionBlock({ text, size, background, second }: { text: string; size: keyof typeof SIZE; background: boolean; second?: boolean }) {
  if (!text) return null
  return (
    <p
      dir="auto"
      data-caption={second ? 'second' : 'first'}
      className={`m-0 max-w-[88%] whitespace-pre-line text-center leading-[1.35] ${second ? 'text-white/85' : 'text-white'}`}
      style={{ fontSize: second ? `calc(${SIZE[size]} * 0.84)` : SIZE[size] }}
    >
      <span
        className="box-decoration-clone px-[0.35em] py-[0.08em]"
        style={background ? { background: 'rgb(0 0 0 / 0.72)' } : { textShadow: '0 1px 3px rgb(0 0 0 / 0.95), 0 0 8px rgb(0 0 0 / 0.8)' }}
      >
        {text}
      </span>
    </p>
  )
}

/** Two subtitles: the first at the foot of the picture, the second under it or at the top. */
export function DualCaptions({
  first,
  second,
  now,
  size,
  background,
  place,
  raised,
}: {
  first: TextLine[]
  second: TextLine[]
  now: () => number
  size: keyof typeof SIZE
  background: boolean
  place: 'unten' | 'oben'
  /** The controls are up: the lines step over them. */
  raised: boolean
}) {
  const [shown, setShown] = useState(['', ''])
  useFrame(() => {
    const time = now()
    const next = [first, second].map((lines) => linesAt(lines, time).map((line) => line.text).join('\n'))
    if (next[0] !== shown[0] || next[1] !== shown[1]) setShown(next)
  })
  const rest = { size, background }
  return (
    <div className="pointer-events-none absolute inset-0 [container-type:inline-size]" data-dual-captions={place}>
      {place === 'oben' ? (
        <div className="absolute inset-x-0 top-[max(4%,var(--edge-top))] flex justify-center">
          <CaptionBlock text={shown[1]} second {...rest} />
        </div>
      ) : null}
      <div className={`absolute inset-x-0 bottom-[4%] flex flex-col items-center gap-[0.3em] transition-transform duration-200 ${raised ? '-translate-y-[58px] sm:-translate-y-[72px]' : ''}`}>
        <CaptionBlock text={shown[0]} {...rest} />
        {place === 'unten' ? <CaptionBlock text={shown[1]} second {...rest} /> : null}
      </div>
    </div>
  )
}

/** The lyrics: every line, the sung one bright and in the middle. A line pressed plays from there. */
export function Lyrics({ lines, now, onSeek }: { lines: TextLine[]; now: () => number; onSeek: (seconds: number) => void }) {
  const [at, setAt] = useState(-1)
  const list = useRef<HTMLOListElement>(null)
  /** Scrolled by hand: the list stays where it was put for a while. */
  const byHand = useRef(0)
  useFrame(() => {
    const next = lineAt(lines, now())
    if (next !== at) setAt(next)
  })
  useEffect(() => {
    const box = list.current
    const line = box?.children[Math.max(0, at)] as HTMLElement | undefined
    if (!box || !line || performance.now() < byHand.current) return
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    box.scrollTo({ top: line.offsetTop - box.clientHeight / 2 + line.clientHeight / 2, behavior: calm ? 'auto' : 'smooth' })
  }, [at, lines])
  const hold = () => {
    byHand.current = performance.now() + 4000
  }
  return (
    <ol
      ref={list}
      aria-label="Liedtext"
      data-lyrics
      onWheel={hold}
      onTouchMove={hold}
      className="pointer-events-auto relative m-0 flex h-full w-full list-none flex-col gap-[4px] overflow-y-auto overscroll-contain p-0 py-[30%] [mask-image:linear-gradient(transparent,black_18%,black_82%,transparent)] [scrollbar-width:none]"
    >
      {lines.map((line, index) => (
        <li key={`${index}-${line.start}`} className="mx-auto w-full max-w-[720px]" aria-current={index === at ? 'true' : undefined}>
          <button
            type="button"
            dir="auto"
            onClick={() => {
              byHand.current = 0
              onSeek(line.start)
            }}
            className={`w-full whitespace-pre-line rounded-nav px-[12px] py-[4px] text-center text-[clamp(16px,2.4vw,22px)] leading-[1.35] transition-colors duration-200 hover:text-stage-ink ${
              index === at ? 'font-semibold text-stage-ink' : 'text-stage-muted'
            }`}
          >
            {line.text}
          </button>
        </li>
      ))}
    </ol>
  )
}
