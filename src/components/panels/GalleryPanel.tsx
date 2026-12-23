/**
 * „Galerie“ (`#galerie`, `lib/gallery.ts`): pictures in folders that show as
 * tabs. „Screenshots“ is always the first — the reader puts what it captures
 * there. Others are made here, or are folders of this device added to read
 * from (as many as one likes, each a tab, its subfolders included): kept and
 * offered again where the browser can keep a folder (Edge, Chrome, the Windows
 * app), copied in once where it cannot (Firefox, Safari, the Android app).
 *
 * A picture opens in a viewer: through the folder with the arrows, saved to
 * the device or to Drive, moved, deleted — and „Als Cover verwenden“ for a
 * series of „Lesen“ or an entry of the Merkliste.
 *
 * 3.12.2026 („verbessere Galerie, ist zu schlecht“): the pictures keep their
 * form — rows that grow with each picture's width instead of 3:4 crops —,
 * grouped by day (or by subfolder on the device), with a search, an order
 * and two sizes (`sondra:galerie:ansicht`). Pictures can be dropped on the
 * page; „Auswählen“ takes several at once (as ZIP, moved, deleted). The
 * viewer has large arrows on the picture, a click (or Z) for its own size,
 * a swipe with the finger, Pos1/Ende and Entf.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import {
  addDeviceFolder,
  clampGalleryPan,
  clampGalleryZoom,
  createFolder,
  DEFAULT_SLIDESHOW_SECONDS,
  folderReadable,
  formatGalleryZoom,
  importImages,
  saveEditedToGallery,
  isGalleryFavorite,
  listFolders,
  listItems,
  moveImage,
  nextSlideshowIndex,
  pinchGalleryTransform,
  removeFolder,
  removeImage,
  renameFolder,
  SCREENSHOTS,
  setGalleryEditLink,
  SLIDESHOW_SECONDS,
  slideshowProgress,
  stepGalleryZoom,
  toggleDoubleTapZoom,
  toggleGalleryFavorite,
  useGalleryMeta,
  zoomAroundPoint,
  type FileSystemDirectoryHandleLike,
  type GalleryFolder,
  type GalleryItem,
  type GalleryMetaTarget,
  type GalleryViewTransform,
  type SlideshowSeconds,
  lockFolder,
} from '../../lib/gallery'
import { saveBytes } from '../../lib/download'
import { connectDrive, driveLinked, saveResultToDrive, useDrive } from '../../lib/googleDrive'
import { onGalleryChange, syncGalleryWithDrive, useGallerySync } from '../../lib/galleryDrive'
import { useSession } from '../../state/store'
import { CoverTarget } from '../GalleryPicker'
import { GalleryThumb, ratioOf, useObjectUrl } from '../GalleryThumb'
import { SCENES } from '../StartArt'
import { createZip } from '../../lib/zip'
import { MenuItem, MoreMenu } from '../MerkParts'
import { Button, Dialog, Select, TextInput } from '../ui/primitives'
import { ToolHead } from '../PageHead'
import { photoFacts, placeText, stripPhoto, type PhotoFacts } from '../../lib/photoPrivacy'
import { later } from '../../lib/later'

const ReadTextDialog = later<{ blob: Blob | null; name: string; onClose: () => void }>(() => import('../ReadText').then((module) => module.ReadTextDialog))
import { useVault } from '../../lib/useVault'
import { LockItem, PrivateEntry, LockGlyph } from '../VaultGate'

export {
  clampGalleryPan,
  clampGalleryZoom,
  formatGalleryZoom,
  nextSlideshowIndex,
  pinchGalleryTransform,
  SLIDESHOW_SECONDS,
  slideshowProgress,
  stepGalleryZoom,
  toggleDoubleTapZoom,
  zoomAroundPoint,
}

type PickerWindow = Window & { showDirectoryPicker?: (options?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandleLike> }
const canPick = typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function'

const mimeOf = (name: string) => (/\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : /\.gif$/i.test(name) ? 'image/gif' : 'image/jpeg')
const fileName = (item: GalleryItem) => {
  const base = item.name.split('/').pop() ?? item.name
  return /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(base) ? base : `${base}.png`
}

const favoriteTargetOf = (item: GalleryItem, folder: GalleryFolder | null): GalleryMetaTarget => ({
  id: item.id,
  driveId: item.driveId,
  name: item.name,
  folderId: folder?.id,
  folderKind: folder?.kind,
  folderName: folder?.name,
})

function Icon({ children, className = 'size-[16px]' }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  )
}

function StarIcon({ filled, className = 'size-[15px]' }: { filled: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={className}
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M8 2.2l1.75 3.55 3.92.57-2.83 2.76.67 3.9L8 11.14 4.49 12.98l.67-3.9-2.83-2.76 3.92-.57z" />
    </svg>
  )
}

const TIME = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })

const INFO_KEY = 'sondra:galerie:infos'
const SLIDESHOW_KEY = 'sondra:galerie:diashow'
const OPEN_GALERIE_KEY = 'sondra:open-galerie'
const OPEN_GALERIE_EVENT = 'sondra:galerie-open'

function readSlideshowSeconds(): SlideshowSeconds {
  try {
    const raw = Number(localStorage.getItem(SLIDESHOW_KEY))
    if ((SLIDESHOW_SECONDS as readonly number[]).includes(raw)) return raw as SlideshowSeconds
  } catch {
    /* ignore storage errors */
  }
  return DEFAULT_SLIDESHOW_SECONDS
}

const bytesText = (bytes: number) =>
  bytes < 1024 ? `${bytes} Byte` : bytes < 1024 * 1024 ? `${(bytes / 1024).toLocaleString('de-DE', { maximumFractionDigits: 0 })} KB` : `${(bytes / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`

const typeText = (blob: Blob | null, name: string) => {
  const mime = blob?.type || mimeOf(name)
  const sub = mime.split('/')[1] ?? ''
  return sub ? sub.replace('jpeg', 'JPEG').replace(/^png$/, 'PNG').replace(/^webp$/, 'WebP').replace(/^gif$/, 'GIF').replace(/^avif$/, 'AVIF').replace(/^bmp$/, 'BMP') : 'Bild'
}

/** What is known of one picture: a side column on a wide screen, a sheet from below on a phone. */
function FileInfo({ item, folder, blob, width, height, facts, onForgetPlace, onClose }: { item: GalleryItem; folder: GalleryFolder; blob: Blob | null; width?: number; height?: number; facts: PhotoFacts | null; onForgetPlace: () => void; onClose: () => void }) {
  const parts = item.name.split('/')
  const where =
    folder.kind === 'device'
      ? `Ordner „${folder.name}“ auf diesem Gerät${parts.length > 1 ? ` · ${parts.slice(0, -1).join(' / ')}` : ''}`
      : item.driveId
        ? `Google Drive · Sondra/Dateien/Bilder${folder.id === SCREENSHOTS ? '' : `/${folder.name}`} — auf allen Geräten`
        : 'Nur auf diesem Gerät'
  const rows: [string, ReactNode][] = [
    ['Name', <span className="break-all">{parts[parts.length - 1]}</span>],
    ['Ordner', folder.name],
    [folder.kind === 'device' ? 'Geändert' : 'Hinzugefügt', item.createdAt ? TIME.format(item.createdAt) : 'unbekannt'],
    ['Abmessungen', width && height ? `${width} × ${height} Pixel` : 'wird gemessen …'],
    ['Grösse', blob ? bytesText(blob.size) : item.remote ? 'liegt in Drive, noch nicht geholt' : '…'],
    ['Art', typeText(blob, item.name)],
    ['Liegt', where],
    ...(item.from ? ([['Aus', item.from]] as [string, ReactNode][]) : []),
    ...(facts?.taken ? ([['Aufgenommen', facts.taken]] as [string, ReactNode][]) : []),
    ...(facts?.camera ? ([['Kamera', facts.camera]] as [string, ReactNode][]) : []),
    ...(facts?.place || facts?.placeName ? ([['Standort', [facts.placeName, facts.place ? placeText(facts.place) : null].filter(Boolean).join(' · ')]] as [string, ReactNode][]) : []),
  ]
  return (
    <aside
      aria-label="Infos zur Datei"
      data-gallery-info
      className="z-[2] flex flex-col gap-[12px] overflow-y-auto bg-stage px-[16px] py-[14px] max-sm:absolute max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[60%] max-sm:rounded-t-card max-sm:border-t max-sm:border-white/15 max-sm:pb-[max(14px,var(--edge-bottom))] max-sm:shadow-[var(--shadow-lift)] sheet sm:w-[300px] sm:shrink-0 sm:border-l sm:border-white/10"
    >
      <div className="flex items-center justify-between gap-[8px]">
        <h3 className="m-0 text-body font-semibold text-stage-ink">Infos</h3>
        <button type="button" onClick={onClose} className="press rounded-nav px-[8px] py-[4px] text-small text-stage-ink/85 hover:bg-white/10">
          Ausblenden
        </button>
      </div>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-[14px] gap-y-[9px] text-small">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-stage-ink/70">{label}</dt>
            <dd className={`m-0 text-stage-ink ${label === 'Name' || label === 'Hinzugefügt' || label === 'Geändert' || label === 'Abmessungen' || label === 'Grösse' || label === 'Aufgenommen' || label === 'Kamera' || label === 'Standort' ? 'value' : ''}`}>{value}</dd>
          </div>
        ))}
      </dl>
      {facts?.place || facts?.placeName ? (
        <div className="flex flex-col gap-[8px] border-t border-white/10 pt-[12px] text-small" data-gallery-place>
          <p className="m-0 max-w-none text-stage-ink/85">
            Wer dieses Foto bekommt, sieht, wo es gemacht wurde.
            {folder.kind === 'device' ? '' : item.driveId ? ' Die Fassung mit Standort geht danach in den Papierkorb von Drive.' : ''}
          </p>
          <button type="button" onClick={onForgetPlace} className="press self-start rounded-nav bg-white/15 px-[12px] py-[8px] font-semibold text-stage-ink hover:bg-white/25">
            {folder.kind === 'device' ? 'Ohne Standort speichern' : 'Standort entfernen'}
          </button>
        </div>
      ) : null}
    </aside>
  )
}

