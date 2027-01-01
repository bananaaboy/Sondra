/**
 * The reader for books (1.3.10, EPUB): text set on Sondra's own paper — turned page by page, or scrolled. The book's
 * markup is built anew from a list of allowed elements (`lib/bookPage.ts`); this file sets it and knows where one is.
 *
 * A place is a share of a section's text, not a screen: a larger type or a turned phone keeps the sentence. For the
 * library, Drive and „Weiterlesen“ it becomes a counted page of 1500 characters (`PAGE_CHARS`), the same everywhere.
 *
 * Pages are CSS columns as wide as the text area, moved sideways; one section stands at a time. Scrolling, the next
 * section is hung below before the end is reached.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { useReadingScreen } from '../../../hooks/useReadingScreen'
import { useCoversPage } from '../../../lib/pageRest'
import { beginReading } from '../../../lib/readingNow'
import { bookPlace, keepBookPlace, setBookDevice, SIZE_MAX, SIZE_MIN, useBookDevice } from '../../../lib/bookDevice'
import { buildPage, looksOf } from '../../../lib/bookPage'
import { EpubError, epubProblem, openEpub, PAGE_CHARS, type Book } from '../../../lib/epub'
import { haptic } from '../../../lib/haptics'
import { chapterLabel, isFinished, readStands, savePlace, seriesKey, standKey, type Chapter, type MangaRoot, type Series } from '../../../lib/manga'
import { activeBookmarks, bookmarkAt, displayName, removeSeriesBookmark, setSeriesBookmark, useSeriesPrefs } from '../../../lib/mangaSeries'
import { setReaderDevice, useReaderDevice } from '../../../lib/readerDevice'
import { ShapeMark } from '../../ShapeArt'
import { Button, Slider, Toggle } from '../../ui/primitives'
import { ChoiceRow } from '../../editor/EditorShell'
import { PageSlider } from './PageSlider'

const GAP = 56
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
const STILL = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

type Target = { section: number } & ({ part: number } | { anchor: string } | { end: true })
interface Part {
  index: number
  box: HTMLElement
  release: () => void
}

/* -- Where in the text ------------------------------------------------------------------------------------------------ */

function textIn(box: Node): { nodes: Text[]; starts: number[]; total: number } {
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  const starts: number[] = []
  let total = 0
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if (node.length === 0) continue
    nodes.push(node)
    starts.push(total)
    total += node.length
  }
  return { nodes, starts, total }
}

/** The box of the letter at `offset`, or of the next one that has any (white space between paragraphs has none). */
function letterAt({ nodes, starts, total }: ReturnType<typeof textIn>, offset: number): DOMRect | null {
  let low = 0
  let high = nodes.length - 1
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (starts[mid] <= offset) low = mid
    else high = mid - 1
  }
  const range = document.createRange()
  let at = offset
  for (let tries = 0; at < total && low < nodes.length && tries < 400; tries += 1) {
    const inside = at - starts[low]
    if (inside >= nodes[low].length) {
      low += 1
      continue
    }
    range.setStart(nodes[low], inside)
    range.setEnd(nodes[low], inside + 1)
    const rect = range.getClientRects()[0]
    if (rect && rect.height > 0) return rect
    at += 1
  }
  return null
}

/** The first offset for which `beyond` holds; it holds for all after it. */
function firstWhere(text: ReturnType<typeof textIn>, beyond: (rect: DOMRect) => boolean): number {
  let low = 0
  let high = text.total
  while (low < high) {
    const mid = (low + high) >> 1
    const rect = letterAt(text, mid)
    if (!rect || beyond(rect)) high = mid
    else low = mid + 1
  }
  return low
}

