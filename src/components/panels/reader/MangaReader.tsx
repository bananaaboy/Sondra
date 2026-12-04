/**
 * The reading view: one chapter, as a long strip (manhwa), one page or two
 * facing pages (manga, right to left on request). It floats over the page
 * from the body — the panel's entrance animation would trap a `fixed` child.
 *
 * Pages are fetched when they come near the window and let go when they are
 * far behind it, so a chapter of two hundred pages costs a handful in memory.
 * Where one stopped is kept per chapter and found again on the next opening.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { chapterLabel, isFinished, openChapter, readStands, saveStand, seriesKey, standKey, type Chapter, type MangaRoot, type PageSet, type Series } from '../../../lib/manga'
import type { ReaderSettings, ReadMode } from '../../../lib/mangaMemory'
import { displayName, readerFor, setSeriesReader, useSeriesPrefs } from '../../../lib/mangaSeries'
import { reportFinished } from '../../../lib/comick'
import { ReadError, readProblem } from '../../../lib/driveRead'
import { ArchiveError, archiveProblem } from '../../../lib/comicFormats'
import { addImage, SCREENSHOTS } from '../../../lib/gallery'
import { lesenDriveReady, saveResultToDrive } from '../../../lib/googleDrive'
import { shotOfPages, shotOfRegion, type ShotRect } from '../../../lib/readerShot'
import { zipProblem } from '../../../lib/zipRead'
import { Button } from '../../ui/primitives'

interface Slot {
  url?: string
  /** width / height once the picture is known. */
  ratio?: number
  failed?: boolean
  /** Why, where it is worth saying (Drive's sign-in ended). */
  reason?: string
}

const MODES: { id: ReadMode; label: string; title: string }[] = [
  { id: 'strip', label: 'Streifen', title: 'Alle Seiten untereinander — für Manhwa' },
  { id: 'single', label: 'Seite', title: 'Eine Seite nach der anderen' },
  { id: 'double', label: 'Doppelseite', title: 'Zwei Seiten nebeneinander' },
]

/** Zoom runs from a quarter (to see a whole spread, or a narrow strip) to four times. */
const ZOOM_MIN = 0.25
const ZOOM_MAX = 4

/**
 * How wide the strip's column is: a share of the window, capped — and the cap
 * grows with the share (55 % → 770 px, 75 % → 1050 px, 100 % → 1400 px), so
 * „Schmal“, „Mittel“ and „Breit“ differ on a wide monitor too. One cap for all
 * three made „Mittel“ and „Breit“ the same column on anything wider than 1400 px.
 */
const stripWidth = (width: number) => `min(${width}%, ${Math.round(width * 14)}px)`

/** The pages the spread at `index` shows; a cover and a wide page stand alone. */
function spreadAt(index: number, count: number, slots: Slot[]): number[] {
  if (index <= 0 || index + 1 >= count) return [index]
  const wide = (i: number) => (slots[i]?.ratio ?? 0.7) > 1.15
  return wide(index) || wide(index + 1) ? [index] : [index, index + 1]
}

