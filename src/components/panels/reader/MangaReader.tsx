/**
 * The reading view: one chapter, as a long strip (manhwa), one page or two
 * facing pages (manga, right to left on request). It floats over the page
 * from the body — the panel's entrance animation would trap a `fixed` child.
 *
 * Pages are fetched when they come near the window and let go when they are
 * far behind it, so a chapter of two hundred pages costs a handful in memory.
 * Where one stopped is kept per chapter and found again on the next opening.
 */

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'

import { useCoversPage } from '../../../lib/pageRest'
import { beginReading } from '../../../lib/readingNow'
import { chapterLabel, isFinished, openChapter, readStands, savePlace, seriesKey, standKey, type Chapter, type MangaRoot, type PageSet, type ReadStand, type Series } from '../../../lib/manga'
import { haptic } from '../../../lib/haptics'
import { clampZoom, offsetAround, roundZoom, rubberOffset, rubberZoom, settle, snapZoom, ZOOM_MAX, ZOOM_MIN, type Point } from '../../../lib/readerZoom'
import type { ReaderSettings, ReadMode } from '../../../lib/mangaMemory'
import {
  activeBookmarks,
  bookmarkAt,
  clearSeriesReader,
  displayName,
  kindFromPages,
  kindOf,
  KIND_LABEL,
  noteKind,
  ownReader,
  readerFor,
  readsOwnWay,
  removeSeriesBookmark,
  setSeriesBookmark,
  setSeriesReader,
  updateSeriesBookmarkNote,
  useKindPresets,
  useSeriesPrefs,
  type PageBookmark,
} from '../../../lib/mangaSeries'
import { AUTO_SPEEDS, readerHand, setReaderDevice, useReaderDevice } from '../../../lib/readerDevice'
import { clearTrimCache, detectTrimFromUrl, hasTrim, measureImageTrim, trimmedRatio, type TrimInsets } from '../../../lib/readerTrim'
import { useReadingScreen } from '../../../hooks/useReadingScreen'
import { lessMotion } from '../../../lib/snow'
import { PageSlider } from './PageSlider'
import { ReaderComfort } from './ReaderComfort'
import { reportFinished } from '../../../lib/comick'
import { ReadError, readProblem } from '../../../lib/driveRead'
import { ArchiveError, archiveProblem } from '../../../lib/comicFormats'
import { addImage, SCREENSHOTS } from '../../../lib/gallery'
import { driveReadable } from '../../../lib/googleDrive'
import { syncGalleryWithDrive } from '../../../lib/galleryDrive'
import { shotOfPages, shotOfRegion, type ShotRect } from '../../../lib/readerShot'
import { later } from '../../../lib/later'
import { zipProblem } from '../../../lib/zipRead'
import { IN_ANDROID_APP } from '../../../lib/desktop'
import { Button, Toggle } from '../../ui/primitives'
import { PAGE_GLYPHS, ShapeArt } from '../../ShapeArt'
import { shapePath, type ShapeName } from '../../../lib/shapes'
import { BAND_OPTIONS, DIRECTION_OPTIONS, FIT_OPTIONS, MODE_OPTIONS, nearestWidth, TileChoice, WIDTH_OPTIONS } from './ReadChoices'
import { VaultClosedError } from '../../../lib/vaultFiles'

interface Slot {
  url?: string
  /** width / height once the picture is known. */
  ratio?: number
  /** Detected white/black scan margin insets when trim is measured. */
  trim?: TrimInsets
  failed?: boolean
  /** Why, where it is worth saying (Drive's sign-in ended). */
  reason?: string
}

/**
 * A chapter of the strip that is not the one being read: the one read before (above, its pictures let go but its
 * height kept, so nothing moves) or the next one, already hanging below (1.2.21: „am Ende einfach weiterscrollen, als
 * ob das nächste Kapitel drangehängt wär“).
 */
interface Segment {
  chapter: Chapter
  index: number
  slots: Slot[]
  /** Only the one below reads its pages; the ones above are done. */
  set?: PageSet
}

const MODES: { id: ReadMode; label: string; title: string }[] = [
  { id: 'strip', label: 'Streifen', title: 'Alle Seiten untereinander — für Manhwa' },
  { id: 'single', label: 'Seite', title: 'Eine Seite nach der anderen' },
  { id: 'double', label: 'Doppelseite', title: 'Zwei Seiten nebeneinander' },
]


/**
 * How wide the strip's column is: a share of the window, capped — and the cap
 * grows with the share (55 % → 770 px, 75 % → 1050 px, 100 % → 1400 px), so
 * „Schmal“, „Mittel“ and „Breit“ differ on a wide monitor too. One cap for all
 * three made „Mittel“ and „Breit“ the same column on anything wider than 1400 px.
 */
/** A finger is the hand here: the strip stays on a layer of its own, ready for two fingers (promoting a tall strip when they land cost the first frames). */
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
/** How far round the window the pages of the strip are fetched, in pixels: further down, where one fling goes (1.3.19). */
const AHEAD = 3600
const BEHIND = 1600
const stripWidth = (width: number) => `min(${width}%, ${Math.round(width * 14)}px)`

/** The pages the spread at `index` shows; a cover and a wide page stand alone. */
function spreadAt(index: number, count: number, slots: Slot[]): number[] {
  if (index <= 0 || index + 1 >= count) return [index]
  const wide = (i: number) => (slots[i]?.ratio ?? 0.7) > 1.15
  return wide(index) || wide(index + 1) ? [index] : [index, index + 1]
}

const ReadTextDialog = later<{ blob: Blob | null; name: string; onClose: () => void }>(() => import('../../ReadText').then((module) => module.ReadTextDialog))