export function BookReader({
  root,
  series,
  start,
  startPage,
  onClose,
  onVolume,
}: {
  root: MangaRoot
  series: Series
  start: number
  startPage?: number
  onClose: () => void
  /** Another volume of the series. */
  onVolume: (index: number) => void
}) {
  useCoversPage()
  useEffect(() => beginReading(), [])
  const chapter: Chapter = series.chapters[start]
  const key = standKey(series.title, chapter.title)
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(series.title)])
  const name = displayName(series.title, prefs ?? {})
  const label = chapterLabel(chapter, start).label
  const look = useBookDevice()
  const device = useReaderDevice()
  const [book, setBook] = useState<Book | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  /** Where one is: the section, how far into it, the counted page of the book. */
  const [here, setHere] = useState({ section: 0, part: 0, page: 0, entry: -1 })
  const hereRef = useRef(here)
  const [ended, setEnded] = useState(false)
  const [chrome, setChrome] = useState(true)
  const [panel, setPanel] = useState<'toc' | 'look' | null>(null)
  /** Places left by a link in the book — a footnote — to come back to. */
  const [trail, setTrailState] = useState<{ section: number; part: number; page: number }[]>([])
  /** The same, at once: while one looks at a note nothing is kept — the last page of the notes is not the end read. */
  const trailRef = useRef(trail)
  /** Pages turned since the link: who reads on there has moved there. */
  const turnedSince = useRef(0)
  const setTrail = (next: typeof trail) => {
    trailRef.current = next
    turnedSince.current = 0
    setTrailState(next)
  }
  const frame = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const parts = useRef<Part[]>([])
  /** The page of columns shown, and how many this section has. */
  const turn = useRef({ page: 0, pages: 1 })
  const paged = look.flow === 'pages'
  useReadingScreen(device.awake)

  /* -- Opening ------------------------------------------------------------------------------------------------ */
  useEffect(() => {
    let live = true
    setProblem(null)
    void (async () => {
      try {
        const opened = await (await openEpub(await root.byteSource(chapter.path))).book()
        if (!live) return
        const stand = readStands()[key]
        const kept = bookPlace(key)
        const total = opened.pages
        let to: Target = { section: 0, part: 0 }
        if (startPage !== undefined) to = placeOf(opened, startPage)
        else if (kept && kept.section < opened.sections.length && kept.page < total - 1 && (!stand || isFinished(stand) || stand.page === kept.page)) to = { section: kept.section, part: kept.part }
        else if (stand && !isFinished(stand)) to = placeOf(opened, Math.round((stand.page / Math.max(1, stand.total)) * total))
        finishedBefore.current = isFinished(stand)
        target.current = to
        setBook(opened)
      } catch (error) {
        if (live) setProblem(error instanceof EpubError ? epubProblem(error) : error instanceof Error && error.message ? error.message : 'Das Buch liess sich nicht öffnen.')
      }
    })()
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, chapter.path, tries])

  const looks = useMemo(() => (book ? looksOf(book) : null), [book])
  const target = useRef<Target>({ section: 0, part: 0 })
  const finishedBefore = useRef(false)

  /* -- Keeping the place ------------------------------------------------------------------------------------- */
  const held = useRef(0)
  const keep = useCallback(() => {
    window.clearTimeout(held.current)
    held.current = 0
    if (!book) return
    const { section, part, page } = hereRef.current
    keepBookPlace(key, { page, section, part, at: Date.now() })
    // Read once stays read, wherever one looks again.
    if (!finishedBefore.current) savePlace(key, { page, total: book.pages, at: Date.now() })
  }, [book, key])
  /** The line of the contents one is under: the last that begins before this section, or in it at latest on this page. */
  const entryAt = (opened: Book, section: number): number => {
    const box = parts.current.find((entry) => entry.index === section)?.box
    const room = stage.current?.getBoundingClientRect()
    const left = inner.current?.getBoundingClientRect().left ?? 0
    let found = -1
    opened.toc.forEach((entry, index) => {
      if (entry.section > section) return
      if (entry.section === section && entry.anchor && box && room) {
        const mark = [...box.querySelectorAll<HTMLElement>('[data-id]')].find((node) => node.dataset.id === entry.anchor)?.getClientRects()[0]
        if (mark && (paged ? mark.left - left >= (turn.current.page + 1) * step() - 1 : mark.top > room.top + room.height / 3)) return
      }
      found = index
    })
    return found
  }
  const arrive = useCallback(
    (section: number, part: number, last: boolean) => {
      if (!book) return
      const { start: before, chars } = book.sections[section]
      const counted = Math.floor((before + part * chars) / PAGE_CHARS)
      const page = last ? book.pages - 1 : Math.min(book.pages - 2, Math.max(0, counted))
      hereRef.current = { section, part, page, entry: entryAt(book, section) }
      setHere(hereRef.current)
      window.clearTimeout(held.current)
      held.current = trailRef.current.length ? 0 : window.setTimeout(keep, 350)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [book, keep, paged],
  )
  useEffect(() => {
    const leaving = () => document.visibilityState === 'hidden' && held.current && keep()
    const going = () => void (held.current && keep())
    document.addEventListener('visibilitychange', leaving)
    window.addEventListener('pagehide', going)
    return () => {
      document.removeEventListener('visibilitychange', leaving)
      window.removeEventListener('pagehide', going)
      going()
    }
  }, [keep])

  /* -- Setting the text --------------------------------------------------------------------------------------- */
  function step() {
    return (stage.current?.getBoundingClientRect().width ?? 0) + GAP
  }
  const move = useCallback((page: number, glide: boolean) => {
    const box = inner.current
    if (!box) return
    box.style.transition = glide && !STILL() ? 'transform var(--dur-base) var(--ease-settle)' : 'none'
    box.style.transform = `translate3d(${-page * step()}px, 0, 0)`
  }, [])
  const measure = useCallback(() => {
    const box = inner.current
    if (!box) return
    const columns = Number(getComputedStyle(box).columnCount) || 1
    const filled = Math.max(1, Math.round((box.scrollWidth + GAP) / (step() / columns)))
    turn.current.pages = Math.max(1, Math.ceil(filled / columns))
  }, [])
  const relayout = useRef<() => void>(() => undefined)
  const add = useCallback(
    (index: number, first = false) => {
      if (!book || !looks || !inner.current) return
      const box = document.createElement('div')
      box.dataset.part = String(index)
      if (book.lang) box.lang = book.lang
      const page = buildPage(book, index, looks, () => relayout.current())
      box.append(page.node)
      if (first) {
        for (const part of parts.current) part.release()
        parts.current = []
        inner.current.replaceChildren()
      }
      inner.current.append(box)
      parts.current.push({ index, box, release: page.release })
    },
    [book, looks],
  )

  /** Shows the place `to`; the section is set first when it does not stand there. */
  const go = useCallback(
    (to: Target, glide = false) => {
      if (!book || !inner.current || !stage.current) return
      const section = Math.max(0, Math.min(book.sections.length - 1, to.section))
      let part = parts.current.find((entry) => entry.index === section)
      if (!part) {
        add(section, true)
        part = parts.current[0]
        glide = false
      }
      setEnded(false)
      const text = textIn(part.box)
      const anchor = 'anchor' in to ? [...part.box.querySelectorAll<HTMLElement>('[data-id]')].find((node) => node.dataset.id === to.anchor) : undefined
      const share = 'part' in to ? to.part : 0
      if (paged) {
        measure()
        const { pages } = turn.current
        const left = inner.current.getBoundingClientRect().left
        const rect = 'end' in to ? null : (anchor?.getClientRects()[0] ?? (share > 0 ? letterAt(text, Math.floor(share * text.total)) : null))
        const page = 'end' in to ? pages - 1 : rect ? Math.max(0, Math.min(pages - 1, Math.floor((rect.left - left + 1) / step()))) : 0
        turn.current.page = page
        move(page, glide)
        arrive(section, 'part' in to && !glide && share > 0 ? share : shareOfPage(text, page), section === book.sections.length - 1 && page >= pages - 1)
      } else {
        const box = stage.current
        const top = box.getBoundingClientRect().top
        const rect = 'end' in to ? null : (anchor?.getClientRects()[0] ?? (share > 0 ? letterAt(text, Math.floor(share * text.total)) : part.box.getBoundingClientRect()))
        box.scrollTop += 'end' in to ? part.box.getBoundingClientRect().bottom - top - box.clientHeight : rect ? rect.top - top - 24 : 0
        arrive(section, share, false)
        fill()
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [book, paged, add, arrive, measure, move],
  )
  /** How far into the section its page of columns begins. */
  const shareOfPage = (text: ReturnType<typeof textIn>, page: number): number => {
    if (page === 0 || text.total === 0 || !inner.current) return 0
    const edge = inner.current.getBoundingClientRect().left + page * step() - 1
    return firstWhere(text, (rect) => rect.left >= edge) / text.total
  }
  /** Scrolling: the next section hangs below before the end of this one is reached. */
  const fill = useCallback(() => {
    const box = stage.current
    if (!box || !book || paged) return
    for (let more = 0; more < 6 && box.scrollHeight - box.scrollTop - box.clientHeight < box.clientHeight * 1.5; more += 1) {
      const last = parts.current.at(-1)
      if (!last || last.index + 1 >= book.sections.length) return
      add(last.index + 1)
    }
  }, [book, paged, add])

  relayout.current = () => {
    const { section, part } = hereRef.current
    if (paged) go({ section, part })
  }
  // The first showing, and again with every change of how it is set: the place is kept, not the page.
  useLayoutEffect(() => {
    if (!book) return
    parts.current.forEach((part) => part.release())
    parts.current = []
    inner.current?.replaceChildren()
    go(target.current)
    return () => {
      target.current = { section: hereRef.current.section, part: hereRef.current.part }
    }
  }, [book, go, look.size, look.leading, look.measure, look.face, look.double, look.justify])
  useEffect(() => () => parts.current.forEach((part) => part.release()), [])
  useEffect(() => {
    const box = stage.current
    if (!box || !book) return
    let width = box.clientWidth
    let height = box.clientHeight
    const observer = new ResizeObserver(() => {
      if (Math.abs(box.clientWidth - width) < 1 && Math.abs(box.clientHeight - height) < 1) return
      width = box.clientWidth
      height = box.clientHeight
      go({ section: hereRef.current.section, part: hereRef.current.part })
    })
    observer.observe(box)
    // A font that arrives after the first setting moves every line.
    void document.fonts?.ready.then(() => relayout.current())
    return () => observer.disconnect()
  }, [book, go])

  /* -- Moving --------------------------------------------------------------------------------------------------- */
  const moved = useCallback(() => {
    if (COARSE && !panel) setChrome(false)
  }, [panel])
  const flip = useCallback(
    (by: 1 | -1) => {
      if (!book) return
      moved()
      if (trailRef.current.length && ++turnedSince.current >= 2) setTrail([])
      if (!paged) {
        stage.current?.scrollBy({ top: by * (stage.current.clientHeight - 60), behavior: STILL() ? 'auto' : 'smooth' })
        return
      }
      const { page, pages } = turn.current
      const { section } = hereRef.current
      const next = page + by
      if (next >= 0 && next < pages) {
        turn.current.page = next
        move(next, true)
        const part = parts.current.find((entry) => entry.index === section)
        if (part) {
          // Measured from the text's own box, so the glide under way does not matter.
          arrive(section, shareOfPage(textIn(part.box), next), section === book.sections.length - 1 && next === pages - 1)
        }
      } else if (by === 1 && section + 1 < book.sections.length) go({ section: section + 1, part: 0 })
      else if (by === -1 && section > 0) go({ section: section - 1, end: true })
      else if (by === 1) {
        arrive(section, hereRef.current.part, true)
        setEnded(true)
        setChrome(true)
      } else move(page, true)
    },
    [book, paged, go, move, moved, arrive],
  )
  const onScroll = useCallback(() => {
    const box = stage.current
    if (!box || !book || paged) return
    fill()
    const top = box.getBoundingClientRect().top + 24
    const part = parts.current.find((entry) => entry.box.getBoundingClientRect().bottom > top) ?? parts.current.at(-1)
    if (!part) return
    const text = textIn(part.box)
    const share = text.total ? firstWhere(text, (rect) => rect.bottom > top) / text.total : 0
    const last = part.index >= book.sections.length - 1 || parts.current.at(-1)?.index === book.sections.length - 1
    arrive(part.index, Math.min(1, share), last && box.scrollHeight - box.scrollTop - box.clientHeight < 40)
  }, [book, paged, fill, arrive])
  const scrollFrame = useRef(0)
  /** The slider: only where it rests, a section is set. */
  const picking = useRef(0)
  const pick = (page: number) => {
    window.clearTimeout(picking.current)
    picking.current = window.setTimeout(() => book && go(placeOf(book, page)), 90)
  }

  const touch = useRef<{ x: number; y: number; at: number; along: boolean } | null>(null)
  const swiped = useRef(0)
  const tapped = useRef(0)
  /** Pressed on the page: a side turns it, the middle shows or hides the bars. */
  const press = (clientX: number) => {
    if (!window.getSelection()?.isCollapsed) return
    if (panel) return setPanel(null)
    const rect = frame.current!.getBoundingClientRect()
    const x = (clientX - rect.left) / rect.width
    if (paged && x < 0.28) flip(-1)
    else if (paged && x > 0.72) flip(1)
    else setChrome((on) => !on)
  }
  const onPointerDown = (event: React.PointerEvent) => {
    touch.current = event.pointerType === 'touch' && event.isPrimary ? { x: event.clientX, y: event.clientY, at: Date.now(), along: false } : null
  }
  const onPointerMove = (event: React.PointerEvent) => {
    const from = touch.current
    if (!from || !paged || !event.isPrimary || !inner.current) return
    const dx = event.clientX - from.x
    if (!from.along) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(event.clientY - from.y)) return
      if (!window.getSelection()?.isCollapsed) return void (touch.current = null)
      from.along = true
    }
    inner.current.style.transition = 'none'
    inner.current.style.transform = `translate3d(${-turn.current.page * step() + dx}px, 0, 0)`
  }
  const onPointerUp = (event: React.PointerEvent) => {
    const from = touch.current
    touch.current = null
    if (from && !from.along) {
      // A tap is taken as the finger lifts: the click that should follow does not always come after a swipe.
      const still = Math.hypot(event.clientX - from.x, event.clientY - from.y) < 10 && Date.now() - from.at < 350
      if (event.type === 'pointerup' && still && !(event.target as Element).closest?.('a')) {
        tapped.current = Date.now()
        press(event.clientX)
      }
      return
    }
    if (!from) return
    swiped.current = Date.now()
    const dx = event.clientX - from.x
    const fast = Math.abs(dx) / Math.max(1, Date.now() - from.at) > 0.45
    if (event.type === 'pointerup' && (Math.abs(dx) > step() / 5 || (fast && Math.abs(dx) > 24))) flip(dx < 0 ? 1 : -1)
    else move(turn.current.page, true)
  }
  const onClick = (event: React.MouseEvent) => {
    if (Date.now() - tapped.current < 700) return event.preventDefault()
    const link = (event.target as Element).closest?.('a')
    if (link?.dataset.section) {
      event.preventDefault()
      if (held.current) keep()
      setTrail([...trailRef.current.slice(-9), hereRef.current])
      const section = Number(link.dataset.section)
      go(link.dataset.anchor ? { section, anchor: link.dataset.anchor } : { section, part: 0 })
      setChrome(true)
      return
    }
    if (!link && Date.now() - swiped.current >= 350) press(event.clientX)
  }

  const close = useCallback(() => {
    if (held.current) keep()
    onClose()
  }, [keep, onClose])
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await frame.current?.requestFullscreen()
    } catch {
      // Not allowed here; the reader fills the window anyway.
    }
  }
  useEffect(() => {
    if (device.fullscreen && !document.fullscreenElement) frame.current?.requestFullscreen?.().catch(() => undefined)
    frame.current?.focus({ preventScroll: true })
    const overflow = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    return () => {
      document.documentElement.style.overflow = overflow
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* -- Bookmarks and contents ------------------------------------------------------------------------------------ */
  const mark = bookmarkAt(prefs, chapter.title, here.page)
  const marks = useMemo(() => activeBookmarks(prefs, series.chapters).filter((entry) => seriesKey(entry.chapter) === seriesKey(chapter.title)), [prefs, series.chapters, chapter.title])
  const toggleMark = () => {
    if (!book) return
    haptic(mark ? 'toggle-off' : 'toggle-on')
    if (mark) return void removeSeriesBookmark(series.title, mark.id)
    const part = parts.current.find((entry) => entry.index === here.section)
    const text = part ? (part.box.textContent ?? '') : ''
    // The first words of the page: that is what one recognises later, not a number.
    const words = text.slice(Math.floor(here.part * text.length)).replace(/\s+/g, ' ').trim().slice(0, 90)
    setSeriesBookmark(series.title, chapter.title, here.page, words ? `${words.replace(/\s+\S*$/, '')} …` : undefined)
  }
  const now = here.entry
  const heading = book && now >= 0 ? book.toc[now].title : label
  const jump = (to: Target) => {
    setPanel(null)
    setTrail([])
    go(to)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = (event.target as Element | null)?.closest?.('input, select, textarea, [role="slider"]')
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === 'Escape') {
        if (panel) setPanel(null)
        else if (!document.fullscreenElement) close()
        return
      }
      if (typing) return
      if (event.key === 'ArrowRight' || event.key === 'PageDown' || (event.key === ' ' && !event.shiftKey && !(event.target as Element | null)?.closest?.('button, a'))) flip(1)
      else if (event.key === 'ArrowLeft' || event.key === 'PageUp' || (event.key === ' ' && event.shiftKey)) flip(-1)
      else if (event.key === 'Home') go({ section: 0, part: 0 })
      else if (event.key === 'End') book && go({ section: book.sections.length - 1, end: true })
      else if (event.key === '+' || event.key === '=') setBookDevice({ size: Math.min(SIZE_MAX, look.size + 1) })
      else if (event.key === '-') setBookDevice({ size: Math.max(SIZE_MIN, look.size - 1) })
      else if (event.key === 'b' || event.key === 'B') toggleMark()
      else if (event.key === 'f' || event.key === 'F') void toggleFullscreen()
      else if (event.key === 't' || event.key === 'T') setPanel((open) => (open === 'toc' ? null : 'toc'))
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const capsule = 'pointer-events-auto rounded-pill bg-canvas text-ink shadow-[var(--shadow-lift)] ring-1 ring-rule'
  const icon = 'press grid size-[40px] shrink-0 place-items-center rounded-pill hover:bg-panel-soft disabled:opacity-35'
  const next = series.chapters[start + 1]
  const button = (title: string, d: string, onClick: () => void, on = false, extra: Record<string, unknown> = {}) => (
    <button type="button" aria-label={title} title={title} aria-pressed={on} disabled={!book} onClick={onClick} className={`${icon} ${on ? 'bg-ink text-on-ink hover:bg-ink' : ''}`} {...extra}>
      <svg aria-hidden viewBox="0 0 20 20" className="size-[20px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d={d} />
      </svg>
    </button>
  )

  return createPortal(
    <div
      ref={frame}
      role="dialog"
      aria-modal
      aria-label={`${name}, ${label}`}
      tabIndex={-1}
      data-book-reader
      data-paper={look.paper}
      className="book-paper fixed inset-0 z-50 flex flex-col outline-none"
      onClick={onClick}
    >
      <div
        className="book-room min-h-0 flex-1"
        style={{ '--book-size': `${look.size}px`, '--book-leading': look.leading, '--book-measure': `${look.measure * 0.52 * (look.double && paged ? 2 : 1)}em` } as React.CSSProperties}
        data-double={paged && look.double ? '' : undefined}
      >
        <div
          ref={stage}
          data-book-stage
          className={`relative h-full w-full ${paged ? 'overflow-hidden [touch-action:pan-y_pinch-zoom]' : 'overflow-y-auto overscroll-contain'}`}
          onScroll={() => {
            // A link that takes the focus must not push the columns out of step.
            if (paged) return void (stage.current && (stage.current.scrollLeft = 0))
            cancelAnimationFrame(scrollFrame.current)
            scrollFrame.current = requestAnimationFrame(onScroll)
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div ref={inner} className={`book-text ${paged ? 'book-columns' : 'mx-auto max-w-[var(--book-measure)] pb-[30vh] pt-[24px]'} ${look.face === 'sans' ? 'font-sans' : 'book-serif'} ${look.justify ? 'text-justify' : ''}`} style={{ columnGap: `${GAP}px` }} />
        </div>
      </div>

      {device.dim > 0 || device.warm ? (
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {device.warm ? <div className="absolute inset-0 bg-[#ffb36b] opacity-[0.5] mix-blend-multiply" /> : null}
          {device.dim > 0 ? <div className="absolute inset-0 bg-black" style={{ opacity: device.dim }} /> : null}
        </div>
      ) : null}

      {!book ? (
        <div className="absolute inset-0 grid place-items-center p-[24px]">
          {problem ? (
            <div role="alert" className="flex max-w-[420px] flex-col items-start gap-[12px]">
              <p className="m-0 text-body">! {problem}</p>
              <span className="flex gap-[8px]">
                <Button size="sm" onClick={() => setTries((n) => n + 1)}>
                  Erneut versuchen
                </Button>
                <Button size="sm" variant="quiet" onClick={close}>
                  Schliessen
                </Button>
              </span>
            </div>
          ) : (
            <p role="status" className="m-0 text-body">
              Öffnet {label} …
            </p>
          )}
        </div>
      ) : null}

      {ended && book ? (
        <div className="rise absolute inset-0 grid place-items-center bg-[var(--paper)] p-[24px]" data-book-end onClick={(event) => event.stopPropagation()}>
          <div className="flex max-w-[420px] flex-col items-center gap-[16px] text-center">
            <ShapeMark shape="burst" tint="bg-ink" className="size-[52px] text-on-ink">
              <svg aria-hidden viewBox="0 0 24 24" className="size-[24px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 12.5l4 4 8-9" />
              </svg>
            </ShapeMark>
            <p className="m-0 text-subheading">Ende von {label}</p>
            <span className="flex flex-wrap justify-center gap-[8px]">
              {next ? <Button onClick={() => (keep(), onVolume(start + 1))}>Weiter mit {chapterLabel(next, start + 1).label}</Button> : null}
              <Button variant="quiet" onClick={close}>
                Schliessen
              </Button>
            </span>
          </div>
        </div>
      ) : null}

      {book && !chrome ? (
        <p aria-hidden className="value pointer-events-none absolute inset-x-0 bottom-[max(10px,var(--edge-bottom))] m-0 max-w-none text-center text-micro text-[var(--paper-soft)]">
          {here.page + 1} / {book.pages}
        </p>
      ) : null}

      {chrome ? (
        <>
          <div className="drop pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start gap-[8px] pl-[max(10px,var(--edge-left))] pr-[max(10px,var(--edge-right))] pt-[max(10px,var(--edge-top))]" onClick={(event) => event.stopPropagation()}>
            <div className={`${capsule} flex min-w-0 items-center gap-[2px] py-[4px] pl-[4px] pr-[16px]`}>
              <button type="button" onClick={close} aria-label="Schliessen" title="Schliessen (Esc)" className={icon}>
                <svg aria-hidden viewBox="0 0 20 20" className="size-[20px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12.5 4.5L7 10l5.5 5.5" />
                </svg>
              </button>
              <div className="min-w-0 pl-[2px]">
                <p className="m-0 truncate text-small font-semibold leading-tight">{name}</p>
                <p className="m-0 truncate text-small leading-tight text-prose" data-book-heading>
                  {heading}
                </p>
              </div>
            </div>
            <div className={`${capsule} ml-auto flex shrink-0 items-center gap-[2px] p-[4px]`}>
              {button('Inhalt (T)', 'M7 5h10M7 10h10M7 15h10M3.5 5h.01M3.5 10h.01M3.5 15h.01', () => setPanel(panel === 'toc' ? null : 'toc'), panel === 'toc', { 'data-book-toc': '' })}
              {button(mark ? 'Lesezeichen entfernen (B)' : 'Seite merken (B)', 'M6 3h8v14l-4-3.5L6 17z', toggleMark, Boolean(mark), { 'data-book-mark': '' })}
              {button('Schrift und Papier', 'M3 15l4-10 4 10M4.4 11.6h5.2M12.5 15l2.6-6.5 2.6 6.5M13.4 13h3.4', () => setPanel(panel === 'look' ? null : 'look'), panel === 'look', { 'data-book-look': '' })}
              <span className="hidden sm:block">{button('Vollbild (F)', 'M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4', () => void toggleFullscreen())}</span>
            </div>
          </div>
          {book && !ended ? (
            <div className="dock pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col items-center gap-[8px] pb-[max(12px,var(--edge-bottom))] pl-[max(10px,var(--edge-left))] pr-[max(10px,var(--edge-right))]" onClick={(event) => event.stopPropagation()}>
              {trail.length ? (
                <button
                  type="button"
                  data-book-back
                  onClick={() => {
                    const back = trail[trail.length - 1]
                    setTrail(trail.slice(0, -1))
                    go({ section: back.section, part: back.part })
                  }}
                  className={`${capsule} press px-[14px] py-[9px] text-small font-semibold`}
                >
                  Zurück zu Seite {trail[trail.length - 1].page + 1}
                </button>
              ) : null}
              <div className={`${capsule} flex w-full max-w-[560px] items-center gap-[12px] px-[16px] py-[6px]`}>
                <span className="flex min-w-0 flex-1">
                  <PageSlider count={book.pages} page={here.page} shown={[here.page]} vertical={false} reverse={false} disabled={book.pages < 2} onPick={pick} onSteer={() => undefined} />
                </span>
                <span className="value shrink-0 text-small" data-book-page>
                  {here.page + 1}/{book.pages}
                </span>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {panel && book ? (
        <aside
          aria-label={panel === 'toc' ? 'Inhalt' : 'Schrift und Papier'}
          data-book-panel={panel}
          onClick={(event) => event.stopPropagation()}
          className="sheet sm:drop absolute inset-x-0 bottom-0 z-40 flex max-h-[72vh] flex-col gap-[16px] overflow-y-auto overscroll-contain rounded-t-[20px] bg-canvas p-[18px] pb-[max(18px,var(--edge-bottom))] text-ink shadow-[var(--shadow-lift)] ring-1 ring-rule sm:inset-x-auto sm:bottom-auto sm:right-[max(10px,var(--edge-right))] sm:top-[max(68px,calc(var(--edge-top)+58px))] sm:max-h-[calc(100vh-150px)] sm:w-[360px] sm:rounded-card"
        >
          {panel === 'toc' ? (
            <>
              {series.chapters.length > 1 ? (
                <label className="flex flex-col gap-[6px] text-small text-prose">
                  Band
                  <select value={start} onChange={(event) => (keep(), onVolume(Number(event.target.value)))} className="rounded-nav bg-panel-soft px-[12px] py-[10px] text-body text-ink">
                    {series.chapters.map((entry, index) => (
                      <option key={entry.id} value={index}>
                        {chapterLabel(entry, index).label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {book.toc.length ? (
                <ul className="m-0 flex list-none flex-col p-0">
                  {book.toc.map((entry, index) => (
                    <li key={index} className="max-w-none">
                      <button
                        type="button"
                        aria-current={index === now ? 'true' : undefined}
                        onClick={() => jump(entry.anchor ? { section: entry.section, anchor: entry.anchor } : { section: entry.section, part: 0 })}
                        className={`press flex w-full items-baseline justify-between gap-[12px] rounded-nav px-[10px] py-[9px] text-left text-small ${index === now ? 'bg-panel-mid font-semibold text-ink' : 'text-prose hover:bg-panel-soft'}`}
                        style={{ paddingLeft: `${10 + Math.min(4, entry.depth) * 14}px` }}
                      >
                        <span className="min-w-0">{entry.title}</span>
                        <span className="value shrink-0">{Math.floor(book.sections[entry.section].start / PAGE_CHARS) + 1}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-small text-prose">Dieses Buch bringt kein Inhaltsverzeichnis mit. Der Schieber unten springt an jede Stelle.</p>
              )}
              {marks.length ? (
                <section className="flex flex-col gap-[4px] border-t border-line pt-[14px]">
                  <h3 className="m-0 text-small font-semibold text-ink">Lesezeichen</h3>
                  {marks.map((entry) => (
                    <button key={entry.id} type="button" onClick={() => jump(placeOf(book, entry.page))} className="press flex w-full items-baseline justify-between gap-[12px] rounded-nav px-[10px] py-[8px] text-left text-small text-prose hover:bg-panel-soft">
                      <span className="min-w-0 truncate">{entry.note || 'Ohne Notiz'}</span>
                      <span className="value shrink-0">{entry.page + 1}</span>
                    </button>
                  ))}
                </section>
              ) : null}
            </>
          ) : (
            <>
              <Slider label="Schriftgrösse" display={`${look.size} px`} min={SIZE_MIN} max={SIZE_MAX} step={1} value={look.size} onChange={(event) => setBookDevice({ size: Number(event.target.value) })} />
              <Slider label="Zeilenabstand" display={look.leading.toLocaleString('de-CH')} min={1.2} max={2.2} step={0.05} value={look.leading} onChange={(event) => setBookDevice({ leading: Number(event.target.value) })} />
              <Slider label="Zeilenlänge" display={`etwa ${look.measure} Zeichen`} min={40} max={100} step={2} value={look.measure} onChange={(event) => setBookDevice({ measure: Number(event.target.value) })} />
              <Choice label="Schrift" value={look.face} options={[{ value: 'serif', label: 'Mit Serifen' }, { value: 'sans', label: 'Ohne Serifen' }]} onChange={(face) => setBookDevice({ face })} />
              <Choice label="Papier" value={look.paper} options={[{ value: 'sondra', label: 'Wie Sondra' }, { value: 'hell', label: 'Hell' }, { value: 'dunkel', label: 'Dunkel' }]} onChange={(paper) => setBookDevice({ paper })} />
              <Choice label="Bewegung" value={look.flow} options={[{ value: 'pages', label: 'Blättern' }, { value: 'scroll', label: 'Scrollen' }]} onChange={(flow) => setBookDevice({ flow })} />
              {paged ? <Toggle label="Zwei Seiten nebeneinander" hint="Wo der Platz reicht." checked={look.double} onChange={(double) => setBookDevice({ double })} /> : null}
              <Toggle label="Blocksatz" checked={look.justify} onChange={(justify) => setBookDevice({ justify })} />
              <Toggle label="Bildschirm bleibt an" checked={device.awake} onChange={(awake) => setReaderDevice({ awake })} />
              <Toggle label="Warmes Licht" checked={device.warm} onChange={(warm) => setReaderDevice({ warm })} />
              <Slider label="Abdunkeln" display={device.dim > 0 ? `${Math.round(device.dim * 100)} %` : 'aus'} min={0} max={70} step={5} value={Math.round(device.dim * 100)} onChange={(event) => setReaderDevice({ dim: Number(event.target.value) / 100 })} />
              <p className="m-0 text-small text-prose">Gilt für alle Bücher auf diesem Gerät.</p>
            </>
          )}
        </aside>
      ) : null}
    </div>,
    document.body,
  )
}

function Choice<T extends string>({ label, ...row }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-[8px]">
      <span className="text-small text-prose">{label}</span>
      <ChoiceRow {...row} />
    </div>
  )
}

/** The place a counted page begins at. */
function placeOf(book: Book, page: number): Target {
  if (page >= book.pages - 1 && page > 0) return { section: book.sections.length - 1, end: true }
  const chars = Math.max(0, page) * PAGE_CHARS
  let section = 0
  book.sections.forEach((entry, index) => {
    if (entry.start <= chars) section = index
  })
  return { section, part: Math.min(0.999, (chars - book.sections[section].start) / book.sections[section].chars) }
}
