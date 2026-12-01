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

/** The pages the spread at `index` shows; a cover and a wide page stand alone. */
function spreadAt(index: number, count: number, slots: Slot[]): number[] {
  if (index <= 0 || index + 1 >= count) return [index]
  const wide = (i: number) => (slots[i]?.ratio ?? 0.7) > 1.15
  return wide(index) || wide(index + 1) ? [index] : [index, index + 1]
}

export function MangaReader({
  root,
  series,
  chapters,
  start,
  onClose,
}: {
  root: MangaRoot
  series: Series
  chapters: Chapter[]
  start: number
  onClose: () => void
}) {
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
  // The bar is there from the start, on a phone too; a tap in the middle of a page hides it, and brings it back.
  const [chrome, setChrome] = useState(true)
  const scroller = useRef<HTMLDivElement>(null)
  const loading = useRef(new Set<number>())
  const slotsRef = useRef<Slot[]>([])
  slotsRef.current = slots
  const pageRef = useRef(0)
  pageRef.current = page

  const update = (next: Partial<ReaderSettings>) => setSeriesReader(series.title, next)

  /* -- The chapter ------------------------------------------------------------------- */
  useEffect(() => {
    let live = true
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
        setPage(at)
        setPages(opened)
      },
      (failure) => live && setProblem(failure instanceof ReadError ? readProblem(failure) : zipProblem(failure)),
    )
    return () => {
      live = false
    }
  }, [root, chapter, series.title])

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

  /* -- Where one stopped ------------------------------------------------------------------ */
  useEffect(() => {
    if (!pages) return
    const timer = window.setTimeout(() => {
      const stand = { page, total: pages.count, at: Date.now() }
      saveStand(standKey(series.title, chapter.title), stand)
      // The last page reached: Comick hears of it, where the series is linked.
      if (isFinished(stand)) void reportFinished(series.title, chapter.title, series, readStands())
    }, 400)
    return () => window.clearTimeout(timer)
  }, [page, pages, series.title, chapter.title])

  /* -- Strip: which page is in view, which are near ------------------------------------------ */
  useEffect(() => {
    if (!pages || settings.mode !== 'strip' || !scroller.current) return
    const box = scroller.current
    const seen = new Map<number, number>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.page)
          if (entry.isIntersecting) {
            seen.set(index, entry.intersectionRatio)
            ensure(index)
          } else seen.delete(index)
        }
        if (seen.size > 0) {
          const top = [...seen.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]
          setPage(top)
          release(top, 10)
        }
      },
      { root: box, rootMargin: '1600px 0px', threshold: [0, 0.25, 0.5, 0.75, 1] },
    )
    box.querySelectorAll('[data-page]').forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [pages, settings.mode, ensure, release])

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
      if (event.key === 'Escape') onClose()
      else if (event.key === 'f' || event.key === 'F') void toggleFullscreen()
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
        <div className="grid min-h-[200px] place-items-center p-[16px] text-center text-small text-on-ink">
          <span>
            Seite {index + 1} lässt sich nicht lesen.{slot.reason ? ` ${slot.reason}` : ''}{' '}
            <button type="button" className="underline" onClick={() => (setSlots((all) => all.map((s, i) => (i === index ? {} : s))), ensure(index))}>
              Noch einmal
            </button>
          </span>
        </div>
      )
    }
    return slot?.url ? <img src={slot.url} alt={`Seite ${index + 1}`} draggable={false} className={className} /> : <div className="grid min-h-[200px] place-items-center text-small text-on-ink/70">Lädt …</div>
  }

  const body = !pages ? (
    <div className="grid flex-1 place-items-center p-[24px] text-center text-body text-on-ink">{problem ?? 'Das Kapitel wird geöffnet …'}</div>
  ) : settings.mode === 'strip' ? (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" style={{ touchAction: 'pan-y pinch-zoom' }} onClick={() => setChrome((c) => !c)}>
      <div className="mx-auto flex flex-col" style={{ width: `min(${settings.width}%, 1000px)` }}>
        {slots.map((slot, index) => (
          <div key={index} data-page={index} style={{ aspectRatio: slot.ratio ?? 0.7 }} className="w-full bg-stage">
            {picture(index, 'block h-auto w-full select-none')}
          </div>
        ))}
        <div className="flex flex-col items-center gap-[12px] px-[16px] py-[40px] text-center text-on-ink">
          <p className="m-0 text-body">Ende von {chapterLabel(chapter, chapterIndex).label}.</p>
          {chapterIndex + 1 < chapters.length ? <Button onClick={() => goChapter(1)}>Nächstes Kapitel: {chapterLabel(chapters[chapterIndex + 1], chapterIndex + 1).label}</Button> : <p className="m-0 text-small text-on-ink/70">Das war das letzte Kapitel.</p>}
        </div>
      </div>
    </div>
  ) : (
    <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden" onClick={() => setChrome((c) => !c)}>
      <div className={`flex h-full w-full items-center justify-center ${settings.rtl && settings.mode === 'double' ? 'flex-row-reverse' : ''}`}>
        {shown.map((index) => (
          <div key={index} className={`flex min-h-0 items-center justify-center ${settings.fit === 'width' ? 'h-full w-full overflow-y-auto' : 'h-full'}`}>
            {picture(index, settings.fit === 'width' ? 'block w-full max-w-[1000px] select-none' : 'block max-h-full w-auto max-w-full select-none object-contain')}
          </div>
        ))}
      </div>
      {/* Tap zones: the outer thirds turn the page, the middle shows or hides the bar. */}
      <button type="button" aria-label={settings.rtl ? 'Nächste Seite' : 'Vorherige Seite'} onClick={(e) => (e.stopPropagation(), step(settings.rtl ? 1 : -1))} className="absolute inset-y-0 left-0 w-[28%] cursor-w-resize opacity-0" />
      <button type="button" aria-label={settings.rtl ? 'Vorherige Seite' : 'Nächste Seite'} onClick={(e) => (e.stopPropagation(), step(settings.rtl ? -1 : 1))} className="absolute inset-y-0 right-0 w-[28%] cursor-e-resize opacity-0" />
    </div>
  )

  return createPortal(
    <div ref={frame} role="dialog" aria-label={`${name}, ${chapterLabel(chapter, chapterIndex).label}`} className="fixed inset-0 z-50 flex flex-col bg-stage text-on-ink">
      {chrome ? (
        <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[6px] border-b border-white/10 bg-stage px-[12px] py-[8px] text-small">
          <Button size="sm" variant="quiet" onClick={onClose}>
            Schliessen
          </Button>
          <span className="min-w-0 flex-1 truncate" title={`${name} — ${chapter.title}`}>
            <span className="font-semibold">{name}</span> · {chapterLabel(chapter, chapterIndex).label}
            {pages ? <span className="value ml-[8px] text-micro text-on-ink/70">{settings.mode === 'strip' ? `${page + 1}/${pages.count}` : `${shown.map((i) => i + 1).join('–')}/${pages.count}`}</span> : null}
          </span>
          <div className="flex flex-wrap items-center gap-[4px]" role="group" aria-label="Ansicht">
            {MODES.map((mode) => (
              <button key={mode.id} type="button" title={mode.title} aria-pressed={settings.mode === mode.id} onClick={() => update({ mode: mode.id })} className={`press rounded-nav px-[10px] py-[6px] ${settings.mode === mode.id ? 'bg-on-ink text-stage' : 'bg-white/10 hover:bg-white/20'}`}>
                {mode.label}
              </button>
            ))}
            {settings.mode !== 'strip' ? (
              <button type="button" aria-pressed={settings.rtl} title="Manga: die nächste Seite liegt links" onClick={() => update({ rtl: !settings.rtl })} className={`press rounded-nav px-[10px] py-[6px] ${settings.rtl ? 'bg-on-ink text-stage' : 'bg-white/10 hover:bg-white/20'}`}>
                Von rechts
              </button>
            ) : (
              <div className="flex items-center gap-[4px]" role="group" aria-label="Breite der Seiten">
                {([['Schmal', 55], ['Mittel', 75], ['Breit', 100]] as const).map(([label, width]) => (
                  <button key={label} type="button" aria-pressed={settings.width === width} onClick={() => update({ width })} className={`press rounded-nav px-[10px] py-[6px] ${settings.width === width ? 'bg-on-ink text-stage' : 'bg-white/10 hover:bg-white/20'}`}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            {settings.mode === 'single' ? (
              <button type="button" onClick={() => update({ fit: settings.fit === 'height' ? 'width' : 'height' })} className="press rounded-nav bg-white/10 px-[10px] py-[6px] hover:bg-white/20" title="Die Seite füllt die Höhe oder die Breite">
                {settings.fit === 'height' ? 'Höhe' : 'Breite'}
              </button>
            ) : null}
            <select
              aria-label="Zu Kapitel springen"
              value={chapterIndex}
              onChange={(event) => setChapterIndex(Number(event.target.value))}
              className="max-w-[9em] rounded-nav border-0 bg-white/10 px-[8px] py-[6px] text-small text-on-ink outline-none hover:bg-white/20"
            >
              {chapters.map((entry, index) => (
                <option key={entry.id} value={index} className="text-ink">
                  {chapterLabel(entry, index).label}
                </option>
              ))}
            </select>
            <button type="button" onClick={() => goChapter(-1)} disabled={chapterIndex === 0} aria-label="Vorheriges Kapitel" title="Vorheriges Kapitel ([)" className="press rounded-nav bg-white/10 px-[10px] py-[6px] hover:bg-white/20 disabled:opacity-30">
              ‹
            </button>
            <button type="button" onClick={() => goChapter(1)} disabled={chapterIndex + 1 >= chapters.length} aria-label="Nächstes Kapitel" title="Nächstes Kapitel (])" className="press rounded-nav bg-white/10 px-[10px] py-[6px] hover:bg-white/20 disabled:opacity-30">
              ›
            </button>
            <button type="button" onClick={() => void toggleFullscreen()} className="press rounded-nav bg-white/10 px-[10px] py-[6px] hover:bg-white/20" title="Vollbild (F)">
              Vollbild
            </button>
          </div>
        </div>
      ) : null}
      {body}
    </div>,
    document.body,
  )
}
