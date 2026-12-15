/**
 * How a page is read, shown rather than named (15.12.2026: „die Einstellungen des Readers sind in den Main-Einstellungen
 * hässlich … der Reader selbst soll neu designed werden im neuen Stil“). One set of choices for both places that set
 * it — Einstellungen → Lesen and the reader's own panel — so they look and answer alike.
 *
 * Each choice is a tile with a small picture of the reader's stage: the pages as they will stand (a strip and its
 * width, one page fitted to height or width, two pages and the way they are turned) and where the slider sits. The
 * pictures are plain SVG in the stage's colours — the stage is dark in both themes, as in the reader — and they never
 * move, so a panel full of them costs nothing to keep open over the pages.
 */
import type { ReactNode } from 'react'
import { haptic } from '../../../lib/haptics'
import type { ReadMode, ReaderSettings } from '../../../lib/mangaMemory'
import type { BandPlace } from '../../../lib/readerDevice'

/** The look a picture shows: only what changes how the pages stand. */
export interface Look {
  mode: ReadMode
  rtl?: boolean
  fit?: ReaderSettings['fit']
  width?: number
}

const PAGE = 'fill-stage-ink'
const LINE = 'fill-stage-line'
const ACCENT = 'fill-stage-accent'

/** Lines of „text“ on a page, so it reads as a page and not as a block. */
function Lines({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const rows = Math.max(1, Math.floor((h - 6) / 6))
  return (
    <>
      {Array.from({ length: rows }, (_, index) => (
        <rect key={index} x={x + 3} y={y + 4 + index * 6} width={Math.max(2, (w - 6) * (index % 3 === 2 ? 0.6 : 1))} height={2} rx={1} className={LINE} />
      ))}
    </>
  )
}

/** The way the pages turn: an arrow at the foot of the stage. */
function Turn({ rtl }: { rtl: boolean }) {
  return <path d={rtl ? 'M38 43H27m3-3-3 3 3 3' : 'M26 43h11m-3-3 3 3-3 3'} fill="none" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="stroke-stage-accent" />
}

/** A picture of the stage with the pages as the look places them (64 × 48). */
export function LookPicture({ look, className = 'size-full' }: { look: Look; className?: string }) {
  let body: ReactNode
  if (look.mode === 'strip') {
    // A column of pages, as wide as the strip; the narrow one shows the stage beside it.
    const share = look.width ?? 75
    const w = share >= 95 ? 44 : share >= 70 ? 32 : 22
    const x = 32 - w / 2
    body = (
      <>
        <rect x={x} y={-2} width={w} height={22} rx={1.5} className={PAGE} />
        <Lines x={x} y={-2} w={w} h={22} />
        <rect x={x} y={22} width={w} height={28} rx={1.5} className={PAGE} />
        <Lines x={x} y={22} w={w} h={28} />
        <rect x={58} y={8} width={2.5} height={14} rx={1.25} className={ACCENT} />
      </>
    )
  } else if (look.mode === 'double') {
    body = (
      <>
        <rect x={9} y={7} width={22} height={31} rx={1.5} className={PAGE} />
        <Lines x={9} y={7} w={22} h={31} />
        <rect x={33} y={7} width={22} height={31} rx={1.5} className={PAGE} />
        <Lines x={33} y={7} w={22} h={31} />
        <Turn rtl={Boolean(look.rtl)} />
      </>
    )
  } else if (look.fit === 'width') {
    // One page across the whole width: taller than the stage, it goes on below.
    body = (
      <>
        <rect x={6} y={4} width={52} height={50} rx={1.5} className={PAGE} />
        <Lines x={6} y={4} w={52} h={34} />
        <Turn rtl={Boolean(look.rtl)} />
      </>
    )
  } else {
    body = (
      <>
        <rect x={21} y={4} width={22} height={33} rx={1.5} className={PAGE} />
        <Lines x={21} y={4} w={22} h={33} />
        <Turn rtl={Boolean(look.rtl)} />
      </>
    )
  }
  return (
    <svg viewBox="0 0 64 48" aria-hidden className={`block ${className}`} preserveAspectRatio="xMidYMid slice">
      <rect width={64} height={48} className="fill-stage" />
      {body}
    </svg>
  )
}

/** A picture of where the slider stands on the stage. */
export function BandPicture({ place }: { place: BandPlace }) {
  return (
    <svg viewBox="0 0 64 48" aria-hidden className="block size-full" preserveAspectRatio="xMidYMid slice">
      <rect width={64} height={48} className="fill-stage" />
      <rect x={22} y={0} width={20} height={48} className={PAGE} opacity={0.85} />
      <Lines x={22} y={0} w={20} h={48} />
      {place === 'bottom' ? (
        <>
          <rect x={10} y={38} width={44} height={6} rx={3} className="fill-stage-soft" />
          <rect x={13} y={40} width={18} height={2} rx={1} className={ACCENT} />
        </>
      ) : (
        <>
          <rect x={place === 'left' ? 4 : 54} y={6} width={6} height={36} rx={3} className="fill-stage-soft" />
          <rect x={place === 'left' ? 6 : 56} y={9} width={2} height={14} rx={1} className={ACCENT} />
        </>
      )}
    </svg>
  )
}

export interface TileOption<T extends string> {
  value: T
  label: string
  picture: ReactNode
  title?: string
}

/**
 * A choice of which one holds, as tiles with a picture over the name. A radio group: arrows move along it, as with
 * any group of radios; the picked tile is ink, the others the tint of the place they stand in.
 */
export function TileChoice<T extends string>({
  label,
  value,
  options,
  onChange,
  columns = options.length,
  hideLabel = false,
  maxTile = 148,
}: {
  label: string
  value: T
  options: TileOption<T>[]
  onChange: (value: T) => void
  columns?: number
  hideLabel?: boolean
  /** The widest a tile grows: a wide window shows more air, not bigger pictures. */
  maxTile?: number
}) {
  const pick = (next: T) => {
    if (next !== value) haptic('tick')
    onChange(next)
  }
  return (
    <div className="flex flex-col gap-[8px]">
      {hideLabel ? null : <span className="text-small text-prose">{label}</span>}
      <div
        role="radiogroup"
        aria-label={label}
        className="grid gap-[6px]"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, ${maxTile}px))` }}
        onKeyDown={(event) => {
          const at = options.findIndex((option) => option.value === value)
          const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
          if (!step || at < 0) return
          event.preventDefault()
          const next = options[(at + step + options.length) % options.length]
          pick(next.value)
          ;(event.currentTarget.querySelector(`[data-tile="${next.value}"]`) as HTMLButtonElement | null)?.focus()
        }}
      >
        {options.map((option) => {
          const on = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={option.label}
              tabIndex={on ? 0 : -1}
              title={option.title}
              data-tile={option.value}
              onClick={() => pick(option.value)}
              className={`press group flex min-w-0 flex-col gap-[6px] rounded-card p-[5px] pb-[7px] text-left transition-colors ${on ? 'bg-ink text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`}
            >
              <span className={`block aspect-[4/3] overflow-hidden rounded-[11px] ring-1 ${on ? 'ring-on-ink/40' : 'ring-rule'}`}>{option.picture}</span>
              <span lang="de" className={`hyphens-auto px-[3px] text-small leading-tight ${on ? 'font-semibold' : ''}`} aria-hidden>
                {option.label}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/* -- The choices themselves, for both places ---------------------------------------------------------------------- */

export const MODE_OPTIONS = (look: Look): TileOption<ReadMode>[] => [
  { value: 'strip', label: 'Streifen', title: 'Die Seiten untereinander, zum Scrollen — wie Manhwa', picture: <LookPicture look={{ ...look, mode: 'strip' }} /> },
  { value: 'single', label: 'Seite', title: 'Eine Seite nach der anderen', picture: <LookPicture look={{ ...look, mode: 'single' }} /> },
  { value: 'double', label: 'Doppelseite', title: 'Zwei Seiten nebeneinander, wie ein aufgeschlagenes Buch', picture: <LookPicture look={{ ...look, mode: 'double' }} /> },
]

export const WIDTH_OPTIONS: TileOption<string>[] = [
  { value: '55', label: 'Schmal', picture: <LookPicture look={{ mode: 'strip', width: 55 }} /> },
  { value: '75', label: 'Mittel', picture: <LookPicture look={{ mode: 'strip', width: 75 }} /> },
  { value: '100', label: 'Breit', picture: <LookPicture look={{ mode: 'strip', width: 100 }} /> },
]

export const nearestWidth = (width: number | undefined): string =>
  String([55, 75, 100].reduce((best, value) => (Math.abs(value - (width ?? 100)) < Math.abs(best - (width ?? 100)) ? value : best), 100))

export const DIRECTION_OPTIONS = (look: Look): TileOption<'rtl' | 'ltr'>[] => [
  { value: 'rtl', label: 'Von rechts', title: 'Manga: die nächste Seite liegt links', picture: <LookPicture look={{ ...look, rtl: true }} /> },
  { value: 'ltr', label: 'Von links', title: 'Comic: die nächste Seite liegt rechts', picture: <LookPicture look={{ ...look, rtl: false }} /> },
]

export const FIT_OPTIONS = (look: Look): TileOption<'height' | 'width'>[] => [
  { value: 'height', label: 'Höhe', title: 'Die ganze Seite passt in die Höhe des Fensters', picture: <LookPicture look={{ ...look, mode: 'single', fit: 'height' }} /> },
  { value: 'width', label: 'Breite', title: 'Die Seite füllt die Breite; was darunter liegt, wird gescrollt', picture: <LookPicture look={{ ...look, mode: 'single', fit: 'width' }} /> },
]

export const BAND_OPTIONS: TileOption<BandPlace>[] = [
  { value: 'bottom', label: 'Unten', picture: <BandPicture place="bottom" /> },
  { value: 'left', label: 'Links', picture: <BandPicture place="left" /> },
  { value: 'right', label: 'Rechts', picture: <BandPicture place="right" /> },
]

/** In words, for a row that shows a look without its tiles: „Seite · von rechts · ganze Seite“. */
export function lookWords(look: Look): string {
  if (look.mode === 'strip') return `Streifen · ${{ '55': 'schmal', '75': 'mittel', '100': 'breit' }[nearestWidth(look.width)]}`
  const way = look.rtl ? 'von rechts' : 'von links'
  return look.mode === 'double' ? `Doppelseite · ${way}` : `Seite · ${way} · ${look.fit === 'width' ? 'in der Breite' : 'in der Höhe'}`
}
