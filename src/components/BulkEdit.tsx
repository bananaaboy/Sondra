/**
 * Many at once (4.12.2026, „bulk bearbeiten … Shift und Ctrl … Status
 * anpassen und alles, was es gemeinsam hat“): „Serien“, „Lesen“, „Quellen“ and
 * the gallery share this. Ctrl/⌘ + click takes one in or out, Shift + click
 * takes a run from the last one, as in a file manager (`clickSelect`, the same
 * rule as the Ordner tab); with the finger a long press takes the first and
 * every tap after it takes or leaves. Escape ends it, Ctrl+A takes all shown.
 *
 * What is chosen is changed in one go — one write to the list, not one per
 * series — through a dock at the foot of the page (new in 1.3.17, „bessere
 * Mehrfachauswahl-Actions und alles responsive“): each thing that can be done
 * is a button with its sign; what needs a choice opens it inside the dock, not
 * in a list box of the browser's; and what was done is said there with
 * „Rückgängig“ beside it. On a phone the actions stand as tiles, four in a row.
 */

import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'

import { clickSelect } from '../lib/folder'
import { Button, TextInput } from './ui/primitives'
import { haptic } from '../lib/haptics'
import type { ShapeName } from '../lib/shapes'
import { ShapeMark, stateShape } from './ShapeArt'
import { StarIcon } from './MerkParts'
import { Fold } from './Fold'

export interface BulkPick {
  chosen: Set<string>
  /** Taking series, by keys or by a tap. */
  active: boolean
  /** Starts it for a finger: from here a tap takes a series. */
  start: () => void
  stop: () => void
  all: () => void
  none: () => void
  /** What is not chosen instead of what is. */
  invert: () => void
  /** Asked first when Escape is pressed: the dock shuts what it has open before the choice ends. */
  escape: RefObject<(() => boolean) | null>
  /** On the element that holds the tiles: turns a click with Ctrl/⌘/Shift (or any while active) into taking. */
  capture: {
    onClickCapture: (event: MouseEvent<HTMLElement>) => void
    onMouseDownCapture: (event: MouseEvent<HTMLElement>) => void
    onPointerDownCapture: (event: PointerEvent<HTMLElement>) => void
    onPointerMoveCapture: (event: PointerEvent<HTMLElement>) => void
    onPointerUpCapture: (event: PointerEvent<HTMLElement>) => void
    onPointerCancelCapture: () => void
    onContextMenuCapture: (event: MouseEvent<HTMLElement>) => void
    'data-picking'?: ''
  }
}