export function MangaReader({
  root,
  series,
  chapters,
  start,
  startPage,
  onClose,
  onGallery,
}: {
  root: MangaRoot
  series: Series
  chapters: Chapter[]
  start: number
  /** Optional 0-based page to jump to on open (e.g. from a bookmark). */
  startPage?: number
  onClose: () => void
  onGallery?: () => void
}) {
  useCoversPage()
  // The long lists, the database and Drive wait until it is closed.
  useEffect(() => beginReading(), [])
  const [chapterIndex, setChapterIndex] = useState(start)
  const chapter = chapters[chapterIndex]
  const chapterIndexRef = useRef(chapterIndex)
  chapterIndexRef.current = chapterIndex
  const chaptersCountRef = useRef(chapters.length)
  chaptersCountRef.current = chapters.length
  /** Pending target page for the next chapter load (initial `startPage` or cross-chapter bookmark jump). */
  const pendingPage = useRef<number | null>(startPage !== undefined && Number.isFinite(startPage) ? Math.max(0, Math.floor(startPage)) : null)
  // How this series is read: the general setting, its kind, what was set for it. A change made here is for this series.
  const prefs = useSeriesPrefs((state) => state.map[seriesKey(series.title)])
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  // Desk and phone read each their own way (1.3.1); the kind may be recognised rather than set.
  const hand = readerHand()
  const presets = useKindPresets((state) => state.presets)
  const settings = useMemo(() => readerFor(prefs ?? {}, undefined, hand, series.title, series.source), [prefs, presets, hand, series.title, series.source])
  const kindNow = kindOf(prefs ?? {}, series.title, series.source)
  const name = displayName(series.title, prefs ?? {})
  const [pages, setPages] = useState<PageSet | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [slots, setSlots] = useState<Slot[]>([])
  const [page, setPage] = useState(0)
  /** The chapter whose pages are the ones shown: a place is only saved for that one. */
  const shownChapter = useRef<string | null>(null)
  const readAtOpen = useRef<string | null>(null)
  // The bar is there from the start, on a phone too; a tap in the middle of a page hides it, and brings it back.
  // In the Android app it goes by itself once reading moves (1.2.21: „beim Lesen alles ausgeblendet“).
  const [chrome, setChrome] = useState(true)
  /** The page slider is held (or was a moment ago): what it scrolls is not reading, and the bar stays (1.2.22). */
  const steering = useRef(false)
  const steerAt = useRef(0)
  const onSteer = useCallback((on: boolean) => {
    steering.current = on
    steerAt.current = Date.now()
  }, [])
  const bookmarkOpenRef = useRef(false)
  const readingMoved = useCallback(() => {
    if (steering.current || Date.now() - steerAt.current < 900) return
    if (IN_ANDROID_APP && !sheetOpen.current && !croppingRef.current && !bookmarkOpenRef.current) setChrome(false)
  }, [])
  /** Where the slider stands and whether opening goes to full screen: this device's, not the series'. */
  const device = useReaderDevice()
  const trimEnabled = Boolean(device.trimMargins)
  const trimEnabledRef = useRef(trimEnabled)
  trimEnabledRef.current = trimEnabled
  const readReaderDeviceOnce = useRef(true)
  /** All of how it is read stands in one panel (15.12.2026, in the settings' world: pictures, not words) — on a phone a
   *  sheet from below, on a wide screen beside the rail, which keeps the quick choices of this series at hand. */
  const wide = useWide()
  const [sheet, setSheet] = useState(false)
  const sheetRef = useRef<HTMLDivElement>(null)
  const sheetOpen = useRef(false)
  sheetOpen.current = sheet
  /** Page bookmarks for this series (1.3.6). */
  const bookmarks = useMemo(() => activeBookmarks(prefs, chapters), [prefs, chapters])
  const currentBookmark = useMemo(() => bookmarkAt(prefs, chapter.title, page), [prefs, chapter.title, page])
  const [bookmarkOpen, setBookmarkOpen] = useState(false)
  bookmarkOpenRef.current = bookmarkOpen
  const [bookmarkDraft, setBookmarkDraft] = useState('')
  const bookmarkPopoverRef = useRef<HTMLDivElement>(null)
  const bookmarkDraftRef = useRef('')
  bookmarkDraftRef.current = bookmarkDraft
  const currentBookmarkRef = useRef<PageBookmark | null>(null)
  currentBookmarkRef.current = currentBookmark
  const editingBookmarkRef = useRef<{ id: string; note: string } | null>(null)
  const flushBookmarkDraft = useCallback(() => {
    const target = editingBookmarkRef.current ?? (currentBookmarkRef.current ? { id: currentBookmarkRef.current.id, note: currentBookmarkRef.current.note ?? '' } : null)
    if (!target) return
    const next = bookmarkDraftRef.current.trim()
    if (next !== target.note) {
      updateSeriesBookmarkNote(series.title, target.id, next)
      if (editingBookmarkRef.current?.id === target.id) editingBookmarkRef.current.note = next
    }
  }, [series.title])
  const closeBookmarkPopover = useCallback(
    (flush = true) => {
      if (flush) flushBookmarkDraft()
      editingBookmarkRef.current = null
      setBookmarkOpen(false)
    },
    [flushBookmarkDraft],
  )
  useEffect(() => () => flushBookmarkDraft(), [flushBookmarkDraft])
  useEffect(() => {
    if (!chrome) {
      setSheet(false)
      if (bookmarkOpenRef.current) closeBookmarkPopover(true)
    }
  }, [chrome, closeBookmarkPopover])
  // Flush and close the inline bookmark note popover cleanly when moving to another page or chapter.
  useEffect(() => {
    if (bookmarkOpenRef.current) closeBookmarkPopover(true)
  }, [page, chapter.id, closeBookmarkPopover])
  // Clicking outside the bookmark popover flushes the note and closes it without blocking reading.
  useEffect(() => {
    if (!bookmarkOpen) return
    const away = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (bookmarkPopoverRef.current?.contains(target) || target?.closest('[data-reader-bookmark]')) return
      closeBookmarkPopover(true)
    }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [bookmarkOpen, closeBookmarkPopover])
  // Beside the rail the device's panel closes on a press anywhere else, like a menu.
  useEffect(() => {
    if (!sheet || !wide) return
    const away = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (sheetRef.current?.contains(target) || target?.closest('[data-reader-settings]')) return
      setSheet(false)
    }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [sheet, wide])
  useEffect(() => {
    if (sheet) sheetRef.current?.querySelector<HTMLElement>('[aria-checked="true"], button')?.focus()
  }, [sheet, wide])
  /** Picking a stretch of the pages to keep as a picture, and what came of the last one. */
  const [cropping, setCropping] = useState(false)
  const croppingRef = useRef(false)
  croppingRef.current = cropping
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const [shotNote, setShotNote] = useState<{ text: string; failed?: boolean; plain?: boolean; shot?: { blob: Blob; name: string } } | null>(null)
  /** A part taken as a picture whose text is being read. */
  const [reading, setReading] = useState<{ blob: Blob; name: string } | null>(null)
  /** Laden aus der Quelle (1.3.1): the menu, and the chapters queued from here in this sitting. */
  const [keepMenu, setKeepMenu] = useState(false)
  const [queued, setQueued] = useState<Set<string>>(() => new Set())
  const scroller = useRef<HTMLDivElement>(null)
  const loading = useRef(new Set<string>())
  const slotsRef = useRef<Slot[]>([])
  slotsRef.current = slots
  const pageRef = useRef(0)
  pageRef.current = page

  /* -- The strip as one road: chapters read before above, the next one below ------------------------------- */
  const [above, setAbove] = useState<Segment[]>([])
  const [below, setBelow] = useState<Segment | null>(null)
  const aboveRef = useRef<Segment[]>([])
  aboveRef.current = above
  const belowRef = useRef<Segment | null>(null)
  belowRef.current = below
  /** A chapter taken over from below as it is (its pages already there): nothing reopens, nothing scrolls. */
  const handoff = useRef<string | null>(null)
  const takeBelowRef = useRef<() => void>(() => undefined)
  /** When a finger or the wheel last moved the strip. */
  const touched = useRef(0)
  const chapterIdRef = useRef(chapter.id)
  chapterIdRef.current = chapter.id
  const dropTrail = useCallback(() => {
    for (const seg of aboveRef.current) {
      for (const slot of seg.slots) {
        if (slot.url) {
          clearTrimCache(slot.url)
          URL.revokeObjectURL(slot.url)
        }
      }
    }
    const was = belowRef.current
    if (was) {
      for (const slot of was.slots) {
        if (slot.url) {
          clearTrimCache(slot.url)
          URL.revokeObjectURL(slot.url)
        }
      }
      void Promise.resolve(was.set?.dispose?.()).catch(() => undefined)
    }
    aboveRef.current = []
    belowRef.current = null
    setAbove([])
    setBelow(null)
  }, [])
  useEffect(() => dropTrail, [dropTrail])

  /* -- Zoom: the wheel, +/−, a double click or tap, two fingers -------------------------------------------------- */
  // What is drawn follows the hand directly — a transform written to the element, no render in between — and React
  // learns the zoom when the hand lets go (`commit`). Before 1.3.1 every move of two fingers in the strip changed the
  // column's width, every picture laid out anew, and the scroll caught up a frame later: it jumped and lagged
  // („reinzoomen ist sehr verbuggt“). +/−, 0, a double click and a pinch let go past the ends glide there; the wheel
  // and the fingers never glide — they follow. The arithmetic is in `lib/readerZoom.ts`.
  // The zoom a series was last read at on this hand comes back with it (1.3.5: „pro Gerät merken … auch der Zoom“).
  const keptZoom = clampZoom(settings.zoom ?? 1)
  const keptZoomRef = useRef(keptZoom)
  keptZoomRef.current = keptZoom
  const [zoom, setZoomState] = useState(keptZoom)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const zoomRef = useRef(keptZoom)
  const panRef = useRef({ x: 0, y: 0 })
  zoomRef.current = zoom
  panRef.current = pan
  const viewport = useRef<HTMLDivElement>(null)
  const pageLayer = useRef<HTMLDivElement>(null)
  const column = useRef<HTMLDivElement>(null)
  const zoomPill = useRef<HTMLSpanElement>(null)
  const dragged = useRef(false)
  const pointers = useRef(new Map<number, Point>())
  /** A finger turning the page (1.3.5): the page follows it sideways, and goes or springs back on letting go. */
  const swipe = useRef<{ x: number; y: number; dx: number; active: boolean; at: number; v: number } | null>(null)
  /** How far off the next page comes in, after a swipe (further than after a tap). */
  const turnReach = useRef(0)
  const modeRef = useRef(settings.mode)
  modeRef.current = settings.mode
  /** The view while a hand or a glide is at work; in the strip `o` is the column's corner then, `s0` the scroll then. */
  const live = useRef<{ z: number; t: Point; o: Point; s0: Point; base: number; anchor: Point; target: number | null } | null>(null)
  const glideFrame = useRef(0)
  const wheelIdle = useRef(0)
  const pinchStart = useRef<{ z: number; t: Point; mid: Point; spread: number } | null>(null)
  const panTrack = useRef<{ x: number; y: number; raw: Point; time: number; vx: number; vy: number } | null>(null)
  const lastTap = useRef<{ at: number; x: number; y: number } | null>(null)
  const touchSeen = useRef(0)
  const clampPan = (x: number, y: number, z: number) => {
    const box = viewport.current
    const w = box?.clientWidth ?? 0
    const h = box?.clientHeight ?? 0
    // The picture may travel as far as its enlarged edge reaches the window's edge.
    const mx = Math.max(0, ((z - 1) * w) / 2)
    const my = Math.max(0, ((z - 1) * h) / 2)
    return { x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) }
  }
  const rubberPan = (t: Point, z: number): Point => {
    const box = viewport.current
    const mx = Math.max(0, ((z - 1) * (box?.clientWidth ?? 0)) / 2)
    const my = Math.max(0, ((z - 1) * (box?.clientHeight ?? 0)) / 2)
    return { x: rubberOffset(t.x, mx), y: rubberOffset(t.y, my) }
  }

  // How far it is zoomed shows while it changes, and follows the fingers — written into the pill, not rendered.
  const [zoomShown, setZoomShown] = useState(false)
  const shownRef = useRef(false)
  const pillTimer = useRef(0)
  const tellZoom = useCallback((z: number) => {
    if (zoomPill.current) zoomPill.current.textContent = `${Math.round(z * 100)} %`
    if (!shownRef.current) {
      shownRef.current = true
      setZoomShown(true)
    }
    window.clearTimeout(pillTimer.current)
    pillTimer.current = window.setTimeout(() => {
      shownRef.current = false
      setZoomShown(false)
    }, 1100)
  }, [])
  useEffect(() => () => window.clearTimeout(pillTimer.current), [])

  /** The middle of what is shown, on the screen. */
  const centre = (): Point => {
    const box = modeRef.current === 'strip' ? scroller.current : viewport.current
    const r = box?.getBoundingClientRect()
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: 0, y: 0 }
  }
  /** Where the view's origin is on the screen now: in the strip it moves with the scroll (a finger may still scroll). */
  const originOf = (view: NonNullable<typeof live.current>): Point => {
    if (modeRef.current !== 'strip') return view.o
    const box = scroller.current
    return box ? { x: view.o.x - (box.scrollLeft - view.s0.x), y: view.o.y - (box.scrollTop - view.s0.y) } : view.o
  }
  /** Starts drawing by hand from the view as it stands — or goes on with the one already being drawn. */
  const beginLive = () => {
    if (live.current) return live.current
    if (modeRef.current === 'strip') {
      const el = column.current
      const box = scroller.current
      if (!el || !box) return null
      const r = el.getBoundingClientRect()
      el.style.transformOrigin = '0 0'
      el.style.willChange = 'transform'
      live.current = { z: zoomRef.current, t: { x: 0, y: 0 }, o: { x: r.left, y: r.top }, s0: { x: box.scrollLeft, y: box.scrollTop }, base: zoomRef.current, anchor: centre(), target: null }
    } else {
      const box = viewport.current
      if (!box) return null
      const r = box.getBoundingClientRect()
      live.current = { z: zoomRef.current, t: { ...panRef.current }, o: { x: r.left + r.width / 2, y: r.top + r.height / 2 }, s0: { x: 0, y: 0 }, base: 1, anchor: centre(), target: null }
    }
    return live.current
  }
  // A hand writes the view as often as the screen asks for it, not as often as the fingers report (120–240 times
  // a second on a phone): the moves are gathered and drawn once a frame (1.3.3: „der Handy-Zoom ist nicht smooth“).
  const drawFrame = useRef(0)
  const lastPercent = useRef(0)
  const paint = () => {
    drawFrame.current = 0
    const view = live.current
    if (!view) return
    if (modeRef.current === 'strip') {
      if (column.current) column.current.style.transform = `translate3d(${view.t.x}px, ${view.t.y}px, 0) scale(${view.z / view.base})`
    } else if (pageLayer.current) pageLayer.current.style.transform = `translate3d(${view.t.x}px, ${view.t.y}px, 0) scale(${view.z})`
    const percent = Math.round(view.z * 100)
    if (percent !== lastPercent.current || !shownRef.current) {
      lastPercent.current = percent
      tellZoom(view.z)
    }
  }
  /** Draws now (a glide is in a frame already) or with the next frame (a hand). */
  const draw = (now = false) => {
    if (now) {
      cancelAnimationFrame(drawFrame.current)
      paint()
    } else if (!drawFrame.current) drawFrame.current = requestAnimationFrame(paint)
  }
  useEffect(() => () => cancelAnimationFrame(drawFrame.current), [])
  /** Lets go of what is drawn without keeping it (a new chapter, another way of reading). */
  const dropLive = () => {
    cancelAnimationFrame(drawFrame.current)
    drawFrame.current = 0
    cancelAnimationFrame(glideFrame.current)
    window.clearTimeout(wheelIdle.current)
    live.current = null
    pinchStart.current = null
    panTrack.current = null
    if (column.current) {
      column.current.style.transform = ''
      if (!COARSE) column.current.style.willChange = ''
    }
  }
  /** Hands the view to React: the zoom (in pages the offset too) exactly as drawn, nothing moving on the screen. */
  const commit = () => {
    const view = live.current
    if (!view) return
    cancelAnimationFrame(drawFrame.current)
    drawFrame.current = 0
    cancelAnimationFrame(glideFrame.current)
    window.clearTimeout(wheelIdle.current)
    live.current = null
    const z = roundZoom(view.z)
    if (modeRef.current === 'strip') {
      const el = column.current
      const box = scroller.current
      if (!el || !box) return
      // The page under the hand stays where it is drawn: its place within that page, before and after.
      const pageAt = ([...el.children] as HTMLElement[]).find((child) => {
        const r = child.getBoundingClientRect()
        return r.height > 0 && r.top <= view.anchor.y && r.bottom >= view.anchor.y
      })
      const hold = pageAt ?? el
      const before = hold.getBoundingClientRect()
      const fx = (view.anchor.x - before.left) / Math.max(1, before.width)
      const fy = (view.anchor.y - before.top) / Math.max(1, before.height)
      zoomRef.current = z
      flushSync(() => setZoomState(z))
      el.style.transform = ''
      if (!COARSE) el.style.willChange = ''
      const after = hold.getBoundingClientRect()
      box.scrollLeft += after.left + fx * after.width - view.anchor.x
      box.scrollTop += after.top + fy * after.height - view.anchor.y
    } else {
      const around = offsetAround(view.t, view.z, z, view.anchor, view.o)
      const t = z <= 1 ? { x: 0, y: 0 } : clampPan(around.x, around.y, z)
      zoomRef.current = z
      panRef.current = t
      flushSync(() => {
        setZoomState(z)
        setPan(t)
      })
      if (pageLayer.current) pageLayer.current.style.transform = `translate(${t.x}px, ${t.y}px) scale(${z})`
    }
    tellZoom(z)
    keepZoom(z)
  }
  /** What the hand settled on is kept for the series, on this hand — a moment after, not on every step of a glide. */
  const keepZoomTimer = useRef(0)
  const keepZoom = (z: number) => {
    window.clearTimeout(keepZoomTimer.current)
    keepZoomTimer.current = window.setTimeout(() => {
      const now = ownReader(prefsRef.current?.reader, hand).zoom ?? 1
      if (Math.abs(now - z) < 0.005) return
      setSeriesReader(series.title, { zoom: Math.abs(z - 1) < 0.005 ? undefined : z }, hand)
    }, 600)
  }
  useEffect(() => () => window.clearTimeout(keepZoomTimer.current), [])
  /**
   * Glides to a zoom around `at` (a point on the screen) with the settle curve — or to an offset of its own (a flick
   * that carries on, a picture pulled past its edge). Without motion it is there at once.
   */
  const glideTo = (target: number, at?: Point, offset?: Point, duration = 220) => {
    const view = beginLive()
    if (!view) return
    cancelAnimationFrame(glideFrame.current)
    window.clearTimeout(wheelIdle.current)
    const zEnd = roundZoom(target)
    const point = at ?? view.anchor ?? centre()
    const from = { z: view.z, t: { ...view.t } }
    const o = originOf(view)
    const aroundEnd = offsetAround(from.t, from.z, zEnd, point, o)
    const tEnd = offset ?? (modeRef.current === 'strip' ? aroundEnd : zEnd <= 1 ? { x: 0, y: 0 } : clampPan(aroundEnd.x, aroundEnd.y, zEnd))
    view.anchor = point
    view.target = zEnd
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    const time = reduced ? 0 : duration
    const started = performance.now()
    const step = (now: number) => {
      if (live.current !== view) return
      const p = time ? settle(Math.min(1, (now - started) / time)) : 1
      // In equal ratios, not equal steps: 25 → 100 % and 100 → 400 % feel the same.
      const z = from.z * Math.pow(zEnd / from.z, p)
      const around = offsetAround(from.t, from.z, z, point, o)
      const shift = offsetAround(from.t, from.z, zEnd, point, o)
      view.z = z
      view.t = { x: around.x + (tEnd.x - shift.x) * p, y: around.y + (tEnd.y - shift.y) * p }
      draw(true)
      if (p < 1) glideFrame.current = requestAnimationFrame(step)
      else commit()
    }
    if (!time) step(started)
    else glideFrame.current = requestAnimationFrame(step)
  }
  /** Sets the zoom (25–400 %) around `at`, gliding — the buttons, the keys, a double click. */
  const setZoom = (next: number, at?: Point) => glideTo(next, at ?? centre())
  /** +/−: from where a glide is going, so two quick presses make two steps. */
  const zoomBy = (factor: number) => setZoom((live.current?.target ?? live.current?.z ?? zoomRef.current) * factor)
  /** A double click or tap: in, or back to 100 %. */
  const toggleZoom = (at: Point) => {
    const now = live.current?.target ?? zoomRef.current
    haptic('tick')
    setZoom(Math.abs(now - 1) > 0.05 ? 1 : settings.mode === 'strip' ? 2 : 2.5, at)
  }
  /** A hand let go: past the ends it springs back, near 100 % it lands there, a flick carries on a little. */
  const letGo = (pinched: boolean) => {
    const view = live.current
    if (!view) return
    const target = pinched ? snapZoom(clampZoom(view.z)) : clampZoom(view.z)
    let offset: Point | undefined
    if (modeRef.current !== 'strip') {
      const flick = panTrack.current
      const carry = flick && !pinched && performance.now() - flick.time < 80 ? { x: flick.vx * 160, y: flick.vy * 160 } : { x: 0, y: 0 }
      const around = offsetAround(view.t, view.z, target, view.anchor, view.o)
      offset = target <= 1 ? { x: 0, y: 0 } : clampPan(around.x + carry.x, around.y + carry.y, target)
    }
    panTrack.current = null
    const still = Math.abs(target - view.z) < 0.005 && (!offset || (Math.abs(offset.x - view.t.x) < 0.5 && Math.abs(offset.y - view.t.y) < 0.5))
    if (still) commit()
    else glideTo(target, view.anchor, offset, offset && !pinched ? 320 : 260)
  }
  // A new chapter or another way of reading starts at the series' kept zoom (1 unless one was kept); a turned page
  // starts at its middle.
  useEffect(() => {
    if (handoff.current === chapter.id) return
    dropLive()
    zoomRef.current = keptZoomRef.current
    setZoomState(keptZoomRef.current)
    panRef.current = { x: 0, y: 0 }
    setPan({ x: 0, y: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter.id, settings.mode])
  useEffect(() => {
    if (modeRef.current !== 'strip' && live.current) dropLive()
    panRef.current = { x: 0, y: 0 }
    setPan({ x: 0, y: 0 })
    if (pageLayer.current) pageLayer.current.style.transform = `translate(0px, 0px) scale(${zoomRef.current})`
  }, [page])
  useEffect(() => () => dropLive(), [])

  const update = (next: Partial<ReaderSettings>) => setSeriesReader(series.title, next)
  /** Whether this series reads its own way, not as its kind (or the default) says; then it can go back. */
  const ownWay = readsOwnWay(prefs ?? {}, hand)
  const backToDefault = () => clearSeriesReader(series.title, hand)
  const defaultName = kindNow.kind ? `wie ${KIND_LABEL[kindNow.kind]}` : 'Vorgabe'
  // A series of no kind whose pages turn out to be long strips is a manhwa from now on — read as one at once.
  useEffect(() => {
    if (kindNow.kind || slots.length < 2) return
    const found = kindFromPages(slots.map((slot) => slot.ratio ?? 0))
    if (found) noteKind(series.title, found)
  }, [slots, kindNow.kind, series.title])

  /* -- The chapter ------------------------------------------------------------------- */
  /**
   * The next chapter, opened ahead near the end of this one, its first pages already fetched (5.12.2026: „gegen
   * Ende soll das nächste Chapter geladen werden“) — going on is then at once, also from a source online.
   */
  const ahead = useRef<{ id: string; opened: Promise<PageSet>; blobs: Map<number, Promise<Blob>> } | null>(null)
  const dropAhead = useCallback(() => {
    const was = ahead.current
    ahead.current = null
    void was?.opened.then((set) => set.dispose?.()).catch(() => undefined)
  }, [])
  useEffect(() => dropAhead, [dropAhead])

  useEffect(() => {
    if (handoff.current === chapter.id) return undefined
    let live = true
    dropTrail()
    shownChapter.current = null
    setPages(null)
    setProblem(null)
    setSlots([])
    loading.current = new Set()
    const pre = ahead.current?.id === chapter.id ? ahead.current : null
    if (pre) ahead.current = null
    else dropAhead()
    const opening: Promise<PageSet> = pre
      ? pre.opened.then((set) => ({
          count: set.count,
          load: (index: number) => {
            const early = pre.blobs.get(index)
            if (!early) return set.load(index)
            pre.blobs.delete(index)
            return early.catch(() => set.load(index))
          },
          dispose: () => set.dispose?.(),
        }))
      : openChapter(root, chapter)
    void opening.then(
      (opened) => {
        if (!live) return
        if (opened.count === 0) {
          setProblem('In diesem Kapitel liegen keine Bilder.')
          return
        }
        const jump = pendingPage.current
        pendingPage.current = null
        const stand = readStands()[standKey(series.title, chapter.title)]
        const at =
          jump !== null
            ? Math.max(0, Math.min(jump, opened.count - 1))
            : stand && !isFinished(stand)
              ? Math.min(stand.page, opened.count - 1)
              : 0
        setSlots(Array.from({ length: opened.count }, () => ({})))
        readAtOpen.current = isFinished(stand) ? chapter.title : null
        shownChapter.current = chapter.title
        setPage(at)
        setPages(opened)
      },
      (failure) => live && setProblem(failure instanceof ReadError ? readProblem(failure) : failure instanceof ArchiveError ? archiveProblem(failure) : zipProblem(failure)),
    )
    return () => {
      live = false
    }
  }, [root, chapter, series.title, dropAhead, dropTrail])

  // Three pages before the end, the next chapter is opened and its first pages fetched.
  const nextChapter = chapters[chapterIndex + 1]
  useEffect(() => {
    if (!pages || !nextChapter || page < pages.count - 3 || settings.mode === 'strip') return
    if (ahead.current?.id === nextChapter.id) return
    dropAhead()
    const blobs = new Map<number, Promise<Blob>>()
    const opened = openChapter(root, nextChapter)
    const entry = { id: nextChapter.id, opened, blobs }
    ahead.current = entry
    opened.then(
      (set) => {
        if (ahead.current !== entry) return
        for (let index = 0; index < Math.min(3, set.count); index++) {
          const blob = set.load(index)
          blob.catch(() => undefined)
          blobs.set(index, blob)
        }
      },
      () => {
        if (ahead.current === entry) ahead.current = null
      },
    )
  }, [pages, page, nextChapter, root, dropAhead, settings.mode])

  // In the strip the next chapter hangs below this one, three pages before the end; its first pages come at once.
  const [belowFailed, setBelowFailed] = useState<string | null>(null)
  useEffect(() => {
    if (!pages || !nextChapter || settings.mode !== 'strip' || page < pages.count - 3) return
    if (belowRef.current?.chapter.id === nextChapter.id || belowFailed === nextChapter.id) return
    let live = true
    const index = chapterIndex + 1
    openChapter(root, nextChapter).then(
      (set) => {
        if (!live || chapterIdRef.current !== chapter.id) return void Promise.resolve(set.dispose?.()).catch(() => undefined)
        if (set.count === 0) return setBelowFailed(nextChapter.id)
        const seg: Segment = { chapter: nextChapter, index, set, slots: Array.from({ length: set.count }, () => ({})) }
        belowRef.current = seg
        setBelow(seg)
      },
      () => live && setBelowFailed(nextChapter.id),
    )
    return () => {
      live = false
    }
  }, [pages, page, nextChapter, chapterIndex, chapter.id, root, settings.mode, belowFailed])
  // Another way of reading than the strip has no road: what hung around it goes.
  useEffect(() => {
    if (settings.mode !== 'strip') dropTrail()
  }, [settings.mode, dropTrail])

  // A format that holds a document open (a PDF) lets it go with the chapter.
  useEffect(() => () => pages?.dispose?.(), [pages])

  // Let go of the pictures when the chapter changes or the reader closes.
  useEffect(
    () => () => {
      // Taken over from below, the pictures of this chapter go on above.
      if (handoff.current) return
      for (const slot of slotsRef.current) {
        if (slot.url) {
          clearTrimCache(slot.url)
          URL.revokeObjectURL(slot.url)
        }
      }
    },
    [chapter],
  )

  /** A page's picture into the chapter that holds it now — this one, or the one hanging below (which may have become this one meanwhile). */
  /** Pages that arrive in the same frame go in with one render, not one each (three come at once while scrolling). */
  const arriving = useRef(new Map<string, { id: string; index: number; slot: Slot }>())
  const arrivingFrame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(arrivingFrame.current), [])
  const putSlot = useCallback((id: string, index: number, slot: Slot) => {
    if (chapterIdRef.current === id) {
      arriving.current.set(`${id}#${index}`, { id, index, slot })
      if (arrivingFrame.current) return
      arrivingFrame.current = requestAnimationFrame(() => {
        arrivingFrame.current = 0
        const now = chapterIdRef.current
        const batch = new Map<number, Slot>()
        for (const entry of arriving.current.values()) {
          // The chapter changed meanwhile: such a picture belongs to none shown.
          if (entry.id === now) batch.set(entry.index, entry.slot)
          else if (entry.slot.url) {
            clearTrimCache(entry.slot.url)
            URL.revokeObjectURL(entry.slot.url)
          }
        }
        arriving.current = new Map()
        if (batch.size) setSlots((all) => all.map((old, i) => batch.get(i) ?? old))
      })
      return
    }
    if (belowRef.current?.chapter.id === id) {
      return setBelow((seg) => {
        if (seg?.chapter.id !== id) return seg
        const next = { ...seg, slots: seg.slots.map((old, i) => (i === index ? slot : old)) }
        belowRef.current = next
        return next
      })
    }
    // The chapter is gone: so is its picture.
    if (slot.url) {
      clearTrimCache(slot.url)
      URL.revokeObjectURL(slot.url)
    }
  }, [])
  const fetchPage = useCallback(
    (set: PageSet, id: string, have: Slot[], index: number) => {
      if (index < 0 || index >= set.count) return
      const key = `${id}#${index}`
      if (have[index]?.url || loading.current.has(key)) return
      loading.current.add(key)
      void set.load(index).then(
        (blob) => {
          const url = URL.createObjectURL(blob)
          const probe = new Image()
          probe.decoding = 'async'
          probe.src = url
          // Decoded before it is shown (15.12.2026, „smoother“): a large page that arrives undecoded is decoded while it
          // is first painted, and that frame is the jolt one feels scrolling into it. `decode()` does it off the frame.
          const done = () => {
            loading.current.delete(key)
            // Measure scan margins before the first paint when active so there is zero layout shift or flicker.
            const trim = trimEnabledRef.current ? measureImageTrim(probe, url) : have[index]?.trim
            putSlot(id, index, { url, ratio: probe.naturalWidth / Math.max(1, probe.naturalHeight), ...(trim ? { trim } : {}) })
          }
          probe.decode().then(done, () => {
            // A browser that cannot decode ahead (or an image that only loads): the old way, on load.
            if (probe.complete && probe.naturalWidth) return done()
            probe.onload = done
            probe.onerror = () => (loading.current.delete(key), URL.revokeObjectURL(url), putSlot(id, index, { failed: true }))
          })
        },
        (failure: unknown) => {
          loading.current.delete(key)
          const reason = failure instanceof ReadError ? readProblem(failure) : undefined
          putSlot(id, index, { failed: true, reason })
        },
      )
    },
    [putSlot],
  )
  const ensure = useCallback(
    (index: number) => {
      if (pages) fetchPage(pages, chapterIdRef.current, slotsRef.current, index)
    },
    [pages, fetchPage],
  )
  const ensureBelow = useCallback(
    (index: number) => {
      const seg = belowRef.current
      if (seg?.set) fetchPage(seg.set, seg.chapter.id, seg.slots, index)
    },
    [fetchPage],
  )

  // When auto-trim is enabled after pages are already loaded, measure them asynchronously without reloading.
  useEffect(() => {
    if (!trimEnabled) return undefined
    let live = true
    const pendingCurrent = slots.map((slot, index) => (slot.url && !slot.trim ? { index, url: slot.url } : null)).filter((item): item is { index: number; url: string } => item !== null)
    if (pendingCurrent.length > 0) {
      void Promise.all(pendingCurrent.map(async ({ index, url }) => ({ index, url, trim: await detectTrimFromUrl(url) }))).then((measured) => {
        if (!live) return
        const byIndex = new Map(measured.map((entry) => [entry.index, entry]))
        setSlots((all) => {
          let changed = false
          const next = all.map((slot, idx) => {
            const hit = byIndex.get(idx)
            if (!hit || slot.url !== hit.url || slot.trim) return slot
            changed = true
            return { ...slot, trim: hit.trim }
          })
          return changed ? next : all
        })
      })
    }
    const seg = belowRef.current
    const pendingBelow = seg ? seg.slots.map((slot, index) => (slot.url && !slot.trim ? { index, url: slot.url } : null)).filter((item): item is { index: number; url: string } => item !== null) : []
    if (seg && pendingBelow.length > 0) {
      const segId = seg.chapter.id
      void Promise.all(pendingBelow.map(async ({ index, url }) => ({ index, url, trim: await detectTrimFromUrl(url) }))).then((measured) => {
        if (!live) return
        const byIndex = new Map(measured.map((entry) => [entry.index, entry]))
        setBelow((current) => {
          if (!current || current.chapter.id !== segId) return current
          let changed = false
          const nextSlots = current.slots.map((slot, idx) => {
            const hit = byIndex.get(idx)
            if (!hit || slot.url !== hit.url || slot.trim) return slot
            changed = true
            return { ...slot, trim: hit.trim }
          })
          if (!changed) return current
          const updated = { ...current, slots: nextSlots }
          belowRef.current = updated
          return updated
        })
      })
    }
    return () => {
      live = false
    }
  }, [trimEnabled, slots, below?.chapter.id, below?.slots])

  /** Lets go of every picture outside these pages. */
  const release = useCallback((from: number, to: number) => {
    setSlots((all) => {
      let changed = false
      const next = all.map((slot, i) => {
        if (slot.url && (i < from || i > to)) {
          clearTrimCache(slot.url)
          URL.revokeObjectURL(slot.url)
          changed = true
          return { ratio: slot.ratio, ...(slot.trim ? { trim: slot.trim } : {}) }
        }
        return slot
      })
      return changed ? next : all
    })
  }, [])

  // The wheel: over a page it zooms; in the strip it scrolls as ever and zooms with Ctrl (a pinch on a trackpad is
  // Ctrl + wheel). It follows each notch at once, and React hears of it when the wheel rests.
  const wheelRef = useRef<(event: WheelEvent) => void>(() => undefined)
  wheelRef.current = (event) => {
    if (settings.mode === 'strip' && !(event.ctrlKey || event.metaKey)) return
    event.preventDefault()
    const view = beginLive()
    if (!view) return
    cancelAnimationFrame(glideFrame.current)
    view.target = null
    const unit = event.deltaMode === 1 ? 16 : 1
    const at = { x: event.clientX, y: event.clientY }
    const z = clampZoom(view.z * Math.exp((-event.deltaY * unit) / (event.ctrlKey ? 100 : 400)))
    const o = originOf(view)
    const around = offsetAround(view.t, view.z, z, at, o)
    view.t = settings.mode === 'strip' ? around : z <= 1 ? { x: 0, y: 0 } : clampPan(around.x, around.y, z)
    view.z = z
    view.anchor = at
    draw()
    window.clearTimeout(wheelIdle.current)
    wheelIdle.current = window.setTimeout(commit, 140)
  }
  useEffect(() => {
    const target = settings.mode === 'strip' ? scroller.current : viewport.current
    if (!target) return
    const onWheel = (event: WheelEvent) => wheelRef.current(event)
    target.addEventListener('wheel', onWheel, { passive: false })
    return () => target.removeEventListener('wheel', onWheel)
  }, [settings.mode, pages])

  // Two fingers in the strip (1.3.1: „mit 2 Fingern rein- und rauszoomen, ohne die Einstellungen“): the strip grows
  // around the point between the fingers and follows them; one finger still scrolls, two quick taps zoom in or back.
  // The browser's own pinch would enlarge the whole page (or, in the app, nothing), so it is taken here — the
  // listeners are the browser's, only those may hold it.
  const stripTouch = useRef<{ start: (e: TouchEvent) => void; move: (e: TouchEvent) => void; end: (e: TouchEvent) => void }>({ start: () => undefined, move: () => undefined, end: () => undefined })
  const tapStart = useRef<{ x: number; y: number; at: number; multi: boolean } | null>(null)
  stripTouch.current = {
    start: (event) => {
      touchSeen.current = Date.now()
      if (event.touches.length === 1) tapStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY, at: Date.now(), multi: false }
      if (event.touches.length !== 2) return
      // The second finger: the gesture is the reader's from here — held before the browser starts a scroll of its own,
      // which would leave every later move uncancelable and the picture jumping between scroll and zoom.
      if (event.cancelable) event.preventDefault()
      if (tapStart.current) tapStart.current.multi = true
      const view = beginLive()
      if (!view) return
      cancelAnimationFrame(glideFrame.current)
      window.clearTimeout(wheelIdle.current)
      view.target = null
      const [a, b] = [event.touches[0], event.touches[1]]
      pinchStart.current = { z: view.z, t: { ...view.t }, mid: { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }, spread: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1 }
    },
    move: (event) => {
      const start = pinchStart.current
      const view = live.current
      if (event.touches.length !== 2 || !start || !view) return
      // Once the browser has begun to scroll, a move can no longer be held: then the fingers only zoom, and the
      // scroll moves the picture — never both.
      const follow = event.cancelable
      if (follow) event.preventDefault()
      const [a, b] = [event.touches[0], event.touches[1]]
      const mid = { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }
      const z = rubberZoom(start.z * (Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / start.spread))
      const around = offsetAround(start.t, start.z, z, start.mid, originOf(view))
      view.z = z
      view.t = follow ? { x: around.x + mid.x - start.mid.x, y: around.y + mid.y - start.mid.y } : around
      view.anchor = mid
      draw()
      touched.current = Date.now()
    },
    end: (event) => {
      if (pinchStart.current && event.touches.length < 2) {
        pinchStart.current = null
        letGo(true)
      }
      const tap = tapStart.current
      if (event.touches.length > 0 || !tap) return
      tapStart.current = null
      const point = event.changedTouches[0]
      if (!point || tap.multi || Date.now() - tap.at > 300 || Math.hypot(point.clientX - tap.x, point.clientY - tap.y) > 12) return
      const before = lastTap.current
      if (before && Date.now() - before.at < 320 && Math.hypot(point.clientX - before.x, point.clientY - before.y) < 40) {
        lastTap.current = null
        toggleZoom({ x: point.clientX, y: point.clientY })
      } else lastTap.current = { at: Date.now(), x: point.clientX, y: point.clientY }
    },
  }
  useEffect(() => {
    if (settings.mode !== 'strip') return undefined
    const box = scroller.current
    if (!box) return undefined
    const onStart = (event: TouchEvent) => stripTouch.current.start(event)
    const onMove = (event: TouchEvent) => stripTouch.current.move(event)
    const onEnd = (event: TouchEvent) => stripTouch.current.end(event)
    // One finger is the browser's alone (1.3.9). A listener that may hold the touch makes every scroll wait at its
    // beginning until the page has answered — with pages arriving, a finger that moves and a strip that does not. So
    // the ones that may hold are only there while a finger is down already: the second finger finds them.
    let holding = false
    const hold = () => {
      if (holding) return
      holding = true
      box.addEventListener('touchstart', onSecond, { passive: false })
      box.addEventListener('touchmove', onMove, { passive: false })
    }
    const unhold = () => {
      holding = false
      box.removeEventListener('touchstart', onSecond)
      box.removeEventListener('touchmove', onMove)
    }
    const onSecond = (event: TouchEvent) => {
      if (event.touches.length > 1) onStart(event)
    }
    const onFirst = (event: TouchEvent) => {
      if (holding && event.touches.length > 1) return
      onStart(event)
      hold()
    }
    const onLift = (event: TouchEvent) => {
      onEnd(event)
      if (event.touches.length === 0) unhold()
    }
    box.addEventListener('touchstart', onFirst, { passive: true })
    box.addEventListener('touchend', onLift, { passive: true })
    box.addEventListener('touchcancel', onLift, { passive: true })
    return () => {
      unhold()
      box.removeEventListener('touchstart', onFirst)
      box.removeEventListener('touchend', onLift)
      box.removeEventListener('touchcancel', onLift)
    }
  }, [settings.mode, pages])

  /* -- Where one stopped ------------------------------------------------------------------ */
  // With every page, a moment after it (1.3.9): all places are one value, read, sorted, sealed and written as a whole —
  // in the middle of a scroll that was a jolt at every page. Nothing is lost by the wait: closing the reader, another
  // chapter, leaving the page or locking the phone writes it at once.
  const heldStand = useRef<{ key: string; stand: ReadStand; timer: number } | null>(null)
  const writeStand = useCallback(() => {
    const held = heldStand.current
    if (!held) return
    heldStand.current = null
    window.clearTimeout(held.timer)
    savePlace(held.key, held.stand)
  }, [])
  const holdStand = useCallback(
    (key: string, stand: ReadStand) => {
      const held = heldStand.current
      if (held && held.key !== key) writeStand()
      else if (held) window.clearTimeout(held.timer)
      heldStand.current = { key, stand, timer: window.setTimeout(writeStand, 350) }
    },
    [writeStand],
  )
  // Whoever opened the reader reads the place as soon as it closes: it is written before that.
  const close = useCallback(() => {
    writeStand()
    onClose()
  }, [writeStand, onClose])
  useEffect(() => {
    const leaving = () => document.visibilityState === 'hidden' && writeStand()
    document.addEventListener('visibilitychange', leaving)
    window.addEventListener('pagehide', writeStand)
    return () => {
      document.removeEventListener('visibilitychange', leaving)
      window.removeEventListener('pagehide', writeStand)
      writeStand()
    }
  }, [writeStand])
  useEffect(() => {
    if (!pages || shownChapter.current !== chapter.title) return
    const stand = { page, total: pages.count, at: Date.now() }
    // A chapter that was read to the end when it was opened stays read, whatever page it is left on (as in Mihon); „ungelesen“ is a choice of its own.
    if (readAtOpen.current === chapter.title && !isFinished(stand)) return
    holdStand(standKey(series.title, chapter.title), stand)
    if (!isFinished(stand)) return
    // The last page reached: at once, and Comick hears of it, where the series is linked.
    writeStand()
    void reportFinished(series.title, chapter.title, series, readStands())
  }, [page, pages, series.title, chapter.title, holdStand, writeStand])

  /* -- Strip: which pages are near (to fetch), which one is being read (to remember) ------------------- */
  useEffect(() => {
    if (!pages || settings.mode !== 'strip' || !scroller.current) return
    const box = scroller.current
    // Near the window — a margin round it, so a page is there before it is reached.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const node = entry.target as HTMLElement
          if (node.dataset.page !== undefined) ensure(Number(node.dataset.page))
          else if (node.dataset.belowPage !== undefined) ensureBelow(Number(node.dataset.belowPage))
        }
      },
      { root: box, rootMargin: `${BEHIND}px 0px ${AHEAD}px`, threshold: 0 },
    )
    box.querySelectorAll('[data-page], [data-below-page]').forEach((node) => observer.observe(node))
    const startTop = box.scrollTop

    // The page being read is the last one whose top has passed a line a third down the window — not the one most
    // inside the margin above, which is what an observer's ratio says — and the last page counts once its end shows.
    let frame = 0
    let at = 0
    let seen = -1
    const pageNodes = box.querySelectorAll<HTMLElement>('[data-page]')
    const look = () => {
      frame = 0
      const rect = box.getBoundingClientRect()
      const line = rect.top + rect.height * 0.35
      // Only a scroll of one's own hides the bar — not the one to where reading stopped.
      if (Date.now() - touched.current < 1500 && Math.abs(box.scrollTop - startTop) > 48) readingMoved()
      // The next chapter's top has passed the line: it is the one being read now.
      const seam = box.querySelector<HTMLElement>('[data-seam="below"]')
      if (seam && seam.getBoundingClientRect().top <= line) {
        takeBelowRef.current()
        return
      }
      // From the page it was: a frame moves a page or two, not through the whole chapter.
      const nodes = pageNodes
      let current = Math.min(at, nodes.length - 1)
      while (current > 0 && nodes[current].getBoundingClientRect().top > line) current -= 1
      while (current + 1 < nodes.length && nodes[current + 1].getBoundingClientRect().top <= line) current += 1
      const last = nodes[nodes.length - 1]
      if (last && last.getBoundingClientRect().bottom <= rect.bottom + 8) current = nodes.length - 1
      current = Math.max(0, current)
      at = current
      if (current === seen) return
      seen = current
      setPage(current)
      // By distance, not by number: of a chapter cut into short strips a dozen pages lie within one fling.
      let [from, to] = [current, current]
      while (from > 0 && nodes[from].getBoundingClientRect().top > rect.top - BEHIND) from -= 1
      while (to + 1 < nodes.length && nodes[to].getBoundingClientRect().bottom < rect.bottom + AHEAD) to += 1
      for (let index = from; index <= to; index += 1) ensure(index)
      release(Math.min(from, current - 10), Math.max(to, current + 10))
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
  }, [pages, settings.mode, ensure, ensureBelow, release, slots.length, below?.chapter.id, below?.slots.length, readingMoved])

  // It stays on while one reads (1.3.5), and in the Android app the system bars go.
  useReadingScreen(device.awake)

  /* -- Scrolling by itself (1.3.5) ------------------------------------------------------------------- */
  // Only in the strip. A finger on the page holds it, the wheel pauses it a moment; it goes on along the road into
  // the next chapter and stops where there is no more.
  const [auto, setAuto] = useState(false)
  const autoRef = useRef(false)
  autoRef.current = auto
  useEffect(() => {
    if (settings.mode !== 'strip') setAuto(false)
  }, [settings.mode])
  useEffect(() => {
    const box = scroller.current
    if (!auto || settings.mode !== 'strip' || !pages || !box) return
    const speed = AUTO_SPEEDS[device.autoSpeed] ?? AUTO_SPEEDS[2]
    let pos = box.scrollTop
    let last = performance.now()
    let held = false
    let waitUntil = 0
    let raf = 0
    const tick = (now: number) => {
      const dt = Math.min(64, now - last)
      last = now
      // A scroll of one's own (a key, the slider): go on from there.
      if (Math.abs(box.scrollTop - pos) > 2) pos = box.scrollTop
      if (!held && now > waitUntil && !document.hidden && !steering.current) {
        const end = box.scrollHeight - box.clientHeight
        pos = Math.min(end, pos + (speed * dt) / 1000)
        box.scrollTop = pos
        // The end of the last chapter: nothing more comes below.
        if (pos >= end - 1 && !belowRef.current && chapterIndexRef.current + 1 >= chaptersCountRef.current) {
          setAuto(false)
          return
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    const hold = () => (held = true)
    const letGo = () => {
      held = false
      waitUntil = performance.now() + 700
    }
    const wheel = () => (waitUntil = performance.now() + 1200)
    box.addEventListener('pointerdown', hold)
    window.addEventListener('pointerup', letGo)
    window.addEventListener('pointercancel', letGo)
    box.addEventListener('wheel', wheel, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      box.removeEventListener('pointerdown', hold)
      window.removeEventListener('pointerup', letGo)
      window.removeEventListener('pointercancel', letGo)
      box.removeEventListener('wheel', wheel)
    }
  }, [auto, settings.mode, pages, device.autoSpeed])

  // In the strip, the place found is scrolled to once the first pages have a shape.
  const scrolledTo = useRef<string>('')
  useEffect(() => {
    if (settings.mode !== 'strip' || !pages || !scroller.current) return undefined
    const mark = `${chapter.id}:${pages.count}`
    if (scrolledTo.current === mark) return undefined
    scrolledTo.current = mark
    const target = pageRef.current
    if (target > 0) {
      ensure(target)
      ensure(target - 1)
      ensure(target + 1)
      const align = () => scroller.current?.querySelector(`[data-page="${target}"]`)?.scrollIntoView({ block: 'start' })
      align()
      const timer = window.setTimeout(() => {
        if (Date.now() - touched.current > 200) align()
      }, 120)
      return () => window.clearTimeout(timer)
    }
    scroller.current.scrollTop = 0
    return undefined
  }, [pages, settings.mode, chapter.id, ensure])

  /* -- One page or two: the ones shown and the ones next ------------------------------------------- */
  const shown = useMemo(() => (settings.mode === 'double' && pages ? spreadAt(page, pages.count, slots) : [page]), [settings.mode, page, pages, slots])
  const openedAt = useRef<number | null>(null)
  useEffect(() => {
    if (!pages) return void (openedAt.current = null)
    if (openedAt.current === null) openedAt.current = page
    else if (page !== openedAt.current) readingMoved()
  }, [pages, page, readingMoved])
  useEffect(() => {
    if (!pages || settings.mode === 'strip') return
    const last = shown[shown.length - 1] ?? page
    for (const index of [...shown, last + 1, last + 2, page - 1]) ensure(index)
    release(page - 6, page + 6)
  }, [pages, settings.mode, shown, page, ensure, release])

  /**
   * Reading has gone on into the chapter below: it becomes the one being read, as it stands — its pages already
   * there, the scroll untouched. The chapter just read stays above (its last pages to look back at), saved as read.
   */
  takeBelowRef.current = () => {
    const seg = belowRef.current
    if (!seg?.set || !pages || handoff.current) return
    if (shownChapter.current === chapter.title && readAtOpen.current !== chapter.title && pageRef.current !== pages.count - 1) {
      savePlace(standKey(series.title, chapter.title), { page: pages.count - 1, total: pages.count, at: Date.now() })
      void reportFinished(series.title, chapter.title, series, readStands())
    }
    handoff.current = seg.chapter.id
    scrolledTo.current = `${seg.chapter.id}:${seg.set.count}`
    const letGo = (slot: Slot): Slot => {
      if (slot.url) {
        clearTrimCache(slot.url)
        URL.revokeObjectURL(slot.url)
      }
      return { ratio: slot.ratio, ...(slot.trim ? { trim: slot.trim } : {}) }
    }
    const keepFrom = Math.max(0, slotsRef.current.length - 6)
    const done: Segment = { chapter, index: chapterIndex, slots: slotsRef.current.map((slot, i) => (i < keepFrom ? letGo(slot) : slot)) }
    aboveRef.current = [...aboveRef.current.map((old) => ({ ...old, slots: old.slots.map(letGo) })), done]
    belowRef.current = null
    setAbove(aboveRef.current)
    setBelow(null)
    const stand = readStands()[standKey(series.title, seg.chapter.title)]
    readAtOpen.current = isFinished(stand) ? seg.chapter.title : null
    shownChapter.current = seg.chapter.title
    chapterIdRef.current = seg.chapter.id
    setSlots(seg.slots)
    setPage(0)
    setPages(seg.set)
    setChapterIndex(seg.index)
  }

  const goChapter = useCallback(
    (step: -1 | 1) => {
      const next = chapterIndex + step
      if (next < 0 || next >= chapters.length) return
      pendingPage.current = null
      // The next chapter starts at its top (5.12.2026: „nach oben schicken statt unten bleiben“).
      scroller.current?.scrollTo({ top: 0 })
      setPage(0)
      setChapterIndex(next)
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

  /* -- Turning with a finger, and the page coming in from its side (1.3.5: „smoother und flüssiger“) ------------- */
  const SETTLE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
  const undoSwipe = () => {
    const turning = swipe.current
    swipe.current = null
    const layer = pageLayer.current
    if (!turning?.active || !layer) return
    layer.style.transform = 'translate(0px, 0px) scale(1)'
    if (!lessMotion()) layer.animate([{ transform: `translate(${turning.dx}px, 0px) scale(1)` }, { transform: 'translate(0px, 0px) scale(1)' }], { duration: 220, easing: SETTLE })
  }
  const finishSwipe = () => {
    const turning = swipe.current
    const layer = pageLayer.current
    const width = viewport.current?.clientWidth ?? window.innerWidth
    if (!turning || !layer) return
    // Far enough, or thrown: the page goes. Leftwards is on in a book read from the left, back in one read from the right.
    const goes = Math.abs(turning.dx) > width * 0.18 || (Math.abs(turning.v) > 0.45 && Math.abs(turning.dx) > 24)
    if (!goes) return undoSwipe()
    swipe.current = null
    const toLeft = turning.dx < 0
    const direction: -1 | 1 = (toLeft ? 1 : -1) * (settings.rtl ? -1 : 1) as -1 | 1
    const away = (toLeft ? -1 : 1) * width * 0.55
    const turn = () => {
      layer.style.transform = 'translate(0px, 0px) scale(1)'
      turnReach.current = width * 0.35
      haptic('tick')
      step(direction)
    }
    if (lessMotion()) return turn()
    const out = layer.animate([{ transform: `translate(${turning.dx}px, 0px) scale(1)`, opacity: 1 }, { transform: `translate(${away}px, 0px) scale(1)`, opacity: 0.2 }], { duration: 130, easing: 'ease-in', fill: 'forwards' })
    out.onfinish = () => {
      turn()
      out.cancel()
    }
  }
  // The page shown changed by a page or two (a tap, a key, a swipe): it comes in from the side it was turned to.
  const shownBefore = useRef<{ page: number; chapter: string } | null>(null)
  useLayoutEffect(() => {
    const before = shownBefore.current
    shownBefore.current = { page, chapter: chapter.id }
    const layer = pageLayer.current
    const reach = turnReach.current
    turnReach.current = 0
    if (!before || settings.mode === 'strip' || !layer || lessMotion() || steering.current || zoomRef.current > 1.001) return
    const change = before.chapter === chapter.id ? page - before.page : 0
    if (change === 0 || Math.abs(change) > 2) return
    const from = Math.sign(change) * (settings.rtl ? -1 : 1) * (reach || 56)
    layer.animate([{ transform: `translate(${from}px, 0px) scale(1)`, opacity: reach ? 0.3 : 0.55 }, { transform: 'translate(0px, 0px) scale(1)', opacity: 1 }], { duration: reach ? 260 : 220, easing: SETTLE })
  }, [page, chapter.id, settings.mode, settings.rtl])

  const toggleBookmark = useCallback(() => {
    if (!pages || croppingRef.current) return
    const active = currentBookmarkRef.current
    if (active) {
      if (bookmarkOpenRef.current) {
        closeBookmarkPopover(true)
      } else {
        setSheet(false)
        editingBookmarkRef.current = { id: active.id, note: active.note ?? '' }
        setBookmarkDraft(active.note ?? '')
        setChrome(true)
        setBookmarkOpen(true)
      }
      return
    }
    const saved = setSeriesBookmark(series.title, chapter.title, pageRef.current)
    haptic('tick')
    setSheet(false)
    editingBookmarkRef.current = { id: saved.id, note: saved.note ?? '' }
    setBookmarkDraft(saved.note ?? '')
    setChrome(true)
    setBookmarkOpen(true)
  }, [pages, series.title, chapter.title, closeBookmarkPopover])
  const toggleBookmarkRef = useRef(toggleBookmark)
  toggleBookmarkRef.current = toggleBookmark

  /* -- Keys ------------------------------------------------------------------------------------------- */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return
      touched.current = Date.now()
      const target = event.target as HTMLElement | null
      if (target && (/^(input|select|textarea)$/i.test(target.tagName) || target.getAttribute('role') === 'slider' || target.isContentEditable)) return
      const forward = settings.rtl ? 'ArrowLeft' : 'ArrowRight'
      const back = settings.rtl ? 'ArrowRight' : 'ArrowLeft'
      if (event.key === 'Escape') {
        if (croppingRef.current) {
          setCropping(false)
          setDrag(null)
        } else if (bookmarkOpenRef.current) {
          closeBookmarkPopover(true)
        } else if (sheetOpen.current) {
          setSheet(false)
        } else {
          close()
        }
      } else if ((event.key === 'b' || event.key === 'B') && !event.repeat) toggleBookmarkRef.current()
      else if (event.key === 'f' || event.key === 'F') void toggleFullscreen()
      else if ((event.key === 'a' || event.key === 'A') && settings.mode === 'strip' && pages) setAuto((on) => !on)
      else if (event.key === '+' || event.key === '=') zoomBy(1.25)
      else if (event.key === '-') zoomBy(0.8)
      else if (event.key === '0') setZoom(1)
      else if (event.key === ']') goChapter(1)
      else if (event.key === '[') goChapter(-1)
      else if (event.key === 'Home') settings.mode === 'strip' ? scroller.current?.querySelector('[data-page="0"]')?.scrollIntoView({ block: 'start' }) : setPage(0)
      else if (event.key === 'End') settings.mode === 'strip' ? pages && scroller.current?.querySelector(`[data-page="${pages.count - 1}"]`)?.scrollIntoView({ block: 'end' }) : pages && setPage(pages.count - 1)
      else if (settings.mode === 'strip') {
        if (event.key === ' ' || event.key === 'PageDown') (event.preventDefault(), step(1))
        else if (event.key === 'PageUp') (event.preventDefault(), step(-1))
      } else if (event.key === forward || event.key === ' ' || event.key === 'PageDown') (event.preventDefault(), step(1))
      else if (event.key === back || event.key === 'PageUp') (event.preventDefault(), step(-1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [settings.mode, settings.rtl, pages, step, goChapter, close, closeBookmarkPopover])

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
  // „Beim Öffnen Vollbild“ (1.2.22): once, when the reader opens — the click that opened it still counts as the
  // person's own, which full screen needs. A chapter taken over in the strip opens nothing, so nothing asks again.
  useEffect(() => {
    if (!readReaderDeviceOnce.current) return
    readReaderDeviceOnce.current = false
    if (device.fullscreen && !document.fullscreenElement) frame.current?.requestFullscreen?.().catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* -- The picture of a page ---------------------------------------------------------------------------- */
  const trimOf = (slot: Slot | undefined): TrimInsets | null => (trimEnabled && slot?.trim && hasTrim(slot.trim) ? slot.trim : null)
  const trimImgStyle = (trim: TrimInsets): React.CSSProperties => ({
    width: `${(100 / Math.max(0.1, 1 - trim.left - trim.right)).toFixed(4)}%`,
    height: `${(100 / Math.max(0.1, 1 - trim.top - trim.bottom)).toFixed(4)}%`,
    transform: `translate3d(${(-trim.left * 100).toFixed(4)}%, ${(-trim.top * 100).toFixed(4)}%, 0)`,
  })

  const picture = (index: number, className: string, trimmed = false, extraStyle?: React.CSSProperties) => {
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
    if (!slot?.url) return <div className="grid min-h-[200px] place-items-center text-small text-stage-ink/70">Lädt …</div>
    const trim = trimmed ? trimOf(slot) : null
    if (trim) {
      return <img src={slot.url} alt={`Seite ${index + 1}`} draggable={false} decoding="async" data-shot className="page-in absolute left-0 top-0 block max-h-none max-w-none select-none" style={trimImgStyle(trim)} />
    }
    return <img src={slot.url} alt={`Seite ${index + 1}`} draggable={false} decoding="async" data-shot className={`page-in ${className}`} style={extraStyle} />
  }

  const spreadAnyTrim = settings.mode !== 'strip' && shown.some((i) => trimOf(slots[i]) !== null)
  const spreadRatioSum = spreadAnyTrim ? shown.reduce((sum, i) => sum + trimmedRatio(slots[i]?.ratio ?? 0.7, trimOf(slots[i])), 0) : 0

  const body = !pages ? (
    <div className="grid flex-1 place-items-center p-[24px] text-center text-body text-stage-ink">{problem ?? 'Das Kapitel wird geöffnet …'}</div>
  ) : settings.mode === 'strip' ? (
    <div
      ref={scroller}
      className="min-h-0 flex-1 overflow-auto"
      style={{ touchAction: 'pan-x pan-y' }}
      onClick={() => setChrome((c) => !c)}
      onDoubleClick={(event) => {
        // A double tap is counted by the touch listeners; this is the mouse's.
        if (Date.now() - touchSeen.current < 800) return
        toggleZoom({ x: event.clientX, y: event.clientY })
      }}
      onTouchStart={() => (touched.current = Date.now())}
      onWheel={() => (touched.current = Date.now())}
    >
      <div ref={column} className={`mx-auto flex flex-col ${device.gap ? 'gap-[14px]' : ''}`} style={{ width: `calc(${stripWidth(settings.width)} * ${zoom})`, willChange: COARSE ? 'transform' : undefined }}>
        {/* One road: the chapters read before, this one, the next — each under its own key, so going on moves nothing. */}
        {[...above.map((seg) => ({ seg, role: 'above' as const })), { seg: { chapter, index: chapterIndex, slots } as Segment, role: 'here' as const }, ...(below ? [{ seg: below, role: 'below' as const }] : [])].map(
          ({ seg, role }, order) => (
            <Fragment key={seg.chapter.id}>
              {order > 0 ? (
                <div data-seam={role} className="flex items-center gap-[12px] px-[16px] py-[28px] text-small text-stage-ink/80">
                  <span className="h-px flex-1 bg-stage-ink/20" />
                  <span className="font-semibold">{chapterLabel(seg.chapter, seg.index).label}</span>
                  <span className="h-px flex-1 bg-stage-ink/20" />
                </div>
              ) : null}
              {seg.slots.map((slot, index) => {
                const trim = trimOf(slot)
                // Not there yet: taken to be shaped like the chapter's first known page — a manhwa's are ten times as
                // tall as the 0.7 of a manga page, and each arriving one pushed the strip about.
                const ratio = trimmedRatio(slot.ratio ?? seg.slots.find((one) => one.ratio)?.ratio ?? 0.7, trim)
                return role === 'here' ? (
                  <div key={index} data-page={index} data-trimmed={trim ? 'true' : undefined} style={{ aspectRatio: ratio }} className="relative w-full overflow-hidden bg-stage">
                    {picture(index, 'block h-auto w-full select-none', Boolean(trim))}
                  </div>
                ) : (
                  <div key={index} data-below-page={role === 'below' ? index : undefined} data-trimmed={trim ? 'true' : undefined} style={{ aspectRatio: ratio }} className="relative w-full overflow-hidden bg-stage">
                    {slot.url ? (
                      trim ? (
                        <img src={slot.url} alt="" draggable={false} decoding="async" className="page-in absolute left-0 top-0 block max-h-none max-w-none select-none" style={trimImgStyle(trim)} />
                      ) : (
                        <img src={slot.url} alt="" draggable={false} decoding="async" className="page-in block h-auto w-full select-none" />
                      )
                    ) : null}
                  </div>
                )
              })}
            </Fragment>
          ),
        )}
        {below ? (
          <div className="pb-[170px]" />
        ) : (
          <div className="flex flex-col items-center gap-[12px] px-[16px] pb-[170px] pt-[40px] text-center text-stage-ink">
            <p className="m-0 text-body">Ende von {chapterLabel(chapter, chapterIndex).label}.</p>
            {chapterIndex + 1 < chapters.length ? (
              belowFailed === chapters[chapterIndex + 1].id ? (
                <Button
                  onClick={(event) => {
                    // Not also a tap on the strip, which hides the bars.
                    event.stopPropagation()
                    goChapter(1)
                  }}
                >
                  Nächstes Kapitel: {chapterLabel(chapters[chapterIndex + 1], chapterIndex + 1).label}
                </Button>
              ) : (
                <p className="m-0 text-small text-stage-ink/70">{chapterLabel(chapters[chapterIndex + 1], chapterIndex + 1).label} kommt gleich darunter …</p>
              )
            ) : (
              <p className="m-0 text-small text-stage-ink/70">Das war das letzte Kapitel.</p>
            )}
          </div>
        )}
      </div>
    </div>
  ) : (
    <div
      ref={viewport}
      className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden ${zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''}`}
      style={{ touchAction: 'none', containerType: 'size' }}
      onClick={() => {
        if (dragged.current) return
        setChrome((c) => !c)
      }}
      onDoubleClick={(event) => {
        if (Date.now() - touchSeen.current < 800) return
        toggleZoom({ x: event.clientX, y: event.clientY })
      }}
      onPointerDown={(event) => {
        dragged.current = false
        if (event.pointerType === 'touch') touchSeen.current = Date.now()
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
        const zoomed = (live.current?.z ?? zoomRef.current) > 1.001
        swipe.current = !zoomed && pointers.current.size === 1 && event.pointerType === 'touch' ? { x: event.clientX, y: event.clientY, dx: 0, active: false, at: performance.now(), v: 0 } : null
        if (pointers.current.size === 2) undoSwipe()
        if (pointers.current.size === 2) {
          const view = beginLive()
          if (view) {
            cancelAnimationFrame(glideFrame.current)
            view.target = null
            const [a, b] = [...pointers.current.values()]
            pinchStart.current = { z: view.z, t: { ...view.t }, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, spread: Math.hypot(a.x - b.x, a.y - b.y) || 1 }
            panTrack.current = null
            // Two fingers are never a tap: no page turns, the bars stay as they are.
            dragged.current = true
          }
        } else if (pointers.current.size === 1 && zoomed) {
          const view = beginLive()
          if (view) {
            cancelAnimationFrame(glideFrame.current)
            view.target = null
            panTrack.current = { x: event.clientX, y: event.clientY, raw: { ...view.t }, time: performance.now(), vx: 0, vy: 0 }
          }
        }
        if (zoomed || pointers.current.size === 2) event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const before = pointers.current.get(event.pointerId)
        if (!before) return
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
        const turning = swipe.current
        if (turning && pointers.current.size === 1) {
          const dx = event.clientX - turning.x
          const dy = event.clientY - turning.y
          if (!turning.active && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            turning.active = true
            dragged.current = true
            event.currentTarget.setPointerCapture(event.pointerId)
          }
          if (turning.active) {
            const now = performance.now()
            turning.v = turning.v * 0.5 + ((dx - turning.dx) / Math.max(1, now - turning.at)) * 0.5
            turning.at = now
            turning.dx = dx
            if (pageLayer.current) pageLayer.current.style.transform = `translate(${dx}px, 0px) scale(1)`
            return
          }
        }
        const view = live.current
        const start = pinchStart.current
        if (pointers.current.size === 2 && start && view) {
          const [a, b] = [...pointers.current.values()]
          const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
          const z = rubberZoom(start.z * (Math.hypot(a.x - b.x, a.y - b.y) / start.spread))
          const around = offsetAround(start.t, start.z, z, start.mid, view.o)
          view.z = z
          view.t = rubberPan({ x: around.x + mid.x - start.mid.x, y: around.y + mid.y - start.mid.y }, Math.max(1, z))
          view.anchor = mid
          draw()
          return
        }
        const track = panTrack.current
        if (pointers.current.size === 1 && track && view) {
          const now = performance.now()
          const dx = event.clientX - track.x
          const dy = event.clientY - track.y
          const dt = Math.max(1, now - track.time)
          track.raw = { x: track.raw.x + dx, y: track.raw.y + dy }
          // A light average of the last moves: what a flick carries on with.
          track.vx = track.vx * 0.6 + (dx / dt) * 0.4
          track.vy = track.vy * 0.6 + (dy / dt) * 0.4
          track.x = event.clientX
          track.y = event.clientY
          track.time = now
          if (Math.abs(dx) + Math.abs(dy) > 0) dragged.current = dragged.current || Math.hypot(track.raw.x - view.t.x, track.raw.y - view.t.y) > 2 || Math.abs(dx) + Math.abs(dy) > 2
          view.t = rubberPan(track.raw, view.z)
          view.anchor = { x: event.clientX, y: event.clientY }
          draw()
        }
      }}
      onPointerUp={(event) => {
        const wasTap = !dragged.current && pointers.current.size === 1 && event.pointerType === 'touch'
        pointers.current.delete(event.pointerId)
        if (swipe.current?.active) {
          finishSwipe()
          window.setTimeout(() => (dragged.current = false), 0)
          return
        }
        swipe.current = null
        if (pinchStart.current && pointers.current.size < 2) {
          pinchStart.current = null
          const rest = [...pointers.current.values()][0]
          const view = live.current
          // One finger stays: it goes on moving the picture.
          if (rest && view) panTrack.current = { x: rest.x, y: rest.y, raw: { ...view.t }, time: performance.now(), vx: 0, vy: 0 }
          else letGo(true)
        } else if (pointers.current.size === 0 && panTrack.current) letGo(false)
        // Two quick taps zoom in or back — not on the edges that turn the page while unzoomed.
        if (wasTap && pointers.current.size === 0) {
          const onEdge = zoomRef.current <= 1.001 && (event.target as HTMLElement | null)?.closest('button')
          const before = lastTap.current
          if (!onEdge && before && Date.now() - before.at < 320 && Math.hypot(event.clientX - before.x, event.clientY - before.y) < 40) {
            lastTap.current = null
            toggleZoom({ x: event.clientX, y: event.clientY })
          } else lastTap.current = onEdge ? null : { at: Date.now(), x: event.clientX, y: event.clientY }
        }
        // The click that ends a drag is not a tap.
        window.setTimeout(() => (dragged.current = false), 0)
      }}
      onPointerCancel={(event) => {
        pointers.current.delete(event.pointerId)
        undoSwipe()
        if (pointers.current.size === 0) {
          const pinched = pinchStart.current !== null
          pinchStart.current = null
          if (live.current) letGo(pinched)
        }
      }}
    >
      <div
        ref={pageLayer}
        className={`flex h-full w-full items-center justify-center ${settings.rtl && settings.mode === 'double' ? 'flex-row-reverse' : ''}`}
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: '50% 50%', willChange: COARSE ? 'transform' : undefined }}
      >
        {shown.map((index) => {
          const slot = slots[index]
          const trim = trimOf(slot)
          if (settings.fit === 'width' && settings.mode === 'single') {
            return (
              <div key={index} className="flex min-h-0 h-full w-full items-center justify-center overflow-y-auto">
                {trim && slot?.url ? (
                  <div data-trimmed="true" className="relative my-auto w-full max-w-[1000px] shrink-0 overflow-hidden" style={{ aspectRatio: trimmedRatio(slot.ratio ?? 0.7, trim) }}>
                    {picture(index, 'block w-full max-w-[1000px] select-none', true)}
                  </div>
                ) : (
                  picture(index, 'block w-full max-w-[1000px] select-none')
                )}
              </div>
            )
          }
          if (trim && slot?.url) {
            const pageRatio = trimmedRatio(slot.ratio ?? 0.7, trim)
            return (
              <div key={index} className="flex min-h-0 h-full items-center justify-center">
                <div
                  data-trimmed="true"
                  className="relative shrink-0 overflow-hidden"
                  style={{ aspectRatio: pageRatio, height: `min(100cqh, calc(100cqw / ${spreadRatioSum}))` }}
                >
                  {picture(index, 'block max-h-full w-auto max-w-full select-none object-contain', true)}
                </div>
              </div>
            )
          }
          return (
            <div key={index} className="flex min-h-0 h-full items-center justify-center">
              {picture(
                index,
                'block max-h-full w-auto max-w-full select-none object-contain',
                false,
                spreadAnyTrim && settings.mode === 'double' ? { maxHeight: `min(100cqh, calc(100cqw / ${spreadRatioSum}))` } : undefined,
              )}
            </div>
          )
        })}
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
      // With Drive linked, the picture goes to Sondra/Dateien/Bilder and so into „Screenshots“ on every device.
      if (driveReadable()) {
        void syncGalleryWithDrive()
        text += ' Auch nach Drive — auf allen Geräten zu sehen.'
      }
      setShotNote({ text, shot: { blob, name: stamp } })
    } catch (error) {
      setShotNote({ text: error instanceof VaultClosedError ? error.message : 'Das Bild liess sich nicht speichern.', failed: true })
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

  /* -- Around the pages: Sondra's own floating parts -----------------------------------------------------
   * The stage stays dark; what floats over it is the page's own paper and ink (it follows light and dark), in
   * capsules with the one shadow of what floats: the name top left, the tools top right, the chapter as a band of
   * pages at the foot, and — where there is room — a rail of how it is read at the right edge, as in the studios.
   */
  const label = chapterLabel(chapter, chapterIndex).label
  const counter = pages ? (settings.mode === 'strip' ? `${page + 1}/${pages.count}` : `${shown.map((i) => i + 1).join('–')}/${pages.count}`) : null
  const flip = settings.rtl && settings.mode !== 'strip'
  const goPage = (index: number) => {
    if (!pages) return
    const at = Math.max(0, Math.min(pages.count - 1, index))
    if (settings.mode === 'strip') {
      ensure(at)
      ensure(at - 1)
      ensure(at + 1)
      setPage(at)
      scroller.current?.querySelector(`[data-page="${at}"]`)?.scrollIntoView({ block: 'start' })
    } else setPage(at)
  }
  const jumpToBookmark = (entry: PageBookmark) => {
    const targetIndex = chapters.findIndex((item) => seriesKey(item.title) === seriesKey(entry.chapter))
    if (targetIndex < 0) return
    closeBookmarkPopover(true)
    setSheet(false)
    if (targetIndex === chapterIndex) {
      goPage(entry.page)
      return
    }
    pendingPage.current = entry.page
    scrolledTo.current = ''
    setChapterIndex(targetIndex)
  }
  const online = (entry: Chapter | undefined) => Boolean(entry?.path.startsWith('online:'))
  const canKeep = Boolean(root.keep) && online(chapter)
  const keepFrom = async (which: 'this' | 'next' | 'unread') => {
    setKeepMenu(false)
    if (!root.keep) return
    const stands = readStands()
    const after = chapters.slice(chapterIndex).filter((entry) => online(entry) && !queued.has(entry.id))
    const list =
      which === 'this'
        ? after.slice(0, 1)
        : which === 'next'
          ? after.slice(0, 5)
          : after.filter((entry) => !isFinished(stands[standKey(series.title, entry.title)]))
    if (list.length === 0) return setShotNote({ text: 'Da ist nichts mehr zu laden.', plain: true })
    try {
      const added = await root.keep(list)
      setQueued((current) => new Set([...current, ...list.map((entry) => entry.id)]))
      haptic('success')
      setShotNote({
        text: added === 1 ? `${chapterLabel(list[0], chapters.indexOf(list[0])).label} wird geladen. Lesen Sie ruhig weiter.` : `${added} Kapitel werden geladen. Lesen Sie ruhig weiter — „Quellen“ zeigt, wie weit.`,
        plain: true,
      })
    } catch (error) {
      haptic('error')
      setShotNote({ text: error instanceof Error && error.message ? `Laden ging nicht: ${error.message}` : 'Laden ging nicht.', failed: true })
    }
  }

  // Solid paper over the stage (1.3.5): a see-through capsule turned milky over a light page and cost a blur each frame.
  const capsule = 'pointer-events-auto rounded-pill bg-canvas text-ink shadow-[var(--shadow-lift)] ring-1 ring-rule'
  const iconButton = 'press grid size-[40px] shrink-0 place-items-center rounded-pill text-ink hover:bg-panel-soft disabled:opacity-35 disabled:hover:bg-transparent'

  /**
   * One way of reading in the rail, in the settings' world (15.12.2026): a sign in a squircle over its name; the chosen
   * one is ink and takes its own shape, a pointer over another shows it. The shape changes only on hover and on a
   * choice — nothing moves while the pages are read.
   */
  const choice = (key: string, on: boolean, text: string, icon: string, onClick: () => void, title: string | undefined, shape: ShapeName) => (
    <button
      key={key}
      type="button"
      aria-pressed={on}
      title={title}
      data-reader-settings={key === 'settings' ? '' : undefined}
      aria-label={key === 'settings' ? `${text} Leseeinstellungen` : undefined}
      onClick={() => {
        if (!on) haptic('tick')
        onClick()
      }}
      className="press group flex w-[60px] flex-col items-center gap-[3px] rounded-nav py-[5px] text-micro font-semibold leading-tight text-ink"
    >
      <span className="relative grid size-[34px] place-items-center">
        <span
          aria-hidden
          className={`shape-morph absolute inset-0 [clip-path:var(--rest)] group-hover:[clip-path:var(--hover)] ${on ? 'bg-ink' : 'bg-panel-soft group-hover:bg-panel-mid'}`}
          style={{ '--rest': shapePath(on ? shape : 'squircle'), '--hover': shapePath(shape) } as React.CSSProperties}
        />
        <span className={`relative ${on ? 'text-on-ink' : 'text-ink'}`}>
          <Icon d={icon} />
        </span>
      </span>
      {text}
    </button>
  )
  const modes = MODES.map((mode) => choice(mode.id, settings.mode === mode.id, mode.label, MODE_ICON[mode.id], () => update({ mode: mode.id }), mode.title, MODE_SHAPE[mode.id]))
  const arrangement =
    settings.mode !== 'strip'
      ? [choice('rtl', settings.rtl, 'Von rechts', 'M16 10H5M9 6l-4 4 4 4', () => update({ rtl: !settings.rtl }), 'Manga: die nächste Seite liegt links', 'cookie7')]
      : WIDTHS.map(([text, width, icon], index) => choice(text, settings.width === width, text, icon, () => update({ width }), undefined, WIDTH_SHAPES[index]))
  const fit =
    settings.mode === 'single'
      ? choice('fit', false, settings.fit === 'height' ? 'Höhe' : 'Breite', settings.fit === 'height' ? 'M10 3v14M7 6l3-3 3 3M7 14l3 3 3-3' : 'M3 10h14M6 7l-3 3 3 3M14 7l3 3-3 3', () => update({ fit: settings.fit === 'height' ? 'width' : 'height' }), 'Die Seite füllt die Höhe oder die Breite', 'clover')
      : null
  const zoomControls = (row: boolean) => (
    <div className={row ? 'flex flex-row-reverse items-center gap-[2px] self-start rounded-pill bg-panel-soft p-[3px]' : 'flex flex-col items-center gap-[2px]'} role="group" aria-label="Zoom" title="Mausrad: zoomen (im Streifen Strg + Mausrad) · Doppelklick · + und −">
      <button type="button" onClick={() => zoomBy(1.25)} disabled={!pages || zoom >= ZOOM_MAX} aria-label="Vergrössern" className={iconButton}>
        <Icon d="M10 5v10M5 10h10" />
      </button>
      <button
        type="button"
        disabled={!pages}
        onClick={() => setZoom(1)}
        aria-label={`Zoom ${Math.round(zoom * 100)} Prozent, zurücksetzen`}
        title="Zoom zurücksetzen (0)"
        className={`press value rounded-pill px-[6px] py-[4px] text-micro disabled:opacity-35 ${zoom !== 1 ? 'bg-ink text-on-ink' : 'text-ink hover:bg-panel-soft'}`}
      >
        {Math.round(zoom * 100)} %
      </button>
      <button type="button" onClick={() => zoomBy(0.8)} disabled={!pages || zoom <= ZOOM_MIN} aria-label="Verkleinern" className={iconButton}>
        <Icon d="M5 10h10" />
      </button>
    </div>
  )

  const sheetButton = (
    <button type="button" onClick={() => setSheet(true)} aria-expanded={sheet} aria-label="Leseeinstellungen" title="Leseeinstellungen" data-reader-settings className={iconButton}>
      <Icon d="M3 6h9M15 6h2M3 14h2M8 14h9M12 3.5v5M5 11.5v5" />
    </button>
  )
  /** Hidden, the chapter still shows how far: a fine line where the slider stands. */
  const slimBand = (vertical: boolean) => {
    const count = pages?.count ?? 0
    const part = count ? ((page + 1) / count) * 100 : 0
    return (
      <div className={`overflow-hidden rounded-pill bg-stage-ink/20 ${vertical ? 'h-full w-[3px]' : 'h-[3px] w-full'}`} aria-hidden>
        <div className={`rounded-pill bg-stage-ink/70 ${vertical ? 'w-full' : `h-full ${flip ? 'ml-auto' : ''}`}`} style={vertical ? { height: `${part}%` } : { width: `${part}%` }} />
      </div>
    )
  }
  const slider = (vertical: boolean) => (
    <PageSlider
      count={pages?.count ?? 0}
      page={page}
      shown={settings.mode !== 'strip' ? shown : [page]}
      vertical={vertical}
      reverse={vertical ? device.band === 'left' : flip}
      disabled={!pages || (pages?.count ?? 0) < 2}
      onPick={goPage}
      onSteer={onSteer}
    />
  )
  /**
   * The panel of how it is read (15.12.2026, „im neuen Stil wo die Einstellungen und Lockscreen hat“): the picture of
   * three shapes at the top like each part of the settings, then what holds for this series and what for this device,
   * each as tiles that show the stage as it will be. One for both hands: beside the rail, or a sheet on a phone.
   */
  const look = { mode: settings.mode, rtl: settings.rtl, fit: settings.fit, width: settings.width }
  const panelBody = (
    <>
      <div className="flex items-center gap-[12px]">
        <ShapeArt shapes={['cookie9', 'flower', 'squircle']} glyph={PAGE_GLYPHS.lesen} className="size-[48px]" />
        <div className="min-w-0 flex-1">
          <p className="m-0 text-body font-semibold">Leseeinstellungen</p>
          <p className="m-0 truncate text-small text-prose">{name}</p>
        </div>
        {wide ? null : (
          <Button size="sm" variant="quiet" onClick={() => setSheet(false)}>
            Fertig
          </Button>
        )}
      </div>
      <PanelGroup title="Nur diese Serie" shape="cookie7" hint={`Gilt nur für „${name}“ — andere Serien bleiben, wie sie sind.`}>
        <TileChoice label="Ansicht" value={settings.mode} options={MODE_OPTIONS(look)} onChange={(mode) => update({ mode })} maxTile={112} />
        {settings.mode === 'strip' ? (
          <TileChoice label="Breite" value={nearestWidth(settings.width)} options={WIDTH_OPTIONS} onChange={(next) => update({ width: Number(next) })} maxTile={112} />
        ) : (
          <div className="grid grid-cols-2 gap-[10px]">
            <TileChoice label="Richtung" value={settings.rtl ? 'rtl' : 'ltr'} options={DIRECTION_OPTIONS(look)} onChange={(next) => update({ rtl: next === 'rtl' })} maxTile={80} />
            {settings.mode === 'single' ? <TileChoice label="Einpassen" value={settings.fit ?? 'height'} options={FIT_OPTIONS(look)} onChange={(fit) => update({ fit })} maxTile={80} /> : null}
          </div>
        )}
        <div className="flex items-center justify-between gap-[10px]">
          <span className="text-small text-prose">Zoom</span>
          {zoomControls(true)}
        </div>
        {ownWay ? (
          <button type="button" onClick={backToDefault} className="press self-start text-small font-semibold text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
            {kindNow.kind ? <>Zurück zu „{defaultName}“</> : 'Zurück zur Vorgabe'}
          </button>
        ) : null}
      </PanelGroup>
      <PanelGroup
        title={bookmarks.length > 0 ? `Lesezeichen (${bookmarks.length})` : 'Lesezeichen'}
        shape="gem"
        hint={bookmarks.length === 0 ? 'Noch keine Stellen gemerkt. Mit dem Lesezeichen-Knopf oder der Taste B merken Sie die aktuelle Seite.' : undefined}
      >
        <div className="flex flex-col gap-[8px]" data-reader-bookmarks>
          {!currentBookmark && pages ? (
            <button
              type="button"
              onClick={() => {
                setSeriesBookmark(series.title, chapter.title, page)
                haptic('tick')
              }}
              className="press self-start rounded-nav bg-panel-soft px-[10px] py-[6px] text-small font-semibold text-ink hover:bg-panel-mid"
            >
              Diese Seite merken (<span className="value">Seite {page + 1}</span>)
            </button>
          ) : null}
          {bookmarks.length > 0 ? (
            <ul className="m-0 flex max-h-[220px] list-none flex-col overflow-y-auto p-0">
              {bookmarks.map((entry) => {
                const targetIndex = chapters.findIndex((item) => seriesKey(item.title) === seriesKey(entry.chapter))
                const entryLabel = targetIndex >= 0 ? chapterLabel(chapters[targetIndex], targetIndex).label : entry.chapter
                const isHere = targetIndex === chapterIndex && entry.page === page
                return (
                  <li key={entry.id} className="flex items-start gap-[6px] border-b border-line/70 py-[6px] last:border-b-0">
                    <button
                      type="button"
                      disabled={targetIndex < 0}
                      onClick={() => jumpToBookmark(entry)}
                      className="press flex min-w-0 flex-1 flex-col gap-[2px] rounded-nav px-[6px] py-[4px] text-left hover:bg-panel-soft disabled:opacity-45"
                    >
                      <span className="flex min-w-0 items-baseline justify-between gap-[8px] text-small">
                        <span className="truncate font-semibold text-ink">{entryLabel}</span>
                        <span className="value shrink-0 text-micro text-prose">
                          Seite {entry.page + 1}
                          {isHere ? ' · hier' : ''}
                        </span>
                      </span>
                      {entry.note ? <span className="line-clamp-2 text-micro leading-snug text-prose">{entry.note}</span> : null}
                    </button>
                    <button
                      type="button"
                      aria-label={`Lesezeichen ${entryLabel}, Seite ${entry.page + 1} entfernen`}
                      title="Lesezeichen entfernen"
                      onClick={() => {
                        removeSeriesBookmark(series.title, entry.id)
                        haptic('tick')
                      }}
                      className="press grid size-[28px] shrink-0 place-items-center rounded-pill text-prose hover:bg-panel-soft hover:text-ink"
                    >
                      <Icon d="M6 6l8 8M14 6l-8 8" small />
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : null}
        </div>
      </PanelGroup>
      <PanelGroup title="Auf diesem Gerät, für alle Serien" shape="squircle">
        <TileChoice label="Seitenleiste" value={device.band} options={BAND_OPTIONS} onChange={(band) => setReaderDevice({ band })} maxTile={112} />
        <Toggle label="Vollbild beim Öffnen" checked={device.fullscreen} onChange={(fullscreen) => setReaderDevice({ fullscreen })} />
        <ReaderComfort />
      </PanelGroup>
    </>
  )

  // Last of the effects: a chapter taken over from below has been settled by all of them.
  useEffect(() => {
    handoff.current = null
  }, [chapter.id])

  return createPortal(
    <div ref={frame} role="dialog" aria-modal="true" data-reader data-mode={settings.mode} data-reader-trim={trimEnabled ? 'on' : 'off'} aria-label={`${name}, ${label}`} className="fixed inset-0 z-50 flex flex-col bg-stage text-stage-ink">
      {body}

      {/* Darker and warmer for reading at night (1.3.5): over the pages, under everything that floats; it takes no tap. */}
      {device.dim > 0 || device.warm ? (
        // No z-index here: it would make its own group, and „warm“ would multiply with nothing instead of the pages.
        <div aria-hidden data-reader-shade className="pointer-events-none absolute inset-0">
          {device.warm ? <div className="absolute inset-0 bg-[#ffb36b] opacity-[0.5] mix-blend-multiply" /> : null}
          {device.dim > 0 ? <div className="absolute inset-0 bg-black" style={{ opacity: device.dim }} /> : null}
        </div>
      ) : null}

      {/* Scrolling by itself with the bars away: one quiet button to stop it. */}
      {auto && !chrome ? (
        <div className="pointer-events-none absolute bottom-[max(18px,calc(var(--edge-bottom)+14px))] right-[max(14px,var(--edge-right))] z-20">
          <button
            type="button"
            onClick={() => setAuto(false)}
            aria-label="Automatisch scrollen anhalten"
            className={`${capsule} press pointer-events-auto flex h-[44px] items-center gap-[6px] px-[14px] text-small font-semibold`}
          >
            <Icon d="M7 4.5v11M13 4.5v11" />
            Anhalten
          </button>
        </div>
      ) : null}

      <div
        role="status"
        aria-live="polite"
        data-zoom-shown={zoomShown ? '' : undefined}
        className={`pointer-events-none absolute inset-x-0 top-[max(72px,calc(var(--edge-top)+64px))] z-30 flex justify-center transition-[opacity,transform] duration-200 ease-[var(--ease-settle)] motion-reduce:transition-none ${zoomShown ? 'translate-y-0 scale-100 opacity-100' : '-translate-y-[6px] scale-95 opacity-0'}`}
      >
        <span ref={zoomPill} className="value rounded-pill bg-canvas px-[14px] py-[6px] text-body font-semibold text-ink shadow-[var(--shadow-lift)] ring-1 ring-rule" />
      </div>

      {/* Hidden, the chapter still shows how far: a fine band along the foot. */}
      {!chrome && pages ? (
        device.band === 'bottom' ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex pb-[max(4px,var(--edge-bottom))] pl-[max(8px,var(--edge-left))] pr-[max(8px,var(--edge-right))]">{slimBand(false)}</div>
        ) : (
          <div
            className={`pointer-events-none absolute inset-y-0 z-20 flex pb-[max(16px,var(--edge-bottom))] pt-[max(16px,var(--edge-top))] ${device.band === 'left' ? 'left-0 pl-[max(4px,var(--edge-left))]' : 'right-0 pr-[max(4px,var(--edge-right))]'}`}
          >
            {slimBand(true)}
          </div>
        )
      ) : null}

      {chrome && !cropping ? (
        <div className="drop pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start gap-[8px] pl-[max(10px,var(--edge-left))] pr-[max(10px,var(--edge-right))] pt-[max(10px,var(--edge-top))]">
          <div className={`${capsule} flex min-w-0 items-center gap-[2px] py-[4px] pl-[4px] pr-[16px]`}>
            <button type="button" onClick={close} aria-label="Schliessen" title="Schliessen (Esc)" className={iconButton}>
              <Icon d="M12.5 4.5L7 10l5.5 5.5" />
            </button>
            <div className="min-w-0 pl-[2px]" title={`${name} — ${chapter.title}`}>
              <p className="m-0 truncate text-small font-semibold leading-tight">
                {name}
                <span className="sr-only"> · </span>
              </p>
              {/* The chapter's name is its own choice: the list lies over it, unseen. */}
              <span className="relative flex items-center gap-[4px] text-small leading-tight text-prose">
                <span className="truncate">{label}</span>
                <Icon d="M6 8l4 4 4-4" small />
                <select
                  aria-label="Zu Kapitel springen"
                  value={chapterIndex}
                  onChange={(event) => {
                    pendingPage.current = null
                    setChapterIndex(Number(event.target.value))
                  }}
                  className="absolute inset-0 w-full cursor-pointer opacity-0"
                >
                  {chapters.map((entry, index) => (
                    <option key={entry.id} value={index}>
                      {chapterLabel(entry, index).label}
                    </option>
                  ))}
                </select>
              </span>
            </div>
          </div>
          <div className={`${capsule} relative ml-auto flex shrink-0 items-center gap-[2px] p-[4px]`}>
            {canKeep ? (
              <>
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={keepMenu}
                  aria-label="Laden"
                  data-reader-keep
                  onClick={() => setKeepMenu((value) => !value)}
                  title={queued.has(chapter.id) ? 'Dieses Kapitel wird schon geladen' : 'Kapitel aus der Quelle laden'}
                  className="press flex h-[40px] items-center gap-[6px] rounded-pill px-[10px] text-small font-semibold hover:bg-panel-soft"
                >
                  <Icon d={queued.has(chapter.id) ? 'M4 10.5l4 4 8-9' : 'M10 3v10M5.5 9l4.5 4.5L14.5 9M4 17h12'} />
                  <span className="hidden md:inline">{queued.has(chapter.id) ? 'Wird geladen' : 'Laden'}</span>
                </button>
                {keepMenu ? (
                  <div role="menu" aria-label="Laden" className="drop absolute right-0 top-[calc(100%+8px)] z-30 flex w-[250px] flex-col rounded-card bg-canvas p-[6px] text-ink shadow-[var(--shadow-lift)] ring-1 ring-rule" data-reader-keep-menu>
                    {(
                      [
                        ['this', queued.has(chapter.id) ? null : 'Dieses Kapitel laden'],
                        ['next', 'Dieses und die nächsten 4'],
                        ['unread', 'Alles Ungelesene ab hier'],
                      ] as const
                    ).map(([which, label]) =>
                      label ? (
                        <button key={which} type="button" role="menuitem" onClick={() => void keepFrom(which)} className="press rounded-nav px-[12px] py-[9px] text-left text-small hover:bg-panel-soft">
                          {label}
                        </button>
                      ) : null,
                    )}
                    <p className="m-0 px-[12px] pb-[6px] pt-[4px] text-micro text-prose">Wohin, sagt „Speichern“ unter „Quellen“. Gelesen wird weiter online.</p>
                  </div>
                ) : null}
              </>
            ) : null}
            {settings.mode === 'strip' ? (
              <button
                type="button"
                aria-pressed={auto}
                aria-label="Automatisch scrollen"
                data-reader-auto
                disabled={!pages && !auto}
                onClick={() => setAuto((on) => !on)}
                title={auto ? 'Anhalten (A)' : 'Von selbst weiterscrollen (A) — ein Finger auf der Seite hält an'}
                className={`press flex h-[40px] items-center gap-[6px] rounded-pill px-[10px] text-small font-semibold disabled:opacity-35 ${auto ? 'bg-ink text-on-ink' : 'hover:bg-panel-soft'}`}
              >
                <Icon d={auto ? 'M7 4.5v11M13 4.5v11' : 'M7 4.5l8.5 5.5L7 15.5z'} />
                <span className="hidden md:inline">{auto ? 'Anhalten' : 'Automatisch'}</span>
              </button>
            ) : null}
            <button
              type="button"
              aria-pressed={Boolean(currentBookmark)}
              aria-label={currentBookmark ? 'Lesezeichen bearbeiten' : 'Seite merken'}
              data-reader-bookmark
              data-bookmarked={currentBookmark ? 'true' : 'false'}
              disabled={!pages}
              onClick={toggleBookmark}
              title={currentBookmark ? 'Lesezeichen bearbeiten (B)' : 'Seite merken (B)'}
              className={`press flex h-[40px] items-center gap-[6px] rounded-pill px-[10px] text-small font-semibold disabled:opacity-35 ${currentBookmark ? 'bg-ink text-on-ink' : 'hover:bg-panel-soft'}`}
            >
              <svg aria-hidden viewBox="0 0 20 20" className="size-[20px] shrink-0" fill={currentBookmark ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5.5 3.5h9a1 1 0 0 1 1 1v12.5l-5.5-3.4-5.5 3.4V4.5a1 1 0 0 1 1-1z" />
              </svg>
              <span className="hidden lg:inline">{currentBookmark ? 'Gemerkt' : 'Merken'}</span>
            </button>
            {bookmarkOpen && currentBookmark ? (
              <div
                ref={bookmarkPopoverRef}
                role="group"
                aria-label="Lesezeichen"
                data-reader-bookmark-popover
                className="drop pointer-events-auto absolute right-0 top-[calc(100%+8px)] z-30 flex w-[min(300px,calc(100vw-24px))] flex-col gap-[8px] rounded-card bg-canvas p-[12px] text-ink shadow-[var(--shadow-lift)] ring-1 ring-rule"
              >
                <div className="flex items-center justify-between gap-[8px]">
                  <span className="truncate text-small font-semibold text-ink">
                    Gemerkt · <span className="value">Seite {currentBookmark.page + 1}</span>
                  </span>
                  <button
                    type="button"
                    aria-label="Schliessen"
                    onClick={() => closeBookmarkPopover(true)}
                    className="press grid size-[26px] shrink-0 place-items-center rounded-pill text-prose hover:bg-panel-soft hover:text-ink"
                  >
                    <Icon d="M6 6l8 8M14 6l-8 8" small />
                  </button>
                </div>
                <input
                  type="text"
                  value={bookmarkDraft}
                  maxLength={160}
                  placeholder="Kurze Notiz (optional) …"
                  aria-label="Notiz zum Lesezeichen"
                  onChange={(event) => setBookmarkDraft(event.target.value)}
                  onBlur={flushBookmarkDraft}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      closeBookmarkPopover(true)
                    } else if (event.key === 'Escape') {
                      event.preventDefault()
                      event.stopPropagation()
                      closeBookmarkPopover(true)
                    }
                  }}
                  className="w-full rounded-nav border-0 bg-raised px-[10px] py-[7px] text-small text-ink outline-none ring-1 ring-inset ring-rule placeholder:text-muted focus:ring-2 focus:ring-ink"
                />
                <div className="flex items-center justify-between gap-[8px]">
                  <button
                    type="button"
                    onClick={() => {
                      closeBookmarkPopover(false)
                      removeSeriesBookmark(series.title, currentBookmark.id)
                      haptic('tick')
                    }}
                    className="press rounded-nav px-[6px] py-[4px] text-small text-prose hover:bg-panel-soft hover:text-ink"
                  >
                    Entfernen
                  </button>
                  <div className="flex items-center gap-[6px]">
                    {bookmarks.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          closeBookmarkPopover(true)
                          setSheet(true)
                        }}
                        className="press rounded-nav px-[8px] py-[4px] text-small text-prose hover:bg-panel-soft hover:text-ink"
                      >
                        Alle (<span className="value">{bookmarks.length}</span>)
                      </button>
                    ) : null}
                    <Button size="sm" onClick={() => closeBookmarkPopover(true)}>
                      Fertig
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}
            <button
              type="button"
              aria-pressed={cropping}
              aria-label="Bild"
              disabled={!pages}
              onClick={() => (setCropping(true), setDrag(null))}
              title="Einen Ausschnitt der Seiten als Bild aufnehmen"
              className="press flex h-[40px] items-center gap-[6px] rounded-pill px-[10px] text-small font-semibold hover:bg-panel-soft disabled:opacity-35 disabled:hover:bg-transparent"
            >
              <Icon d="M6 2.5v11.5h11.5M2.5 6H14v11.5" />
              <span className="hidden md:inline">Bild</span>
            </button>
            {settings.mode !== 'strip' ? (
              <button type="button" disabled={!pages} onClick={() => void takePages()} aria-label="Ganze Seite" title="Die Seite ganz als Bild aufnehmen" className="press flex h-[40px] items-center gap-[6px] rounded-pill px-[10px] text-small font-semibold hover:bg-panel-soft disabled:opacity-35 disabled:hover:bg-transparent">
                <Icon d="M5 3h10v14H5zM8 7h4M8 10h4" />
                <span className="hidden md:inline">Ganze Seite</span>
              </button>
            ) : null}
            <button type="button" onClick={() => void toggleFullscreen()} aria-label="Vollbild" title="Vollbild (F)" className={iconButton}>
              <Icon d="M3 7.5V3h4.5M12.5 3H17v4.5M17 12.5V17h-4.5M7.5 17H3v-4.5" />
            </button>
          </div>
        </div>
      ) : null}

      {reading ? <ReadTextDialog blob={reading.blob} name={reading.name} onClose={() => setReading(null)} /> : null}
      {chrome && !cropping && shotNote ? (
        <div className="pointer-events-none absolute inset-x-0 top-[calc(max(10px,var(--edge-top))+60px)] z-20 flex justify-center px-[12px]">
          <p role="status" className={`${capsule} rise m-0 px-[16px] py-[8px] text-small ${shotNote.failed ? 'font-semibold' : ''}`}>
            {shotNote.text}
            {!shotNote.failed && !shotNote.plain && onGallery ? (
              <button type="button" onClick={onGallery} className="ml-[10px] font-semibold underline">
                Galerie ansehen
              </button>
            ) : null}
            {shotNote.shot ? (
              <button type="button" onClick={() => setReading(shotNote.shot ?? null)} className="ml-[10px] font-semibold underline">
                Text lesen
              </button>
            ) : null}
          </p>
        </div>
      ) : null}

      {/* Where there is room: the quick choices of this series as a rail at the edge, as the tools do in the studios; the
          whole panel opens beside it. */}
      {chrome && !cropping && wide ? (
        <div className={`pointer-events-none absolute inset-y-0 flex items-center gap-[10px] ${sheet ? 'z-[35]' : 'z-20'} ${device.band === 'right' ? 'left-[max(10px,var(--edge-left))] flex-row-reverse' : 'right-[max(10px,var(--edge-right))]'}`}>
          {sheet ? (
            <div
              ref={sheetRef}
              role="group"
              aria-label="Leseeinstellungen"
              data-reader-panel
              className="pop pointer-events-auto flex max-h-[calc(100dvh-140px)] w-[340px] flex-col gap-[16px] overflow-y-auto overscroll-contain rounded-card bg-canvas p-[16px] text-ink shadow-[var(--shadow-lift)] ring-1 ring-rule"
            >
              {panelBody}
            </div>
          ) : null}
          <div role="toolbar" aria-label="Wie gelesen wird" aria-orientation="vertical" className="pointer-events-auto rise relative flex flex-col items-center gap-[1px] rounded-card bg-canvas p-[5px] text-ink shadow-[var(--shadow-lift)] ring-1 ring-rule">
            {/* Everything in the rail belongs to this series (6.12.2026); the device's and the rest stand in the panel. */}
            <p className="m-0 w-[60px] pb-[3px] pt-[3px] text-center text-micro font-semibold leading-tight text-prose" title={`Gilt nur für „${name}“ — andere Serien bleiben, wie sie sind.`}>
              <span aria-hidden>Diese Serie</span>
              <span className="sr-only">Gilt nur für „{name}“</span>
            </p>
            <div className="flex flex-col gap-[1px]" role="group" aria-label="Ansicht">
              {modes}
            </div>
            <span aria-hidden className="my-[4px] h-px w-[36px] bg-rule" />
            <div className="flex flex-col gap-[1px]" role="group" aria-label={settings.mode === 'strip' ? 'Breite der Seiten' : 'Richtung'}>
              {arrangement}
              {fit}
            </div>
            <span aria-hidden className="my-[4px] h-px w-[36px] bg-rule" />
            {zoomControls(false)}
            {ownWay ? (
              <>
                <span aria-hidden className="my-[4px] h-px w-[36px] bg-rule" />
                <button type="button" onClick={backToDefault} title={`Diese Serie wieder ${prefs?.kind ? `wie jedes ${KIND_LABEL[prefs.kind]}` : 'wie vorgegeben'} lesen`} className="press w-[60px] rounded-nav py-[6px] text-micro font-semibold leading-tight text-ink hover:bg-panel-soft">
                  <Icon d="M4 10a6 6 0 1 0 1.8-4.3M4 4v3.5h3.5" small />
                  <span className="mt-[2px] block">{prefs?.kind ? KIND_LABEL[prefs.kind] : 'Vorgabe'}</span>
                  <span className="sr-only"> — auf die Vorgabe zurücksetzen</span>
                </button>
              </>
            ) : null}
            <span aria-hidden className="my-[4px] h-px w-[36px] bg-rule" />
            {choice('settings', sheet, 'Mehr', 'M3 6h9M15 6h2M3 14h2M8 14h9M12 3.5v5M5 11.5v5', () => setSheet((open) => !open), 'Alle Leseeinstellungen: diese Serie und dieses Gerät', 'flower')}
          </div>
        </div>
      ) : null}

      {chrome && !cropping && device.band === 'bottom' ? (
        <div className="dock pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center pb-[max(12px,var(--edge-bottom))] pl-[max(10px,var(--edge-left))] pr-[max(10px,var(--edge-right))]">
          <div className={`${capsule} flex w-full max-w-[560px] items-center gap-[4px] p-[4px]`}>
            {wide ? null : sheetButton}
            <div className={`flex min-w-0 flex-1 items-center gap-[2px] ${flip ? 'flex-row-reverse' : ''}`}>
              <button type="button" onClick={() => goChapter(-1)} disabled={chapterIndex === 0} aria-label="Vorheriges Kapitel" title="Vorheriges Kapitel ([)" className={iconButton}>
                <Icon d={flip ? 'M7.5 4.5L13 10l-5.5 5.5' : 'M12.5 4.5L7 10l5.5 5.5'} />
              </button>
              {/* The band says how far; the number beside it says where — no word „Seite“ over it (1.3.5). */}
              <div className="flex min-w-0 flex-1 items-center gap-[10px] px-[6px]">
                <div className="min-w-0 flex-1">{slider(false)}</div>
                <span className="value shrink-0 text-small text-ink">
                  {counter ?? '–'}
                </span>
              </div>
              <button type="button" onClick={() => goChapter(1)} disabled={chapterIndex + 1 >= chapters.length} aria-label="Nächstes Kapitel" title="Nächstes Kapitel (])" className={iconButton}>
                <Icon d={flip ? 'M12.5 4.5L7 10l-5.5 5.5' : 'M7.5 4.5L13 10l-5.5 5.5'} />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* At a side (1.2.22): the band stands from under the top bar to the foot, inside the edges Android keeps for Back. */}
      {chrome && !cropping && device.band !== 'bottom' ? (
        <div
          className={`drop pointer-events-none absolute z-20 flex bottom-[max(12px,var(--edge-bottom))] top-[calc(max(10px,var(--edge-top))+62px)] ${
            device.band === 'left' ? 'left-[max(10px,var(--edge-left))]' : 'right-[max(10px,var(--edge-right))]'
          }`}
        >
          <div className={`${capsule} flex h-full max-h-[720px] flex-col items-center gap-[4px] rounded-card p-[4px]`} data-side-band>
            {wide ? null : sheetButton}
            <button type="button" onClick={() => goChapter(-1)} disabled={chapterIndex === 0} aria-label="Vorheriges Kapitel" title="Vorheriges Kapitel ([)" className={iconButton}>
              <Icon d="M4.5 12.5L10 7l5.5 5.5" />
            </button>
            <span className="value px-[2px] text-center text-micro leading-tight text-ink">{counter ?? '–'}</span>
            <div className="flex min-h-0 flex-1 py-[6px]">{slider(true)}</div>
            <button type="button" onClick={() => goChapter(1)} disabled={chapterIndex + 1 >= chapters.length} aria-label="Nächstes Kapitel" title="Nächstes Kapitel (])" className={iconButton}>
              <Icon d="M4.5 7.5L10 13l5.5-5.5" />
            </button>
          </div>
        </div>
      ) : null}

      {chrome && sheet && !wide ? (
        <>
          <div aria-hidden className="absolute inset-0 z-[35] bg-black/40" onClick={() => setSheet(false)} />
          <div
            ref={sheetRef}
            role="group"
            aria-label="Leseeinstellungen"
            data-reader-panel
            className="sheet absolute inset-x-0 bottom-0 z-40 flex max-h-[85%] flex-col gap-[18px] overflow-y-auto overscroll-contain rounded-t-[20px] bg-canvas px-[16px] pb-[max(18px,var(--edge-bottom))] pt-[10px] text-ink shadow-[var(--shadow-lift)]"
          >
            <span aria-hidden className="mx-auto -mb-[8px] h-[4px] w-[36px] shrink-0 rounded-pill bg-rule" />
            {panelBody}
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
        // While a stretch is drawn, everything else gives the page to it; one capsule at the foot says how, and how to stop.
        <div className="dock pointer-events-none absolute inset-x-0 bottom-[max(16px,var(--edge-bottom))] z-20 flex justify-center px-[12px]">
          <p role="status" className={`${capsule} m-0 flex items-center gap-[12px] py-[5px] pl-[16px] pr-[5px] text-small`}>
            Ziehen Sie den Ausschnitt über die Seite auf — Esc bricht ab.
            <Button size="sm" onClick={() => (setCropping(false), setDrag(null))} title="Aufnahme abbrechen (Esc)">
              Abbrechen
            </Button>
          </p>
        </div>
      ) : null}
    </div>,
    document.body,
  )
}

const MODE_ICON: Record<ReadMode, string> = {
  strip: 'M6.5 2.5h7v15h-7zM6.5 7.5h7M6.5 12.5h7',
  single: 'M5.5 3h9v14h-9z',
  double: 'M2.5 4.5h7v11h-7zM10.5 4.5h7v11h-7z',
}

const WIDTHS: [string, number, string][] = [
  ['Schmal', 55, 'M7.5 3v14M12.5 3v14'],
  ['Mittel', 75, 'M5.5 3v14M14.5 3v14'],
  ['Breit', 100, 'M3 3v14M17 3v14'],
]

/** The shape each choice in the rail takes when it holds. */
const MODE_SHAPE: Record<ReadMode, ShapeName> = { strip: 'cookie9', single: 'gem', double: 'clover' }
const WIDTH_SHAPES: ShapeName[] = ['cookie5', 'flower', 'burst']

/** A part of the panel: a still shape before its name, as the groups of the settings, and a line above the next. */
function PanelGroup({ title, shape, hint, children }: { title: string; shape: ShapeName; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-[12px] border-t border-rule pt-[14px]" aria-label={title}>
      <div className="flex flex-col gap-[2px]">
        <h3 className="m-0 flex items-center gap-[7px] text-small font-semibold text-ink">
          <span aria-hidden className="block size-[12px] shrink-0 bg-ink" style={{ clipPath: shapePath(shape) }} />
          {title}
        </h3>
        {hint ? <p className="m-0 text-small text-prose">{hint}</p> : null}
      </div>
      {children}
    </section>
  )
}

/** A line icon on a 20-px grid, in the colour of the text. */
function Icon({ d, small = false }: { d: string; small?: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className={small ? 'size-[14px] shrink-0' : 'size-[20px] shrink-0'} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  )
}

/** Whether the screen is wide enough for a rail beside the pages. */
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