function Viewer({
  items,
  index,
  folders,
  folder,
  initialSlideshow = false,
  onIndex,
  onClose,
  onChanged,
  onNote,
  onOpenEditor,
}: {
  items: GalleryItem[]
  index: number
  folders: GalleryFolder[]
  folder: GalleryFolder
  initialSlideshow?: boolean
  onIndex: (index: number) => void
  onClose: () => void
  onChanged: () => void
  onNote: (text: string) => void
  onOpenEditor: (item: GalleryItem, blob: Blob) => Promise<void>
}) {
  const item = items[index]
  const meta = useGalleryMeta()
  const [blob, setBlob] = useState<Blob | null>(null)
  const [asking, setAsking] = useState(false)
  const [covering, setCovering] = useState(false)
  const [openingEditor, setOpeningEditor] = useState(false)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  /** What „Als Cover verwenden“ did, said in the viewer itself. */
  const [said, setSaid] = useState<string | null>(null)
  /** What the file says besides the picture; read once the picture is here. */
  const [facts, setFacts] = useState<PhotoFacts | null>(null)
  const [reading, setReading] = useState<Blob | null>(null)
  useEffect(() => {
    setFacts(null)
    if (!blob) return undefined
    let live = true
    blob.arrayBuffer().then(
      (bytes) => live && setFacts(photoFacts(new Uint8Array(bytes))),
      () => {},
    )
    return () => {
      live = false
    }
  }, [blob])
  /** Slideshow state: off, playing, or paused; speed remembered on this device. */
  const [slideshow, setSlideshow] = useState<'off' | 'playing' | 'paused'>(() => (initialSlideshow && items.length > 1 ? 'playing' : 'off'))
  const [slideshowSeconds, setSlideshowSeconds] = useState<SlideshowSeconds>(readSlideshowSeconds)
  /** Pinch-zoom & pan transform (GPU-composited translate3d + scale). */
  const [view, setView] = useState<GalleryViewTransform>({ scale: 1, x: 0, y: 0 })
  const [swipeOffset, setSwipeOffset] = useState(0)
  const [interacting, setInteracting] = useState(false)
  const viewRef = useRef(view)
  viewRef.current = view

  const stageRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const progressBarRef = useRef<HTMLDivElement>(null)
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map())
  const pinchRef = useRef<{ startView: GalleryViewTransform; startMid: { x: number; y: number }; startDist: number } | null>(null)
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    viewX: number
    viewY: number
    moved: boolean
    downAt: number
    pointerType: string
  } | null>(null)
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null)
  const touchDoubleTapAtRef = useRef(0)

  /** The file's details beside the picture (1.3.5): when, how large, where it lies. Remembered on this device. */
  const [info, setInfo] = useState(() => localStorage.getItem(INFO_KEY) === '1')
  const forgetPlace = async () => {
    if (!blob) return
    try {
      const clean = new Blob([stripPhoto(new Uint8Array(await blob.arrayBuffer()), 'place') as BlobPart], { type: blob.type || mimeOf(item.name) })
      if (folder.kind === 'device') {
        saveBytes(clean, fileName(item), clean.type)
        return setSaid('Ohne Standort gespeichert. Die Datei im Ordner bleibt, wie sie ist.')
      }
      await saveEditedToGallery(clean, item.name, 'replace', { itemId: item.id, folderId: folder.id, folderKind: folder.kind, folderName: folder.name, name: item.name, assetId: '', driveId: item.driveId })
      setBlob(clean)
      setSaid('Standort entfernt.')
      onChanged()
    } catch (error) {
      setSaid(error instanceof Error ? error.message : 'Der Standort liess sich nicht entfernen.')
    }
  }
  const showInfo = (on: boolean) => {
    setInfo(on)
    try {
      localStorage.setItem(INFO_KEY, on ? '1' : '0')
    } catch {
      /* only for this visit */
    }
  }
  const changeSlideshowSpeed = (seconds: SlideshowSeconds) => {
    setSlideshowSeconds(seconds)
    try {
      localStorage.setItem(SLIDESHOW_KEY, String(seconds))
    } catch {
      /* only for this visit */
    }
  }
  const stopSlideshow = useCallback(() => setSlideshow('off'), [])
  const toggleSlideshow = useCallback(() => {
    if (items.length <= 1) return
    setView({ scale: 1, x: 0, y: 0 })
    setSlideshow((state) => (state === 'playing' ? 'paused' : 'playing'))
  }, [items.length])

  const stageMetrics = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return null
    const rect = stage.getBoundingClientRect()
    const viewport = { width: rect.width, height: rect.height }
    const center = { x: rect.width / 2, y: rect.height / 2 }
    const img = imgRef.current
    const content = img && img.offsetWidth > 0 && img.offsetHeight > 0 ? { width: img.offsetWidth, height: img.offsetHeight } : viewport
    return { rect, viewport, center, content }
  }, [])

  const itemId = item?.id
  useEffect(() => {
    setBlob(null)
    setAsking(false)
    setView({ scale: 1, x: 0, y: 0 })
    setSwipeOffset(0)
    setInteracting(false)
    pointersRef.current.clear()
    pinchRef.current = null
    dragRef.current = null
    setSize(null)
  }, [itemId])
  // The folder read anew hands over the same picture as a new entry: it stays on the stage unless it really changed.
  useEffect(() => {
    let live = true
    void item?.blob().then((value) => live && setBlob((now) => (now && value && now.size === value.size && now.type === value.type ? now : value)))
    return () => {
      live = false
    }
  }, [item])

  // Re-clamp pan when the window resizes while zoomed in.
  useEffect(() => {
    const onResize = () => {
      const current = viewRef.current
      if (current.scale <= 1.01) return
      const metrics = stageMetrics()
      if (!metrics) return
      const clamped = clampGalleryPan(current, current.scale, metrics.viewport, metrics.content)
      setView({ scale: current.scale, x: clamped.x, y: clamped.y })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [stageMetrics])

  // Stop slideshow when the tab/window hides or only one picture remains.
  useEffect(() => {
    if (items.length <= 1 && slideshow !== 'off') setSlideshow('off')
  }, [items.length, slideshow])

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) setSlideshow((state) => (state === 'playing' ? 'paused' : state))
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  // Slideshow timer + GPU-composited progress bar animation.
  const slideshowRunning = slideshow === 'playing' && Boolean(blob) && items.length > 1 && !covering && !reading && !asking
  useEffect(() => {
    const bar = progressBarRef.current
    let animation: Animation | null = null
    if (!slideshowRunning) {
      if (bar) bar.style.transform = slideshow === 'paused' ? 'scaleX(0.35)' : 'scaleX(0)'
      return undefined
    }
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (bar) {
      if (!reduced && typeof bar.animate === 'function') {
        animation = bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
          duration: slideshowSeconds * 1000,
          easing: 'linear',
          fill: 'forwards',
        })
      } else {
        bar.style.transform = 'scaleX(1)'
      }
    }
    const timer = window.setTimeout(() => {
      const next = nextSlideshowIndex(index, items.length, true)
      if (next !== null) onIndex(next)
    }, slideshowSeconds * 1000)
    return () => {
      window.clearTimeout(timer)
      animation?.cancel()
    }
  }, [slideshowRunning, slideshow, slideshowSeconds, index, items.length, onIndex])

  const url = useObjectUrl(blob)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => root.current?.focus(), [])

  if (!item) return null
  const fav = isGalleryFavorite(favoriteTargetOf(item, folder), meta)
  const toggleFav = () => toggleGalleryFavorite(favoriteTargetOf(item, folder))
  const zoomed = view.scale > 1.01
  const goManual = (step: number) => {
    stopSlideshow()
    onIndex(Math.min(items.length - 1, Math.max(0, index + step)))
  }
  const jumpManual = (targetIndex: number) => {
    stopSlideshow()
    onIndex(Math.min(items.length - 1, Math.max(0, targetIndex)))
  }
  const resetZoom = () => setView({ scale: 1, x: 0, y: 0 })
  const applyZoomStep = (nextScale: number, clientPoint?: { x: number; y: number }) => {
    const metrics = stageMetrics()
    if (!metrics) {
      const clamped = clampGalleryZoom(nextScale)
      setView({ scale: clamped, x: 0, y: 0 })
      if (clamped > 1.01) stopSlideshow()
      return
    }
    const point = clientPoint ? { x: clientPoint.x - metrics.rect.left, y: clientPoint.y - metrics.rect.top } : metrics.center
    const next = zoomAroundPoint(viewRef.current, nextScale, point, metrics.center, metrics.viewport, metrics.content)
    setView(next)
    if (next.scale > 1.01) stopSlideshow()
  }
  const applyDoubleTap = (clientPoint?: { x: number; y: number }) => {
    const metrics = stageMetrics()
    if (!metrics) {
      const nextScale = viewRef.current.scale > 1.05 ? 1 : 2.5
      setView({ scale: nextScale, x: 0, y: 0 })
      if (nextScale > 1.01) stopSlideshow()
      return
    }
    const point = clientPoint ? { x: clientPoint.x - metrics.rect.left, y: clientPoint.y - metrics.rect.top } : metrics.center
    const next = toggleDoubleTapZoom(viewRef.current, point, metrics.center, metrics.viewport, metrics.content)
    setView(next)
    if (next.scale > 1.01) stopSlideshow()
  }

  const editable = folder.kind === 'app'
  const targets = folders.filter((other) => other.kind === 'app' && other.id !== folder.id)
  const after = () => {
    stopSlideshow()
    onChanged()
    if (items.length <= 1) onClose()
    else onIndex(Math.min(index, items.length - 2))
  }
  const width = item.width ?? size?.w
  const height = item.height ?? size?.h
  const btn = 'press inline-flex items-center gap-[7px] rounded-nav bg-white/10 px-[10px] py-[7px] hover:bg-white/20 disabled:opacity-40 max-sm:px-[9px] max-sm:py-[9px]'
  const side =
    'press absolute top-1/2 z-[1] grid size-[48px] -translate-y-1/2 place-items-center rounded-pill bg-black/55 text-white transition-opacity hover:bg-black/75 disabled:pointer-events-none disabled:opacity-0'
  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label="Bild ansehen"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (covering || reading) return
        const tag = (event.target as HTMLElement).tagName
        if (tag === 'SELECT') return
        if (event.key === 'Escape') {
          if (slideshow !== 'off') stopSlideshow()
          else if (zoomed) resetZoom()
          else onClose()
        } else if (event.key === 'ArrowLeft') goManual(-1)
        else if (event.key === 'ArrowRight') goManual(1)
        else if (event.key === 'Home') jumpManual(0)
        else if (event.key === 'End') jumpManual(items.length - 1)
        else if (event.key === 'Delete' && editable) {
          stopSlideshow()
          setAsking(true)
        } else if (event.key === 'z' || event.key === 'Z') applyDoubleTap()
        else if (event.key === '+' || event.key === '=') applyZoomStep(stepGalleryZoom(viewRef.current.scale, 'in'))
        else if (event.key === '-' || event.key === '_') applyZoomStep(stepGalleryZoom(viewRef.current.scale, 'out'))
        else if (event.key === '0') resetZoom()
        else if (event.key === 'f' || event.key === 'F') toggleFav()
        else if (event.key === ' ' && tag !== 'BUTTON' && tag !== 'INPUT') {
          event.preventDefault()
          toggleSlideshow()
        } else if (event.key === 'i' || event.key === 'I') showInfo(!info)
      }}
      className="fixed inset-0 z-50 flex flex-col bg-stage text-stage-ink outline-none"
    >
      <div className="flex flex-wrap items-center gap-[8px] border-b border-white/10 px-[max(12px,var(--edge-left))] pb-[8px] pt-[max(8px,var(--edge-top))] text-small">
        <button type="button" onClick={onClose} className={btn}>
          <Icon>
            <path d="M4 4l8 8M12 4l-8 8" />
          </Icon>
          <span className="max-sm:sr-only">Schließen</span>
        </button>
        <span className="flex min-w-0 flex-1 flex-col px-[4px]">
          <span className="truncate font-semibold" title={item.name}>
            {item.name}
          </span>
          <span className="value truncate opacity-75">
            {index + 1} von {items.length}
            {width && height ? ` · ${width} × ${height}` : ''}
          </span>
        </span>
        <button
          type="button"
          data-gallery-favorite
          aria-pressed={fav}
          onClick={toggleFav}
          title={fav ? 'Aus Favoriten entfernen (F)' : 'Als Favorit markieren (F)'}
          className={`${btn} ${fav ? 'bg-white/25 text-amber-300' : ''}`}
        >
          <StarIcon filled={fav} className="size-[16px]" />
          <span className="max-sm:sr-only">Favorit</span>
        </button>
        {items.length > 1 ? (
          <>
            <button
              type="button"
              data-gallery-slideshow
              aria-pressed={slideshow === 'playing'}
              onClick={toggleSlideshow}
              title={slideshow === 'playing' ? 'Diashow pausieren (Leertaste)' : 'Diashow starten (Leertaste)'}
              className={`${btn} ${slideshow === 'playing' ? 'bg-white/25 font-semibold' : ''}`}
            >
              <Icon>
                {slideshow === 'playing' ? (
                  <>
                    <path d="M5.5 3.5v9M10.5 3.5v9" />
                  </>
                ) : (
                  <path d="M5 3.5l7.5 4.5L5 12.5z" />
                )}
              </Icon>
              <span className="max-sm:sr-only">{slideshow === 'playing' ? 'Pause' : slideshow === 'paused' ? 'Weiter' : 'Diashow'}</span>
            </button>
            {slideshow !== 'off' ? (
              <select
                aria-label="Diashow-Tempo"
                data-gallery-slideshow-speed
                value={slideshowSeconds}
                onChange={(event) => changeSlideshowSpeed(Number(event.target.value) as SlideshowSeconds)}
                className="press value rounded-nav bg-white/10 px-[8px] py-[7px] text-stage-ink"
              >
                {SLIDESHOW_SECONDS.map((sec) => (
                  <option key={sec} value={sec} className="text-black">
                    {sec} s
                  </option>
                ))}
              </select>
            ) : null}
          </>
        ) : null}
        <button
          type="button"
          data-gallery-edit
          disabled={!blob || openingEditor}
          onClick={async () => {
            if (!blob) return
            stopSlideshow()
            setOpeningEditor(true)
            try {
              await onOpenEditor(item, blob)
            } finally {
              setOpeningEditor(false)
            }
          }}
          className={btn}
          title="Im Bild-Werkzeug öffnen"
        >
          <Icon>
            <path d="M11.5 2.5l2 2-7.5 7.5-2.8.8.8-2.8z" />
            <path d="M9.8 4.2l2 2" />
          </Icon>
          <span className="max-sm:sr-only">Bearbeiten</span>
        </button>
        <button type="button" aria-pressed={info} onClick={() => showInfo(!info)} className={`${btn} ${info ? 'bg-white/25' : ''}`} data-gallery-info-toggle>
          <Icon>
            <circle cx="8" cy="8" r="6" />
            <path d="M8 7.2v3.8M8 5.1v.1" />
          </Icon>
          <span className="max-sm:sr-only">Infos</span>
        </button>
        {facts?.place || facts?.placeName ? (
          <button type="button" onClick={() => (stopSlideshow(), showInfo(true))} className={btn} data-gallery-has-place title="In diesem Foto steht, wo es gemacht wurde">
            <Icon>
              <path d="M8 14s4-3.7 4-6.9a4 4 0 10-8 0C4 10.3 8 14 8 14z" />
              <path d="M8 8.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" />
            </Icon>
            <span className="max-sm:sr-only">Standort</span>
          </button>
        ) : null}
        <button type="button" disabled={!blob} onClick={() => (stopSlideshow(), setReading(blob))} className={btn} data-gallery-read>
          <Icon>
            <path d="M2.5 5V2.5H5M11 2.5h2.5V5M13.5 11v2.5H11M5 13.5H2.5V11M5.4 5.6h5.2M8 5.6v5" />
          </Icon>
          <span className="max-sm:sr-only">Text lesen</span>
        </button>
        <button type="button" disabled={!blob} onClick={() => (stopSlideshow(), setCovering(true))} className={`${btn} font-semibold`}>
          <Icon>
            <rect x="3.5" y="2" width="9" height="12" rx="1.5" />
            <path d="M3.5 10.5l3-3 2.5 2.5 1.5-1.5 2 2" />
          </Icon>
          <span className="max-sm:sr-only">Als Cover verwenden …</span>
        </button>
        <button type="button" disabled={!blob} onClick={() => blob && saveBytes(blob, fileName(item), blob.type || mimeOf(item.name))} className={btn}>
          <Icon>
            <path d="M8 2.5v7M5 6.8 8 9.8l3-3M3 11v1.5A1.5 1.5 0 0 0 4.5 14h7a1.5 1.5 0 0 0 1.5-1.5V11" />
          </Icon>
          <span className="max-sm:sr-only">Auf Gerät speichern</span>
        </button>
        {item.driveId ? (
          <span className="px-[6px] py-[7px] text-stage-ink/80" title="Liegt in Google Drive (Sondra/Dateien/Bilder) und ist auf allen Geräten in diesem Ordner.">
            ✓ <span className="max-sm:sr-only">In Drive</span>
          </span>
        ) : (
        <button
          type="button"
          disabled={!blob}
          onClick={() => {
            if (!blob) return
            saveResultToDrive({ name: fileName(item), bytes: blob, mime: blob.type || mimeOf(item.name), folder: 'images' })
            onNote('Geht nach Drive (Sondra/Dateien/Bilder).')
            setSaid('Geht nach Drive (Sondra/Dateien/Bilder).')
          }}
          className={btn}
        >
          <Icon>
            <path d="M4.5 12.5a3 3 0 0 1-.4-6 4 4 0 0 1 7.8.6 2.7 2.7 0 0 1 .1 5.4z" />
          </Icon>
          <span className="max-sm:sr-only">In Drive</span>
        </button>
        )}
        {editable && targets.length > 0 ? (
          <select
            aria-label="In einen anderen Ordner verschieben"
            value=""
            onChange={async (event) => {
              const target = event.target.value
              if (!target) return
              await moveImage(item.id, target)
              after()
            }}
            className="press rounded-nav bg-white/10 px-[10px] py-[7px] text-stage-ink"
          >
            <option value="">Verschieben …</option>
            {targets.map((target) => (
              <option key={target.id} value={target.id} className="text-black">
                {target.name}
              </option>
            ))}
          </select>
        ) : null}
        {editable ? (
          asking ? (
            <>
              <button
                type="button"
                onClick={async () => {
                  await removeImage(item.id)
                  after()
                }}
                className="press rounded-nav bg-stage-ink px-[10px] py-[7px] font-semibold text-stage"
              >
                {item.driveId ? 'Löschen, auch aus Drive' : 'Wirklich löschen'}
              </button>
              <button type="button" onClick={() => setAsking(false)} className={btn}>
                Behalten
              </button>
            </>
          ) : (
            <button type="button" onClick={() => (stopSlideshow(), setAsking(true))} className={btn}>
              <Icon>
                <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.5" />
              </Icon>
              <span className="max-sm:sr-only">Löschen</span>
            </button>
          )
        ) : null}
      </div>
      {slideshow !== 'off' ? (
        <div className="h-[2px] w-full overflow-hidden bg-white/15" aria-hidden>
          <div
            ref={progressBarRef}
            data-gallery-slideshow-progress
            className="h-full w-full origin-left bg-stage-ink/85"
            style={{ transform: 'scaleX(0)' }}
          />
        </div>
      ) : null}
      {said ? (
        <p role="status" className="m-0 px-[max(12px,var(--edge-left))] pt-[8px] text-small">
          {said}
        </p>
      ) : null}
      <div className="flex min-h-0 flex-1">
      <div className="relative min-h-0 min-w-0 flex-1">
        <div
          ref={stageRef}
          style={{ touchAction: 'none' }}
          className="absolute inset-0 flex select-none items-center justify-center overflow-hidden p-[12px]"
          onDoubleClick={(event) => {
            if (Date.now() - touchDoubleTapAtRef.current < 450) return
            applyDoubleTap({ x: event.clientX, y: event.clientY })
          }}
          onPointerDown={(event) => {
            if (event.pointerType === 'mouse' && event.button !== 0) return
            const metrics = stageMetrics()
            if (!metrics) return
            pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
            event.currentTarget.setPointerCapture?.(event.pointerId)
            if (pointersRef.current.size === 2) {
              stopSlideshow()
              dragRef.current = null
              setSwipeOffset(0)
              const [p1, p2] = [...pointersRef.current.values()]
              const startMid = { x: (p1.x + p2.x) / 2 - metrics.rect.left, y: (p1.y + p2.y) / 2 - metrics.rect.top }
              const startDist = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y))
              pinchRef.current = { startView: viewRef.current, startMid, startDist }
              setInteracting(true)
            } else if (pointersRef.current.size === 1) {
              dragRef.current = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                viewX: viewRef.current.x,
                viewY: viewRef.current.y,
                moved: false,
                downAt: Date.now(),
                pointerType: event.pointerType,
              }
            }
          }}
          onPointerMove={(event) => {
            if (!pointersRef.current.has(event.pointerId)) return
            pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
            const metrics = stageMetrics()
            if (!metrics) return
            if (pointersRef.current.size >= 2 && pinchRef.current) {
              const [p1, p2] = [...pointersRef.current.values()]
              const currentMid = { x: (p1.x + p2.x) / 2 - metrics.rect.left, y: (p1.y + p2.y) / 2 - metrics.rect.top }
              const currentDist = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y))
              const next = pinchGalleryTransform(
                pinchRef.current.startView,
                pinchRef.current.startMid,
                currentMid,
                currentDist / pinchRef.current.startDist,
                metrics.center,
                metrics.viewport,
                metrics.content,
              )
              setView(next)
              return
            }
            const drag = dragRef.current
            if (!drag || drag.pointerId !== event.pointerId) return
            const dx = event.clientX - drag.startX
            const dy = event.clientY - drag.startY
            if (!drag.moved && Math.hypot(dx, dy) > 6) {
              drag.moved = true
              setInteracting(true)
            }
            if (viewRef.current.scale > 1.01) {
              const clamped = clampGalleryPan({ x: drag.viewX + dx, y: drag.viewY + dy }, viewRef.current.scale, metrics.viewport, metrics.content)
              setView({ scale: viewRef.current.scale, x: clamped.x, y: clamped.y })
            } else if (drag.pointerType === 'touch' && drag.moved) {
              if (Math.abs(dx) > Math.abs(dy)) {
                const atEdge = (index === 0 && dx > 0) || (index >= items.length - 1 && dx < 0)
                setSwipeOffset(atEdge ? dx * 0.25 : dx)
              } else {
                setSwipeOffset(0)
              }
            }
          }}
          onPointerUp={(event) => {
            pointersRef.current.delete(event.pointerId)
            try {
              event.currentTarget.releasePointerCapture?.(event.pointerId)
            } catch {
              /* pointer may not be captured */
            }
            if (pinchRef.current) {
              if (pointersRef.current.size < 2) {
                pinchRef.current = null
                if (pointersRef.current.size === 1 && viewRef.current.scale > 1.01) {
                  const [[remainingId, point]] = [...pointersRef.current.entries()]
                  dragRef.current = {
                    pointerId: remainingId,
                    startX: point.x,
                    startY: point.y,
                    viewX: viewRef.current.x,
                    viewY: viewRef.current.y,
                    moved: true,
                    downAt: Date.now(),
                    pointerType: event.pointerType,
                  }
                } else {
                  setInteracting(false)
                }
              }
              return
            }
            const drag = dragRef.current
            if (!drag || drag.pointerId !== event.pointerId) return
            dragRef.current = null
            const dx = event.clientX - drag.startX
            const dy = event.clientY - drag.startY
            setSwipeOffset(0)
            setInteracting(false)
            if (viewRef.current.scale <= 1.01 && drag.pointerType === 'touch' && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
              goManual(dx < 0 ? 1 : -1)
              lastTapRef.current = null
            } else if (drag.pointerType === 'touch' && !drag.moved && Date.now() - drag.downAt < 320) {
              const now = Date.now()
              const prev = lastTapRef.current
              if (prev && now - prev.time < 320 && Math.hypot(event.clientX - prev.x, event.clientY - prev.y) < 36) {
                lastTapRef.current = null
                touchDoubleTapAtRef.current = now
                applyDoubleTap({ x: event.clientX, y: event.clientY })
              } else {
                lastTapRef.current = { time: now, x: event.clientX, y: event.clientY }
              }
            }
          }}
          onPointerCancel={(event) => {
            pointersRef.current.delete(event.pointerId)
            if (pointersRef.current.size < 2) pinchRef.current = null
            if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null
            setSwipeOffset(0)
            setInteracting(false)
          }}
        >
          {url ? (
            <img
              ref={imgRef}
              src={url}
              alt={item.name}
              draggable={false}
              onLoad={(event) => setSize({ w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight })}
              title={zoomed ? 'Doppelklick zum Einpassen (0)' : 'Doppelklick zum Vergrössern (+/−)'}
              style={{
                transform: `translate3d(${view.x + swipeOffset}px, ${view.y}px, 0) scale(${view.scale})`,
                transformOrigin: 'center center',
                willChange: zoomed || interacting ? 'transform' : undefined,
              }}
              className={`max-h-full max-w-full object-contain ${
                interacting ? 'transition-none' : 'transition-transform duration-[150ms] ease-out motion-reduce:transition-none'
              } ${zoomed ? (interacting ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'}`}
            />
          ) : (
            <span className="m-auto text-small opacity-70">Lädt …</span>
          )}
        </div>
        {zoomed ? (
          <button
            type="button"
            data-gallery-zoom-badge
            onClick={resetZoom}
            title="Zoom zurücksetzen (0)"
            aria-label={`Zoom ${formatGalleryZoom(view.scale)}, klicken zum Zurücksetzen`}
            className="press value absolute bottom-[14px] left-1/2 z-[2] -translate-x-1/2 rounded-pill bg-black/65 px-[12px] py-[5px] text-small font-semibold text-white hover:bg-black/80"
          >
            {formatGalleryZoom(view.scale)}
          </button>
        ) : null}
        <button type="button" disabled={index === 0} onClick={() => goManual(-1)} className={`${side} left-[12px]`} aria-label="Voriges Bild">
          <Icon className="size-[20px]">
            <path d="M10 3.5 5.5 8l4.5 4.5" />
          </Icon>
        </button>
        <button type="button" disabled={index >= items.length - 1} onClick={() => goManual(1)} className={`${side} right-[12px]`} aria-label="Nächstes Bild">
          <Icon className="size-[20px]">
            <path d="M6 3.5 10.5 8 6 12.5" />
          </Icon>
        </button>
      </div>
      {reading ? <ReadTextDialog blob={reading} name={fileName(item)} onClose={() => setReading(null)} /> : null}
      {info ? <FileInfo item={item} folder={folder} blob={blob} width={width} height={height} facts={facts} onForgetPlace={() => void forgetPlace()} onClose={() => showInfo(false)} /> : null}
      </div>
      <p className="m-0 flex max-w-none flex-wrap gap-x-[14px] border-t border-white/10 px-[max(12px,var(--edge-left))] pb-[max(8px,var(--edge-bottom))] pt-[8px] text-small opacity-80 max-sm:hidden">
        <span>← → blättern · +/−/0 Zoom · F Favorit · Leertaste Diashow · I Infos · Esc schliesst</span>
      </p>
      {covering ? (
        <CoverTarget
          item={item}
          open
          onClose={() => (setCovering(false), window.setTimeout(() => root.current?.focus(), 0))}
          onDone={(text) => (setSaid(text), onNote(text))}
        />
      ) : null}
    </div>
  )
}