/** A finger resting this long on a tile takes it; further than this it is a scroll. */
const LONG_PRESS = 450
const LONG_PRESS_SLACK = 10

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
  const invert = useCallback(() => setChosen((current) => new Set(orderRef.current.filter((id) => !current.has(id)))), [setChosen])
  const escape = useRef<(() => boolean) | null>(null)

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
        if (!escape.current?.()) stop()
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' && !field) {
        event.preventDefault()
        all()
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [active, stop, all])

  // A finger resting on a tile (1.3.17), as in the Ordner tab: it takes the tile, and taps go on from there.
  // `since` is when the finger came down, `off` that it moved on: a page that was busy meanwhile hears of its leaving
  // before the timer had its turn, and it still rested as long as it did.
  const press = useRef<{ id: string; timer: number; since: number; x: number; y: number; off: boolean; took: number } | null>(null)
  const letGo = () => {
    if (press.current) window.clearTimeout(press.current.timer)
  }
  const drop = () => {
    letGo()
    if (press.current) press.current.off = true
  }
  const take = () => {
    const mine = press.current
    if (!mine || mine.took || mine.off) return
    mine.took = Date.now()
    haptic('long')
    anchor.current = mine.id
    setTapping(true)
    setChosen(new Set([mine.id]))
  }
  useEffect(() => () => window.clearTimeout(press.current?.timer), [])

  const pickOf = (event: MouseEvent<HTMLElement>) => (event.target as HTMLElement).closest<HTMLElement>('[data-pick]')?.dataset.pick ?? null
  const capture: BulkPick['capture'] = {
    'data-picking': active ? '' : undefined,
    onPointerDownCapture: (event) => {
      letGo()
      press.current = null
      const id = pickOf(event)
      if (event.pointerType !== 'touch' || !event.isPrimary || !id || tappingRef.current || chosenRef.current.size > 0) return
      press.current = { id, timer: window.setTimeout(take, LONG_PRESS), since: event.timeStamp, x: event.clientX, y: event.clientY, off: false, took: 0 }
    },
    onPointerMoveCapture: (event) => {
      if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > LONG_PRESS_SLACK) drop()
    },
    onPointerUpCapture: (event) => {
      letGo()
      if (press.current && event.timeStamp - press.current.since >= LONG_PRESS) take()
      if (press.current?.took) press.current.took = Date.now()
    },
    onPointerCancelCapture: drop,
    // The browser's own menu for a finger that rests on a picture or a link.
    onContextMenuCapture: (event) => {
      if (press.current && pickOf(event)) event.preventDefault()
    },
    onMouseDownCapture: (event: MouseEvent<HTMLElement>) => {
      // Shift + click would otherwise select the text between two tiles.
      if (event.shiftKey && pickOf(event)) event.preventDefault()
    },
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      const id = pickOf(event)
      if (!id) return
      // The tap that ends the long press took its tile already.
      if (press.current?.took && Date.now() - press.current.took < 700) {
        press.current = null
        event.preventDefault()
        event.stopPropagation()
        return
      }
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
  return { chosen, active, start: () => setTapping(true), stop, all, none, invert, escape, capture }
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
    <div ref={guessTileHeight} data-pick={id} data-chosen={chosen ? '' : undefined} className={`cv-pick relative min-w-0 [@media(pointer:coarse)]:select-none ${className}`}>
      {children}
      {chosen ? (
        <span aria-hidden className="pointer-events-none absolute inset-[-4px] z-10 rounded-[18px] ring-2 ring-ink">
          <span className="absolute left-[6px] top-[6px] pin-shape grid size-[28px] place-items-center bg-ink text-on-ink [clip-path:var(--shape-flower)]">
            <svg viewBox="0 0 16 16" className="size-[13px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3.5 8.5l3 3 6-7" />
            </svg>
          </span>
        </span>
      ) : (
        // While choosing, each tile shows the place its mark goes.
        // The edge in the line's colour: canvas alone is not seen on a dark tile.
        <span aria-hidden className="pointer-events-none absolute left-[2px] top-[2px] z-10 hidden size-[28px] place-items-center bg-rule [clip-path:var(--shape-flower)] [[data-picking]_&]:grid">
          <span className="size-[24px] bg-canvas [clip-path:var(--shape-flower)]" />
        </span>
      )}
    </div>
  )
}

/** What an action did, for the line in the dock. */
export interface BulkDone {
  said: string
  undo?: () => void
}
type Answer = BulkDone | null | void

export interface BulkAction {
  id: string
  /** One or two words: it stands under its sign on a phone. */
  label: string
  /** For a screen reader and the tooltip, where the label is short. */
  title?: string
  glyph: ReactNode
  /** Does it at once … */
  run?: () => Answer | Promise<Answer>
  /** … or opens its choice in the dock; `done` shuts it and says what happened. */
  panel?: (done: (answer?: Answer) => void) => ReactNode
  off?: boolean
}

