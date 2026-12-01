/**
 * Small parts the Merkliste and „Lesen“ share, so the reader's pages look like
 * the list's: the progress line, the „Mehr“ menu and its items, and the
 * poster that is only a name.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'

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
      <span
        className="block h-full rounded-pill bg-ink transition-[width] duration-[var(--dur-slow)] ease-[var(--ease-settle)]"
        style={{ width: `${Math.round((fraction ?? 0) * 100)}%` }}
      />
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
  const box = useRef<HTMLSpanElement>(null)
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
          className={`drop elevate-lift absolute ${align === 'left' ? 'left-0' : 'right-0'} top-full z-30 mt-[6px] flex w-[260px] flex-col gap-[2px] rounded-card bg-raised p-[6px] ring-1 ring-inset ring-rule`}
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
    <span
      aria-hidden
      className={`absolute inset-0 flex items-center justify-center p-[12%] text-center font-semibold leading-[1.15] text-ink/45 ${
        large ? 'text-heading-sm' : 'text-subheading'
      }`}
    >
      <span className="line-clamp-4 break-words">{title}</span>
    </span>
  )
}
