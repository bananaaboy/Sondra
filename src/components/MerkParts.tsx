/**
 * Small parts the Merkliste and „Lesen“ share, so the reader's pages look like
 * the list's: the progress line, the „Mehr“ menu and its items, and the
 * poster that is only a name.
 */

import { shapeFor, shapePath } from '../lib/shapes'
import { ShapeMark, stateShape } from './ShapeArt'
import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { Button } from './ui/primitives'

export function ProgressBar({ fraction, label, thick = false }: { fraction: number | null; label: string; thick?: boolean }) {
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}
      className={`block w-full overflow-hidden rounded-pill bg-rule/80 ${thick ? 'h-[6px]' : 'h-[4px]'}`}
    >
      {/* Pushed in from the left, not widened: nothing is laid out again while it moves. */}
      <span className="block h-full rounded-pill bg-ink transition-transform duration-[var(--dur-slow)] ease-[var(--ease-settle)]" style={{ transform: `translateX(${Math.round((fraction ?? 0) * 100) - 100}%)` }} />
    </span>
  )
}

const Caret = () => (
  <svg viewBox="0 0 16 16" aria-hidden className="size-[12px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 6l4 4 4-4" />
  </svg>
)

/**
 * „Mehr“: what is not needed every day, in one place that opens from its
 * button — history, shuffle, statistics, sharing, the view and the order.
 * Closes on a click beside it and on Escape.
 */