/** The signs of the actions, in a box of 16. */
export const BULK_GLYPHS = {
  state: <path d="M3.5 4.5h9M3.5 8h9M3.5 11.5h5" />,
  stars: <path d="M8 2.5l1.7 3.5 3.8.5-2.8 2.6.7 3.8L8 11.1l-3.4 1.8.7-3.8-2.8-2.6 3.8-.5z" />,
  tag: <path d="M2.8 7.8V3.6a.8.8 0 0 1 .8-.8h4.2l5.4 5.4a.9.9 0 0 1 0 1.3l-3.7 3.7a.9.9 0 0 1-1.3 0zM5.6 5.6h.01" />,
  seen: <path d="M3 8.6l3.2 3.2L13 4.8" />,
  unseen: <path d="M12.8 8a4.8 4.8 0 1 1-1.5-3.5M13 2.6v2.6h-2.6" />,
  upTo: <path d="M2.5 5l2 2 3.2-3.6M2.5 11l2 2 3.2-3.6M10.5 5.6h3M10.5 11.6h3" />,
  cover: <path d="M3.5 2.8h9v10.4h-9zM3.5 10.6l2.6-2.8 2 2 1.6-1.6 2.8 2.8M6.2 5.6h.01" />,
  kind: <path d="M8 13V4.4C6.6 3.3 4.8 3 2.8 3.3v8.5c2-.3 3.8 0 5.2 1.2 1.4-1.2 3.2-1.5 5.2-1.2V3.3c-2-.3-3.8 0-5.2 1.1" />,
  archive: <path d="M2.8 3.2h10.4v2.9H2.8zM3.8 6.1v6.7h8.4V6.1M6.5 8.6h3" />,
  lock: <path d="M3.4 7h9.2v6.2H3.4zM5.4 7V5.1a2.6 2.6 0 0 1 5.2 0V7" />,
  profile: <path d="M8 8.2a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4zM3 13.4c.6-2.2 2.6-3.4 5-3.4s4.4 1.2 5 3.4" />,
  share: <path d="M8 2.6v7M5.2 5.2L8 2.5l2.8 2.7M3.4 8.6v4.6h9.2V8.6" />,
  load: <path d="M8 2.6v7M5.2 7L8 9.8 10.8 7M3.4 13.2h9.2" />,
  link: <path d="M6.6 9.4l2.8-2.8M7.2 4.6l1.2-1.2a2.6 2.6 0 0 1 3.7 3.7l-1.2 1.2M8.8 11.4l-1.2 1.2a2.6 2.6 0 0 1-3.7-3.7l1.2-1.2" />,
  sync: <path d="M13 6.6A5.2 5.2 0 0 0 3.6 5M3 9.4A5.2 5.2 0 0 0 12.4 11M3.4 2.6V5.2H6M12.6 13.4v-2.6H10" />,
  move: <path d="M2.6 4.2h3.8l1.4 1.6h5.6v6.6H2.6zM6 9.2h4M8.4 7.6L10 9.2l-1.6 1.6" />,
  zip: <path d="M4 2.6h5l3 3v7.8H4zM8 4.4v1.2M8 7v1.2M7 9.6h2v1.8H7z" />,
  drive: <path d="M4.6 12.6a2.9 2.9 0 0 1-.4-5.8 3.9 3.9 0 0 1 7.4-.8 3.3 3.3 0 0 1 .2 6.6zM8 11.4V7.6M6.4 9L8 7.4 9.6 9" />,
  place: <path d="M8 13.6s4.2-3.7 4.2-6.8a4.2 4.2 0 0 0-8.4 0c0 3.1 4.2 6.8 4.2 6.8zM3 3l10 10" />,
  heart: <path d="M8 13S2.8 9.8 2.8 6.3A2.8 2.8 0 0 1 8 4.9a2.8 2.8 0 0 1 5.2 1.4C13.2 9.8 8 13 8 13z" />,
  remove: <path d="M3 4.6h10M6.4 4.4V2.9h3.2v1.5M4.4 4.8l.6 8.4h6l.6-8.4M6.8 7v4M9.2 7v4" />,
} as const

const Sign = ({ children, className = 'size-[18px] sm:size-[15px]' }: { children: ReactNode; className?: string }) => (
  <svg viewBox="0 0 16 16" aria-hidden className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
)

/** „Auswählen“ in the bar over a list: the way in that can be seen. */
export function PickButton({ pick, className = '' }: { pick: BulkPick; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={pick.active}
      onClick={pick.active ? pick.stop : pick.start}
      title="Auswählen — auch mit Strg + Klick, auf dem Handy durch langes Drücken"
      data-pick-start
      className={`press inline-flex min-h-[36px] shrink-0 items-center gap-[7px] rounded-pill px-[14px] text-small ${pick.active ? 'bg-ink font-semibold text-on-ink' : 'text-prose ring-1 ring-inset ring-rule hover:bg-panel-soft hover:text-ink'} ${className}`}
    >
      <Sign className="size-[14px]">
        <path d="M2.6 3.6h4v4h-4zM9.4 5.6h4M2.6 9.4h4v4h-4zM9.4 11.4h4M3.6 5.4l.8.8 1.4-1.6" />
      </Sign>
      Auswählen
    </button>
  )
}

const TILE =
  'press flex min-w-0 flex-col items-center justify-center gap-[5px] rounded-nav px-[4px] py-[8px] text-center text-micro leading-[1.2] disabled:opacity-40 sm:min-h-[36px] sm:flex-row sm:gap-[7px] sm:px-[11px] sm:py-[6px] sm:text-small'

/** How long a line about what was done stays once nothing is chosen any more. */
const SAID_FOR = 10_000

