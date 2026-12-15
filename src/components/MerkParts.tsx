/**
 * Small parts the Merkliste and „Lesen“ share, so the reader's pages look like
 * the list's: the progress line, the „Mehr“ menu and its items, and the
 * poster that is only a name.
 */

import { ShapeMark, stateShape } from './ShapeArt'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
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
      className={`block w-full overflow-hidden rounded-pill bg-panel-strong ${thick ? 'h-[6px]' : 'h-[4px]'}`}
    >
      <span className="block h-full rounded-pill bg-ink transition-[width] duration-[var(--dur-slow)] ease-[var(--ease-settle)]" style={{ width: `${Math.round((fraction ?? 0) * 100)}%` }} />
    </span>
  )
}

/**
 * „Mehr“: what is not needed every day, in one place that opens from its
 * button — history, shuffle, statistics, sharing, the view and the order.
 * Closes on a click beside it and on Escape.
 */
/** `label` (1.2.19): what the button says, when it is not „Mehr“ — a chapter's „✓ In Drive“ that opens its actions. */
export function MoreMenu({ children, align = 'right', size = 'sm', label }: { children: ReactNode; align?: 'left' | 'right'; size?: 'sm' | 'md'; label?: ReactNode }) {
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
      <Button type="button" size={size} variant="quiet" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {label ?? 'Mehr'}
        <svg viewBox="0 0 16 16" aria-hidden className="size-[12px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </Button>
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
      {pressed === undefined ? null : <span className="value text-micro text-prose">{pressed ? 'an' : 'aus'}</span>}
    </button>
  )
}

