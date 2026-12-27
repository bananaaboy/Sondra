/**
 * Many series at once (4.12.2026, „bulk bearbeiten … Shift und Ctrl … Status
 * anpassen und alles, was es gemeinsam hat“): the Merkliste and „Lesen“ share
 * this. Ctrl/⌘ + click takes a series in or out, Shift + click takes a run
 * from the last one, as in a file manager (`clickSelect`, the same rule as the
 * Ordner tab); with the finger, „Auswählen“ in „Mehr“ starts it and a tap
 * takes or leaves. Escape ends it, Ctrl+A takes every series shown.
 *
 * What is chosen is changed in one go — one write to the list, not one per
 * series — through a dock at the foot of the page: the state, the stars, a tag
 * on or off, and what the tab adds of its own.
 */

import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'

import { clickSelect } from '../lib/folder'
import { Button, Select, TextInput } from './ui/primitives'
import { haptic } from '../lib/haptics'

export interface BulkPick {
  chosen: Set<string>
  /** Taking series, by keys or by a tap. */
  active: boolean
  /** Starts it for a finger: from here a tap takes a series. */
  start: () => void
  stop: () => void
  all: () => void
  none: () => void
  /** On the element that holds the tiles: turns a click with Ctrl/⌘/Shift (or any while active) into taking. */
  capture: {
    onClickCapture: (event: MouseEvent<HTMLElement>) => void
    onMouseDownCapture: (event: MouseEvent<HTMLElement>) => void
  }
}