export function MangaReader({ root, series, chapters, start, onClose, onGallery }: { root: MangaRoot; series: Series; chapters: Chapter[]; start: number; onClose: () => void; onGallery?: () => void }) {
  const [chapterIndex, setChapterIndex] = useState(start)
  const chapter = chapters[chapterIndex]
  // How this series is read: the general setting, its kind, what was set for it. A change made here is for this series.
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(series.title)])
  const settings = useMemo(() => readerFor(prefs ?? {}), [prefs])
  const name = displayName(series.title, prefs ?? {})
  const [pages, setPages] = useState<PageSet | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [slots, setSlots] = useState<Slot[]>([])
  const [page, setPage] = useState(0)
  /** The chapter whose pages are the ones shown: a place is only saved for that one. */
  const shownChapter = useRef<string | null>(null)
  // The bar is there from the start, on a phone too; a tap in the middle of a page hides it, and brings it back.
  const [chrome, setChrome] = useState(true)
  /** On a phone the settings are a sheet from below (as in Mihon); on a wide screen they stand open in the bottom bar. */
  const wide = useWide()
  const [sheet, setSheet] = useState(false)
  const sheetRef = useRef<HTMLDivElement>(null)
  const sheetOpen = useRef(false)
  sheetOpen.current = sheet && !wide
  useEffect(() => {
    if (!chrome) setSheet(false)
  }, [chrome])
  useEffect(() => {
    if (sheet && !wide) sheetRef.current?.querySelector<HTMLElement>('button[aria-pressed="true"], button')?.focus()
  }, [sheet, wide])
  /** Picking a stretch of the pages to keep as a picture, and what came of the last one. */
  const [cropping, setCropping] = useState(false)
  const croppingRef = useRef(false)
  croppingRef.current = cropping
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const [shotNote, setShotNote] = useState<{ text: string; failed?: boolean } | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const loading = useRef(new Set<number>())
  const slotsRef = useRef<Slot[]>([])
  slotsRef.current = slots
  const pageRef = useRef(0)
  pageRef.current = page

  /* -- Zoom: the wheel, +/−, a double click, two fingers ----------------------------------------------- */
  const [zoom, setZoomState] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const zoomRef = useRef(1)
  const panRef = useRef({ x: 0, y: 0 })
  zoomRef.current = zoom
  panRef.current = pan
  const viewport = useRef<HTMLDivElement>(null)
  const dragged = useRef(false)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ distance: number; zoom: number } | null>(null)
  const clampPan = (x: number, y: number, z: number) => {
    const box = viewport.current
    const w = box?.clientWidth ?? 0
    const h = box?.clientHeight ?? 0
    // The picture may travel as far as its enlarged edge reaches the window's edge.
    const mx = Math.max(0, ((z - 1) * w) / 2)
    const my = Math.max(0, ((z - 1) * h) / 2)
    return { x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) }
  }
  /**
   * Sets the zoom (25–400 %). In pages, around `at` — a point in pixels from the middle of the window — so what is
   * under the pointer stays there; in the strip, the scroll follows the point so the place being looked at stays put.
   */
  const setZoom = useCallback(
    (next: number, at?: { x: number; y: number }) => {
      const old = zoomRef.current
      const z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(next * 100) / 100))
      if (z === old) return
      zoomRef.current = z
      setZoomState(z)
      if (settings.mode === 'strip') {
        const box = scroller.current
        if (!box) return
        const rect = box.getBoundingClientRect()
        const cx = at ? at.x + rect.width / 2 : rect.width / 2
        const cy = at ? at.y + rect.height / 2 : rect.height / 2
        const ratio = z / old
        const x = (box.scrollLeft + cx) * ratio - cx
        const y = (box.scrollTop + cy) * ratio - cy
        window.requestAnimationFrame(() => {
          box.scrollLeft = x
          box.scrollTop = y
        })
        return
      }
      const origin = at ?? { x: 0, y: 0 }
      const p = panRef.current
      const ratio = z / old
      const next2 = z <= 1 ? { x: 0, y: 0 } : clampPan(origin.x - ratio * (origin.x - p.x), origin.y - ratio * (origin.y - p.y), z)
      panRef.current = next2
      setPan(next2)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },
    [settings.mode],
  )
  const zoomBy = (factor: number) => setZoom(zoomRef.current * factor)
  // A new chapter or another way of reading starts unzoomed; a turned page starts at its middle.
  useEffect(() => {
    zoomRef.current = 1
    setZoomState(1)
    panRef.current = { x: 0, y: 0 }
    setPan({ x: 0, y: 0 })
  }, [chapter.id, settings.mode])
  useEffect(() => {
    panRef.current = { x: 0, y: 0 }
    setPan({ x: 0, y: 0 })
  }, [page])

  const update = (next: Partial<ReaderSettings>) => setSeriesReader(series.title, next)

  /* -- The chapter ------------------------------------------------------------------- */
  useEffect(() => {
    let live = true
    shownChapter.current = null
    setPages(null)
    setProblem(null)
    setSlots([])
    loading.current = new Set()
    void openChapter(root, chapter).then(
      (opened) => {
        if (!live) return
        if (opened.count === 0) {
          setProblem('In diesem Kapitel liegen keine Bilder.')
          return
        }
        const stand = readStands()[standKey(series.title, chapter.title)]
        const at = stand && !isFinished(stand) ? Math.min(stand.page, opened.count - 1) : 0
        setSlots(Array.from({ length: opened.count }, () => ({})))
        shownChapter.current = chapter.title
        setPage(at)
        setPages(opened)
      },
      (failure) => live && setProblem(failure instanceof ReadError ? readProblem(failure) : failure instanceof ArchiveError ? archiveProblem(failure) : zipProblem(failure)),
    )
    return () => {
      live = false
    }
  }, [root, chapter, series.title])

  // A format that holds a document open (a PDF) lets it go with the chapter.
  useEffect(() => () => pages?.dispose?.(), [pages])

  // Let go of the pictures when the chapter changes or the reader closes.
  useEffect(
    () => () => {
      for (const slot of slotsRef.current) if (slot.url) URL.revokeObjectURL(slot.url)
    },
    [chapter],
  )

  const ensure = useCallback(
    (index: number) => {
      if (!pages || index < 0 || index >= pages.count) return
      if (slotsRef.current[index]?.url || loading.current.has(index)) return
      loading.current.add(index)
      void pages.load(index).then(
        (blob) => {
          const url = URL.createObjectURL(blob)
          const probe = new Image()
          probe.onload = () => setSlots((all) => all.map((slot, i) => (i === index ? { url, ratio: probe.naturalWidth / Math.max(1, probe.naturalHeight) } : slot)))
          probe.onerror = () => setSlots((all) => all.map((slot, i) => (i === index ? { failed: true } : slot)))
          probe.src = url
          loading.current.delete(index)
        },
        (failure: unknown) => {
          loading.current.delete(index)
          const reason = failure instanceof ReadError ? readProblem(failure) : undefined
          setSlots((all) => all.map((slot, i) => (i === index ? { failed: true, reason } : slot)))
        },
      )
    },
    [pages],
  )

  const release = useCallback((keep: number, span: number) => {
    setSlots((all) => {
      let changed = false
      const next = all.map((slot, i) => {
        if (slot.url && Math.abs(i - keep) > span) {
          URL.revokeObjectURL(slot.url)
          changed = true
          return { ratio: slot.ratio }
        }
        return slot
      })
      return changed ? next : all
    })
  }, [])

  // The wheel: over a page it zooms; in the strip it scrolls as ever and zooms with Ctrl (a pinch on a trackpad is Ctrl + wheel).
  useEffect(() => {
    const target = settings.mode === 'strip' ? scroller.current : viewport.current
    if (!target) return
    const onWheel = (event: WheelEvent) => {
      if (settings.mode === 'strip' && !(event.ctrlKey || event.metaKey)) return
      event.preventDefault()
      const rect = target.getBoundingClientRect()
      const unit = event.deltaMode === 1 ? 16 : 1
      setZoom(zoomRef.current * Math.exp((-event.deltaY * unit) / (event.ctrlKey ? 100 : 400)), { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 })
    }
    target.addEventListener('wheel', onWheel, { passive: false })
    return () => target.removeEventListener('wheel', onWheel)
  }, [settings.mode, pages, setZoom])

  /* -- Where one stopped ------------------------------------------------------------------ */
  // At once, with every page: a timer here lost the place of someone who turned a page and closed the reader (or the app) within it.
  useEffect(() => {
    if (!pages || shownChapter.current !== chapter.title) return
    const stand = { page, total: pages.count, at: Date.now() }
    saveStand(standKey(series.title, chapter.title), stand)
    // The last page reached: Comick hears of it, where the series is linked.
    if (isFinished(stand)) void reportFinished(series.title, chapter.title, series, readStands())
  }, [page, pages, series.title, chapter.title])

  /* -- Strip: which pages are near (to fetch), which one is being read (to remember) ------------------- */
  useEffect(() => {
    if (!pages || settings.mode !== 'strip' || !scroller.current) return
    const box = scroller.current
    // Near the window — a margin round it, so a page is there before it is reached.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) ensure(Number((entry.target as HTMLElement).dataset.page))
      },
      { root: box, rootMargin: '1600px 0px', threshold: 0 },
    )
    box.querySelectorAll('[data-page]').forEach((node) => observer.observe(node))

    // The page being read is the last one whose top has passed a line a third down the window — not the one most
    // inside the margin above, which is what an observer's ratio says — and the last page counts once its end shows.
    let frame = 0
    const look = () => {
      frame = 0
      const rect = box.getBoundingClientRect()
      const line = rect.top + rect.height * 0.35
      const nodes = box.querySelectorAll<HTMLElement>('[data-page]')
      let current = 0
      nodes.forEach((node, index) => {
        if (node.getBoundingClientRect().top <= line) current = index
      })
      const last = nodes[nodes.length - 1]
      if (last && last.getBoundingClientRect().bottom <= rect.bottom + 8) current = nodes.length - 1
      setPage(current)
      release(current, 10)
    }
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(look)
    }
    // Not at once: the place found is scrolled to first, and only a scroll says the reading moved.
    box.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      observer.disconnect()
      box.removeEventListener('scroll', onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [pages, settings.mode, ensure, release, slots.length])

  // In the strip, the place found is scrolled to once the first pages have a shape.
  const scrolledTo = useRef<string>('')
  useEffect(() => {
    if (settings.mode !== 'strip' || !pages || !scroller.current) return
    const mark = `${chapter.id}:${pages.count}`
    if (scrolledTo.current === mark) return
    scrolledTo.current = mark
    if (pageRef.current > 0) {
      ensure(pageRef.current)
      window.setTimeout(() => scroller.current?.querySelector(`[data-page="${pageRef.current}"]`)?.scrollIntoView({ block: 'start' }), 120)
    } else scroller.current.scrollTop = 0
  }, [pages, settings.mode, chapter.id, ensure])

  /* -- One page or two: the ones shown and the ones next ------------------------------------------- */
  const shown = useMemo(() => (settings.mode === 'double' && pages ? spreadAt(page, pages.count, slots) : [page]), [settings.mode, page, pages, slots])
  useEffect(() => {
    if (!pages || settings.mode === 'strip') return
    const last = shown[shown.length - 1] ?? page
    for (const index of [...shown, last + 1, last + 2, page - 1]) ensure(index)
    release(page, 6)
  }, [pages, settings.mode, shown, page, ensure, release])

  const goChapter = useCallback(
    (step: -1 | 1) => {
      const next = chapterIndex + step
      if (next >= 0 && next < chapters.length) setChapterIndex(next)
    },
    [chapterIndex, chapters.length],
  )

  const step = useCallback(
    (direction: -1 | 1) => {
      if (!pages) return
      if (settings.mode === 'strip') {
        scroller.current?.scrollBy({ top: direction * (scroller.current.clientHeight * 0.85), behavior: 'smooth' })
        return
      }
      const last = shown[shown.length - 1] ?? page
      const next = direction === 1 ? last + 1 : spreadBefore(page)
      if (next >= pages.count) return goChapter(1)
      if (next < 0) return goChapter(-1)
      setPage(next)
    },
    [pages, settings.mode, shown, page, goChapter],
  )
  /** The page the spread before this one starts at. */
  function spreadBefore(index: number): number {
    if (settings.mode !== 'double' || index <= 1) return index - 1
    const two = index - 2
    return spreadAt(two, pages?.count ?? 0, slotsRef.current).length === 2 || two === 0 ? Math.max(0, two) : index - 1
  }

  /* -- Keys ------------------------------------------------------------------------------------------- */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target && /^(input|select|textarea)$/i.test(target.tagName)) return
      const forward = settings.rtl ? 'ArrowLeft' : 'ArrowRight'
      const back = settings.rtl ? 'ArrowRight' : 'ArrowLeft'
      if (event.key === 'Escape') (croppingRef.current ? (setCropping(false), setDrag(null)) : sheetOpen.current ? setSheet(false) : onClose())
      else if (event.key === 'f' || event.key === 'F') void toggleFullscreen()
      else if (event.key === '+' || event.key === '=') zoomBy(1.25)
      else if (event.key === '-') zoomBy(0.8)
      else if (event.key === '0') setZoom(1)
      else if (event.key === ']') goChapter(1)
      else if (event.key === '[') goChapter(-1)
      else if (event.key === 'Home') settings.mode === 'strip' ? scroller.current?.scrollTo({ top: 0 }) : setPage(0)
      else if (event.key === 'End') settings.mode === 'strip' ? scroller.current?.scrollTo({ top: scroller.current.scrollHeight }) : pages && setPage(pages.count - 1)
      else if (settings.mode === 'strip') {
        if (event.key === ' ' || event.key === 'PageDown') (event.preventDefault(), step(1))
        else if (event.key === 'PageUp') (event.preventDefault(), step(-1))
      } else if (event.key === forward || event.key === ' ' || event.key === 'PageDown') (event.preventDefault(), step(1))
      else if (event.key === back || event.key === 'PageUp') (event.preventDefault(), step(-1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [settings.mode, settings.rtl, pages, step, goChapter, onClose])

  const frame = useRef<HTMLDivElement>(null)
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await frame.current?.requestFullscreen()
    } catch {
      // Not allowed here; the reader fills the window anyway.
    }
  }
  useEffect(() => () => void (document.fullscreenElement && document.exitFullscreen().catch(() => undefined)), [])

  /* -- The picture of a page ---------------------------------------------------------------------------- */
  const picture = (index: number, className: string) => {
    const slot = slots[index]
    if (slot?.failed) {
      return (
        <div className="grid min-h-[200px] place-items-center p-[16px] text-center text-small text-stage-ink">
          <span>
            Seite {index + 1} lässt sich nicht lesen.{slot.reason ? ` ${slot.reason}` : ''}{' '}
            <button type="button" className="underline" onClick={() => (setSlots((all) => all.map((s, i) => (i === index ? {} : s))), ensure(index))}>
              Noch einmal
            </button>
          </span>
        </div>
      )
    }
    return slot?.url ? (
      <img src={slot.url} alt={`Seite ${index + 1}`} draggable={false} data-shot className={className} />
    ) : (
      <div className="grid min-h-[200px] place-items-center text-small text-stage-ink/70">Lädt …</div>
    )
  }

  const body = !pages ? (
    <div className="grid flex-1 place-items-center p-[24px] text-center text-body text-stage-ink">{problem ?? 'Das Kapitel wird geöffnet …'}</div>
  ) : settings.mode === 'strip' ? (
    <div ref={scroller} className="min-h-0 flex-1 overflow-auto" style={{ touchAction: 'pan-x pan-y pinch-zoom' }} onClick={() => setChrome((c) => !c)}>
      <div className="mx-auto flex flex-col" style={{ width: `calc(${stripWidth(settings.width)} * ${zoom})` }}>
        {slots.map((slot, index) => (
          <div key={index} data-page={index} style={{ aspectRatio: slot.ratio ?? 0.7 }} className="w-full bg-stage">
            {picture(index, 'block h-auto w-full select-none')}
          </div>
        ))}
        <div className="flex flex-col items-center gap-[12px] px-[16px] pb-[170px] pt-[40px] text-center text-stage-ink">
          <p className="m-0 text-body">Ende von {chapterLabel(chapter, chapterIndex).label}.</p>
          {chapterIndex + 1 < chapters.length ? (
            <Button onClick={() => goChapter(1)}>Nächstes Kapitel: {chapterLabel(chapters[chapterIndex + 1], chapterIndex + 1).label}</Button>
          ) : (
            <p className="m-0 text-small text-stage-ink/70">Das war das letzte Kapitel.</p>
          )}
        </div>
      </div>
    </div>
  ) : (
    <div
      ref={viewport}
      className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden ${zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''}`}
      style={{ touchAction: 'none' }}
      onClick={() => {
        if (dragged.current) return
        setChrome((c) => !c)
      }}
      onDoubleClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        setZoom(zoomRef.current !== 1 ? 1 : 2.5, { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 })
      }}
      onPointerDown={(event) => {
        dragged.current = false
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (pointers.current.size === 2) {
          const [a, b] = [...pointers.current.values()]
          pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: zoomRef.current }
        }
        if (zoomRef.current > 1 || pointers.current.size === 2) event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const before = pointers.current.get(event.pointerId)
        if (!before) return
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (pointers.current.size === 2 && pinch.current) {
          const [a, b] = [...pointers.current.values()]
          const rect = event.currentTarget.getBoundingClientRect()
          dragged.current = true
          setZoom(pinch.current.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.distance), {
            x: (a.x + b.x) / 2 - rect.left - rect.width / 2,
            y: (a.y + b.y) / 2 - rect.top - rect.height / 2,
          })
          return
        }
        if (zoomRef.current > 1 && pointers.current.size === 1) {
          const dx = event.clientX - before.x
          const dy = event.clientY - before.y
          if (Math.abs(dx) + Math.abs(dy) > 0) dragged.current = dragged.current || Math.abs(dx) + Math.abs(dy) > 2
          const next = clampPan(panRef.current.x + dx, panRef.current.y + dy, zoomRef.current)
          panRef.current = next
          setPan(next)
        }
      }}
      onPointerUp={(event) => {
        pointers.current.delete(event.pointerId)
        if (pointers.current.size < 2) pinch.current = null
        // The click that ends a drag is not a tap.
        window.setTimeout(() => (dragged.current = false), 0)
      }}
      onPointerCancel={(event) => {
        pointers.current.delete(event.pointerId)
        pinch.current = null
      }}
    >
      <div
        className={`flex h-full w-full items-center justify-center ${settings.rtl && settings.mode === 'double' ? 'flex-row-reverse' : ''}`}
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: '50% 50%' }}
      >
        {shown.map((index) => (
          <div key={index} className={`flex min-h-0 items-center justify-center ${settings.fit === 'width' ? 'h-full w-full overflow-y-auto' : 'h-full'}`}>
            {picture(index, settings.fit === 'width' ? 'block w-full max-w-[1000px] select-none' : 'block max-h-full w-auto max-w-full select-none object-contain')}
          </div>
        ))}
      </div>
      {/* Tap zones: the outer thirds turn the page (not while zoomed — then a drag moves the picture), the middle shows or hides the bar. */}
      <button
        type="button"
        aria-label={settings.rtl ? 'Nächste Seite' : 'Vorherige Seite'}
        onClick={(e) => (e.stopPropagation(), !dragged.current && step(settings.rtl ? 1 : -1))}
        className={`absolute inset-y-0 left-0 w-[28%] cursor-w-resize opacity-0 ${zoom > 1 ? 'pointer-events-none' : ''}`}
      />
      <button
        type="button"
        aria-label={settings.rtl ? 'Vorherige Seite' : 'Nächste Seite'}
        onClick={(e) => (e.stopPropagation(), !dragged.current && step(settings.rtl ? -1 : 1))}
        className={`absolute inset-y-0 right-0 w-[28%] cursor-e-resize opacity-0 ${zoom > 1 ? 'pointer-events-none' : ''}`}
      />
    </div>
  )

  /* -- Pictures from the pages ------------------------------------------------------------------- */
  const saveShot = async (blob: Blob | null, label: string) => {
    if (!blob) {
      setShotNote({ text: 'Dort liegt keine Seite — nichts aufgenommen.', failed: true })
      return
    }
    // Plain hyphens: the name is also the file name on the device and in Drive.
    const stamp = `${name} - ${chapterLabel(chapter, chapterIndex).label} - ${label}`
    try {
      await addImage(SCREENSHOTS, blob, `${stamp}.png`, `${series.title} · ${chapter.title}`)
      let text = 'In der Galerie gespeichert (Screenshots).'
      // With Drive linked and „Lesen“ switched on, the picture goes to Sondra/Dateien/Bilder as well.
      if (lesenDriveReady()) {
        saveResultToDrive({ name: `${stamp}.png`, bytes: blob, mime: 'image/png', folder: 'images' })
        text += ' Auch nach Drive.'
      }
      setShotNote({ text })
    } catch {
      setShotNote({ text: 'Das Bild liess sich nicht speichern.', failed: true })
    }
  }
  const takeRegion = async (rect: ShotRect) => {
    setCropping(false)
    setDrag(null)
    await saveShot(frame.current ? await shotOfRegion(frame.current, rect) : null, `Ausschnitt Seite ${page + 1}`)
  }
  const takePages = async () => {
    await saveShot(frame.current ? await shotOfPages(frame.current) : null, settings.mode === 'double' && shown.length > 1 ? `Seiten ${shown.map((i) => i + 1).join('–')}` : `Seite ${page + 1}`)
  }
  useEffect(() => {
    if (!shotNote) return undefined
    const timer = window.setTimeout(() => setShotNote(null), 9000)
    return () => window.clearTimeout(timer)
  }, [shotNote])
  const dragRect = drag ? { left: Math.min(drag.x0, drag.x1), top: Math.min(drag.y0, drag.y1), width: Math.abs(drag.x1 - drag.x0), height: Math.abs(drag.y1 - drag.y0) } : null

  /* -- The bars ----------------------------------------------------------------------------------------- */
  const label = chapterLabel(chapter, chapterIndex).label
  const counter = pages ? (settings.mode === 'strip' ? `${page + 1}/${pages.count}` : `${shown.map((i) => i + 1).join('–')}/${pages.count}`) : null
  const flip = settings.rtl && settings.mode !== 'strip'
  const goPage = (index: number) => {
    if (!pages) return
    const at = Math.max(0, Math.min(pages.count - 1, index))
    if (settings.mode === 'strip') {
      ensure(at)
      scroller.current?.querySelector(`[data-page="${at}"]`)?.scrollIntoView({ block: 'start' })
    } else setPage(at)
  }
  const chip = (on: boolean) => `press rounded-pill px-[12px] py-[7px] ${on ? 'bg-stage-ink text-stage' : 'bg-white/10 hover:bg-white/20'}`
  const round = 'press grid size-[44px] shrink-0 place-items-center rounded-pill bg-stage/90 ring-1 ring-white/10 hover:bg-stage-soft disabled:opacity-30'
  const plain = 'press grid size-[40px] shrink-0 place-items-center rounded-pill hover:bg-white/10'

  // How the pages are shown: open in the bottom bar on a wide screen, in a sheet on a phone (as Mihon does).
  const settingsControls = (
    <>
      <div className="flex flex-wrap items-center gap-[4px]" role="group" aria-label="Ansicht">
        {MODES.map((mode) => (
          <button key={mode.id} type="button" title={mode.title} aria-pressed={settings.mode === mode.id} onClick={() => update({ mode: mode.id })} className={chip(settings.mode === mode.id)}>
            {mode.label}
          </button>
        ))}
      </div>
      {settings.mode !== 'strip' ? (
        <button type="button" aria-pressed={settings.rtl} title="Manga: die nächste Seite liegt links" onClick={() => update({ rtl: !settings.rtl })} className={chip(settings.rtl)}>
          Von rechts
        </button>
      ) : (
        <div className="flex items-center gap-[4px]" role="group" aria-label="Breite der Seiten">
          {(
            [
              ['Schmal', 55],
              ['Mittel', 75],
              ['Breit', 100],
            ] as const
          ).map(([text, width]) => (
            <button key={text} type="button" aria-pressed={settings.width === width} onClick={() => update({ width })} className={chip(settings.width === width)}>
              {text}
            </button>
          ))}
        </div>
      )}
      {settings.mode === 'single' ? (
        <button type="button" onClick={() => update({ fit: settings.fit === 'height' ? 'width' : 'height' })} className={chip(false)} title="Die Seite füllt die Höhe oder die Breite">
          {settings.fit === 'height' ? 'Höhe' : 'Breite'}
        </button>
      ) : null}
      <div className="flex items-center gap-[2px]" role="group" aria-label="Zoom" title="Mausrad: zoomen (im Streifen Strg + Mausrad) · Doppelklick · + und −">
        <button type="button" onClick={() => zoomBy(0.8)} disabled={zoom <= ZOOM_MIN} aria-label="Verkleinern" className={`${chip(false)} disabled:opacity-30`}>
          −
        </button>
        <button
          type="button"
          onClick={() => setZoom(1)}
          aria-label={`Zoom ${Math.round(zoom * 100)} Prozent, zurücksetzen`}
          title="Zoom zurücksetzen (0)"
          className={`${chip(false)} value min-w-[4.4em] text-center`}
        >
          {Math.round(zoom * 100)} %
        </button>
        <button type="button" onClick={() => zoomBy(1.25)} disabled={zoom >= ZOOM_MAX} aria-label="Vergrössern" className={`${chip(false)} disabled:opacity-30`}>
          +
        </button>
      </div>
    </>
  )
  const chapterSelect = (
    <select
      aria-label="Zu Kapitel springen"
      value={chapterIndex}
      onChange={(event) => setChapterIndex(Number(event.target.value))}
      className="max-w-[10em] rounded-pill border-0 bg-white/10 px-[12px] py-[7px] text-small text-stage-ink outline-none hover:bg-white/20"
    >
      {chapters.map((entry, index) => (
        <option key={entry.id} value={index} className="text-ink">
          {chapterLabel(entry, index).label}
        </option>
      ))}
    </select>
  )

  return createPortal(
    <div ref={frame} role="dialog" aria-label={`${name}, ${label}`} className="fixed inset-0 z-50 flex flex-col bg-stage text-stage-ink">
      {body}
      {chrome && !cropping ? (
        <div className="drop absolute inset-x-0 top-0 z-20 border-b border-white/10 bg-stage/95 pl-[max(6px,env(safe-area-inset-left))] pr-[max(6px,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] text-small">
          <div className="flex items-center gap-[4px] py-[6px]">
            <button type="button" onClick={onClose} aria-label="Schliessen" title="Schliessen (Esc)" className={plain}>
              <Icon d="M12.5 4.5L7 10l5.5 5.5" />
            </button>
            <div className="min-w-0 flex-1 px-[4px]" title={`${name} — ${chapter.title}`}>
              <p className="m-0 truncate text-body font-semibold leading-tight">
                {name}
                <span className="sr-only"> · </span>
              </p>
              <p className="m-0 truncate leading-tight text-stage-ink/75">
                {label}
                {counter ? (
                  <>
                    {' · '}
                    <span className="value">{counter}</span>
                  </>
                ) : null}
              </p>
            </div>
            <button
              type="button"
              aria-pressed={cropping}
              aria-label="Bild"
              onClick={() => (setCropping((on) => !on), setDrag(null))}
              title="Einen Ausschnitt der Seiten als Bild aufnehmen"
              className={`press flex h-[40px] shrink-0 items-center gap-[6px] rounded-pill px-[10px] ${cropping ? 'bg-stage-ink text-stage' : 'hover:bg-white/10'}`}
            >
              <Icon d="M6 2.5v11.5h11.5M2.5 6H14v11.5" />
              <span className="hidden sm:inline">Bild</span>
            </button>
            {settings.mode !== 'strip' ? (
              <button type="button" onClick={() => void takePages()} aria-label="Ganze Seite" title="Die Seite ganz als Bild aufnehmen" className="press flex h-[40px] shrink-0 items-center gap-[6px] rounded-pill px-[10px] hover:bg-white/10">
                <Icon d="M5 3h10v14H5zM8 7h4M8 10h4" />
                <span className="hidden sm:inline">Ganze Seite</span>
              </button>
            ) : null}
            <button type="button" onClick={() => void toggleFullscreen()} aria-label="Vollbild" title="Vollbild (F)" className={plain}>
              <Icon d="M3 7.5V3h4.5M12.5 3H17v4.5M17 12.5V17h-4.5M7.5 17H3v-4.5" />
            </button>
          </div>
          {shotNote ? (
            <p role="status" className={`m-0 px-[10px] pb-[8px] text-small ${shotNote.failed ? 'font-semibold' : 'text-stage-ink/80'}`}>
              {shotNote.text}
              {!shotNote.failed && onGallery ? (
                <button type="button" onClick={onGallery} className="ml-[10px] underline">
                  Galerie ansehen
                </button>
              ) : null}
            </p>
          ) : null}
        </div>
      ) : null}
      {chrome && !cropping ? (
        <div className="dock absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-[8px] px-[max(10px,env(safe-area-inset-left))] pb-[max(12px,env(safe-area-inset-bottom))] text-small">
          <div className={`flex w-full max-w-[820px] items-center gap-[8px] ${flip ? 'flex-row-reverse' : ''}`}>
            <button type="button" onClick={() => goChapter(-1)} disabled={chapterIndex === 0} aria-label="Vorheriges Kapitel" title="Vorheriges Kapitel ([)" className={round}>
              <Icon d={flip ? 'M7.5 4.5L13 10l-5.5 5.5' : 'M12.5 4.5L7 10l5.5 5.5'} />
            </button>
            <div className={`flex min-w-0 flex-1 items-center gap-[12px] rounded-pill bg-stage/90 px-[16px] py-[10px] ring-1 ring-white/10 ${flip ? 'flex-row-reverse' : ''}`}>
              <span className="value min-w-[1.6em] text-center">{pages ? (settings.mode === 'strip' ? page + 1 : shown[0] + 1) : '–'}</span>
              <input
                type="range"
                aria-label="Seite wählen"
                min={1}
                max={Math.max(1, pages?.count ?? 1)}
                value={pages ? page + 1 : 1}
                disabled={!pages || pages.count < 2}
                dir={flip ? 'rtl' : 'ltr'}
                onChange={(event) => goPage(Number(event.target.value) - 1)}
                className="stage-range min-w-0 flex-1"
              />
              <span className="value min-w-[1.6em] text-center">{pages?.count ?? '–'}</span>
            </div>
            <button type="button" onClick={() => goChapter(1)} disabled={chapterIndex + 1 >= chapters.length} aria-label="Nächstes Kapitel" title="Nächstes Kapitel (])" className={round}>
              <Icon d={flip ? 'M12.5 4.5L7 10l5.5 5.5' : 'M7.5 4.5L13 10l-5.5 5.5'} />
            </button>
          </div>
          {wide ? (
            <div className="flex max-w-full flex-wrap items-center justify-center gap-[6px] rounded-card bg-stage/90 p-[6px] ring-1 ring-white/10">
              {settingsControls}
              {chapterSelect}
            </div>
          ) : (
            <div className="flex items-center gap-[8px] rounded-pill bg-stage/90 p-[4px] ring-1 ring-white/10">
              {chapterSelect}
              <button type="button" onClick={() => setSheet(true)} aria-expanded={sheet} className="press flex items-center gap-[6px] rounded-pill px-[12px] py-[7px] hover:bg-white/10">
                <Icon d="M3 6h9M15 6h2M3 14h2M8 14h9M12 3.5v5M5 11.5v5" />
                Leseeinstellungen
              </button>
            </div>
          )}
        </div>
      ) : null}
      {chrome && sheet && !wide ? (
        <>
          <div aria-hidden className="absolute inset-0 z-30 bg-black/40" onClick={() => setSheet(false)} />
          <div
            ref={sheetRef}
            role="group"
            aria-label="Leseeinstellungen"
            className="sheet absolute inset-x-0 bottom-0 z-40 flex flex-col gap-[14px] rounded-t-[20px] bg-stage-soft px-[16px] pb-[max(16px,env(safe-area-inset-bottom))] pt-[14px] text-small ring-1 ring-white/10"
          >
            <div className="flex items-center justify-between">
              <p className="m-0 text-body font-semibold">Leseeinstellungen</p>
              <button type="button" onClick={() => setSheet(false)} className="press rounded-pill bg-white/10 px-[14px] py-[7px] hover:bg-white/20">
                Fertig
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-[8px]">{settingsControls}</div>
          </div>
        </>
      ) : null}
      {cropping ? (
        <div
          className="absolute inset-0 z-10 cursor-crosshair touch-none"
          aria-label="Ausschnitt aufziehen"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId)
            setDrag({ x0: event.clientX, y0: event.clientY, x1: event.clientX, y1: event.clientY })
          }}
          onPointerMove={(event) => drag && setDrag({ ...drag, x1: event.clientX, y1: event.clientY })}
          onPointerUp={(event) => {
            if (!drag) return
            const rect = { left: Math.min(drag.x0, event.clientX), top: Math.min(drag.y0, event.clientY), width: Math.abs(event.clientX - drag.x0), height: Math.abs(event.clientY - drag.y0) }
            setDrag(null)
            if (rect.width >= 16 && rect.height >= 16) void takeRegion(rect)
          }}
          onPointerCancel={() => setDrag(null)}
        >
          {dragRect ? <div className="pointer-events-none fixed border-2 border-stage-accent bg-white/10 ring-1 ring-black/50" style={dragRect} /> : null}
        </div>
      ) : null}
      {cropping ? (
        // While a stretch is drawn, the bars give the whole page to it; one line at the foot says how, and how to stop.
        <div className="dock absolute inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] z-20 flex justify-center px-[12px]">
          <p role="status" className="m-0 flex items-center gap-[12px] rounded-pill bg-stage/95 py-[6px] pl-[16px] pr-[6px] text-small ring-1 ring-white/15">
            Ziehen Sie den Ausschnitt über die Seite auf — Esc bricht ab.
            <button
              type="button"
              title="Aufnahme abbrechen (Esc)"
              onClick={() => (setCropping(false), setDrag(null))}
              className="press rounded-pill bg-stage-ink px-[12px] py-[6px] text-stage"
            >
              Abbrechen
            </button>
          </p>
        </div>
      ) : null}
    </div>,
    document.body,
  )
}

/** A line icon on a 20-px grid, in the colour of the text. */
function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className="size-[20px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  )
}

/** Whether the screen is wide enough for the reader's settings to stand open in its bottom bar. */
function useWide(): boolean {
  const query = '(min-width: 640px)'
  const [wide, setWide] = useState(() => typeof window === 'undefined' || window.matchMedia(query).matches)
  useEffect(() => {
    const list = window.matchMedia(query)
    const change = () => setWide(list.matches)
    list.addEventListener('change', change)
    return () => list.removeEventListener('change', change)
  }, [])
  return wide
}