/** A poster without a cover: the name itself, set on the tint. */
export function NamePoster({ title, large = false }: { title: string; large?: boolean }) {
  return (
    <span aria-hidden className={`absolute inset-0 flex items-center justify-center p-[12%] text-center font-semibold leading-[1.15] text-ink/45 ${large ? 'text-heading-sm' : 'text-subheading'}`}>
      <span className="line-clamp-4 break-words">{title}</span>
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
    <span role="radiogroup" aria-label="Ansicht" data-view-choice className="inline-flex shrink-0 rounded-nav bg-raised p-[3px] ring-1 ring-inset ring-line">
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
            className={`press grid h-[28px] w-[34px] place-items-center rounded-[7px] ${on ? 'bg-ink text-on-ink' : 'text-prose hover:bg-panel-soft hover:text-ink'}`}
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

/** Where a series stands, as a small drawn sign: the same five for watching and reading. */
export type ShelfStatus = 'watching' | 'reading' | 'later' | 'paused' | 'done' | 'dropped'

export function StatusGlyph({ status, className = 'size-[16px]' }: { status: ShelfStatus; className?: string }) {
  const path =
    status === 'watching' ? (
      <path d="M5.5 3.8v8.4L12.2 8z" />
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

/**
 * The first slot of a group on the shelf: a divider card, as in a record shop. The groups no longer
 * stand one under the other, each in a row of its own that ended after two posters and left the rest
 * of a wide screen bare; they follow each other on one shelf, and this card says where one begins.
 */
export function ShelfDivider({ label, count, status }: { label: string; count: number; status: ShelfStatus }) {
  return (
    <h3 className="m-0 flex min-h-[148px] flex-col justify-between self-stretch rounded-card bg-panel-soft p-[14px] text-ink ring-1 ring-inset ring-line">
      <ShapeMark shape={stateShape(status)} tint={status === 'watching' || status === 'reading' ? 'bg-ink text-on-ink' : 'bg-panel-mid'} className={`size-[38px] ${status === 'watching' || status === 'reading' ? 'text-on-ink' : 'text-ink'}`}>
        <StatusGlyph status={status} />
      </ShapeMark>
      <span className="flex flex-col gap-[2px]">
        <span className="value text-heading-sm font-semibold leading-none">{count}</span>
        <span className="text-body font-semibold">{label}</span>
      </span>
    </h3>
  )
}

/**
 * One series one is in the middle of: the poster, where it stands, how far, and the step forward
 * right there — the band at the top of both lists. Clicking anywhere else on the card opens the series.
 */
export function ContinueCard({
  poster,
  ratio,
  title,
  rating,
  line,
  fraction,
  progress,
  meta,
  actions,
  note,
  label,
  onOpen,
  focused,
  onKeyDown,
  onFocus,
}: {
  poster: ReactNode
  ratio: string
  title: string
  rating?: number
  line: ReactNode
  fraction: number | null
  progress: string
  meta?: ReactNode
  actions?: ReactNode
  note?: ReactNode
  label: string
  onOpen: () => void
  focused?: boolean
  onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void
  onFocus?: (event: React.FocusEvent<HTMLElement>) => void
}) {
  return (
    <div
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('button, a, input, select')) return
        onOpen()
      }}
      className={`group grid cursor-pointer grid-cols-[76px_minmax(0,1fr)] gap-[16px] rounded-card bg-panel-soft p-[12px] text-left transition-colors duration-[var(--dur-fast)] hover:bg-panel-mid sm:grid-cols-[96px_minmax(0,1fr)] ${
        focused ? 'ring-2 ring-ink' : ''
      }`}
    >
      {/* The poster is the card's own button: the keyboard's way in, and what a screen reader names. */}
      <button
        type="button"
        onClick={onOpen}
        aria-label={label}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
        className="press relative block w-full self-start overflow-hidden rounded-card bg-panel-mid outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
        style={{ aspectRatio: ratio }}
      >
        {poster}
      </button>
      <div className="flex min-w-0 flex-col gap-[8px] py-[2px]">
        <div className="flex min-w-0 flex-col gap-[2px]">
          <span className="flex min-w-0 items-center gap-[8px]">
            <button
              type="button"
              tabIndex={-1}
              onClick={onOpen}
              title={title}
              className="press truncate text-left text-subheading font-semibold leading-snug text-ink decoration-rule underline-offset-[3px] hover:underline"
            >
              {title}
            </button>
            <Stars value={rating} size="size-[12px]" />
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-[8px] gap-y-[2px] text-small text-prose">{line}</span>
        </div>
        <div className="flex flex-col gap-[5px]">
          <ProgressBar fraction={fraction} label={`${title}: Fortschritt`} thick />
          <span className="flex flex-wrap items-baseline justify-between gap-x-[10px] gap-y-[2px] text-micro text-prose">
            <span className="value">{progress}</span>
            {meta ? <span>{meta}</span> : null}
          </span>
        </div>
        {note ? <div className="text-small text-ink">{note}</div> : null}
        {actions ? <div className="mt-auto flex flex-wrap items-center gap-[6px] pt-[2px]">{actions}</div> : null}
      </div>
    </div>
  )
}

/** The figures of a list at a glance: a number, and under it what it counts (read in that order, „4 am Schauen“). */
export function Figures({ items }: { items: { value: string; label: string }[] }) {
  return (
    <div className="grid grid-cols-3 gap-x-[16px] gap-y-[14px] sm:flex sm:flex-wrap sm:gap-x-[36px]">
      {items.map((item) => (
        <div key={item.label} className="flex min-w-0 flex-col gap-[3px]">
          <span className="value text-subheading font-semibold leading-none text-ink sm:text-heading-sm">{item.value}</span>
          <span className="text-small leading-[1.3] text-prose">{item.label}</span>
        </div>
      ))}
    </div>
  )
}

/**
 * The head of a series page: a band on the tint with the cover itself, blurred and faint, behind the
 * poster's side — the page takes its colour from the series without the words standing on a picture
 * (they stand where the picture has faded out, so their contrast is that of the tint).
 */
export function SeriesStage({ backdrop, children }: { backdrop: ReactNode | null; children: ReactNode }) {
  return (
    <section className="relative isolate overflow-hidden rounded-card bg-panel-soft">
      {backdrop ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 -z-10 w-[min(70%,720px)] scale-110 opacity-45 blur-[36px] [mask-image:linear-gradient(to_right,black_25%,transparent_100%)]"
        >
          {backdrop}
        </span>
      ) : null}
      <div className="p-[16px] sm:p-[24px] lg:p-[28px]">{children}</div>
    </section>
  )
}