/** `order` is the ids as they stand on the page, for Shift's runs and Ctrl+A. */
export function useBulkPick(order: string[]): BulkPick {
  const [chosen, setChosenState] = useState<Set<string>>(() => new Set())
  // The choice as of the last click, not the last render: clicks that come
  // faster than the page draws must build on each other.
  const chosenRef = useRef(chosen)
  const setChosen = useCallback((next: Set<string> | ((current: Set<string>) => Set<string>)) => {
    const value = typeof next === 'function' ? next(chosenRef.current) : next
    chosenRef.current = value
    setChosenState(value)
  }, [])
  const [tapping, setTapping] = useState(false)
  const tappingRef = useRef(tapping)
  tappingRef.current = tapping
  const anchor = useRef<string | null>(null)
  const orderRef = useRef(order)
  orderRef.current = order
  const active = tapping || chosen.size > 0

  const stop = useCallback(() => {
    setChosen(new Set())
    setTapping(false)
    anchor.current = null
  }, [setChosen])
  const all = useCallback(() => setChosen(new Set(orderRef.current)), [setChosen])
  const none = useCallback(() => setChosen(new Set()), [setChosen])

  // What is no longer on the page (filtered away, removed) is no longer chosen.
  const shown = order.join('\n')
  useEffect(() => {
    const ids = new Set(orderRef.current)
    const current = chosenRef.current
    const kept = [...current].filter((id) => ids.has(id))
    if (kept.length !== current.size) setChosen(new Set(kept))
  }, [shown, setChosen])

  useEffect(() => {
    if (!active) return undefined
    const keys = (event: KeyboardEvent) => {
      // Typing keeps its keys; a list box in the dock does not (Escape there still ends it).
      const field = (event.target as HTMLElement | null)?.closest('input:not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable="true"], dialog')
      const inDock = (event.target as HTMLElement | null)?.closest('[data-bulk-dock]')
      if (event.key === 'Escape' && (!field || inDock)) {
        event.preventDefault()
        stop()
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' && !field) {
        event.preventDefault()
        all()
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [active, stop, all])

  const pickOf = (event: MouseEvent<HTMLElement>) => (event.target as HTMLElement).closest<HTMLElement>('[data-pick]')?.dataset.pick ?? null
  const capture = {
    onMouseDownCapture: (event: MouseEvent<HTMLElement>) => {
      // Shift + click would otherwise select the text between two tiles.
      if (event.shiftKey && pickOf(event)) event.preventDefault()
    },
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      const id = pickOf(event)
      if (!id) return
      const keyed = event.ctrlKey || event.metaKey || event.shiftKey
      if (!keyed && !tappingRef.current && chosenRef.current.size === 0) return
      event.preventDefault()
      event.stopPropagation()
      const next = clickSelect(chosenRef.current, orderRef.current, anchor.current, id, { toggle: keyed ? event.ctrlKey || event.metaKey : true, range: event.shiftKey })
      anchor.current = next.anchor
      if (!keyed) haptic('tick')
      setChosen(next.selected)
    },
  }
  return { chosen, active, start: () => setTapping(true), stop, all, none, capture }
}

/**
 * What a tile not seen yet is taken for (`cv-pick`): the height of one that is on the screen, measured once per list
 * and width. The list is then as long as it will be, and nothing moves under a scrolling finger.
 */
let guessAt = 0
function guessTileHeight(tile: HTMLElement | null) {
  if (tile && !guessAt) lookSoon(tile, 3)
}
function lookSoon(tile: HTMLElement, frames: number) {
  guessAt = requestAnimationFrame(() => {
    guessAt = 0
    // The browser decides only after a frame which tiles it draws; before that each has the guess as its height.
    if (frames > 0) return lookSoon(tile, frames - 1)
    const list = tile.closest<HTMLElement>('[role="tabpanel"]')
    if (!list) return
    for (const one of list.querySelectorAll<HTMLElement>('.cv-pick')) {
      const box = one.getBoundingClientRect()
      if (box.bottom <= 0) continue
      if (box.top >= window.innerHeight) return
      const height = `${Math.round(box.height)}px`
      if (box.height > 0 && list.style.getPropertyValue('--pick-h') !== height) list.style.setProperty('--pick-h', height)
      return
    }
  })
}

/** Around a tile: the mark that it is chosen. The tile itself stays as it is. */
export function Pickable({ id, chosen, children, className = '' }: { id: string; chosen: boolean; children: ReactNode; className?: string }) {
  return (
    <div ref={guessTileHeight} data-pick={id} data-chosen={chosen ? '' : undefined} className={`cv-pick relative min-w-0 ${className}`}>
      {children}
      {chosen ? (
        <span aria-hidden className="pointer-events-none absolute inset-[-4px] z-10 rounded-[18px] ring-2 ring-ink">
          <span className="absolute left-[6px] top-[6px] pin-shape grid size-[28px] place-items-center bg-ink text-on-ink [clip-path:var(--shape-flower)]">
            <svg viewBox="0 0 16 16" className="size-[13px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3.5 8.5l3 3 6-7" />
            </svg>
          </span>
        </span>
      ) : null}
    </div>
  )
}

/** The status choices both tabs have; values are the tab's own. */
export interface BulkOption<T extends string> {
  value: T
  label: string
}

/**
 * The dock: how many, all or none, and the changes. `tags` are those any
 * chosen series has (to take off); a new one is typed.
 */
export function BulkDock<T extends string>({
  pick,
  total,
  statuses,
  onStatus,
  onRating,
  tags,
  onTag,
  extra,
  onRemove,
  removeLabel,
}: {
  pick: BulkPick
  total: number
  statuses: BulkOption<T>[]
  onStatus: (status: T | null) => void
  onRating: (rating: number) => void
  tags: string[]
  onTag: (tag: string, on: boolean) => void
  extra?: ReactNode
  onRemove?: () => void
  removeLabel?: string
}) {
  const count = pick.chosen.size
  const [tag, setTag] = useState('')
  const [asking, setAsking] = useState(false)
  useEffect(() => setAsking(false), [count])
  if (!pick.active) return null
  const disabled = count === 0
  const addTag = () => {
    const clean = tag.trim().replace(/^#/, '')
    if (!clean || disabled) return
    onTag(clean, true)
    setTag('')
  }
  return (
    <div
      role="toolbar"
      aria-label="Ausgewählte Serien bearbeiten"
      data-bulk-dock
      className="dock sticky bottom-[12px] z-20 flex flex-wrap items-center gap-[8px] rounded-card bg-raised p-[10px] text-small shadow-[var(--shadow-lift)] ring-1 ring-inset ring-rule"
    >
      <span className="value px-[4px] font-semibold text-ink" aria-live="polite">
        {count === 0 ? 'Nichts ausgewählt' : `${count} ausgewählt`}
      </span>
      <Button size="sm" variant="ghost" onClick={count === total ? pick.none : pick.all}>
        {count === total ? 'Keine' : 'Alle'}
      </Button>
      <span aria-hidden className="mx-[2px] hidden h-[22px] w-px bg-line sm:block" />
      <Select
        aria-label="Stand der ausgewählten setzen"
        value=""
        disabled={disabled}
        onChange={(event) => {
          const value = event.target.value
          if (!value) return
          onStatus(value === '-' ? null : (value as T))
        }}
        className="w-auto! py-[7px] text-small"
      >
        <option value="">Stand …</option>
        {statuses.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
      <Select
        aria-label="Bewertung der ausgewählten setzen"
        value=""
        disabled={disabled}
        onChange={(event) => event.target.value && onRating(Number(event.target.value))}
        className="w-auto! py-[7px] text-small"
      >
        <option value="">Bewertung …</option>
        {[5, 4, 3, 2, 1].map((stars) => (
          <option key={stars} value={stars}>
            {'★'.repeat(stars)}
          </option>
        ))}
        <option value="0">Keine Bewertung</option>
      </Select>
      <span className="flex items-center gap-[4px]">
        <TextInput
          aria-label="Schlagwort zu den ausgewählten hinzufügen"
          placeholder="Schlagwort"
          value={tag}
          disabled={disabled}
          onChange={(event) => setTag(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              addTag()
            }
          }}
          className="w-[130px]! py-[7px] text-small"
        />
        <Button size="sm" variant="quiet" disabled={disabled || !tag.trim()} onClick={addTag}>
          Hinzufügen
        </Button>
      </span>
      {tags.length > 0 ? (
        <Select
          aria-label="Schlagwort von den ausgewählten entfernen"
          value=""
          disabled={disabled}
          onChange={(event) => event.target.value && onTag(event.target.value, false)}
          className="w-auto! py-[7px] text-small"
        >
          <option value="">Schlagwort entfernen …</option>
          {tags.map((name) => (
            <option key={name} value={name}>
              #{name}
            </option>
          ))}
        </Select>
      ) : null}
      {extra}
      <span className="ml-auto flex flex-wrap items-center gap-[6px]">
        {onRemove ? (
          asking ? (
            <>
              <Button size="sm" onClick={() => (onRemove(), setAsking(false))}>
                {count} {removeLabel ?? 'entfernen'}
              </Button>
              <Button size="sm" variant="quiet" onClick={() => setAsking(false)}>
                Behalten
              </Button>
            </>
          ) : (
            <Button size="sm" variant="quiet" disabled={disabled} onClick={() => setAsking(true)}>
              Entfernen …
            </Button>
          )
        ) : null}
        <Button size="sm" variant="quiet" onClick={pick.stop}>
          Fertig
        </Button>
      </span>
    </div>
  )
}