type LookSort = 'new' | 'old' | 'name'
type LookSize = 'klein' | 'gross'
/** Rows that keep each picture's form, a grid of squares, or a list with name and date (1.3.4). */
type LookMode = 'reihen' | 'raster' | 'liste'
interface Look {
  sort: LookSort
  size: LookSize
  mode: LookMode
}
const LOOK_KEY = 'sondra:galerie:ansicht'
function readLook(): Look {
  try {
    const raw = JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}') as Partial<Look>
    return {
      sort: raw.sort === 'old' || raw.sort === 'name' ? raw.sort : 'new',
      size: raw.size === 'gross' ? 'gross' : 'klein',
      mode: raw.mode === 'raster' || raw.mode === 'liste' ? raw.mode : 'reihen',
    }
  } catch {
    return { sort: 'new', size: 'klein', mode: 'reihen' }
  }
}
/** Tiles drawn at once; more come as the end comes near (a folder of thousands stays light). */
const PAGE = 240


function usePhone(): boolean {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640)
  useEffect(() => {
    const onResize = () => setPhone(window.innerWidth < 640)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return phone
}

export function GalleryPanel() {
  const [folders, setFolders] = useState<GalleryFolder[]>([])
  const [current, setCurrent] = useState<string>(() => {
    try {
      const pending = sessionStorage.getItem(OPEN_GALERIE_KEY)?.trim()
      if (pending) return pending
    } catch {
      /* ignore storage errors */
    }
    return SCREENSHOTS
  })
  const [items, setItems] = useState<GalleryItem[] | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const [startSlideshow, setStartSlideshow] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'new' | 'rename' | 'remove' | null>(null)
  const [name, setName] = useState('')
  const [locked, setLocked] = useState(false)
  const [query, setQuery] = useState('')
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const [look, setLook] = useState<Look>(readLook)
  const [choosing, setChoosing] = useState(false)
  const [chosen, setChosen] = useState<Set<string>>(() => new Set())
  const [askingMany, setAskingMany] = useState(false)
  const [dragging, setDragging] = useState(false)
  const meta = useGalleryMeta()
  const addAsset = useSession((state) => state.addAsset)
  const setActiveAsset = useSession((state) => state.setActiveAsset)
  const setPanel = useSession((state) => state.setPanel)
  /** Bumped when a tile learns its form, so its row is laid out again. */
  const [, setMeasured] = useState(0)
  /** Many tiles learn their form at once as previews arrive: one new layout per frame, not one per tile. */
  const measureFrame = useRef(0)
  const remeasure = useCallback(() => {
    if (measureFrame.current) return
    measureFrame.current = window.requestAnimationFrame(() => {
      measureFrame.current = 0
      setMeasured((count) => count + 1)
    })
  }, [])
  useEffect(() => () => window.cancelAnimationFrame(measureFrame.current), [])
  const phone = usePhone()
  const filesInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)

  const folder = folders.find((entry) => entry.id === current) ?? folders[0] ?? null

  const reloadFolders = useCallback(async () => setFolders(await listFolders()), [])
  const { privateHidden } = useVault()
  useEffect(() => {
    void reloadFolders()
  }, [reloadFolders, privateHidden])

  // Global search & return-from-editor hook: switch directly to the requested gallery folder.
  useEffect(() => {
    const consumePending = (explicit?: string | null) => {
      let target = explicit?.trim() || ''
      try {
        const stored = sessionStorage.getItem(OPEN_GALERIE_KEY)
        if (stored) {
          sessionStorage.removeItem(OPEN_GALERIE_KEY)
          if (!target) target = stored.trim()
        }
      } catch {
        /* ignore storage errors */
      }
      if (!target) return
      setViewing(null)
      setStartSlideshow(false)
      setOnlyFavorites(false)
      setQuery('')
      setCurrent(target)
      void reloadFolders()
    }
    consumePending()
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ folderId?: unknown } | string | null>).detail
      const folderId = typeof detail === 'string' ? detail : typeof detail?.folderId === 'string' ? detail.folderId : null
      consumePending(folderId)
    }
    window.addEventListener(OPEN_GALERIE_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_GALERIE_EVENT, onOpen)
  }, [reloadFolders])

  // Only the latest read may answer: a slow device folder that finishes after
  // a switch to another folder would otherwise show its pictures there.
  const readCount = useRef(0)
  const reloadItems = useCallback(async () => {
    if (!folder) return
    const read = ++readCount.current
    const current = () => read === readCount.current
    setLocked(false)
    if (folder.kind === 'device' && !(await folderReadable(folder, false))) {
      if (!current()) return
      setLocked(true)
      setItems([])
      return
    }
    try {
      const found = await listItems(folder)
      if (current()) setItems(found)
    } catch {
      if (current()) setItems([])
    }
  }, [folder])
  // Another folder starts afresh; the same one, read anew (a save, a round with Drive), leaves the open picture alone.
  const folderId = folder?.id
  useEffect(() => {
    setItems(null)
    setViewing(null)
    setStartSlideshow(false)
    setOnlyFavorites(false)
    setChoosing(false)
    setChosen(new Set())
    setAskingMany(false)
  }, [folderId])
  useEffect(() => void reloadItems(), [reloadItems])

  // Every own folder is a folder in Drive, the same on every device (1.3.4; „Screenshots“ since 1.3.1):
  // a round when the gallery opens, whenever Drive comes (back) and when the window comes back to the
  // front (at most each minute); what a round brings is read in.
  const driveUp = useDrive((drive) => Boolean(drive.connected))
  const linked = useDrive((drive) => driveLinked(drive))
  const syncing = useGallerySync()
  useEffect(
    () =>
      onGalleryChange(() => {
        void reloadFolders()
        void reloadItems()
      }),
    [reloadFolders, reloadItems],
  )
  useEffect(() => {
    if (linked) void syncGalleryWithDrive()
  }, [linked, driveUp])
  useEffect(() => {
    let last = Date.now()
    const back = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 60_000) return
      last = Date.now()
      void syncGalleryWithDrive()
    }
    document.addEventListener('visibilitychange', back)
    window.addEventListener('focus', back)
    return () => {
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('focus', back)
    }
  }, [])
  /** „Neu laden“: the folders, a round with Drive, the pictures — what another device did shows now. */
  const [reloading, setReloading] = useState(false)
  const reloadAll = async () => {
    setReloading(true)
    try {
      await reloadFolders()
      await syncGalleryWithDrive()
      await reloadFolders()
      await reloadItems()
    } finally {
      setReloading(false)
    }
  }
  const [limit, setLimit] = useState(PAGE)
  useEffect(() => setLimit(PAGE), [current, look.mode])
  const moreRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!note) return undefined
    const timer = window.setTimeout(() => setNote(null), 7000)
    return () => window.clearTimeout(timer)
  }, [note])

  /** A folder of this device to read from: kept where the browser can keep one, copied in where it cannot. */
  const addFolder = async () => {
    if (!canPick) {
      folderInput.current?.click()
      return
    }
    try {
      const handle = await (window as PickerWindow).showDirectoryPicker!({ mode: 'read' })
      const made = await addDeviceFolder(handle)
      await reloadFolders()
      setCurrent(made.id)
      setNote(`„${made.name}“ ist jetzt ein Reiter — mit allen Bildern darin, auch in Unterordnern.`)
    } catch {
      // Cancelled.
    }
  }
  const takeFolderFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return
    const first = (list[0] as File & { webkitRelativePath?: string }).webkitRelativePath ?? ''
    const made = await createFolder(first.split('/')[0] || 'Ordner')
    setBusy('Bilder werden übernommen …')
    try {
      const count = await importImages(made.id, Array.from(list), (done) => setBusy(`Bilder werden übernommen … ${done}`))
      await reloadFolders()
      setCurrent(made.id)
      setNote(count > 0 ? `${count} Bilder aus „${made.name}“ übernommen.` : `In „${made.name}“ lagen keine Bilder.`)
    } finally {
      setBusy(null)
    }
  }
  const takeFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return
    const target = folder && folder.kind === 'app' ? folder : (folders[0] ?? null)
    if (!target) return
    setBusy('Bilder werden übernommen …')
    try {
      const count = await importImages(target.id, Array.from(list))
      if (target.id !== folder?.id) setCurrent(target.id)
      else await reloadItems()
      setNote(count > 0 ? `${count} ${count === 1 ? 'Bild' : 'Bilder'} in „${target.name}“.` : 'Das waren keine Bilder.')
    } finally {
      setBusy(null)
    }
  }
  const confirmName = async () => {
    const value = name.trim()
    if (!value) return
    if (dialog === 'new') {
      const made = await createFolder(value)
      await reloadFolders()
      setCurrent(made.id)
    } else if (dialog === 'rename' && folder) {
      await renameFolder(folder.id, value)
      await reloadFolders()
    }
    setDialog(null)
  }
  /** A folder of this device into an own folder of the gallery: copied, so it travels to every device through Drive. */
  const copyToGallery = async () => {
    if (!folder || folder.kind !== 'device') return
    setBusy('Bilder werden übernommen …')
    try {
      const found = await listItems(folder)
      const made = await createFolder(folder.name)
      let done = 0
      for (const item of found) {
        const blob = await item.blob().catch(() => null)
        if (!blob) continue
        await importImages(made.id, [new File([blob], item.name, { type: blob.type || mimeOf(item.name) })])
        done += 1
        setBusy(`Bilder werden übernommen … ${done} von ${found.length}`)
      }
      await reloadFolders()
      setCurrent(made.id)
      setNote(linked ? `${done} Bilder in „${made.name}“ — sie gehen nach Drive und stehen bald auf allen Geräten.` : `${done} Bilder in „${made.name}“.`)
      void syncGalleryWithDrive()
    } finally {
      setBusy(null)
    }
  }
  const dropFolder = async () => {
    if (!folder) return
    await removeFolder(folder.id)
    setCurrent(SCREENSHOTS)
    await reloadFolders()
    setDialog(null)
  }
  const changeLook = (next: Partial<Look>) => {
    const merged = { ...look, ...next }
    setLook(merged)
    try {
      localStorage.setItem(LOOK_KEY, JSON.stringify(merged))
    } catch {
      /* the choice is for this visit then */
    }
  }
  const isFav = (item: GalleryItem) => isGalleryFavorite(favoriteTargetOf(item, folder), meta)
  const favoriteCount = (items ?? []).reduce((sum, item) => sum + (isFav(item) ? 1 : 0), 0)
  const needle = query.trim().toLowerCase()
  const sort: LookSort = folder?.kind === 'device' && look.sort !== 'name' ? 'name' : look.sort
  const shown = (items ?? [])
    .filter((item) => (!onlyFavorites || isFav(item)) && (!needle || item.name.toLowerCase().includes(needle) || (item.from ?? '').toLowerCase().includes(needle)))
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' })
        : sort === 'old'
          ? a.createdAt - b.createdAt
          : b.createdAt - a.createdAt,
    )
  // The open picture stays the open one when others come or go around it.
  const open = useRef<{ at: number; id: string | undefined } | null>(null)
  useLayoutEffect(() => {
    if (viewing === null) return void (open.current = null)
    const here = shown[viewing]?.id
    if (open.current?.at === viewing && open.current.id !== here) {
      const moved = shown.findIndex((item) => item.id === open.current?.id)
      if (moved >= 0) {
        open.current = { at: moved, id: shown[moved].id }
        return setViewing(moved)
      }
    }
    open.current = { at: viewing, id: here }
  })
  // All pictures together, without headings by day (1.3.5): when one was made stands under „Infos“ in the viewer.
  const groups: { label: string; items: GalleryItem[] }[] = [{ label: '', items: shown.slice(0, limit) }]
  const rowHeight = look.size === 'gross' ? (phone ? 180 : 260) : phone ? 112 : 168
  const editable = folder?.kind === 'app'
  const chosenItems = shown.filter((item) => chosen.has(item.id))
  const openViewerAt = (idx: number, slideshow = false) => {
    setStartSlideshow(slideshow)
    setViewing(idx)
  }
  const launchSlideshow = () => {
    if (shown.length === 0) return
    const firstPicked = choosing && chosen.size > 0 ? shown.findIndex((item) => chosen.has(item.id)) : 0
    openViewerAt(firstPicked >= 0 ? firstPicked : 0, true)
  }
  const openInImageTool = async (item: GalleryItem, loadedBlob?: Blob | null) => {
    if (!folder) return
    try {
      setBusy('Öffnet im Bild-Werkzeug …')
      const blob = loadedBlob ?? (await item.blob())
      const bytes = new Uint8Array(await blob.arrayBuffer())
      const mime = blob.type || mimeOf(item.name)
      const asset = addAsset({
        name: fileName(item),
        bytes,
        source: blob,
        mime,
        sizeBytes: bytes.byteLength,
        kind: 'image',
        audio: null,
        durationSeconds: null,
        origin: 'file',
      })
      setActiveAsset(asset.id)
      setGalleryEditLink({
        itemId: item.id,
        folderId: folder.id,
        folderKind: folder.kind,
        folderName: folder.name,
        name: item.name,
        assetId: asset.id,
        driveId: item.driveId,
      })
      setViewing(null)
      setStartSlideshow(false)
      setPanel('images')
    } catch {
      setNote('Das Bild liess sich nicht im Bild-Werkzeug öffnen.')
    } finally {
      setBusy(null)
    }
  }
  const toggle = (id: string) =>
    setChosen((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const stopChoosing = () => {
    setChoosing(false)
    setChosen(new Set())
    setAskingMany(false)
  }
  const zipChosen = async () => {
    setBusy('Packt die Bilder …')
    try {
      // One picture after the other: a folder of this device can hold thousands of full-size photos.
      const entries: { name: string; data: Uint8Array }[] = []
      for (const item of chosenItems) {
        entries.push({ name: fileName(item), data: new Uint8Array(await (await item.blob()).arrayBuffer()) })
        setBusy(`Packt die Bilder … ${entries.length} von ${chosenItems.length}`)
      }
      const zip = createZip(entries)
      saveBytes(new Blob([zip], { type: 'application/zip' }), `Galerie-${folder?.name ?? 'Bilder'}.zip`, 'application/zip')
      setNote(`${entries.length} Bilder als ZIP gespeichert.`)
    } catch {
      setNote('Die Bilder liessen sich nicht packen.')
    } finally {
      setBusy(null)
    }
  }
  /** The place out of every chosen photo; what has none stays as it is. */
  const forgetPlaces = async () => {
    if (!folder) return
    setBusy('Sieht die Fotos durch …')
    let cleaned = 0
    let failed = 0
    for (const item of chosenItems) {
      try {
        const blob = await item.blob()
        const bytes = new Uint8Array(await blob.arrayBuffer())
        const facts = photoFacts(bytes)
        if (!facts.place && !facts.placeName) continue
        const clean = new Blob([stripPhoto(bytes, 'place') as BlobPart], { type: blob.type || mimeOf(item.name) })
        await saveEditedToGallery(clean, item.name, 'replace', { itemId: item.id, folderId: folder.id, folderKind: folder.kind, folderName: folder.name, name: item.name, assetId: '', driveId: item.driveId })
        cleaned += 1
      } catch {
        failed += 1
      }
    }
    setBusy(null)
    setNote(`${cleaned === 0 && failed === 0 ? 'In keinem der gewählten Fotos steht ein Standort.' : `Standort aus ${cleaned} ${cleaned === 1 ? 'Foto' : 'Fotos'} entfernt.`}${failed ? ` Bei ${failed} ging es nicht.` : ''}`)
    stopChoosing()
    void reloadItems()
  }
  const moveChosen = async (target: string) => {
    const name = folders.find((entry) => entry.id === target)?.name ?? ''
    for (const item of chosenItems) await moveImage(item.id, target)
    setNote(`${chosenItems.length} ${chosenItems.length === 1 ? 'Bild' : 'Bilder'} nach „${name}“ verschoben.`)
    stopChoosing()
    void reloadItems()
  }
  const removeChosen = async () => {
    for (const item of chosenItems) await removeImage(item.id)
    setNote(`${chosenItems.length} ${chosenItems.length === 1 ? 'Bild' : 'Bilder'} gelöscht.`)
    stopChoosing()
    void reloadItems()
  }
  // „Weitere … zeigen“ presses itself when it comes near the screen: a gallery is scrolled, not clicked through.
  useEffect(() => {
    const node = moreRef.current
    if (!node) return undefined
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setLimit((count) => count + PAGE), { rootMargin: '900px' })
    observer.observe(node)
    return () => observer.disconnect()
  })
  const appCount = folders.filter((entry) => entry.kind === 'app').length
  const deviceCount = folders.length - appCount
  const GalleryArt = SCENES.gallery

  return (
    <div
      className="relative flex flex-col gap-[20px]"
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        // Not on to the window: its own handler refuses drops that miss a drop field.
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'copy'
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return
        event.preventDefault()
        event.stopPropagation()
        setDragging(false)
        void takeFiles(event.dataTransfer.files)
      }}
    >
      <input ref={filesInput} type="file" accept="image/*" multiple className="hidden" aria-hidden tabIndex={-1} onChange={(event) => (void takeFiles(event.target.files), (event.target.value = ''))} />
      <input
        ref={folderInput}
        type="file"
        multiple
        className="hidden"
        aria-hidden
        tabIndex={-1}
        {...({ webkitdirectory: '' } as object)}
        onChange={(event) => (void takeFolderFiles(event.target.files), (event.target.value = ''))}
      />
      {dragging ? (
        <div aria-hidden className="pointer-events-none absolute -inset-[8px] z-20 grid place-items-center rounded-card bg-panel-soft/85 ring-2 ring-inset ring-ink">
          <span className="rounded-pill bg-ink px-[16px] py-[8px] text-body font-semibold text-on-ink">
            Loslassen — die Bilder kommen nach „{folder && folder.kind === 'app' ? folder.name : 'Screenshots'}“
          </span>
        </div>
      ) : null}

      {/* -- head: what this is, and the two ways to fill it ------------------------ */}
      <header>
        <ToolHead
          panel="gallery"
          title="Galerie"
          line={
            <span data-gallery-state>
              {!linked
                ? 'Nur auf diesem Gerät — mit Google Drive steht dieselbe Galerie auf allen Geräten'
                : syncing.running
                  ? syncing.sending
                    ? `Schickt Bilder nach Drive … ${syncing.sending.done} von ${syncing.sending.of}`
                    : 'Gleicht mit Drive ab …'
                  : syncing.problem
                    ? `Drive: ${syncing.problem}`
                    : `Auf allen Geräten gleich, über Drive${syncing.at ? ` · abgeglichen um ${new Date(syncing.at).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })}` : ''}`}
              {deviceCount > 0 ? ` · ${deviceCount === 1 ? 'ein Ordner' : `${deviceCount} Ordner`} nur auf diesem Gerät` : ''}
            </span>
          }
          actions={
            <>
          {linked && syncing.wantsSignIn && !syncing.running ? (
            <Button size="sm" onClick={() => void connectDrive().then((ok) => ok && void reloadAll())}>
              Drive anmelden
            </Button>
          ) : null}
          <Button size="sm" variant="quiet" aria-label="Neu laden" data-gallery-reload disabled={reloading || syncing.running} onClick={() => void reloadAll()}>
            <Icon className={`size-[16px] ${reloading || syncing.running ? 'animate-spin motion-reduce:animate-none' : ''}`}>
              <path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3" />
            </Icon>
            <span className="max-sm:sr-only">Neu laden</span>
          </Button>
          <Button size="sm" aria-label="Ordner hinzufügen" onClick={() => void addFolder()}>
            <Icon>
              <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.5 1.5h4.5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
              <path d="M8 7v4M6 9h4" />
            </Icon>
            <span className="max-sm:hidden">Ordner hinzufügen</span>
            <span className="sm:hidden">Ordner</span>
          </Button>
          <Button size="sm" variant="quiet" aria-label="Bilder hinzufügen" onClick={() => filesInput.current?.click()}>
            <Icon>
              <rect x="2" y="3" width="12" height="10" rx="1.5" />
              <path d="M2 10.5l3.5-3.5 3 3 2-2 3.5 3.5" />
            </Icon>
            <span className="max-sm:hidden">Bilder hinzufügen</span>
            <span className="sm:hidden">Bilder</span>
          </Button>
          <MoreMenu>
            <MenuItem
              onClick={() => {
                setName('')
                setDialog('new')
              }}
            >
              Neuer leerer Ordner …
            </MenuItem>
            {folder && folder.id !== SCREENSHOTS ? (
              <div className="mt-[4px] flex flex-col gap-[2px] border-t border-line pt-[6px]">
                {folder.kind === 'app' ? (
                  <MenuItem
                    onClick={() => {
                      setName(folder.name)
                      setDialog('rename')
                    }}
                  >
                    Ordner umbenennen …
                  </MenuItem>
                ) : null}
                {folder.kind === 'app' ? (
                  <LockItem
                    locked={Boolean(folder.locked)}
                    onChange={(on) => {
                      setBusy(on ? 'Bilder werden verschlüsselt …' : 'Bilder werden entschlüsselt …')
                      void lockFolder(folder.id, on)
                        .catch((error) => setNote(error instanceof Error ? error.message : 'Das liess sich nicht ändern.'))
                        .then(reloadFolders)
                        .finally(() => setBusy(null))
                    }}
                  />
                ) : null}
                {folder.kind === 'device' ? <MenuItem onClick={() => void copyToGallery()}>In die Galerie übernehmen (alle Geräte)</MenuItem> : null}
                <MenuItem onClick={() => setDialog('remove')}>{folder.kind === 'device' ? 'Reiter entfernen …' : 'Ordner löschen …'}</MenuItem>
              </div>
            ) : null}
          </MoreMenu>
            </>
          }
        />
      </header>

      {/* -- the folders, each a tab ------------------------------------------------ */}
      <div role="tablist" aria-label="Ordner der Galerie" className="-mt-[4px] flex flex-wrap gap-[8px]">
        {folders.map((entry) => {
          const active = entry.id === folder?.id
          return (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCurrent(entry.id)}
              title={entry.kind === 'device' ? 'Ordner auf diesem Gerät — andere Geräte sehen ihn nicht. „Mehr“ → „In die Galerie übernehmen“ bringt ihn überallhin.' : undefined}
              className={`press inline-flex items-center gap-[8px] rounded-pill px-[14px] py-[7px] text-small transition-colors duration-[var(--dur-fast)] ${
                active ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft font-medium text-prose ring-1 ring-inset ring-line hover:bg-panel-mid hover:text-ink'
              }`}
            >
              <Icon className="size-[15px]">
                {entry.id === SCREENSHOTS ? (
                  <>
                    <path d="M2.5 5.5V4A1.5 1.5 0 0 1 4 2.5h1.5M10.5 2.5H12A1.5 1.5 0 0 1 13.5 4v1.5M13.5 10.5V12a1.5 1.5 0 0 1-1.5 1.5h-1.5M5.5 13.5H4A1.5 1.5 0 0 1 2.5 12v-1.5" />
                    <rect x="5.5" y="5.5" width="5" height="5" rx="1" />
                  </>
                ) : entry.kind === 'device' ? (
                  <>
                    <rect x="2.5" y="3" width="11" height="7.5" rx="1.2" />
                    <path d="M5.5 13h5M8 10.5V13" />
                  </>
                ) : (
                  <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.5 1.5h4.5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
                )}
              </Icon>
              {entry.name}
              {entry.locked ? <LockGlyph label="einzeln gesperrt" /> : null}
              {entry.kind === 'device' ? <span className={active ? 'opacity-80' : 'text-prose'}> · nur hier</span> : null}
            </button>
          )
        })}
      </div>

      {busy || note ? (
        <p role="status" className="m-0 text-small text-prose">
          {busy ?? note}
        </p>
      ) : null}

      {folder?.closed ? (
        <div className="flex flex-col items-center gap-[10px]" data-gallery-closed>
          <p className="m-0 text-body text-ink">Dieser Ordner ist einzeln gesperrt.</p>
          <PrivateEntry />
        </div>
      ) : locked && folder ? (
        <div className="flex flex-col items-start gap-[8px]">
          <p className="m-0 text-body text-prose">Der Browser hat die Erlaubnis für „{folder.name}“ vergessen.</p>
          <Button
            size="sm"
            onClick={async () => {
              if (await folderReadable(folder, true)) void reloadItems()
            }}
          >
            „{folder.name}“ wieder öffnen
          </Button>
        </div>
      ) : items === null ? (
        <p role="status" className="m-0 text-small text-prose">
          Lädt …
        </p>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-start gap-[14px] rounded-card bg-panel-soft p-[20px] sm:flex-row sm:items-center sm:gap-[24px] sm:p-[28px]">
          <span className="h-[90px] w-[160px] shrink-0" aria-hidden>
            <GalleryArt />
          </span>
          <div className="flex min-w-0 flex-col gap-[10px]">
            <p className="m-0 max-w-[60ch] text-body text-prose">
              {folder?.id === SCREENSHOTS
                ? 'Noch nichts aufgenommen. Im Leser nimmt „Bild“ einen Ausschnitt auf, „Ganze Seite“ die ganze Seite — beides landet hier. Mit „Ordner hinzufügen“ liest die Galerie auch Ordner dieses Geräts.'
                : folder?.kind === 'device'
                  ? 'In diesem Ordner liegen keine Bilder.'
                  : 'Dieser Ordner ist leer. „Bilder hinzufügen“ legt Bilder hier hinein, und aus dem Betrachter lassen sich Bilder hierher verschieben.'}
            </p>
            {folder?.kind === 'app' ? <p className="m-0 text-small text-prose">Oder ziehen Sie Bilder einfach auf diese Seite.</p> : null}
          </div>
        </div>
      ) : (
        <>
          {/* -- find, order, size, choose ---------------------------------------- */}
          <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[8px] text-small">
            <span className="value text-prose">
              {needle || onlyFavorites ? `${shown.length} von ${items.length.toLocaleString('de-DE')}` : items.length.toLocaleString('de-DE')} {items.length === 1 ? 'Bild' : 'Bilder'}
            </span>
            <button
              type="button"
              data-gallery-filter="favorites"
              aria-pressed={onlyFavorites}
              onClick={() => setOnlyFavorites((on) => !on)}
              className={`press inline-flex items-center gap-[6px] rounded-pill px-[11px] py-[5px] text-small transition-colors duration-[var(--dur-fast)] ${
                onlyFavorites
                  ? 'bg-ink font-semibold text-on-ink'
                  : 'bg-raised font-medium text-prose ring-1 ring-inset ring-line hover:bg-panel-soft hover:text-ink'
              }`}
            >
              <StarIcon filled={onlyFavorites || favoriteCount > 0} className={`size-[14px] ${onlyFavorites ? '' : favoriteCount > 0 ? 'text-amber-500' : ''}`} />
              <span>Favoriten</span>
              <span className={`value ${onlyFavorites ? 'opacity-85' : 'text-muted'}`}>{favoriteCount}</span>
            </button>
            {items.length > 6 ? (
              <TextInput
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Nach Namen suchen"
                aria-label="Bilder nach Namen suchen"
                className="h-[36px] w-full max-w-[280px] py-[6px] font-sans sm:w-[240px]"
              />
            ) : null}
            <span className="ml-auto flex flex-wrap items-center gap-[8px]">
              {folder?.kind === 'app' ? (
                <span role="radiogroup" aria-label="Ordnung" className="inline-flex rounded-nav bg-raised p-[3px] ring-1 ring-inset ring-line">
                  {(
                    [
                      ['new', 'Neueste', 'Neu'],
                      ['old', 'Älteste', 'Alt'],
                      ['name', 'Name', 'Name'],
                    ] as [LookSort, string, string][]
                  ).map(([value, label, short]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={look.sort === value}
                      onClick={() => changeLook({ sort: value })}
                      aria-label={label}
                      className={`press rounded-[7px] px-[10px] py-[4px] ${look.sort === value ? 'bg-ink font-semibold text-on-ink' : 'text-prose hover:bg-panel-soft hover:text-ink'}`}
                    >
                      <span className="max-sm:hidden">{label}</span>
                      <span className="sm:hidden">{short}</span>
                    </button>
                  ))}
                </span>
              ) : null}
              <span role="radiogroup" aria-label="Ansicht" className="inline-flex rounded-nav bg-raised p-[3px] ring-1 ring-inset ring-line" data-gallery-mode>
                {(
                  [
                    ['reihen', 'Reihen'],
                    ['raster', 'Raster'],
                    ['liste', 'Liste'],
                  ] as [LookMode, string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={look.mode === value}
                    aria-label={label}
                    title={label}
                    onClick={() => changeLook({ mode: value })}
                    className={`press grid h-[28px] w-[34px] place-items-center rounded-[7px] ${look.mode === value ? 'bg-ink text-on-ink' : 'text-prose hover:bg-panel-soft hover:text-ink'}`}
                  >
                    <Icon className="size-[15px]">
                      {value === 'reihen' ? (
                        <>
                          <rect x="2" y="2.5" width="7" height="5" rx="1" />
                          <rect x="10.5" y="2.5" width="3.5" height="5" rx="1" />
                          <rect x="2" y="9" width="4" height="4.5" rx="1" />
                          <rect x="7.5" y="9" width="6.5" height="4.5" rx="1" />
                        </>
                      ) : value === 'raster' ? (
                        <>
                          <rect x="2" y="2" width="3.4" height="3.4" rx="0.8" />
                          <rect x="6.3" y="2" width="3.4" height="3.4" rx="0.8" />
                          <rect x="10.6" y="2" width="3.4" height="3.4" rx="0.8" />
                          <rect x="2" y="6.3" width="3.4" height="3.4" rx="0.8" />
                          <rect x="6.3" y="6.3" width="3.4" height="3.4" rx="0.8" />
                          <rect x="10.6" y="6.3" width="3.4" height="3.4" rx="0.8" />
                          <rect x="2" y="10.6" width="3.4" height="3.4" rx="0.8" />
                          <rect x="6.3" y="10.6" width="3.4" height="3.4" rx="0.8" />
                        </>
                      ) : (
                        <>
                          <rect x="2" y="2.5" width="3" height="3" rx="0.8" />
                          <path d="M7 4h7" />
                          <rect x="2" y="6.5" width="3" height="3" rx="0.8" />
                          <path d="M7 8h7" />
                          <rect x="2" y="10.5" width="3" height="3" rx="0.8" />
                          <path d="M7 12h7" />
                        </>
                      )}
                    </Icon>
                  </button>
                ))}
              </span>
              {look.mode !== 'liste' ? (
              <span role="radiogroup" aria-label="Grösse" className="inline-flex rounded-nav bg-raised p-[3px] ring-1 ring-inset ring-line">
                {(['klein', 'gross'] as LookSize[]).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={look.size === value}
                    aria-label={value === 'klein' ? 'Kleine Bilder' : 'Grosse Bilder'}
                    title={value === 'klein' ? 'Kleine Bilder' : 'Grosse Bilder'}
                    onClick={() => changeLook({ size: value })}
                    className={`press grid h-[28px] w-[34px] place-items-center rounded-[7px] ${look.size === value ? 'bg-ink text-on-ink' : 'text-prose hover:bg-panel-soft hover:text-ink'}`}
                  >
                    <Icon className="size-[15px]">
                      {value === 'klein' ? (
                        <>
                          <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
                          <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
                          <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
                          <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
                        </>
                      ) : (
                        <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" />
                      )}
                    </Icon>
                  </button>
                ))}
              </span>
              ) : null}
              <Button size="sm" variant="quiet" data-gallery-slideshow disabled={shown.length === 0} onClick={launchSlideshow}>
                <Icon className="size-[14px]">
                  <path d="M5 3.5l7.5 4.5L5 12.5z" />
                </Icon>
                <span className="max-sm:sr-only">Diashow</span>
              </Button>
              <Button size="sm" variant={choosing ? 'primary' : 'quiet'} aria-pressed={choosing} onClick={() => (choosing ? stopChoosing() : setChoosing(true))}>
                {choosing ? 'Fertig' : 'Auswählen'}
              </Button>
            </span>
          </div>

          {shown.length === 0 ? (
            onlyFavorites && !needle ? (
              <div className="flex flex-col items-start gap-[10px] rounded-card bg-panel-soft p-[18px]">
                <p className="m-0 text-body text-prose">
                  In „{folder?.name ?? 'diesem Ordner'}“ gibt es noch keine Favoriten. Markieren Sie Bilder mit dem Stern, damit sie hier erscheinen.
                </p>
                <Button size="sm" variant="quiet" onClick={() => setOnlyFavorites(false)}>
                  Alle Bilder zeigen
                </Button>
              </div>
            ) : (
              <p className="m-0 text-body text-prose">{onlyFavorites ? 'Kein Favorit heisst so.' : 'Kein Bild heisst so.'}</p>
            )
          ) : (
            <div className="flex flex-col gap-[20px]">
              {groups.map((group, groupIndex) => {
                const before = groups.slice(0, groupIndex).reduce((sum, entry) => sum + entry.items.length, 0)
                const tileStar = (item: GalleryItem, fav: boolean) => (
                  <span
                    role="button"
                    tabIndex={0}
                    data-gallery-favorite
                    aria-pressed={fav}
                    aria-label={fav ? 'Aus Favoriten entfernen' : 'Als Favorit markieren'}
                    title={fav ? 'Aus Favoriten entfernen' : 'Als Favorit markieren'}
                    onClick={(event) => {
                      event.stopPropagation()
                      toggleGalleryFavorite(favoriteTargetOf(item, folder))
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' && event.key !== ' ') return
                      event.preventDefault()
                      event.stopPropagation()
                      toggleGalleryFavorite(favoriteTargetOf(item, folder))
                    }}
                    className={`press absolute left-[8px] top-[8px] z-[1] grid size-[28px] cursor-pointer place-items-center rounded-pill transition-opacity duration-[var(--dur-fast)] ${
                      fav
                        ? 'bg-black/60 text-amber-300 opacity-95 hover:bg-black/75'
                        : 'bg-black/45 text-white/90 opacity-0 hover:bg-black/65 hover:text-white group-hover/tile:opacity-100 group-focus-within/tile:opacity-100 focus-visible:opacity-100'
                    }`}
                  >
                    <StarIcon filled={fav} className="size-[14px]" />
                  </span>
                )
                return (
                  <section key={`${group.label}-${groupIndex}`} aria-label={group.label || undefined} className="flex flex-col gap-[10px]">
                    {group.label && groups.length > 1 ? (
                      <h3 className="m-0 flex items-baseline gap-[8px] text-body font-semibold text-ink">
                        {group.label}
                        <span className="value text-small font-normal text-muted">{group.items.length}</span>
                      </h3>
                    ) : null}
                    {look.mode === 'liste' ? (
                      <ul className="m-0 flex max-w-none list-none flex-col p-0" data-gallery-list>
                        {group.items.map((item, index) => {
                          const open = () => (choosing ? toggle(item.id) : openViewerAt(before + index))
                          const picked = choosing && chosen.has(item.id)
                          const fav = isFav(item)
                          return (
                            <li key={item.id} className="cv-row group/tile flex max-w-none items-center gap-[12px] border-b border-line py-[8px] last:border-b-0">
                              <span className="size-[52px] shrink-0">
                                <GalleryThumb item={item} flow quiet selected={picked} onRatio={remeasure} onOpen={open} />
                              </span>
                              <button type="button" onClick={open} aria-pressed={choosing ? picked : undefined} className="press flex min-w-0 flex-1 flex-col items-start rounded-nav px-[4px] py-[2px] text-left hover:bg-panel-soft">
                                <span className="w-full truncate text-body text-ink">{item.name.split('/').pop()}</span>
                                <span className="value w-full truncate text-small text-prose">
                                  {[item.width && item.height ? `${item.width} × ${item.height}` : '', item.from ? `aus ${item.from}` : '', item.remote ? 'in Drive' : ''].filter(Boolean).join(' · ')}
                                </span>
                              </button>
                              <span
                                role="button"
                                tabIndex={0}
                                data-gallery-favorite
                                aria-pressed={fav}
                                aria-label={fav ? 'Aus Favoriten entfernen' : 'Als Favorit markieren'}
                                title={fav ? 'Aus Favoriten entfernen' : 'Als Favorit markieren'}
                                onClick={(event) => {
                                  event.stopPropagation()
                                  toggleGalleryFavorite(favoriteTargetOf(item, folder))
                                }}
                                onKeyDown={(event) => {
                                  if (event.key !== 'Enter' && event.key !== ' ') return
                                  event.preventDefault()
                                  event.stopPropagation()
                                  toggleGalleryFavorite(favoriteTargetOf(item, folder))
                                }}
                                className={`press grid size-[32px] shrink-0 cursor-pointer place-items-center rounded-nav transition-opacity duration-[var(--dur-fast)] ${
                                  fav
                                    ? 'text-amber-500 opacity-100 hover:bg-panel-soft'
                                    : 'text-muted opacity-0 hover:bg-panel-soft hover:text-ink group-hover/tile:opacity-100 group-focus-within/tile:opacity-100 focus-visible:opacity-100'
                                }`}
                              >
                                <StarIcon filled={fav} className="size-[16px]" />
                              </span>
                            </li>
                          )
                        })}
                      </ul>
                    ) : look.mode === 'raster' ? (
                      <ul
                        className="m-0 grid max-w-none list-none gap-[6px] p-0"
                        style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${look.size === 'gross' ? (phone ? 150 : 220) : phone ? 96 : 140}px, 1fr))` }}
                        data-gallery-grid
                      >
                        {group.items.map((item, index) => {
                          const fav = isFav(item)
                          return (
                            <li key={item.id} className="group/tile relative aspect-square max-w-none">
                              <GalleryThumb
                                item={item}
                                flow
                                selected={choosing && chosen.has(item.id)}
                                label={choosing ? `${item.name} ${chosen.has(item.id) ? 'abwählen' : 'auswählen'}` : undefined}
                                onRatio={remeasure}
                                onOpen={() => (choosing ? toggle(item.id) : openViewerAt(before + index))}
                              />
                              {tileStar(item, fav)}
                            </li>
                          )
                        })}
                      </ul>
                    ) : (
                    /* Rows that keep each picture's form: a tile grows with its width, the last row does not stretch. */
                    <ul className="m-0 flex max-w-none list-none flex-wrap gap-[8px] p-0">
                      {group.items.map((item, index) => {
                        const ratio = Math.min(2.4, Math.max(0.45, ratioOf(item) ?? 0.75))
                        const fav = isFav(item)
                        return (
                          <li
                            key={item.id}
                            className="group/tile relative max-w-none"
                            style={{ flexGrow: ratio, flexBasis: `${Math.round(ratio * rowHeight)}px`, height: rowHeight, minWidth: 0 }}
                          >
                            <GalleryThumb
                              item={item}
                              flow
                              selected={choosing && chosen.has(item.id)}
                              label={choosing ? `${item.name} ${chosen.has(item.id) ? 'abwählen' : 'auswählen'}` : undefined}
                              onRatio={remeasure}
                              onOpen={() => (choosing ? toggle(item.id) : openViewerAt(before + index))}
                            />
                            {tileStar(item, fav)}
                          </li>
                        )
                      })}
                      <li aria-hidden className="max-w-none" style={{ flexGrow: 1000, flexBasis: 0, height: 0 }} />
                    </ul>
                    )}
                  </section>
                )
              })}
              {shown.length > limit ? (
                <div ref={moreRef} className="flex justify-center">
                  <Button size="sm" variant="quiet" onClick={() => setLimit((count) => count + PAGE)}>
                    Weitere {Math.min(PAGE, shown.length - limit)} von {(shown.length - limit).toLocaleString('de-DE')} zeigen
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </>
      )}

      {/* -- what to do with the chosen ones --------------------------------------- */}
      {choosing ? (
        <div className="dock sticky bottom-[12px] z-10 flex flex-wrap items-center gap-[8px] self-center rounded-card bg-raised px-[14px] py-[10px] text-small shadow-[var(--shadow-lift)] ring-1 ring-inset ring-line">
          <span className="font-semibold text-ink">{chosen.size === 0 ? 'Bilder antippen, um sie zu wählen' : `${chosen.size} ausgewählt`}</span>
          <Button size="sm" variant="ghost" onClick={() => setChosen(chosen.size === shown.length ? new Set() : new Set(shown.map((item) => item.id)))}>
            {chosen.size === shown.length ? 'Keine' : 'Alle'}
          </Button>
          {chosen.size > 0 ? (
            <>
              {chosenItems.length === 1 ? (
                <Button size="sm" variant="quiet" data-gallery-edit onClick={() => void openInImageTool(chosenItems[0])}>
                  Im Bild-Werkzeug öffnen
                </Button>
              ) : null}
              <Button size="sm" variant="quiet" onClick={() => void zipChosen()}>
                Als ZIP speichern
              </Button>
              {editable ? (
                <Button size="sm" variant="quiet" data-gallery-forget-places onClick={() => void forgetPlaces()}>
                  Standort entfernen
                </Button>
              ) : null}
              {editable && folders.some((entry) => entry.kind === 'app' && entry.id !== folder?.id) ? (
                <Select
                  aria-label="Ausgewählte verschieben"
                  value=""
                  onChange={(event) => event.target.value && void moveChosen(event.target.value)}
                  className="w-auto! py-[7px] text-small"
                >
                  <option value="">Verschieben nach …</option>
                  {folders
                    .filter((entry) => entry.kind === 'app' && entry.id !== folder?.id)
                    .map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name}
                      </option>
                    ))}
                </Select>
              ) : null}
              {editable ? (
                askingMany ? (
                  <>
                    <Button size="sm" onClick={() => void removeChosen()}>
                      {chosen.size} wirklich löschen
                    </Button>
                    <Button size="sm" variant="quiet" onClick={() => setAskingMany(false)}>
                      Behalten
                    </Button>
                  </>
                ) : (
                  <Button size="sm" variant="quiet" onClick={() => setAskingMany(true)}>
                    Löschen …
                  </Button>
                )
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}

      {viewing !== null && shown.length > 0 && folder ? (
        <Viewer
          items={shown}
          index={Math.min(viewing, shown.length - 1)}
          folders={folders}
          folder={folder}
          initialSlideshow={startSlideshow}
          onIndex={setViewing}
          onClose={() => (setViewing(null), setStartSlideshow(false))}
          onChanged={() => void reloadItems()}
          onNote={setNote}
          onOpenEditor={(item, loadedBlob) => openInImageTool(item, loadedBlob)}
        />
      ) : null}

      <Dialog open={dialog === 'new' || dialog === 'rename'} onClose={() => setDialog(null)} title={dialog === 'rename' ? 'Ordner umbenennen' : 'Neuer Ordner'} size="md">
        <form
          className="flex flex-col gap-[16px]"
          onSubmit={(event) => {
            event.preventDefault()
            void confirmName()
          }}
        >
          <TextInput value={name} onChange={(event) => setName(event.target.value)} aria-label="Name des Ordners" placeholder="Name" maxLength={60} autoFocus className="font-sans" />
          <div className="flex gap-[8px]">
            <Button type="submit" disabled={!name.trim()}>
              {dialog === 'rename' ? 'Umbenennen' : 'Anlegen'}
            </Button>
            <Button type="button" variant="quiet" onClick={() => setDialog(null)}>
              Abbrechen
            </Button>
          </div>
        </form>
      </Dialog>
      <Dialog open={dialog === 'remove'} onClose={() => setDialog(null)} title={folder?.kind === 'device' ? 'Reiter entfernen' : 'Ordner löschen'} size="md">
        <div className="flex flex-col gap-[16px]">
          <p className="m-0 text-body text-prose">
            {folder?.kind === 'device'
              ? `Der Reiter „${folder?.name}“ verschwindet. Die Dateien im Ordner auf dem Gerät bleiben, wo sie sind.`
              : `Der Ordner „${folder?.name}“ und alle Bilder darin werden gelöscht. Das lässt sich nicht zurücknehmen.`}
          </p>
          <div className="flex gap-[8px]">
            <Button onClick={() => void dropFolder()}>{folder?.kind === 'device' ? 'Reiter entfernen' : 'Endgültig löschen'}</Button>
            <Button variant="quiet" onClick={() => setDialog(null)}>
              Behalten
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  )
}