/**
 * The head of Merkliste and „Lesen“ (1.3.3: „sehen nicht wie das neue Design vom Lockscreen und den Release Notes
 * aus und sind sehr cluttered“): one tinted block as in „Was ist neu“ — the page's shapes, its name, where it
 * comes from, and the figures as one line of words instead of a row of big numbers — with the few actions at its
 * right. Everything else (filters, search) stands in one calm bar under it.
 */
export function PageHead({
  art,
  title,
  line,
  facts,
  actions,
}: {
  art: ReactNode
  title: string
  line?: ReactNode
  facts?: { value: string; label: string }[]
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-[18px] gap-y-[14px] rounded-card bg-panel-soft px-[16px] py-[16px] sm:px-[22px] sm:py-[20px]" data-page-head>
      {art}
      <div className="min-w-0 flex-1 basis-[220px]">
        <h2 className="display-md">{title}</h2>
        {line ? <p className="m-0 mt-[2px] text-body text-prose">{line}</p> : null}
        {facts && facts.length > 0 ? (
          <p className="m-0 mt-[8px] flex flex-wrap gap-x-[16px] gap-y-[2px] text-small text-prose" data-page-facts>
            {facts.map((fact) => (
              <span key={fact.label}>
                <span className="value font-semibold text-ink">{fact.value}</span> {fact.label}
              </span>
            ))}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex w-full flex-wrap items-center gap-[8px] sm:w-auto">{actions}</div> : null}
    </div>
  )
}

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

/** Tags as a quiet row of pills that switch themselves; no label, no „Alle“ — none chosen is all. */
export function TagPills({ tags, value, onChange }: { tags: string[]; value: string | null; onChange: (tag: string | null) => void }) {
  if (tags.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-[6px]" aria-label="Schlagwörter" role="group">
      {tags.map((tag) => (
        <button key={tag} type="button" aria-pressed={value === tag} onClick={() => onChange(value === tag ? null : tag)} className={`press rounded-pill px-[10px] py-[3px] text-micro transition-colors ${value === tag ? 'bg-ink font-semibold text-on-ink' : 'text-prose hover:bg-panel-soft hover:text-ink'}`}>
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
  return (
    <div className="group relative flex aspect-[4/5] min-w-0 flex-col overflow-hidden rounded-card bg-panel-mid focus-within:ring-2 focus-within:ring-ink focus-within:ring-offset-2 focus-within:ring-offset-canvas" data-kachel>
      <button ref={holder} type="button" onClick={onOpen} aria-label={label} className="press absolute inset-0 block overflow-hidden text-left">
        {cover ?? (
          <span aria-hidden className="absolute inset-x-0 top-0 bottom-[38%] flex items-center justify-center p-[12%] text-center text-subheading font-semibold leading-[1.15] text-ink/45">
            <span className="line-clamp-3 break-words">{fallback}</span>
          </span>
        )}
      </button>
      <span className="pointer-events-none absolute left-[8px] top-[8px] z-10 flex max-w-[calc(100%-16px)] items-center gap-[5px] rounded-pill bg-canvas px-[8px] py-[3px] text-micro font-semibold text-ink">
        {stateMark}
        <span className="truncate">{stateLabel}</span>
      </span>
      {rating ? (
        <span className="pointer-events-none absolute right-[8px] top-[8px] z-10 flex items-center gap-[3px] rounded-pill bg-stage/90 px-[6px] py-[2px] text-micro font-semibold text-stage-ink ring-1 ring-inset ring-white/15">
          <span className="text-stage-accent">★</span>
          <span>{rating}</span>
        </span>
      ) : null}
      <div className="pointer-events-none relative z-10 mt-auto m-[8px] flex min-w-0 flex-col gap-[5px] rounded-nav bg-canvas px-[10px] pb-[9px] pt-[8px] transition-transform duration-[var(--dur-base)] ease-[var(--ease-settle)] group-hover:-translate-y-[3px]">
        {plate}
      </div>
    </div>
  )
}
