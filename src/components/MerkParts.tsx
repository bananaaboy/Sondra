/**
 * Small parts the Merkliste and „Lesen“ share, so the reader's pages look like
 * the list's: the progress line, the „Mehr“ menu and its items, and the
 * poster that is only a name.
 */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import { Button } from './ui/primitives'

export function ProgressBar({ fraction, label }: { fraction: number | null; label: string }) {
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}
      className="block h-[4px] w-full overflow-hidden rounded-pill bg-panel-strong"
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
export function MoreMenu({ children, align = 'right', size = 'sm' }: { children: ReactNode; align?: 'left' | 'right'; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState<{ side: 'left' | 'right'; shift: number }>({ side: align, shift: 0 })
  const box = useRef<HTMLSpanElement>(null)
  // The menu opens to the side that has room. On a narrow screen the button can sit so that neither side holds the
  // whole menu; then it is pushed back inside the screen instead of running off its edge.
  useLayoutEffect(() => {
    if (!open || !box.current) return
    const rect = box.current.getBoundingClientRect()
    const width = Math.min(260, window.innerWidth - 16)
    const room = { right: rect.right - width >= 8, left: rect.left + width <= window.innerWidth - 8 }
    const other = align === 'left' ? 'right' : 'left'
    if (room[align]) setPlace({ side: align, shift: 0 })
    else if (room[other]) setPlace({ side: other, shift: 0 })
    else setPlace({ side: 'left', shift: Math.min(0, window.innerWidth - 8 - width - rect.left) })
  }, [open, align])
  useEffect(() => {
    if (!open) return undefined
    const away = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
    }
    document.addEventListener('mousedown', away)
    window.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('mousedown', away)
      window.removeEventListener('keydown', escape, true)
    }
  }, [open])
  return (
    <span ref={box} className="relative">
      <Button type="button" size={size} variant="quiet" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        Mehr
        <svg viewBox="0 0 16 16" aria-hidden className="size-[12px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </Button>
      {open ? (
        <div
          onClick={(event) => {
            // An action closes it; a choice inside (the view, the order) leaves it open.
            if ((event.target as HTMLElement).closest('[data-closes]')) setOpen(false)
          }}
          style={place.shift ? { left: place.shift } : undefined}
          className={`drop elevate-lift absolute ${place.side === 'left' ? 'left-0' : 'right-0'} top-full z-30 mt-[6px] flex w-[260px] max-w-[calc(100vw-16px)] flex-col gap-[2px] rounded-card bg-raised p-[6px] ring-1 ring-inset ring-rule`}
        >
          {children}
        </div>
      ) : null}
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

/** How an overview shows its series: posters on a shelf, or a list of lines. */
export type MerkView = 'poster' | 'liste'

export function ViewChoice({ value, onChange }: { value: MerkView; onChange: (view: MerkView) => void }) {
  return (
    <span role="radiogroup" aria-label="Ansicht" className="inline-flex shrink-0 rounded-nav bg-raised p-[3px] ring-1 ring-inset ring-line">
      {(['poster', 'liste'] as const).map((option) => {
        const on = value === option
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={option === 'poster' ? 'Als Poster' : 'Als Liste'}
            title={option === 'poster' ? 'Als Poster' : 'Als Liste'}
            onClick={() => onChange(option)}
            className={`press grid h-[28px] w-[34px] place-items-center rounded-[7px] ${on ? 'bg-ink text-on-ink' : 'text-prose hover:bg-panel-soft hover:text-ink'}`}
          >
            <svg viewBox="0 0 16 16" aria-hidden className="size-[15px]" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
              {option === 'poster' ? (
                <>
                  <rect x="2.5" y="2.5" width="4.5" height="6.5" rx="1" />
                  <rect x="9" y="2.5" width="4.5" height="6.5" rx="1" />
                  <path d="M2.5 12h4.5M9 12h4.5" />
                </>
              ) : (
                <>
                  <rect x="2.5" y="2.75" width="2.5" height="3.5" rx="0.6" />
                  <rect x="2.5" y="9.75" width="2.5" height="3.5" rx="0.6" />
                  <path d="M7.5 3.75h6M7.5 6h3.5M7.5 10.75h6M7.5 13h3.5" />
                </>
              )}
            </svg>
          </button>
        )
      })}
    </span>
  )
}