/** `label` (1.2.19): what the button says, when it is not „Mehr“ — a chapter's „✓ In Drive“ that opens its actions. */
/** `pill` (1.3.12): the button is one of the bar's pills, in ink while `active`. */
export function MoreMenu({
  children,
  align = 'right',
  size = 'sm',
  label,
  pill = false,
  active = false,
}: {
  children: ReactNode
  align?: 'left' | 'right'
  size?: 'sm' | 'md'
  label?: ReactNode
  pill?: boolean
  active?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [spot, setSpot] = useState<{ left: number; top?: number; bottom?: number } | null>(null)
  const [host, setHost] = useState<HTMLElement | null>(null)
  const box = useRef<HTMLSpanElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  // The menu hangs in the body, not under its button: a series page sits in a
  // block that clips (`overflow-hidden` for its blurred backdrop), and the menu
  // was cut off there (4.12.2026, „das Mehr-Menü wird verdeckt“). It opens to
  // the side that has room, below the button or, without room there, above it,
  // and always stays inside the screen.
  const place = useCallback(() => {
    if (!box.current) return
    const rect = box.current.getBoundingClientRect()
    const width = Math.min(260, window.innerWidth - 16)
    const wanted = align === 'left' ? rect.left : rect.right - width
    const other = align === 'left' ? rect.right - width : rect.left
    const fits = (left: number) => left >= 8 && left + width <= window.innerWidth - 8
    const left = fits(wanted) ? wanted : fits(other) ? other : Math.max(8, Math.min(wanted, window.innerWidth - 8 - width))
    const height = menu.current?.offsetHeight ?? 0
    const below = window.innerHeight - rect.bottom - 6
    // In a modal dialog the menu hangs in the dialog (the top layer covers the
    // body); a dialog that moves or is moving holds `fixed` to itself.
    const holder = box.current.closest('dialog') ?? document.body
    setHost(holder)
    const style = holder === document.body ? null : getComputedStyle(holder)
    const own = style && (style.transform !== 'none' || style.filter !== 'none' || style.contain.includes('paint') || style.willChange.includes('transform'))
    const origin = own ? holder.getBoundingClientRect() : { left: 0, top: 0, bottom: window.innerHeight }
    const above = rect.top - 6
    let next: { left: number; top?: number; bottom?: number }
    if (height && below < height + 8 && above > below && above >= height + 8) next = { left: left - origin.left, bottom: origin.bottom - rect.top + 6 }
    else if (height && below < height + 8 && above < height + 8)
      // Room on neither side (a tall menu on a phone): as low as it fits, never off the screen; it scrolls inside.
      next = { left: left - origin.left, top: Math.max(8, window.innerHeight - 8 - height) - origin.top }
    else next = { left: left - origin.left, top: rect.bottom + 6 - origin.top }
    // Only a different place is a change: setting an equal one again re-ran the check below without end
    // (React #185 on a phone, 11.12.2026, once „Lesen“'s menu grew taller than the room on both sides).
    setSpot((was) => (was && was.left === next.left && was.top === next.top && was.bottom === next.bottom ? was : next))
  }, [align])
  useLayoutEffect(() => {
    if (!open) {
      setSpot(null)
      return
    }
    place()
  }, [open, place])
  // Once it is drawn, its height says whether it fits below.
  useLayoutEffect(() => {
    if (open && spot && menu.current) {
      const rect = menu.current.getBoundingClientRect()
      if (spot.top !== undefined && rect.bottom > window.innerHeight - 8 + 0.5) place()
    }
  }, [open, spot, place])
  useEffect(() => {
    if (!open) return undefined
    const away = (event: MouseEvent) => {
      const target = event.target as Node
      if (!box.current?.contains(target) && !menu.current?.contains(target)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      box.current?.querySelector('button')?.focus()
    }
    const follow = () => place()
    document.addEventListener('mousedown', away)
    window.addEventListener('keydown', escape, true)
    window.addEventListener('resize', follow)
    window.addEventListener('scroll', follow, true)
    return () => {
      document.removeEventListener('mousedown', away)
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('resize', follow)
      window.removeEventListener('scroll', follow, true)
    }
  }, [open, place])
  return (
    <span ref={box} className="relative">
      {pill ? (
        <button type="button" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={`${pillClass(active)} min-h-[34px]`}>
          {label ?? 'Mehr'}
          <Caret />
        </button>
      ) : (
        <Button type="button" size={size} variant="quiet" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {label ?? 'Mehr'}
          <Caret />
        </Button>
      )}
      {open
        ? createPortal(
            <div
              ref={menu}
              data-more-menu
              onClick={(event) => {
                // An action closes it; a choice inside (the view, the order) leaves it open.
                if ((event.target as HTMLElement).closest('[data-closes]')) setOpen(false)
              }}
              style={spot ? { left: spot.left, top: spot.top, bottom: spot.bottom } : { left: 0, top: 0, visibility: 'hidden' }}
              className="drop elevate-lift fixed z-[60] flex max-h-[calc(100vh-24px)] w-[260px] max-w-[calc(100vw-16px)] flex-col gap-[2px] overflow-y-auto rounded-card bg-raised p-[6px] ring-1 ring-inset ring-rule"
            >
              {children}
            </div>,
            host ?? document.body,
          )
        : null}
    </span>
  )
}

export const MENU_ITEM = 'press rounded-nav px-[10px] py-[8px] text-left text-small text-ink hover:bg-panel-soft'

export function MenuItem({ children, onClick, pressed }: { children: ReactNode; onClick: () => void; pressed?: boolean }) {
  return (
    <button type="button" data-closes={pressed === undefined ? '' : undefined} aria-pressed={pressed} onClick={onClick} className={`${MENU_ITEM} flex items-center justify-between gap-[10px]`}>
      {children}
      {pressed === undefined ? null : <span aria-hidden className="value text-micro text-prose">{pressed ? 'an' : 'aus'}</span>}
    </button>
  )
}

/** A poster without a cover: the name itself, set on the tint, as large as the poster allows. */
export function NamePoster({ title }: { title: string }) {
  return (
    <span aria-hidden className="absolute inset-0 flex items-center justify-center overflow-hidden p-[10%] text-center font-semibold leading-[1.2] text-ink [container-type:inline-size]">
      {/* Without a cover a series still has a face: its own shape, always the same one (1.3.16). */}
      <span className="absolute inset-x-[-14%] top-1/2 aspect-square -translate-y-1/2 rotate-[-12deg] bg-panel-strong" style={{ clipPath: shapePath(shapeFor(title)) }} />
      <span className="relative line-clamp-5 text-[length:clamp(11px,12cqi,26px)] [overflow-wrap:anywhere] hyphens-auto @max-[80px]:hidden">{title}</span>
      {/* On a tile no wider than a thumb a name is only cut off: its first letter. */}
      <span className="relative hidden text-small @max-[80px]:block">{[...title.trim()][0]}</span>
    </span>
  )
}

/** The rating as a mark on a cover. */
export function RatingBadge({ value }: { value?: number }) {
  if (!value) return null
  return (
    <span className="pointer-events-none absolute right-[8px] top-[8px] z-10 flex items-center gap-[3px] rounded-pill bg-stage/90 px-[6px] py-[2px] text-micro font-semibold text-stage-ink ring-1 ring-inset ring-white/15">
      <span className="text-stage-accent">★</span>
      <span>{value}</span>
    </span>
  )
}

export function StarIcon({ filled, className = 'size-[18px]' }: { filled: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden>
      <path d="M8 1.9l1.85 3.85 4.2.58-3.06 2.95.75 4.18L8 11.45l-3.74 2.01.75-4.18L1.95 6.33l4.2-.58z" />
    </svg>
  )
}

/** Five stars; the one already chosen clears it again. */
export function Rating({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <span className="flex items-center gap-[2px] text-ink" role="radiogroup" aria-label="Bewertung">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} von 5`}
          onClick={() => onChange(value === n ? 0 : n)}
          className="press rounded-nav p-[3px] hover:bg-panel-soft"
        >
          <StarIcon filled={n <= value} />
        </button>
      ))}
    </span>
  )
}

/** The rating beside a name, small: drawn stars, only the ones given. */
export function Stars({ value, size = 'size-[13px]' }: { value?: number; size?: string }) {
  if (!value) return null
  return (
    <span aria-label={`${value} von 5`} className="inline-flex shrink-0 text-ink">
      {Array.from({ length: value }, (_, i) => (
        <StarIcon key={i} filled className={size} />
      ))}
    </span>
  )
}

/**
 * How an overview shows its series (1.3.4: four ways; 1.3.5: five): posters on a shelf (the one in the
 * middle of comes first as wide cards), tiles (the cover fills a broad tile, name and progress on a plate
 * over it, the state as a mark — all together, no shelves), compact (only small posters, many to a row),
 * a list of lines, or a table with columns.
 */
export type MerkView = 'poster' | 'kacheln' | 'kompakt' | 'liste' | 'tabelle'

export const MERK_VIEWS: readonly MerkView[] = ['poster', 'kacheln', 'kompakt', 'liste', 'tabelle']

const VIEW_LABELS: Record<MerkView, string> = { poster: 'Als Poster', kacheln: 'Als Kacheln', kompakt: 'Kompakt', liste: 'Als Liste', tabelle: 'Als Tabelle' }

/** A stored choice back as a view; anything else is the posters. */
export function asMerkView(raw: unknown): MerkView {
  return MERK_VIEWS.includes(raw as MerkView) ? (raw as MerkView) : 'poster'
}

function ViewIcon({ view }: { view: MerkView }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className="size-[15px]" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      {view === 'poster' ? (
        <>
          <rect x="2.5" y="2.5" width="4.5" height="6.5" rx="1" />
          <rect x="9" y="2.5" width="4.5" height="6.5" rx="1" />
          <path d="M2.5 12h4.5M9 12h4.5" />
        </>
      ) : view === 'kacheln' ? (
        <>
          <rect x="2" y="2" width="5.5" height="5.5" rx="1.4" />
          <rect x="8.5" y="2" width="5.5" height="5.5" rx="1.4" />
          <rect x="2" y="8.5" width="5.5" height="5.5" rx="1.4" />
          <rect x="8.5" y="8.5" width="5.5" height="5.5" rx="1.4" />
          <path d="M3.3 6h2.9M9.8 6h2.9M3.3 12.5h2.9M9.8 12.5h2.9" />
        </>
      ) : view === 'kompakt' ? (
        <>
          <rect x="2" y="2.5" width="3" height="4.5" rx="0.7" />
          <rect x="6.5" y="2.5" width="3" height="4.5" rx="0.7" />
          <rect x="11" y="2.5" width="3" height="4.5" rx="0.7" />
          <rect x="2" y="9" width="3" height="4.5" rx="0.7" />
          <rect x="6.5" y="9" width="3" height="4.5" rx="0.7" />
          <rect x="11" y="9" width="3" height="4.5" rx="0.7" />
        </>
      ) : view === 'liste' ? (
        <>
          <rect x="2.5" y="2.75" width="2.5" height="3.5" rx="0.6" />
          <rect x="2.5" y="9.75" width="2.5" height="3.5" rx="0.6" />
          <path d="M7.5 3.75h6M7.5 6h3.5M7.5 10.75h6M7.5 13h3.5" />
        </>
      ) : (
        <>
          <rect x="2" y="2.5" width="12" height="11" rx="1.4" />
          <path d="M2 6h12M2 9.5h12M6.5 6v7.5" />
        </>
      )}
    </svg>
  )
}

export function ViewChoice({ value, onChange }: { value: MerkView; onChange: (view: MerkView) => void }) {
  return (
    <span role="radiogroup" aria-label="Ansicht" data-view-choice className="inline-flex shrink-0 rounded-nav bg-panel-soft p-[3px]">
      {MERK_VIEWS.map((option) => {
        const on = value === option
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={VIEW_LABELS[option]}
            title={VIEW_LABELS[option]}
            data-view={option}
            onClick={() => onChange(option)}
            className={`press grid h-[28px] w-[34px] place-items-center rounded-[7px] ${on ? 'bg-ink text-on-ink' : 'text-prose hover:bg-panel-mid hover:text-ink'}`}
          >
            <ViewIcon view={option} />
          </button>
        )
      })}
    </span>
  )
}

/** A column head of the table view that orders by its column: a second click turns the order round. */
export function SortHead({
  label,
  active,
  descending,
  onClick,
  className = '',
}: {
  label: string
  active: boolean
  descending: boolean
  onClick?: () => void
  className?: string
}) {
  return (
    <th scope="col" aria-sort={active ? (descending ? 'descending' : 'ascending') : undefined} className={`px-[10px] py-[8px] text-left text-micro font-semibold text-prose ${className}`}>
      {onClick ? (
        <button type="button" onClick={onClick} className={`press inline-flex items-center gap-[4px] rounded-[6px] hover:text-ink ${active ? 'text-ink' : ''}`}>
          {label}
          <span aria-hidden className={`text-[10px] ${active ? '' : 'opacity-0'}`}>{descending ? '▼' : '▲'}</span>
        </button>
      ) : (
        label
      )}
    </th>
  )
}

/* -------------------------------------------------------------------------- */
/* The overview of both lists (1.2.10)                                         */
/* -------------------------------------------------------------------------- */

/** Where a series stands, as a small drawn sign: for watching, releasing and reading. */
export type ShelfStatus = 'watching' | 'ongoing' | 'hiatus' | 'upcoming' | 'reading' | 'later' | 'paused' | 'done' | 'dropped'

export function StatusGlyph({ status, className = 'size-[16px]' }: { status: ShelfStatus; className?: string }) {
  const path =
    status === 'watching' ? (
      <path d="M5.5 3.8v8.4L12.2 8z" />
    ) : status === 'ongoing' ? (
      <>
        <circle cx="8" cy="8" r="2.2" />
        <path d="M4.2 5.2a5.2 5.2 0 000 5.6M11.8 5.2a5.2 5.2 0 010 5.6" />
      </>
    ) : status === 'hiatus' ? (
      <>
        <path d="M5 4v8M11 4v8" />
        <path d="M3 13l10-10" />
      </>
    ) : status === 'upcoming' ? (
      <>
        <circle cx="8" cy="8" r="5" />
        <path d="M8 5.2V8l2 1.4" />
      </>
    ) : status === 'reading' ? (
      <>
        <path d="M2.5 3.5h4a1.5 1.5 0 011.5 1.5v8a1.5 1.5 0 00-1.5-1.5h-4z" />
        <path d="M13.5 3.5h-4A1.5 1.5 0 008 5v8a1.5 1.5 0 011.5-1.5h4z" />
      </>
    ) : status === 'later' ? (
      <path d="M4.5 2.5h7v11L8 10.6l-3.5 2.9z" />
    ) : status === 'paused' ? (
      <>
        <path d="M5.5 3.5v9" />
        <path d="M10.5 3.5v9" />
      </>
    ) : status === 'done' ? (
      <path d="M3.2 8.4l3.1 3.1 6.5-6.7" />
    ) : (
      <>
        <path d="M4.5 4.5l7 7" />
        <path d="M11.5 4.5l-7 7" />
      </>
    )
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {path}
    </svg>
  )
}

/* What follows was drawn anew in 1.3.12 („die Ansichten sind alle ausser zwei …“): Kacheln and Tabelle stayed, posters,
   compact and list were rebuilt, and so was the head of a series' page. Both lists hand in what they know; how it looks
   is decided once, here. */

/** The head of a group: its shape, its name, how many — and one line under it that is as wide as what it heads. */
export function ShelfHead({ label, count, status }: { label: string; count: number; status: ShelfStatus }) {
  const going = status === 'watching' || status === 'ongoing' || status === 'reading'
  return (
    <h3 className="m-0 flex min-w-0 items-center gap-[9px] border-b border-line pb-[9px] text-body font-semibold text-ink">
      <ShapeMark shape={stateShape(status)} tint={going ? 'bg-ink' : 'bg-muted'} className="size-[13px]" />
      <span className="truncate">{label}</span>
      <span className="value text-small font-normal text-prose">{count}</span>
    </h3>
  )
}

export interface ShelfGroup {
  value: ShelfStatus
  label: string
  count: number
  children: ReactNode
}

/**
 * Posters, group after group. A group takes as many columns as it has posters, so two short ones („Pausiert“ with three,
 * „Abgebrochen“ with two) stand side by side under their own heads instead of each leaving most of a wide row bare —
 * and no card stands between the posters to say where a group begins.
 */
export function Shelves({ groups, min = 164, minPhone = 150, gap = 16 }: { groups: ShelfGroup[]; min?: number; minPhone?: number; gap?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [columns, setColumns] = useState(0)
  useLayoutEffect(() => {
    const node = box.current
    if (!node) return undefined
    const measure = () => {
      const width = node.clientWidth
      const wanted = width < 600 ? minPhone : min
      setColumns(Math.max(2, Math.floor((width + gap) / (wanted + gap))))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [min, minPhone, gap])
  return (
    <div ref={box} className="grid gap-y-[34px]" style={{ gridTemplateColumns: `repeat(${columns || 1}, minmax(0, 1fr))`, columnGap: gap }}>
      {columns
        ? groups.map((group) => {
            const span = Math.min(columns, Math.max(1, group.count))
            return (
              <section key={group.value} aria-label={group.label} className="flex min-w-0 flex-col gap-[14px]" style={{ gridColumn: `span ${span}` }}>
                <ShelfHead label={group.label} count={group.count} status={group.value} />
                <div className="rise-list grid items-end gap-y-[24px]" style={{ gridTemplateColumns: `repeat(${span}, minmax(0, 1fr))`, columnGap: gap }}>
                  {group.children}
                </div>
              </section>
            )
          })
        : null}
    </div>
  )
}

/** „32/48“ until the pointer or the keyboard comes near; then the steps one can take from here. A finger always sees the steps. */
function CountOrSteps({ count, steps, ground = 'bg-canvas' }: { count: string; steps?: ReactNode; ground?: string }) {
  if (!steps) return <span className="value shrink-0 text-micro text-prose">{count}</span>
  return (
    <span className="relative flex shrink-0 items-center">
      <span className="value text-micro text-prose group-focus-within:opacity-0 group-hover:opacity-0 pointer-coarse:hidden">{count}</span>
      <span className={`absolute right-0 flex items-center gap-[4px] pl-[8px] opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:static pointer-coarse:pl-0 pointer-coarse:opacity-100 ${ground}`}>{steps}</span>
    </span>
  )
}

/** A step on a tile: „+1“, or the triangle that plays. */
export function StepButton({ onClick, label, title = label, solid = false, children, ...rest }: { onClick: () => void; label: string; title?: string; solid?: boolean; children: ReactNode; tabIndex?: number }) {
  return (
    <button
      type="button"
      {...rest}
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
      aria-label={label}
      title={title}
      className={`press grid h-[24px] min-w-[32px] shrink-0 place-items-center rounded-pill px-[8px] text-micro font-semibold pointer-coarse:h-[30px] pointer-coarse:min-w-[38px] ${
        solid ? 'bg-ink text-on-ink hover:bg-ink-hover' : 'bg-panel-mid text-ink hover:bg-ink hover:text-on-ink'
      }`}
    >
      {children}
    </button>
  )
}

/** What both lists hand in for one series; each view takes from it what it shows. */
export interface SeriesFace {
  title: string
  /** The cover, or null — then the name stands in its place. */
  poster: ReactNode | null
  /** Seen by whoever makes the cover once it nears the screen („Lesen“). */
  holder?: React.Ref<HTMLElement>
  ratio: string
  rating?: number
  /** Where one stands, or — before the first and after the last episode — how much there is. */
  line: ReactNode
  fraction: number | null
  /** „32/48“ */
  count: string
  /** What a screen reader hears of the tile. */
  label: string
  steps?: ReactNode
  onOpen: () => void
}

/** A poster of the shelf: the picture, how far one is along its foot, and two short lines under it. */
export function PosterTile({ face, focused = false, root, tabbable = true }: { face: SeriesFace; focused?: boolean; root?: React.HTMLAttributes<HTMLDivElement>; tabbable?: boolean }) {
  const under = face.fraction !== null && face.fraction > 0 && face.fraction < 1
  return (
    <div {...root} className="group flex min-w-0 flex-col gap-[9px] rounded-card text-left outline-none">
      <button
        ref={face.holder as React.Ref<HTMLButtonElement>}
        data-cover-box
        type="button"
        tabIndex={tabbable ? undefined : -1}
        onClick={face.onOpen}
        aria-label={face.label}
        // The keyboard's place is a ring round the poster, not round the whole column, and never after a click.
        className={`press relative block w-full overflow-hidden rounded-card text-left ${face.poster ? 'bg-stage' : 'bg-panel-mid'} ${
          focused ? 'ring-2 ring-ink ring-offset-2 ring-offset-canvas' : 'group-focus-visible:ring-2 group-focus-visible:ring-ink group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-canvas'
        }`}
        style={{ aspectRatio: face.ratio }}
      >
        {face.poster ?? <NamePoster title={face.title} />}
        <RatingBadge value={face.rating} />
        {under ? (
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-[5px] bg-stage/75">
            <span className="block h-full origin-left bg-stage-accent transition-transform duration-[var(--dur-slow)] ease-[var(--ease-settle)]" style={{ transform: `scaleX(${Math.max(0.03, face.fraction ?? 0).toFixed(3)})` }} />
          </span>
        ) : null}
      </button>
      <div className="flex min-w-0 flex-col gap-[1px] px-[1px]">
        <button type="button" tabIndex={-1} onClick={face.onOpen} title={face.title} className="press truncate text-left text-small font-semibold leading-snug text-ink decoration-rule underline-offset-[3px] hover:underline">
          {face.title}
        </button>
        <span className="flex min-h-[24px] min-w-0 items-center justify-between gap-[8px] text-micro text-prose pointer-coarse:min-h-[30px]">
          <span className="truncate">{face.line}</span>
          <CountOrSteps count={face.count} steps={face.steps} />
        </span>
      </div>
    </div>
  )
}

/**
 * „Kompakt“: as many series on one screen as go — a small cover, the name, where one stands, the count. The line under
 * an entry is its progress: it fills as far as one is.
 */
export function CompactEntry({ face, focused = false, root, tabbable = true }: { face: SeriesFace; focused?: boolean; root?: React.HTMLAttributes<HTMLDivElement>; tabbable?: boolean }) {
  return (
    <div
      {...root}
      onClick={face.onOpen}
      className={`group relative flex h-[58px] min-w-0 cursor-pointer items-center gap-[11px] rounded-t-[8px] pr-[4px] text-left outline-none hover:bg-panel-soft ${focused ? 'ring-2 ring-inset ring-ink' : 'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink'}`}
    >
      <span ref={face.holder as React.Ref<HTMLSpanElement>} data-cover-box aria-hidden className={`relative block h-[46px] w-[32px] shrink-0 overflow-hidden rounded-[5px] ${face.poster ? 'bg-stage' : 'bg-panel-mid'}`}>
        {face.poster ?? <span className="absolute inset-0 grid place-items-center text-small font-semibold text-ink/70">{face.title.trim().slice(0, 1)}</span>}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <button
          type="button"
          tabIndex={tabbable ? undefined : -1}
          onClick={(event) => {
            event.stopPropagation()
            face.onOpen()
          }}
          aria-label={face.label}
          title={face.title}
          className="press truncate text-left text-small font-semibold leading-snug text-ink"
        >
          {face.title}
        </button>
        <span className="truncate text-micro text-prose">{face.line}</span>
      </span>
      <CountOrSteps count={face.count} steps={face.steps} ground="bg-panel-soft pointer-coarse:bg-transparent" />
      <span aria-hidden className="absolute inset-x-0 bottom-0 h-[2px] bg-line">
        <span className="block h-full origin-left bg-ink transition-transform duration-[var(--dur-slow)] ease-[var(--ease-settle)]" style={{ transform: `scaleX(${(face.fraction ?? 0).toFixed(3)})` }} />
      </span>
    </div>
  )
}

/** The entries of „Kompakt“ under their group's head, in as many columns as go. */
export function CompactShelf({ group }: { group: ShelfGroup }) {
  return (
    <section aria-label={group.label} className="flex min-w-0 flex-col gap-[4px]">
      <h3 className="m-0 flex items-center gap-[9px] text-body font-semibold text-ink">
        <ShapeMark shape={stateShape(group.value)} tint={['watching', 'ongoing', 'reading'].includes(group.value) ? 'bg-ink' : 'bg-muted'} className="size-[13px]" />
        {group.label}
        <span className="value text-small font-normal text-prose">{group.count}</span>
      </h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,290px),1fr))] gap-x-[22px]">{group.children}</div>
    </section>
  )
}

/* -- How far, drawn --------------------------------------------------------------------------------------------- */

export interface SeriesSegment {
  key: string | number
  /** Under the segment: „2“, „Filme“. */
  label: string
  /** For the pointer: „Staffel 2: 9 von 24 gesehen“. */
  name: string
  weight: number
  fraction: number
  /** How long it is, is not known. */
  open?: boolean
  here?: boolean
}

/** The whole series as one line, a piece for each season, filled as far as it was seen; the season one is in bears its number in ink. */
export function SegmentBar({ segments, label, thick = false, labels = true }: { segments: SeriesSegment[]; label: string; thick?: boolean; labels?: boolean }) {
  const total = segments.reduce((sum, part) => sum + part.weight, 0) || 1
  const share = segments.reduce((sum, part) => sum + part.weight * part.fraction, 0) / total
  // A piece narrower than its own number says nothing under it.
  const named = labels && segments.length > 1 && segments.length <= 14
  // … and one that carries a word („Filme“) gets the room for it, so the word never runs out at the end.
  const grow = (part: SeriesSegment) => ({ flexGrow: Math.max(part.weight, total / (named && part.label.length > 2 ? 9 : 40)), flexBasis: 0 })
  return (
    <span className="flex w-full flex-col gap-[4px]">
      <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} className={`flex w-full gap-[3px] ${thick ? 'h-[10px]' : 'h-[7px]'}`}>
        {segments.map((part) => (
          <span
            key={part.key}
            title={part.name}
            className={`h-full min-w-[8px] overflow-hidden rounded-[3px] ${part.open ? 'outline-1 -outline-offset-1 outline-dashed outline-rule' : 'bg-rule/80'}`}
            style={grow(part)}
          >
            <span className="block h-full origin-left bg-ink transition-transform duration-[var(--dur-slow)] ease-[var(--ease-settle)]" style={{ transform: `scaleX(${part.fraction.toFixed(3)})` }} />
          </span>
        ))}
      </span>
      {named ? (
        <span aria-hidden className="flex w-full gap-[3px] text-micro leading-none">
          {segments.map((part) => (
            <span key={part.key} className={`min-w-[8px] ${part.here ? 'font-semibold text-ink' : 'text-prose'}`} style={grow(part)}>
              {part.label}
            </span>
          ))}
        </span>
      ) : null}
    </span>
  )
}

/** One tick for each episode, the seen ones in ink — a season one can read at a glance. Long ones are a plain bar. */
export function TickBar({ total, seen, label }: { total: number; seen: readonly number[]; label: string }) {
  if (total > 52 || total < 2) return <ProgressBar fraction={total ? seen.length / total : 0} label={label} thick />
  const have = new Set(seen)
  return (
    <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((seen.length / total) * 100)} className="flex h-[8px] w-full gap-[2px]">
      {Array.from({ length: total }, (_, index) => (
        <span key={index} className={`h-full min-w-0 flex-1 rounded-[1.5px] ${have.has(index + 1) ? 'bg-ink' : 'bg-rule/80'}`} />
      ))}
    </span>
  )
}

/**
 * „Als Liste“: one series to a line, with room — the cover, the name and where one stands, the series as a line with its
 * seasons, what is left, and the steps. The bar fills the width that used to lie bare between the name and its figures.
 */
export function LineEntry({
  id,
  chosen,
  focused = false,
  face,
  tags,
  note,
  bar,
  counted,
  left,
  actions,
}: {
  id: string
  chosen: boolean
  focused?: boolean
  face: SeriesFace
  tags?: string[]
  note?: ReactNode
  bar: ReactNode
  counted: string
  left?: string | null
  actions?: ReactNode
}) {
  return (
    <li
      data-pick={id}
      data-chosen={chosen ? '' : undefined}
      onClick={face.onOpen}
      className={`cv-line group grid max-w-none cursor-pointer grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-x-[14px] gap-y-[8px] border-b border-line py-[12px] md:grid-cols-[64px_minmax(180px,360px)_minmax(0,1fr)_auto] md:gap-x-[28px] ${
        chosen ? 'rounded-nav bg-panel-soft ring-2 ring-inset ring-ink' : focused ? 'rounded-nav ring-2 ring-inset ring-ink' : 'hover:bg-panel-soft/70'
      }`}
    >
      <span ref={face.holder as React.Ref<HTMLSpanElement>} data-cover-box aria-hidden className={`relative row-span-2 block w-full self-start overflow-hidden rounded-[8px] md:row-span-1 ${face.poster ? 'bg-stage' : 'bg-panel-mid'}`} style={{ aspectRatio: face.ratio }}>
        {face.poster ?? <NamePoster title={face.title} />}
      </span>
      <span className="flex min-w-0 flex-col gap-[3px]">
        <span className="flex min-w-0 items-center gap-[9px]">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              face.onOpen()
            }}
            aria-label={face.label}
            title={face.title}
            className="press truncate text-left text-body font-semibold leading-snug text-ink decoration-rule underline-offset-[3px] hover:underline"
          >
            {face.title}
          </button>
          <Stars value={face.rating} size="size-[12px]" />
        </span>
        <span className="flex min-w-0 items-center gap-[7px] truncate text-small text-prose">{face.line}</span>
        {tags && tags.length > 0 ? <span className="hidden truncate text-micro text-muted md:block">{tags.slice(0, 4).join(' · ')}</span> : null}
        {note ? <span className="truncate text-small text-ink">{note}</span> : null}
      </span>
      <span className="col-span-2 col-start-2 row-start-2 flex min-w-0 flex-col gap-[7px] md:col-span-1 md:col-start-3 md:row-start-1">
        {bar}
        <span className="flex min-w-0 items-baseline justify-between gap-[12px] text-small text-prose">
          <span className="value shrink-0 text-micro">{counted}</span>
          {left ? <span className="truncate">{left}</span> : null}
        </span>
      </span>
      <span className="col-start-3 row-start-1 flex min-w-[40px] items-center justify-end gap-[6px] md:col-start-4 md:min-w-[150px]" onClick={(event) => event.stopPropagation()}>
        {actions}
      </span>
    </li>
  )
}

/**
 * One series one is in the middle of, wide enough for the next step: the cover, the name on up to two lines, the episode
 * that comes next, how far, and the step itself. Clicking anywhere else opens the series.
 */
export function ContinueCard({
  face,
  meta,
  note,
  actions,
  focused = false,
  onKeyDown,
  onFocus,
}: {
  face: SeriesFace
  meta?: ReactNode
  note?: ReactNode
  actions?: ReactNode
  focused?: boolean
  onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void
  onFocus?: (event: React.FocusEvent<HTMLElement>) => void
}) {
  return (
    <div
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('button, a, input, select')) return
        face.onOpen()
      }}
      className={`group grid h-full cursor-pointer grid-cols-[88px_minmax(0,1fr)] gap-[16px] rounded-card bg-panel-soft p-[12px] text-left transition-colors duration-[var(--dur-fast)] hover:bg-panel-mid sm:grid-cols-[108px_minmax(0,1fr)] sm:gap-[18px] ${
        focused ? 'ring-2 ring-ink' : ''
      }`}
    >
      {/* The poster is the card's own button: the keyboard's way in, and what a screen reader names. */}
      <button
        data-cover-box
        type="button"
        onClick={face.onOpen}
        aria-label={face.label}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
        className="press relative block w-full self-start overflow-hidden rounded-card bg-panel-mid outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
        style={{ aspectRatio: face.ratio }}
      >
        <span ref={face.holder as React.Ref<HTMLSpanElement>} className="absolute inset-0">
          {face.poster ?? <NamePoster title={face.title} />}
        </span>
        <RatingBadge value={face.rating} />
      </button>
      <div className="flex min-w-0 flex-col py-[2px]">
        <button type="button" tabIndex={-1} onClick={face.onOpen} title={face.title} className="press line-clamp-2 text-left text-body font-semibold leading-[1.25] text-ink decoration-rule underline-offset-[3px] hover:underline">
          {face.title}
        </button>
        <span className="mt-[3px] flex min-w-0 flex-wrap items-center gap-x-[8px] text-small text-prose">{face.line}</span>
        {note ? <span className="text-small text-ink">{note}</span> : null}
        <span className="mt-auto flex flex-col gap-[6px] pt-[10px]">
          <ProgressBar fraction={face.fraction} label={`${face.title}: Fortschritt`} thick />
          <span className="flex min-w-0 items-baseline justify-between gap-[10px] text-micro text-prose">
            <span className="value shrink-0">{face.count}</span>
            {meta ? <span className="truncate">{meta}</span> : null}
          </span>
          {actions ? <span className="flex flex-wrap items-center gap-[6px] pt-[4px]">{actions}</span> : null}
        </span>
      </div>
    </div>
  )
}

/* -- The page of one series ------------------------------------------------------------------------------------- */

/** A long text in four lines, the rest one click away; nothing to click when it fits. */
function FoldedText({ children }: { children: string }) {
  const box = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [more, setMore] = useState(false)
  useLayoutEffect(() => {
    const node = box.current
    if (!node || open) return undefined
    const measure = () => setMore(node.scrollHeight > node.clientHeight + 2)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [children, open])
  return (
    <div className="flex max-w-[68ch] flex-col items-start gap-[2px]">
      <p ref={box} className={`m-0 max-w-none whitespace-pre-line text-small leading-[1.6] text-prose ${open ? '' : 'line-clamp-4'}`}>
        {children}
      </p>
      {more || open ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen((was) => !was)} className="press rounded-nav text-small font-semibold text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
          {open ? 'Text kürzen' : 'Ganzen Text zeigen'}
        </button>
      ) : null}
    </div>
  )
}

/** The tags of a series: the first few, the rest behind their number. */
function TagLine({ tags }: { tags: string[] }) {
  const [all, setAll] = useState(false)
  const shown = all || tags.length <= 6 ? tags : tags.slice(0, 5)
  return (
    <ul aria-label="Schlagwörter" className="m-0 flex list-none flex-wrap gap-[6px] p-0">
      {shown.map((tag) => (
        <li key={tag} className="max-w-none rounded-pill bg-panel-mid px-[10px] py-[3px] text-micro text-prose">
          {tag}
        </li>
      ))}
      {shown.length < tags.length ? (
        <li className="max-w-none">
          <button type="button" onClick={() => setAll(true)} aria-label={`${tags.length - shown.length} weitere Schlagwörter zeigen`} className="press rounded-pill px-[8px] py-[3px] text-micro font-semibold text-ink hover:bg-panel-mid">
            +{tags.length - shown.length}
          </button>
        </li>
      ) : null}
    </ul>
  )
}

/**
 * The head of a series' page (1.3.12). Three things, each in its place: the cover; what the series is — name, a line of
 * facts, the text, the tags; and on a plate of its own what comes next — the episode, how far, and the buttons that go
 * on from there. Everything is said once: the four figures at the right, which repeated the line beside the poster, are
 * gone, and with them the empty column above them and the blurred cover that made a dark page muddy.
 */
export function SeriesHead({
  back,
  onBack,
  poster,
  holder,
  ratio,
  shape,
  title,
  rating,
  facts,
  notes,
  tags,
  next,
  share,
  bar,
  counted,
  left,
  goal,
  primary,
  actions,
  children,
}: {
  back: string
  onBack: () => void
  poster: ReactNode | null
  holder?: React.Ref<HTMLElement>
  ratio: string
  /** The shape of the state the series is in; it stands large and still behind the cover. */
  shape: Parameters<typeof ShapeMark>[0]['shape']
  title: string
  rating?: number
  facts: (string | null | undefined | false)[]
  notes?: string
  tags?: string[]
  /** What comes next: „Staffel 2, Folge 9“, „Alles gesehen“. */
  next: ReactNode
  /** „67 %“ */
  share?: string | null
  bar: ReactNode
  counted: string
  left?: string | null
  goal?: ReactNode
  primary?: ReactNode
  actions?: ReactNode
  /** What else there is to say: news, the folder, the calendar. */
  children?: ReactNode
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-[14px]" data-series-head>
      <button type="button" onClick={onBack} className="press inline-flex items-center gap-[6px] self-start rounded-nav text-small text-ink hover:underline">
        <svg viewBox="0 0 16 16" aria-hidden className="size-[14px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 3.5L5.5 8l4.5 4.5" />
        </svg>
        {back}
      </button>
      <div className="relative isolate grid grid-cols-[96px_minmax(0,1fr)] gap-x-[16px] gap-y-[18px] overflow-hidden rounded-card bg-panel-soft p-[14px] sm:grid-cols-[168px_minmax(0,1fr)] sm:gap-x-[26px] sm:p-[20px] lg:grid-cols-[212px_minmax(0,1fr)_clamp(320px,33%,560px)] lg:grid-rows-[auto_1fr] lg:gap-x-[32px]">
        <span aria-hidden className="absolute -left-[90px] -top-[70px] -z-10 size-[420px] bg-panel-mid/70 max-sm:hidden" style={{ clipPath: shapePath(shape) }} />
        <span
          ref={holder as React.Ref<HTMLSpanElement>}
          data-cover-box="head"
          className={`relative col-start-1 row-start-1 block w-full self-start overflow-hidden rounded-nav sm:row-span-2 sm:rounded-card ${poster ? 'bg-stage' : 'bg-panel-strong'}`}
          style={{ aspectRatio: ratio }}
        >
          {poster ?? <NamePoster title={title} />}
        </span>

        <div className="col-start-2 row-start-1 flex min-w-0 flex-col gap-[6px] self-center sm:self-start sm:pt-[4px]">
          <h2 className="display-md m-0 min-w-0 text-balance [overflow-wrap:anywhere] lg:display-lg">{title}</h2>
          <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[4px] text-small text-prose">
            <Stars value={rating} size="size-[15px]" />
            <span>{facts.filter(Boolean).join(' · ')}</span>
          </div>
        </div>

        {/* What comes next, on paper of its own: under the name on a phone, at the right on a wide screen. */}
        <div className="col-span-2 row-start-2 flex min-w-0 flex-col gap-[12px] rounded-nav bg-canvas p-[16px] sm:row-start-3 lg:col-span-1 lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:self-stretch lg:p-[18px] xl:p-[22px]" data-series-next>
          <div className="flex items-baseline justify-between gap-[12px]">
            <p className="m-0 min-w-0 max-w-none text-heading-sm font-semibold leading-[1.2] text-ink xl:text-heading">{next}</p>
            {share ? <span className="value shrink-0 text-small text-prose xl:text-body">{share}</span> : null}
          </div>
          {bar}
          <div className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[2px] text-small text-prose">
            <span>{counted}</span>
            {left ? <span>{left}</span> : null}
          </div>
          {goal ? <p className="m-0 max-w-none text-small text-ink">{goal}</p> : null}
          <div className="mt-auto flex flex-col gap-[10px] pt-[4px]">
            {primary ? <div className="flex [&>button]:w-full">{primary}</div> : null}
            {actions ? <div className="flex flex-wrap items-center gap-[8px]">{actions}</div> : null}
          </div>
        </div>

        <div className="col-span-2 row-start-3 flex min-w-0 flex-col gap-[12px] sm:col-span-1 sm:col-start-2 sm:row-start-2 empty:hidden">
          {notes ? <FoldedText>{notes}</FoldedText> : null}
          {tags && tags.length > 0 ? <TagLine tags={tags} /> : null}
          {children}
        </div>
      </div>
    </section>
  )
}

/** One remark in the head of a series: a sign, a sentence on one line of its own, and what can be done about it. */
export function HeadNote({ icon, children, actions, ...rest }: { icon?: ReactNode; children: ReactNode; actions?: ReactNode; role?: string }) {
  return (
    <div {...rest} className="flex min-w-0 max-w-[78ch] items-start gap-[9px] text-small leading-[1.5] text-prose">
      {icon ? <span className="mt-[3px] shrink-0 text-ink">{icon}</span> : null}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-[14px] gap-y-[6px]">
        <span className="min-w-0">{children}</span>
        {actions}
      </div>
    </div>
  )
}

/* -- The bar over a list ---------------------------------------------------------------------------------------- */

/** A filter that is on, as a pill that takes itself away. */
export function ActiveFilter({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <button type="button" onClick={onClear} aria-label={`Filter „${label}“ entfernen`} className="press flex items-center gap-[7px] rounded-pill bg-panel-mid px-[12px] py-[5px] text-small text-ink hover:bg-panel-strong">
      {label}
      <svg viewBox="0 0 16 16" aria-hidden className="size-[10px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M4 4l8 8M12 4l-8 8" />
      </svg>
    </button>
  )
}

/** One part of the bar's menu: its name and what is chosen there. */
export function MenuPart({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col items-start gap-[7px] px-[10px] py-[8px]">
      <span className="text-micro font-semibold text-prose">{label}</span>
      {children}
    </div>
  )
}

/** The head of a page lives in `PageHead.tsx` (1.3.7: every page wears it); kept here for the lists' imports. */
export { PageHead } from './PageHead'

/** A pill of the bar under the head: tinted, ink when chosen — no ring, as in „Was ist neu“. */
export const pillClass = (active: boolean) =>
  `press flex items-center gap-[6px] rounded-pill px-[12px] py-[5px] text-small transition-colors ${active ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`

/** The states as pills with their counts; a state nobody is in shows only while it is chosen. */
export function StatePills<T extends string>({ options, value, onChange }: { options: { value: T; label: string; count: number; quiet?: boolean }[]; value: T; onChange: (value: T) => void }) {
  return (
    <div role="radiogroup" aria-label="Stand" className="flex flex-wrap items-center gap-[6px]">
      {options.map((option) => {
        const active = value === option.value
        if (!option.count && !active) return null
        return (
          <button key={option.value} type="button" role="radio" aria-checked={active} onClick={() => onChange(option.value)} className={`${pillClass(active)} ${option.quiet && !active ? 'ml-[6px]' : ''}`} data-pill={option.value}>
            <span>{option.label}</span>
            <span className={`value text-micro ${active ? 'text-on-ink/75' : 'text-prose'}`}>{option.count}</span>
          </button>
        )
      })}
    </div>
  )
}

/** The tags, in the bar's menu: each a pill that switches itself; none chosen is all. A library read from the web knows dozens of them, and they stood in rows over the list. */
export function TagPills({ tags, value, onChange }: { tags: string[]; value: string | null; onChange: (tag: string | null) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-[5px]">
      {tags.map((tag) => (
        <button key={tag} type="button" aria-pressed={value === tag} onClick={() => onChange(value === tag ? null : tag)} className={`press rounded-pill px-[9px] py-[4px] text-micro ${value === tag ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`}>
          #{tag}
        </button>
      ))}
    </div>
  )
}

/**
 * A long table (Merkliste, „Lesen“) draws its rows in steps: table rows cannot skip their layout and paint while off
 * screen (`content-visibility` does not apply to them), so three hundred rows were laid out and painted with every
 * scrolled frame. The next step comes by itself well before the end is on screen; sorting and Ctrl+A see every row
 * (they work on the data, not on the page).
 */
export function useGrowingRows(total: number, step = 60): { shown: number; sentinel: (node: Element | null) => void } {
  const [shown, setShown] = useState(step)
  const observer = useRef<IntersectionObserver | null>(null)
  const sentinel = useCallback(
    (node: Element | null) => {
      observer.current?.disconnect()
      observer.current = null
      if (!node || typeof IntersectionObserver === 'undefined') return
      observer.current = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) setShown((now) => Math.min(total, now + step))
        },
        { rootMargin: '900px 0px' },
      )
      observer.current.observe(node)
    },
    [total, step],
  )
  useEffect(() => () => observer.current?.disconnect(), [])
  return { shown: Math.min(total, shown), sentinel }
}

/**
 * A list begins with what fits the screen, and a little more; the rest follows right after, in pieces that leave the page
 * free (1.3.19). Opened with three hundred series, the page stood still for a third of a second on a phone before the tab
 * even answered. `whole`: all of it from the start — where one comes back to a place further down.
 */
export function useFirstScreen<Group extends { entries: readonly unknown[] }>(groups: Group[], whole = false): (Group & { count: number })[] {
  const [rest, setRest] = useState(whole)
  const any = groups.length > 0
  useEffect(() => {
    if (any && !rest) startTransition(() => setRest(true))
  }, [any, rest])
  const counted = groups.map((group) => ({ ...group, count: group.entries.length }))
  if (rest || typeof window === 'undefined') return counted
  // No view puts an entry on less room than this.
  let room = Math.max(16, Math.ceil((window.innerWidth * window.innerHeight) / 16_000))
  return counted.flatMap((group) => {
    if (room <= 0) return []
    const entries = group.entries.slice(0, room)
    room -= entries.length
    return [{ ...group, entries } as Group & { count: number }]
  })
}

/** The row at the foot of a table drawn in steps: the next step comes when it nears the screen. */
export function MoreRows({ left, columns, sentinel }: { left: number; columns: number; sentinel: (node: Element | null) => void }) {
  if (left <= 0) return null
  return (
    <tr ref={sentinel} aria-hidden data-more-rows>
      <td colSpan={columns} className="px-[10px] py-[10px] text-small text-muted">
        Noch {left} …
      </td>
    </tr>
  )
}

/**
 * A tile of the „Kacheln“ view (1.3.5): the cover fills the whole tile, a plate at its foot carries the name,
 * where one stands, +1 and the bar; the state sits at the top as a small mark. The plate lets taps through to the
 * tile (it opens the series) — only what is meant to be pressed on it takes them (`pointer-events-auto`). Shared by Merkliste and „Lesen“.
 */
export function KachelFrame({
  cover,
  fallback,
  stateLabel,
  stateMark,
  rating,
  label,
  onOpen,
  plate,
  holder,
}: {
  /** The tile's button, for whoever must see when it comes into view (the covers of „Lesen“ are made then). */
  holder?: React.Ref<HTMLButtonElement>
  cover: ReactNode
  fallback: string
  stateLabel: string
  stateMark: ReactNode
  rating?: number
  label: string
  onOpen: () => void
  plate: ReactNode
}) {
  // „Am Lesen · 47 offen“: on a narrow tile the state alone, so it never runs under the stars.
  const [state, more] = stateLabel.split(' · ')
  return (
    <div className="@container group relative flex aspect-[4/5] min-w-0 flex-col overflow-hidden rounded-card bg-panel-mid focus-within:ring-2 focus-within:ring-ink focus-within:ring-offset-2 focus-within:ring-offset-canvas" data-kachel>
      <button ref={holder} data-cover-box type="button" onClick={onOpen} aria-label={label} className="press absolute inset-0 block overflow-hidden text-left">
        {cover ?? (
          <span aria-hidden className="absolute inset-x-0 top-0 bottom-[38%] flex items-center justify-center p-[12%] text-center text-subheading font-semibold leading-[1.15] text-ink/45">
            <span className="line-clamp-3 break-words">{fallback}</span>
          </span>
        )}
      </button>
      <span className={`pointer-events-none absolute left-[8px] top-[8px] z-10 flex items-center gap-[5px] rounded-pill bg-canvas px-[8px] py-[3px] text-micro font-semibold text-ink ${rating ? 'max-w-[calc(100%-64px)]' : 'max-w-[calc(100%-16px)]'}`}>
        {stateMark}
        <span className="truncate">
          {state}
          {more ? <span className="hidden @min-[200px]:inline"> · {more}</span> : null}
        </span>
      </span>
      <RatingBadge value={rating} />
      <div className="pointer-events-none relative z-10 mt-auto m-[8px] flex min-w-0 flex-col gap-[5px] rounded-nav bg-canvas px-[10px] pb-[9px] pt-[8px] transition-transform duration-[var(--dur-base)] ease-[var(--ease-settle)] group-hover:-translate-y-[3px]">
        {plate}
      </div>
    </div>
  )
}