/** The dock: how many, all, none or the others, and what can be done with them. */
export function BulkDock({
  pick,
  total,
  label,
  actions,
  news,
}: {
  pick: BulkPick
  total: number
  /** „Ausgewählte Serien“ */
  label: string
  actions: BulkAction[]
  /** What a window opened from here did (covers fetched): said in the dock like the rest. */
  news?: BulkDone | null
}) {
  const count = pick.chosen.size
  const [open, setOpen] = useState<string | null>(null)
  const [said, setSaid] = useState<BulkDone | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  // On a phone two rows at first; the rest one tap away.
  const [wide, setWide] = useState(false)
  const folded = !wide && actions.length > 8
  const current = count > 0 ? actions.find((action) => action.id === open && action.panel && !action.off) : undefined

  useEffect(() => {
    if (!pick.active) setOpen(null)
  }, [pick.active])
  useEffect(() => {
    if (news) setSaid(news)
  }, [news])
  // Once the choice is over only the line is left, and it goes by itself.
  useEffect(() => {
    if (!said || pick.active) return undefined
    const timer = window.setTimeout(() => setSaid(null), SAID_FOR)
    return () => window.clearTimeout(timer)
  }, [said, pick.active])
  const { escape } = pick
  const isOpen = Boolean(current)
  useEffect(() => {
    escape.current = () => {
      if (!isOpen) return false
      setOpen(null)
      return true
    }
    return () => {
      escape.current = null
    }
  }, [escape, isOpen])

  const done = (answer?: Answer) => {
    setOpen(null)
    setSaid(answer ?? null)
  }
  const act = async (action: BulkAction) => {
    if (action.panel) return setOpen((was) => (was === action.id ? null : action.id))
    setBusy(action.id)
    try {
      done(await action.run?.())
    } finally {
      setBusy(null)
    }
  }

  if (!pick.active && !said) return null
  return (
    <div
      role="toolbar"
      aria-label={label}
      data-bulk-dock
      className="dock sticky bottom-[calc(12px+var(--edge-bottom))] z-20 flex flex-col overflow-hidden rounded-card bg-raised text-small shadow-[var(--shadow-lift)] ring-1 ring-inset ring-rule max-sm:-mx-[6px]"
    >
      <Fold open={Boolean(current?.panel)}>
        {current?.panel ? (
        <div role="group" aria-label={current.title ?? current.label} data-bulk-panel={current.id} className="flex max-h-[min(52dvh,420px)] flex-col gap-[12px] overflow-y-auto border-b border-line px-[14px] py-[14px] sm:px-[16px]">
          <div className="flex items-center justify-between gap-[12px]">
            <p className="m-0 font-semibold text-ink">{current.title ?? current.label}</p>
            <button type="button" onClick={() => setOpen(null)} aria-label="Auswahl schliessen" className="press icon-shape grid size-[30px] shrink-0 place-items-center text-prose hover:text-ink">
              <Sign className="size-[14px]">
                <path d="M4 4l8 8M12 4l-8 8" />
              </Sign>
            </button>
          </div>
          {current.panel(done)}
        </div>
        ) : null}
      </Fold>
      {said ? (
        <p role="status" className="m-0 flex max-w-none flex-wrap items-center gap-x-[14px] gap-y-[2px] border-b border-line px-[16px] py-[9px] text-prose last:border-b-0" data-bulk-said>
          <span className="min-w-0">{said.said}</span>
          {said.undo ? (
            <button
              type="button"
              onClick={() => {
                said.undo?.()
                setSaid(null)
              }}
              className="press rounded-nav py-[2px] font-semibold text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
            >
              Rückgängig
            </button>
          ) : null}
          {pick.active ? null : (
            <button type="button" onClick={() => setSaid(null)} aria-label="Meldung schliessen" className="press icon-shape ml-auto grid size-[28px] place-items-center text-prose hover:text-ink">
              <Sign className="size-[13px]">
                <path d="M4 4l8 8M12 4l-8 8" />
              </Sign>
            </button>
          )}
        </p>
      ) : null}
      {pick.active ? (
        <div className="flex flex-col gap-[8px] p-[10px] lg:flex-row lg:items-center lg:gap-[14px]">
          <div className="flex items-center gap-[8px]">
            <ShapeMark shape="flower" tint={count > 0 ? 'bg-ink' : 'bg-panel-mid'} className={`size-[30px] ${count > 0 ? 'text-on-ink' : 'text-prose'}`}>
              <Sign className="size-[14px]">
                <path d="M3.5 8.5l3 3 6-7" />
              </Sign>
            </ShapeMark>
            <span className="value whitespace-nowrap font-semibold text-ink" aria-live="polite">
              {count === 0 ? 'Nichts ausgewählt' : `${count} ausgewählt`}
            </span>
            <span className="ml-auto flex items-center gap-[2px] lg:ml-0">
              <Button size="sm" variant="ghost" onClick={count === total ? pick.none : pick.all}>
                {count === total ? 'Keine' : 'Alle'}
              </Button>
              {count > 0 && count < total ? (
                <Button size="sm" variant="ghost" className="max-[380px]:hidden" title="Die übrigen statt der gewählten" onClick={pick.invert}>
                  Umkehren
                </Button>
              ) : null}
              <Button size="sm" variant="quiet" className="lg:hidden" onClick={pick.stop}>
                Fertig
              </Button>
            </span>
          </div>
          <div className="grid grid-cols-4 gap-[4px] max-[340px]:grid-cols-3 sm:flex sm:flex-wrap lg:flex-1 lg:justify-end">
            {actions.map((action, index) => {
              const on = current?.id === action.id
              return (
                <button
                  key={action.id}
                  type="button"
                  disabled={count === 0 || action.off || busy !== null}
                  aria-expanded={action.panel ? on : undefined}
                  aria-label={action.title}
                  title={action.title}
                  onClick={() => void act(action)}
                  data-bulk={action.id}
                  className={`${TILE} ${folded && index >= 7 && !on ? 'max-sm:hidden' : ''} ${
                    on ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid sm:bg-transparent sm:hover:bg-panel-soft'
                  }`}
                >
                  <Sign>{action.glyph}</Sign>
                  <span className="max-w-full truncate">{busy === action.id ? 'Moment …' : action.label}</span>
                </button>
              )
            })}
            {actions.length > 8 ? (
              <button type="button" aria-expanded={wide} onClick={() => setWide((was) => !was)} className={`${TILE} bg-panel-soft text-ink sm:hidden`}>
                <Sign>{wide ? <path d="M4 9.8L8 6l4 3.8" /> : <path d="M3.6 8h.01M8 8h.01M12.4 8h.01" strokeWidth="2.4" />}</Sign>
                <span>{wide ? 'Weniger' : 'Mehr'}</span>
              </button>
            ) : null}
          </div>
          <Button size="sm" variant="quiet" className="max-lg:hidden" onClick={pick.stop}>
            Fertig
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/* -- What several lists offer the same way ------------------------------------------------------------------- */

const CHOICE = 'press inline-flex min-h-[38px] items-center gap-[8px] rounded-pill px-[14px] text-small text-ink ring-1 ring-inset ring-rule hover:bg-panel-soft disabled:opacity-40'

/** Choices of one kind, side by side. */
export function BulkChoices<T extends string>({ options, onPick }: { options: { value: T; label: string; shape?: ShapeName }[]; onPick: (value: T) => void }) {
  return (
    <div className="flex flex-wrap gap-[8px]">
      {options.map((option) => (
        <button key={option.value} type="button" className={CHOICE} data-bulk-choice={option.value} onClick={() => (haptic('tick'), onPick(option.value))}>
          {option.shape ? <ShapeMark shape={option.shape} className="size-[13px]" /> : null}
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** The stand of the chosen: `onStatus` answers what it did. */
export function stateAction<T extends string>(options: readonly { value: T; label: string }[], onStatus: (status: T, label: string) => Answer): BulkAction {
  return {
    id: 'state',
    label: 'Stand',
    title: 'Stand setzen',
    glyph: BULK_GLYPHS.state,
    panel: (done) => (
      <BulkChoices
        options={options.map((option) => ({ ...option, shape: stateShape(option.value) }))}
        onPick={(value) => done(onStatus(value, options.find((option) => option.value === value)?.label ?? ''))}
      />
    ),
  }
}

export function starsAction(onRating: (stars: number) => Answer): BulkAction {
  return {
    id: 'stars',
    label: 'Sterne',
    title: 'Bewertung setzen',
    glyph: BULK_GLYPHS.stars,
    panel: (done) => (
      <div className="flex flex-wrap gap-[8px]">
        {[5, 4, 3, 2, 1].map((stars) => (
          <button key={stars} type="button" aria-label={stars === 1 ? 'Ein Stern' : `${stars} Sterne`} className={CHOICE} data-bulk-choice={stars} onClick={() => (haptic('tick'), done(onRating(stars)))}>
            <span className="flex gap-[1px]">
              {Array.from({ length: stars }, (_, index) => (
                <StarIcon key={index} filled className="size-[14px]" />
              ))}
            </span>
          </button>
        ))}
        <button type="button" className={CHOICE} data-bulk-choice="0" onClick={() => (haptic('tick'), done(onRating(0)))}>
          Keine Bewertung
        </button>
      </div>
    ),
  }
}

/** Tags on or off: what the chosen have, what the list knows, and a new one. */
export function tagAction({ have, known, onTag }: { have: string[]; known: string[]; onTag: (tag: string, on: boolean) => Answer }): BulkAction {
  return {
    id: 'tag',
    label: 'Schlagwort',
    title: 'Schlagwörter setzen',
    glyph: BULK_GLYPHS.tag,
    panel: (done) => <TagChoice have={have} known={known} onTag={onTag} done={done} />,
  }
}

function TagChoice({ have, known, onTag, done }: { have: string[]; known: string[]; onTag: (tag: string, on: boolean) => Answer; done: (answer?: Answer) => void }) {
  const [tag, setTag] = useState('')
  const add = () => {
    const clean = tag.trim().replace(/^#/, '')
    if (!clean) return
    done(onTag(clean, true))
  }
  const rest = known.filter((name) => !have.includes(name)).slice(0, 24)
  return (
    <div className="flex flex-col gap-[14px]">
      <form
        className="flex max-w-[420px] gap-[8px]"
        onSubmit={(event) => {
          event.preventDefault()
          add()
        }}
      >
        <TextInput aria-label="Schlagwort zu den ausgewählten hinzufügen" placeholder="Neues Schlagwort" value={tag} onChange={(event) => setTag(event.target.value)} className="min-w-0 flex-1 font-sans" enterKeyHint="done" />
        <Button size="sm" type="submit" disabled={!tag.trim()}>
          Hinzufügen
        </Button>
      </form>
      {rest.length > 0 ? (
        <div role="group" aria-label="Vorhandenes Schlagwort hinzufügen" className="flex flex-wrap gap-[8px]">
          {rest.map((name) => (
            <button key={name} type="button" className={CHOICE} onClick={() => done(onTag(name, true))}>
              #{name}
            </button>
          ))}
        </div>
      ) : null}
      {have.length > 0 ? (
        <div role="group" aria-label="Schlagwort entfernen" className="flex flex-col gap-[8px]">
          <p className="m-0 text-small text-prose">Von den ausgewählten wegnehmen:</p>
          <div className="flex flex-wrap gap-[8px]">
            {have.map((name) => (
              <button key={name} type="button" aria-label={`#${name} von den ausgewählten entfernen`} className={CHOICE} onClick={() => done(onTag(name, false))}>
                #{name}
                <Sign className="size-[12px]">
                  <path d="M4 4l8 8M12 4l-8 8" />
                </Sign>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** Something that is not lightly taken back: asked once more, in the dock. */
export function askAction({ id = 'remove', label = 'Entfernen', glyph = BULK_GLYPHS.remove, question, yes, onYes, off }: { id?: string; label?: string; glyph?: ReactNode; question: ReactNode; yes: string; onYes: () => Answer | Promise<Answer>; off?: boolean }): BulkAction {
  return {
    id,
    label,
    title: `${label} …`,
    glyph,
    off,
    panel: (done) => <Ask question={question} yes={yes} onYes={onYes} done={done} />,
  }
}
function Ask({ question, yes, onYes, done }: { question: ReactNode; yes: string; onYes: () => Answer | Promise<Answer>; done: (answer?: Answer) => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="flex flex-col gap-[12px]">
      <p className="m-0 max-w-[68ch] text-body text-prose">{question}</p>
      <div className="flex flex-wrap gap-[8px]">
        <Button
          size="sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              done(await onYes())
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? 'Moment …' : yes}
        </Button>
        <Button size="sm" variant="quiet" disabled={busy} onClick={() => done()}>
          Behalten
        </Button>
      </div>
    </div>
  )
}

/** „3 Serien“, „Eine Serie“ — for the line that says what was done. */
export const countOf = (count: number, one: string, many: string) => (count === 1 ? one : `${count} ${many}`)
