/**
 * One picture of the gallery, large (new in 1.3.17: „wenn man in der Galerie Sachen öffnet, sollen die Fenster alle
 * schön aussehen im neuen Design und responsive“).
 *
 * The stage stays dark in both themes, as the reader's does; what floats over it is the page's own paper and ink, in
 * capsules with the one shadow of what floats: at the top the way out with the picture's name, and what is switched;
 * at the foot the pictures around this one and what can be done with it. What needs a choice — where to, really
 * delete, the rest on a phone — opens right above the bar, never in a list box of the browser's. A tap (or a running
 * slideshow) takes all of it away.
 *
 * The picture keeps clear of what floats (`FREE`): its box is the room between the bars, so nothing of it is ever
 * covered, and a picture drawn larger can be moved until each edge stands in that room.
 */

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import {
  clampGalleryPan,
  clampGalleryZoom,
  createFolder,
  DEFAULT_SLIDESHOW_SECONDS,
  formatGalleryZoom,
  isGalleryFavorite,
  moveImage,
  nextSlideshowIndex,
  pinchGalleryTransform,
  removeImage,
  saveEditedToGallery,
  SCREENSHOTS,
  SLIDESHOW_SECONDS,
  stepGalleryZoom,
  toggleDoubleTapZoom,
  toggleGalleryFavorite,
  useGalleryMeta,
  zoomAroundPoint,
  type GalleryFolder,
  type GalleryItem,
  type GalleryMetaTarget,
  type GalleryViewTransform,
  type SlideshowSeconds,
} from '../lib/gallery'
import { useCoversPage } from '../lib/pageRest'
import { saveBytes } from '../lib/download'
import { connectDrive, driveLinked, saveResultToDrive, useDrive } from '../lib/googleDrive'
import { haptic } from '../lib/haptics'
import { later } from '../lib/later'
import { photoFacts, placeText, stripPhoto, type PhotoFacts } from '../lib/photoPrivacy'
import { shapeFor } from '../lib/shapes'
import { BULK_GLYPHS, type BulkDone } from './BulkEdit'
import { GalleryThumb, useObjectUrl } from './GalleryThumb'
import { ShapeLoader, ShapeMark } from './ShapeArt'
import { Button, TextInput } from './ui/primitives'

const ReadTextDialog = later<{ blob: Blob | null; name: string; onClose: () => void }>(() => import('./ReadText').then((module) => module.ReadTextDialog))
const CoverTarget = later<{ item: GalleryItem; open: boolean; onClose: () => void; onDone: (done: BulkDone) => void }>(() => import('./GalleryPicker').then((module) => module.CoverTarget))

/* -- What the page and the viewer share ----------------------------------------------------------------------- */

export const mimeOf = (name: string) => (/\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : /\.gif$/i.test(name) ? 'image/gif' : 'image/jpeg')
export const fileName = (item: GalleryItem) => {
  const base = item.name.split('/').pop() ?? item.name
  return /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(base) ? base : `${base}.png`
}

export const favoriteTargetOf = (item: GalleryItem, folder: GalleryFolder | null): GalleryMetaTarget => ({
  id: item.id,
  driveId: item.driveId,
  name: item.name,
  folderId: folder?.id,
  folderKind: folder?.kind,
  folderName: folder?.name,
})

/** The place out of a photo of the gallery; false when none stands in it. */
export async function withoutPlace(item: GalleryItem, folder: GalleryFolder, blob: Blob): Promise<Blob | null> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const facts = photoFacts(bytes)
  if (!facts.place && !facts.placeName) return null
  const clean = new Blob([stripPhoto(bytes, 'place') as BlobPart], { type: blob.type || mimeOf(item.name) })
  if (folder.kind === 'app') {
    await saveEditedToGallery(clean, item.name, 'replace', { itemId: item.id, folderId: folder.id, folderKind: folder.kind, folderName: folder.name, name: item.name, assetId: '', driveId: item.driveId })
  }
  return clean
}

export function Icon({ children, className = 'size-[16px]' }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  )
}

export function FavoriteIcon({ filled, className = 'size-[15px]' }: { filled: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={`shrink-0 ${className}`} fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M8 2.2l1.75 3.55 3.92.57-2.83 2.76.67 3.9L8 11.14 4.49 12.98l.67-3.9-2.83-2.76 3.92-.57z" />
    </svg>
  )
}

export function usePhone(): boolean {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640)
  useEffect(() => {
    const onResize = () => setPhone(window.innerWidth < 640)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return phone
}

/** Folders to choose from, side by side, and a new one: where pictures are moved or copied to. */
export function FolderChoice({ folders, onPick }: { folders: GalleryFolder[]; onPick: (folder: GalleryFolder) => void | Promise<void> }) {
  const [making, setMaking] = useState(folders.length === 0)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const pick = async (work: () => Promise<GalleryFolder>) => {
    setBusy(true)
    try {
      haptic('tick')
      await onPick(await work())
    } finally {
      setBusy(false)
    }
  }
  const pill = 'press inline-flex min-h-[40px] max-w-full items-center gap-[8px] rounded-pill px-[14px] text-small text-ink ring-1 ring-inset ring-rule hover:bg-panel-soft disabled:opacity-40'
  return (
    <div className="flex flex-col gap-[10px]" data-folder-choice>
      {folders.length > 0 ? (
        <div className="flex flex-wrap gap-[8px]">
          {folders.map((folder) => (
            <button key={folder.id} type="button" disabled={busy} className={pill} onClick={() => void pick(() => Promise.resolve(folder))}>
              <ShapeMark shape={shapeFor(folder.name)} tint="bg-ink" className="size-[11px]" />
              <span className="truncate">{folder.name}</span>
            </button>
          ))}
          {making ? null : (
            <button type="button" disabled={busy} className={`${pill} font-semibold`} onClick={() => setMaking(true)}>
              <Icon className="size-[13px]">
                <path d="M8 3v10M3 8h10" />
              </Icon>
              Neuer Ordner
            </button>
          )}
        </div>
      ) : null}
      {making ? (
        <form
          className="rise flex max-w-[420px] gap-[8px]"
          onSubmit={(event) => {
            event.preventDefault()
            if (name.trim()) void pick(() => createFolder(name.trim()))
          }}
        >
          <TextInput aria-label="Name des neuen Ordners" placeholder="Name des neuen Ordners" value={name} maxLength={60} autoFocus onChange={(event) => setName(event.target.value)} className="min-w-0 flex-1 font-sans" enterKeyHint="done" />
          <Button size="sm" type="submit" disabled={busy || !name.trim()}>
            Anlegen
          </Button>
        </form>
      ) : null}
    </div>
  )
}

/* -- What is known of a picture --------------------------------------------------------------------------------- */

const TIME = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const INFO_KEY = 'sondra:galerie:infos'
const SLIDESHOW_KEY = 'sondra:galerie:diashow'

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
  const sub = (blob?.type || mimeOf(name)).split('/')[1] ?? ''
  return sub ? sub.replace('jpeg', 'JPEG').replace(/^png$/, 'PNG').replace(/^webp$/, 'WebP').replace(/^gif$/, 'GIF').replace(/^avif$/, 'AVIF').replace(/^bmp$/, 'BMP') : 'Bild'
}

/** Beside the picture on a wide screen, a sheet from below on a phone. */
function FileInfo({ item, folder, blob, width, height, facts, onForgetPlace, onClose }: { item: GalleryItem; folder: GalleryFolder; blob: Blob | null; width?: number; height?: number; facts: PhotoFacts | null; onForgetPlace: () => void; onClose: () => void }) {
  const parts = item.name.split('/')
  const where =
    folder.kind === 'device'
      ? `Ordner „${folder.name}“ auf diesem Gerät${parts.length > 1 ? ` · ${parts.slice(0, -1).join(' / ')}` : ''}`
      : item.driveId
        ? `Google Drive · Sondra/Dateien/Bilder${folder.id === SCREENSHOTS ? '' : `/${folder.name}`} — auf allen Geräten`
        : 'Nur auf diesem Gerät'
  // `value`: what a machine wrote down stands in Courier.
  const rows: { label: string; text: ReactNode; value?: boolean }[] = [
    { label: 'Name', text: <span className="break-all">{parts[parts.length - 1]}</span>, value: true },
    { label: 'Ordner', text: folder.name },
    { label: folder.kind === 'device' ? 'Geändert' : 'Hinzugefügt', text: item.createdAt ? TIME.format(item.createdAt) : 'unbekannt', value: true },
    { label: 'Abmessungen', text: width && height ? `${width} × ${height} Pixel` : 'wird gemessen …', value: true },
    { label: 'Grösse', text: blob ? bytesText(blob.size) : item.remote ? 'liegt in Drive, noch nicht geholt' : '…', value: true },
    { label: 'Art', text: typeText(blob, item.name) },
    { label: 'Liegt', text: where },
    ...(item.from ? [{ label: 'Aus', text: item.from }] : []),
    ...(facts?.taken ? [{ label: 'Aufgenommen', text: facts.taken, value: true }] : []),
    ...(facts?.camera ? [{ label: 'Kamera', text: facts.camera, value: true }] : []),
    ...(facts?.place || facts?.placeName ? [{ label: 'Standort', text: [facts.placeName, facts.place ? placeText(facts.place) : null].filter(Boolean).join(' · '), value: true }] : []),
  ]
  return (
    <aside
      aria-label="Infos zur Datei"
      data-gallery-info
      className="sheet absolute z-30 flex flex-col overflow-hidden bg-canvas text-ink shadow-[var(--shadow-lift)] ring-1 ring-rule max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[72dvh] max-sm:rounded-t-[20px] sm:right-[max(12px,var(--edge-right))] sm:top-[calc(max(12px,var(--edge-top))+60px)] sm:max-h-[calc(100dvh-var(--edge-top)-var(--edge-bottom)-184px)] sm:w-[320px] sm:rounded-card [@media(max-height:540px)]:sm:max-h-[calc(100dvh-var(--edge-top)-var(--edge-bottom)-84px)]"
    >
      <span aria-hidden className="mx-auto mt-[8px] h-[4px] w-[36px] shrink-0 rounded-pill bg-rule sm:hidden" />
      <div className="flex shrink-0 items-center justify-between gap-[8px] px-[18px] pb-[8px] pt-[12px] sm:pt-[14px]">
        <h3 className="m-0 flex items-center gap-[10px] text-body font-semibold text-ink">
          <ShapeMark shape="clover" tint="bg-ink" className="size-[14px]" />
          Infos
        </h3>
        <button type="button" onClick={onClose} aria-label="Infos ausblenden" className="press icon-shape grid size-[34px] shrink-0 place-items-center text-prose hover:text-ink">
          <Icon className="size-[15px]">
            <path d="M4 4l8 8M12 4l-8 8" />
          </Icon>
        </button>
      </div>
      <div className="min-h-0 overflow-y-auto px-[18px] pb-[max(18px,var(--edge-bottom))]">
        <dl className="m-0 flex flex-col text-small">
          {rows.map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-[16px] border-b border-line py-[9px] last:border-b-0">
              <dt className="shrink-0 text-prose">{row.label}</dt>
              <dd className={`m-0 min-w-0 text-right text-ink ${row.value ? 'value' : ''}`}>{row.text}</dd>
            </div>
          ))}
        </dl>
        {facts?.place || facts?.placeName ? (
          <div className="mt-[14px] flex flex-col gap-[10px] rounded-card bg-panel-soft p-[14px] text-small" data-gallery-place>
            <p className="m-0 flex max-w-none items-start gap-[10px] text-prose">
              <Icon className="mt-[2px] size-[16px] text-ink">
                <path d="M8 14s4-3.7 4-6.9a4 4 0 10-8 0C4 10.3 8 14 8 14zM8 8.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" />
              </Icon>
              <span>
                Wer dieses Foto bekommt, sieht, wo es gemacht wurde.
                {folder.kind === 'device' ? '' : item.driveId ? ' Die Fassung mit Standort geht danach in den Papierkorb von Drive.' : ''}
              </span>
            </p>
            <Button size="sm" className="self-start" onClick={onForgetPlace}>
              {folder.kind === 'device' ? 'Ohne Standort speichern' : 'Standort entfernen'}
            </Button>
          </div>
        ) : null}
      </div>
    </aside>
  )
}

/* -- The pictures around this one ---------------------------------------------------------------------------------- */

function Strip({ items, index, onIndex, room }: { items: GalleryItem[]; index: number; onIndex: (index: number) => void; room: number }) {
  // As many as fit, the open one in the middle where it can be: nothing to swipe through sideways.
  const count = Math.min(items.length, Math.max(5, Math.min(15, Math.floor((room - 30) / 48))) | 1)
  const first = Math.max(0, Math.min(items.length - count, index - (count >> 1)))
  return (
    <div role="group" aria-label="Weitere Bilder" className="pointer-events-auto flex max-w-full gap-[4px] rounded-card bg-canvas p-[5px] shadow-[var(--shadow-lift)] ring-1 ring-rule [@media(max-height:540px)]:hidden" data-gallery-strip>
      {items.slice(first, first + count).map((item, offset) => {
        const at = first + offset
        const here = at === index
        return (
          <span key={item.id} className={`relative size-[44px] min-w-0 shrink rounded-[11px] ${here ? 'ring-[2.5px] ring-ink ring-offset-1 ring-offset-canvas' : 'opacity-75 hover:opacity-100'}`}>
            <GalleryThumb item={item} flow bare label={`Zu Bild ${at + 1}: ${item.name.split('/').pop()}`} current={here} onOpen={() => onIndex(at)} />
          </span>
        )
      })}
    </div>
  )
}

/* -- The viewer --------------------------------------------------------------------------------------------------------- */

const CAPSULE = 'pointer-events-auto rounded-pill bg-canvas text-ink shadow-[var(--shadow-lift)] ring-1 ring-rule'
/** One switch at the top: its sign, and its name where there is room. */
const SWITCH = 'press flex h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-[7px] rounded-pill px-[10px] text-small font-semibold disabled:opacity-35'
/** The room the picture has while the bars are there. */
const FREE =
  'left-[max(12px,var(--edge-left))] right-[max(12px,var(--edge-right))] top-[calc(max(12px,var(--edge-top))+58px)] bottom-[calc(max(12px,var(--edge-bottom))+132px)] [@media(max-height:540px)]:top-[calc(max(8px,var(--edge-top))+52px)] [@media(max-height:540px)]:bottom-[calc(max(8px,var(--edge-bottom))+72px)] lg:[@media(max-height:540px)]:bottom-[calc(max(8px,var(--edge-bottom))+58px)]'
/** A running slideshow without a hand on the mouse is only the pictures. */
const QUIET_AFTER = 2600

interface Act {
  id: string
  label: string
  title?: string
  glyph: ReactNode
  run: () => void
  off?: boolean
  on?: boolean
  attr?: string
}

export function GalleryViewer({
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
  /** A line on the page behind, for when the viewer has closed; null takes it back. */
  onNote: (text: string | null) => void
  onOpenEditor: (item: GalleryItem, blob: Blob) => Promise<void>
}) {
  useCoversPage()
  const item = items[index]
  const meta = useGalleryMeta()
  const linked = useDrive((drive) => driveLinked(drive))
  const phone = usePhone()
  const [blob, setBlob] = useState<Blob | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  /** What is open over the bar at the foot. */
  const [panel, setPanel] = useState<'move' | 'remove' | 'more' | null>(null)
  const [covering, setCovering] = useState(false)
  const [openingEditor, setOpeningEditor] = useState(false)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  /** What was done, said over the picture, with the way back where there is one. */
  const [said, setSaid] = useState<BulkDone | null>(null)
  /** What the file says besides the picture; read once the picture is here. */
  const [facts, setFacts] = useState<PhotoFacts | null>(null)
  const [reading, setReading] = useState<Blob | null>(null)
  /** The capsules around the picture; a tap or a running slideshow takes them away. */
  const [chrome, setChrome] = useState(true)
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
  useEffect(() => {
    if (!said) return undefined
    const timer = window.setTimeout(() => setSaid(null), said.undo ? 10_000 : 6_000)
    return () => window.clearTimeout(timer)
  }, [said])
  /** Slideshow state: off, playing, or paused; speed remembered on this device. */
  const [slideshow, setSlideshow] = useState<'off' | 'playing' | 'paused'>(() => (initialSlideshow && items.length > 1 ? 'playing' : 'off'))
  const [slideshowSeconds, setSlideshowSeconds] = useState<SlideshowSeconds>(readSlideshowSeconds)
  /** Pinch-zoom & pan transform (GPU-composited translate3d + scale). */
  const [view, setView] = useState<GalleryViewTransform>({ scale: 1, x: 0, y: 0 })
  const [swipeOffset, setSwipeOffset] = useState(0)
  const [interacting, setInteracting] = useState(false)
  const viewRef = useRef(view)
  viewRef.current = view

  const root = useRef<HTMLDivElement>(null)
  const handRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const progressBarRef = useRef<HTMLDivElement>(null)
  /** The room between the bars, in pixels: the picture is fitted into it. */
  const [room, setRoom] = useState<{ w: number; h: number }>({ w: 0, h: 0 })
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
  const tapTimer = useRef(0)
  useEffect(() => () => window.clearTimeout(tapTimer.current), [])
  const touchDoubleTapAtRef = useRef(0)

  /** The file's details beside the picture (1.3.5): when, how large, where it lies. Remembered on this device. */
  const [info, setInfo] = useState(() => localStorage.getItem(INFO_KEY) === '1' && window.innerWidth >= 640)
  const forgetPlace = async () => {
    if (!blob) return
    try {
      const clean = await withoutPlace(item, folder, blob)
      if (!clean) return
      if (folder.kind === 'device') {
        saveBytes(clean, fileName(item), clean.type)
        return setSaid({ said: 'Ohne Standort gespeichert. Die Datei im Ordner bleibt, wie sie ist.' })
      }
      setBlob(clean)
      setSaid({ said: 'Standort entfernt.' })
      onChanged()
    } catch (error) {
      setSaid({ said: error instanceof Error ? error.message : 'Der Standort liess sich nicht entfernen.' })
    }
  }
  const showInfo = (on: boolean) => {
    setInfo(on)
    // On a phone the sheet covers the picture: it is opened for one, not kept for the next visit.
    if (phone) return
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
    setPanel(null)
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
    setFailure(null)
    setPanel(null)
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
    setFailure(null)
    item?.blob().then(
      (value) => live && setBlob((now) => (now && value && now.size === value.size && now.type === value.type ? now : value)),
      (error) => live && setFailure(error instanceof Error && error.message ? error.message : 'Dieses Bild liess sich nicht öffnen.'),
    )
    return () => {
      live = false
    }
  }, [item, tries])

  // The room changes with the window, the bars and the details beside it: the picture is fitted anew, and a larger one
  // stays within its edges.
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return undefined
    const observer = new ResizeObserver(() => {
      setRoom({ w: stage.clientWidth, h: stage.clientHeight })
      const current = viewRef.current
      if (current.scale <= 1.01) return
      const metrics = stageMetrics()
      if (!metrics) return
      const clamped = clampGalleryPan(current, current.scale, metrics.viewport, metrics.content)
      setView({ scale: current.scale, x: clamped.x, y: clamped.y })
    })
    observer.observe(stage)
    return () => observer.disconnect()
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

  // Slideshow timer + GPU-composited progress bar animation. A picture that cannot be fetched is passed over.
  const slideshowRunning = slideshow === 'playing' && Boolean(blob || failure) && items.length > 1 && !covering && !reading && panel === null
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

  // While it runs, the bars go once the hand rests; anything it does brings them back.
  const quietTimer = useRef(0)
  const playing = slideshow === 'playing'
  const stir = useCallback(() => {
    window.clearTimeout(quietTimer.current)
    setChrome(true)
    if (playing) quietTimer.current = window.setTimeout(() => setChrome(false), QUIET_AFTER)
  }, [playing])
  useEffect(() => {
    stir()
    return () => window.clearTimeout(quietTimer.current)
  }, [stir])

  const url = useObjectUrl(blob)
  // Until the picture itself is here its small one stands in its place, as large.
  const small = useObjectUrl(blob ? null : (item?.thumb ?? null))
  // Back to where one came from when it closes.
  useEffect(() => {
    root.current?.focus({ preventScroll: true })
  }, [])
  // A bar that goes away takes no focus with it.
  const bars = chrome || panel !== null
  useEffect(() => {
    if (!bars) root.current?.focus({ preventScroll: true })
  }, [bars])

  // Nor does a button that went with its panel: the keys go on working.
  useEffect(() => {
    if (!reading && !covering && (!document.activeElement || document.activeElement === document.body)) root.current?.focus({ preventScroll: true })
  })

  const zoomed = view.scale > 1.01
  const applyZoom = useCallback(
    (nextScale: number, clientPoint?: { x: number; y: number }) => {
      const metrics = stageMetrics()
      if (!metrics) {
        const clamped = clampGalleryZoom(nextScale)
        setView({ scale: clamped, x: 0, y: 0 })
        if (clamped > 1.01) stopSlideshow()
        return
      }
      const point = clientPoint ? { x: clientPoint.x - metrics.rect.left, y: clientPoint.y - metrics.rect.top } : metrics.center
      const next = zoomAroundPoint(viewRef.current, nextScale, point, metrics.center, metrics.viewport, metrics.content)
      viewRef.current = next
      setView(next)
      if (next.scale > 1.01) stopSlideshow()
    },
    [stageMetrics, stopSlideshow],
  )
  // The wheel draws the picture larger around the pointer. The browser's own listener: only one that may refuse keeps the page behind still.
  useEffect(() => {
    const hand = handRef.current
    if (!hand) return undefined
    let settle = 0
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const step = Math.max(-80, Math.min(80, event.deltaMode === 1 ? event.deltaY * 18 : event.deltaY))
      setInteracting(true)
      window.clearTimeout(settle)
      settle = window.setTimeout(() => setInteracting(false), 160)
      applyZoom(viewRef.current.scale * Math.exp(-step * (event.ctrlKey ? 0.01 : 0.003)), { x: event.clientX, y: event.clientY })
    }
    hand.addEventListener('wheel', wheel, { passive: false })
    return () => {
      window.clearTimeout(settle)
      hand.removeEventListener('wheel', wheel)
    }
  }, [applyZoom])

  if (!item) return null
  const fav = isGalleryFavorite(favoriteTargetOf(item, folder), meta)
  const toggleFav = () => {
    haptic(fav ? 'toggle-off' : 'toggle-on')
    toggleGalleryFavorite(favoriteTargetOf(item, folder))
  }
  const goTo = (target: number) => {
    stopSlideshow()
    onIndex(Math.min(items.length - 1, Math.max(0, target)))
  }
  const resetZoom = () => setView({ scale: 1, x: 0, y: 0 })
  const applyDoubleTap = (clientPoint?: { x: number; y: number }) => {
    const metrics = stageMetrics()
    if (!metrics) return applyZoom(viewRef.current.scale > 1.05 ? 1 : 2.5)
    const point = clientPoint ? { x: clientPoint.x - metrics.rect.left, y: clientPoint.y - metrics.rect.top } : metrics.center
    const next = toggleDoubleTapZoom(viewRef.current, point, metrics.center, metrics.viewport, metrics.content)
    setView(next)
    if (next.scale > 1.01) stopSlideshow()
  }

  const editable = folder.kind === 'app'
  const targets = folders.filter((other) => other.kind === 'app' && other.id !== folder.id && !other.closed)
  const after = () => {
    stopSlideshow()
    setPanel(null)
    onChanged()
    if (items.length <= 1) onClose()
    else onIndex(Math.min(index, items.length - 2))
  }
  const width = item.width ?? size?.w
  const height = item.height ?? size?.h
  // Never drawn larger than it is; the bars' room is the most it takes.
  const fit = width && height && room.w > 0 ? Math.min(1, room.w / width, room.h / height) : null
  const shown = fit && width && height ? { width: Math.max(1, Math.round(width * fit)), height: Math.max(1, Math.round(height * fit)) } : undefined

  /* -- What can be done with it -------------------------------------------------------------------------------- */
  const calm = (work: () => void) => () => {
    stopSlideshow()
    work()
  }
  const acts: Act[] = [
    {
      id: 'save',
      label: 'Speichern',
      title: 'Auf Gerät speichern',
      glyph: BULK_GLYPHS.load,
      off: !blob,
      run: () => {
        if (!blob) return
        saveBytes(blob, fileName(item), blob.type || mimeOf(item.name))
        setSaid({ said: 'Auf diesem Gerät gespeichert.' })
      },
    },
    { id: 'cover', label: 'Als Cover', title: 'Als Cover verwenden …', glyph: BULK_GLYPHS.cover, off: !blob, run: calm(() => setCovering(true)) },
    {
      id: 'edit',
      label: 'Bearbeiten',
      title: 'Bearbeiten im Bild-Werkzeug',
      glyph: <path d="M11.5 2.5l2 2-7.5 7.5-2.8.8.8-2.8zM9.8 4.2l2 2" />,
      off: !blob || openingEditor,
      attr: 'data-gallery-edit',
      run: calm(() => {
        if (!blob) return
        setOpeningEditor(true)
        void onOpenEditor(item, blob).finally(() => setOpeningEditor(false))
      }),
    },
    {
      id: 'text',
      label: 'Text lesen',
      glyph: <path d="M2.5 5V2.5H5M11 2.5h2.5V5M13.5 11v2.5H11M5 13.5H2.5V11M5.4 5.6h5.2M8 5.6v5" />,
      off: !blob,
      attr: 'data-gallery-read',
      run: calm(() => setReading(blob)),
    },
    ...(!item.driveId && (folder.kind === 'device' || !linked)
      ? [
          {
            id: 'drive',
            label: 'In Drive',
            title: 'In Drive speichern',
            glyph: BULK_GLYPHS.drive,
            off: !blob,
            run: () => {
              if (!blob) return
              saveResultToDrive({ name: fileName(item), bytes: blob, mime: blob.type || mimeOf(item.name), folder: 'images' })
              onNote('Geht nach Drive (Sondra/Dateien/Bilder).')
              setSaid({ said: 'Geht nach Drive (Sondra/Dateien/Bilder).' })
            },
          },
        ]
      : []),
    ...(editable
      ? [
          { id: 'move', label: 'Verschieben', title: 'Verschieben …', glyph: BULK_GLYPHS.move, on: panel === 'move', run: calm(() => setPanel((was) => (was === 'move' ? null : 'move'))) },
          { id: 'remove', label: 'Löschen', glyph: BULK_GLYPHS.remove, on: panel === 'remove', run: calm(() => setPanel((was) => (was === 'remove' ? null : 'remove'))) },
        ]
      : []),
  ]
  // On a phone the four that are wanted most stand in the bar, the others one tap behind „Mehr“.
  const front = ['save', 'cover', editable ? 'remove' : 'text', ...(room.w >= 340 ? ['edit'] : [])]
  const inBar = phone && acts.length > 5 ? front.flatMap((id) => acts.find((act) => act.id === id) ?? []) : acts
  const behind = acts.filter((act) => !inBar.includes(act))

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (covering || reading) return
    const target = event.target as HTMLElement
    const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
    if (event.key === 'Tab') {
      // The page behind is not reachable while a picture is open.
      const stops = [...(root.current?.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"]), input, a[href]') ?? [])].filter((node) => !node.closest('[inert]') && node.offsetParent !== null)
      if (stops.length === 0) return
      const at = stops.indexOf(document.activeElement as HTMLElement)
      if (event.shiftKey ? at <= 0 : at === stops.length - 1) {
        event.preventDefault()
        stops[event.shiftKey ? stops.length - 1 : 0].focus()
      }
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      if (panel) return setPanel(null)
      if (slideshow !== 'off') return stopSlideshow()
      if (zoomed) return resetZoom()
      if (phone && info) return showInfo(false)
      return onClose()
    }
    if (typing || event.ctrlKey || event.metaKey || event.altKey) return
    stir()
    if (event.key === 'ArrowLeft') goTo(index - 1)
    else if (event.key === 'ArrowRight') goTo(index + 1)
    else if (event.key === 'Home') goTo(0)
    else if (event.key === 'End') goTo(items.length - 1)
    else if (event.key === 'Delete' && editable) {
      stopSlideshow()
      setPanel('remove')
    } else if (event.key === 'z' || event.key === 'Z') applyDoubleTap()
    else if (event.key === '+' || event.key === '=') applyZoom(stepGalleryZoom(viewRef.current.scale, 'in'))
    else if (event.key === '-' || event.key === '_') applyZoom(stepGalleryZoom(viewRef.current.scale, 'out'))
    else if (event.key === '0') resetZoom()
    else if (event.key === 'f' || event.key === 'F') toggleFav()
    else if (event.key === ' ' && target.tagName !== 'BUTTON') {
      event.preventDefault()
      toggleSlideshow()
    } else if (event.key === 'i' || event.key === 'I') showInfo(!info)
  }

  /* -- The hand on the picture --------------------------------------------------------------------------------------- */
  const down = (event: PointerEvent<HTMLDivElement>) => {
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
      pinchRef.current = {
        startView: viewRef.current,
        startMid: { x: (p1.x + p2.x) / 2 - metrics.rect.left, y: (p1.y + p2.y) / 2 - metrics.rect.top },
        startDist: Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
      }
      setInteracting(true)
    } else if (pointersRef.current.size === 1) {
      dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, viewX: viewRef.current.x, viewY: viewRef.current.y, moved: false, downAt: Date.now(), pointerType: event.pointerType }
    }
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const metrics = stageMetrics()
    if (!metrics) return
    if (pointersRef.current.size >= 2 && pinchRef.current) {
      const [p1, p2] = [...pointersRef.current.values()]
      const mid = { x: (p1.x + p2.x) / 2 - metrics.rect.left, y: (p1.y + p2.y) / 2 - metrics.rect.top }
      const distance = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y))
      setView(pinchGalleryTransform(pinchRef.current.startView, pinchRef.current.startMid, mid, distance / pinchRef.current.startDist, metrics.center, metrics.viewport, metrics.content))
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
  }
  const up = (event: PointerEvent<HTMLDivElement>) => {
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
          dragRef.current = { pointerId: remainingId, startX: point.x, startY: point.y, viewX: viewRef.current.x, viewY: viewRef.current.y, moved: true, downAt: Date.now(), pointerType: event.pointerType }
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
      goTo(index + (dx < 0 ? 1 : -1))
      lastTapRef.current = null
    } else if (drag.pointerType === 'touch' && !drag.moved && Date.now() - drag.downAt < 320) {
      const now = Date.now()
      const prev = lastTapRef.current
      window.clearTimeout(tapTimer.current)
      if (prev && now - prev.time < 320 && Math.hypot(event.clientX - prev.x, event.clientY - prev.y) < 36) {
        lastTapRef.current = null
        touchDoubleTapAtRef.current = now
        applyDoubleTap({ x: event.clientX, y: event.clientY })
      } else {
        lastTapRef.current = { time: now, x: event.clientX, y: event.clientY }
        // One tap takes the bars away or brings them back — once it is clear that no second one follows.
        tapTimer.current = window.setTimeout(() => {
          if (panel) return setPanel(null)
          window.clearTimeout(quietTimer.current)
          setChrome((on) => !on)
        }, 320)
      }
    } else if (drag.pointerType !== 'touch' && !drag.moved && panel) {
      setPanel(null)
    }
  }
  const cancel = (event: PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId)
    if (pointersRef.current.size < 2) pinchRef.current = null
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null
    setSwipeOffset(0)
    setInteracting(false)
  }

  const arrow =
    'press absolute top-1/2 z-10 grid size-[48px] -translate-y-1/2 place-items-center rounded-pill bg-canvas text-ink shadow-[var(--shadow-lift)] ring-1 ring-rule transition-opacity duration-200 hover:bg-panel-soft disabled:pointer-events-none disabled:opacity-0 max-sm:hidden'
  const showBars = 'transition-[opacity,transform] duration-200 ease-[var(--ease-settle)] motion-reduce:transition-none'

  const speeds = (
    <div role="radiogroup" aria-label="Diashow-Tempo" data-gallery-slideshow-speed={slideshowSeconds} className="flex items-center gap-[2px]">
      {SLIDESHOW_SECONDS.map((seconds) => (
        <button
          key={seconds}
          type="button"
          role="radio"
          aria-checked={slideshowSeconds === seconds}
          onClick={() => changeSlideshowSpeed(seconds)}
          className={`press value h-[40px] min-w-[44px] rounded-pill px-[8px] text-small ${slideshowSeconds === seconds ? 'bg-panel-mid font-semibold text-ink' : 'text-prose hover:bg-panel-soft hover:text-ink'}`}
        >
          {seconds} s
        </button>
      ))}
    </div>
  )

  const actButton = (act: Act) => (
    <button
      key={act.id}
      type="button"
      disabled={act.off}
      aria-label={act.title}
      title={act.title}
      aria-expanded={act.on === undefined ? undefined : act.on}
      onClick={act.run}
      data-gallery-act={act.id}
      {...(act.attr ? { [act.attr]: '' } : {})}
      className={`press flex min-w-0 flex-col items-center justify-center gap-[4px] rounded-nav px-[3px] py-[8px] sm:px-[6px] text-center text-micro leading-[1.15] disabled:opacity-40 sm:min-w-[76px] lg:h-[40px] lg:min-w-0 lg:flex-row lg:gap-[8px] lg:rounded-pill lg:px-[13px] lg:py-0 lg:text-small lg:font-semibold ${act.on ? 'bg-ink font-semibold text-on-ink' : 'hover:bg-panel-soft'}`}
    >
      <Icon className="size-[18px] lg:size-[16px]">{act.glyph}</Icon>
      <span className="max-w-full truncate">{act.label}</span>
    </button>
  )

  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label="Bild ansehen"
      tabIndex={-1}
      onKeyDown={keys}
      onPointerMove={(event) => event.pointerType === 'mouse' && stir()}
      data-gallery-viewer
      data-bars={bars ? '' : undefined}
      className={`fixed inset-0 z-50 overflow-hidden bg-stage text-stage-ink outline-none ${bars ? '' : 'cursor-none'}`}
    >
      {/* The hand works everywhere; the picture stands in the room between the bars. */}
      <div
        ref={handRef}
        style={{ touchAction: 'none' }}
        className="absolute inset-0 select-none"
        onDoubleClick={(event) => {
          if (Date.now() - touchDoubleTapAtRef.current < 450) return
          applyDoubleTap({ x: event.clientX, y: event.clientY })
        }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
      >
        <div ref={stageRef} className={`absolute flex items-center justify-center ${bars ? `${FREE} ${info && !phone ? 'sm:right-[calc(max(12px,var(--edge-right))+336px)]' : ''}` : 'inset-0'}`}>
          {url || small ? (
            <img
              key={item.id}
              ref={imgRef}
              src={url ?? small ?? undefined}
              alt={item.name}
              draggable={false}
              data-gallery-picture={url ? 'full' : 'small'}
              onLoad={(event) => url && setSize({ w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight })}
              title={phone ? undefined : zoomed ? 'Doppelklick zum Einpassen (0)' : 'Doppelklick oder Mausrad zum Vergrössern (+/−)'}
              style={{
                ...shown,
                transform: `translate3d(${view.x + swipeOffset}px, ${view.y}px, 0) scale(${view.scale})`,
                transformOrigin: 'center center',
                willChange: zoomed || interacting ? 'transform' : undefined,
              }}
              className={`page-in max-w-none shrink-0 object-contain ${shown ? '' : 'max-h-full max-w-full!'} ${
                interacting ? 'transition-none' : 'transition-transform duration-[150ms] ease-out motion-reduce:transition-none'
              } ${bars ? (zoomed ? (interacting ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in') : ''}`}
            />
          ) : failure ? null : (
            <span role="status" aria-label="Lädt …">
              <ShapeLoader size={56} tint="bg-stage-ink" />
            </span>
          )}
          {failure ? (
            <div role="alert" className="absolute flex max-w-[min(420px,100%)] flex-col items-center gap-[14px] rounded-card bg-canvas p-[22px] text-center text-body text-prose shadow-[var(--shadow-lift)] ring-1 ring-rule" data-gallery-failure>
              <ShapeMark shape="cookie9" className="size-[52px] text-ink">
                <Icon className="size-[22px]">{BULK_GLYPHS.drive}</Icon>
              </ShapeMark>
              <p className="m-0">{failure}</p>
              {item.remote ? (
                <Button size="sm" onClick={() => void connectDrive().then((ok) => ok && setTries((count) => count + 1))}>
                  Drive anmelden
                </Button>
              ) : (
                <Button size="sm" onClick={() => setTries((count) => count + 1)}>
                  Noch einmal
                </Button>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <button type="button" disabled={index === 0} inert={!bars} onClick={() => goTo(index - 1)} className={`${arrow} left-[max(14px,var(--edge-left))] ${bars ? '' : 'opacity-0'}`} aria-label="Voriges Bild">
        <Icon className="size-[20px]">
          <path d="M10 3.5 5.5 8l4.5 4.5" />
        </Icon>
      </button>
      <button
        type="button"
        disabled={index >= items.length - 1}
        inert={!bars}
        onClick={() => goTo(index + 1)}
        className={`${arrow} ${info ? 'right-[calc(max(14px,var(--edge-right))+334px)]' : 'right-[max(14px,var(--edge-right))]'} ${bars ? '' : 'opacity-0'}`}
        aria-label="Nächstes Bild"
      >
        <Icon className="size-[20px]">
          <path d="M6 3.5 10.5 8 6 12.5" />
        </Icon>
      </button>

      {/* -- top: the way out and the name; what is switched ------------------------------------------------------- */}
      <div
        inert={!bars}
        className={`pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-[8px] pl-[max(12px,var(--edge-left))] pr-[max(12px,var(--edge-right))] pt-[max(12px,var(--edge-top))] [@media(max-height:540px)]:pt-[max(8px,var(--edge-top))] ${showBars} ${bars ? '' : '-translate-y-[10px] opacity-0'}`}
      >
        <div className={`${CAPSULE} flex min-w-0 items-center gap-[4px] py-[4px] pl-[4px] pr-[18px]`}>
          <button type="button" onClick={onClose} aria-label="Schließen" title="Schliessen (Esc)" className="press grid size-[40px] shrink-0 place-items-center rounded-pill hover:bg-panel-soft">
            <Icon className="size-[18px]">
              <path d="M10 3.5 5.5 8l4.5 4.5" />
            </Icon>
          </button>
          <span className="flex min-w-0 flex-col leading-[1.25]">
            <span className="truncate text-small font-semibold" title={item.name}>
              {item.name.split('/').pop()}
            </span>
            <span className="value truncate text-micro text-prose">
              {index + 1} von {items.length}
              {width && height && !phone ? ` · ${width} × ${height}` : ''}
              {item.driveId ? ' · in Drive' : ''}
            </span>
          </span>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-[8px]">
          <div className={`${CAPSULE} flex items-center gap-[2px] p-[4px]`}>
            <button
              type="button"
              data-gallery-favorite
              aria-pressed={fav}
              aria-label="Favorit"
              onClick={toggleFav}
              title={fav ? 'Aus Favoriten entfernen (F)' : 'Als Favorit markieren (F)'}
              className={`${SWITCH} ${fav ? 'bg-ink text-on-ink' : 'hover:bg-panel-soft'}`}
            >
              <FavoriteIcon filled={fav} className="size-[17px]" />
              <span className="hidden lg:inline">Favorit</span>
            </button>
            {items.length > 1 ? (
              <button
                type="button"
                data-gallery-slideshow
                aria-pressed={playing}
                onClick={toggleSlideshow}
                title={playing ? 'Diashow pausieren (Leertaste)' : 'Diashow starten (Leertaste)'}
                className={`${SWITCH} ${playing ? 'bg-ink text-on-ink' : 'hover:bg-panel-soft'}`}
              >
                <Icon className="size-[17px]">{playing ? <path d="M5.5 3.5v9M10.5 3.5v9" /> : <path d="M5 3.5l7.5 4.5L5 12.5z" />}</Icon>
                <span className="max-lg:sr-only">{playing ? 'Pause' : slideshow === 'paused' ? 'Weiter' : 'Diashow'}</span>
              </button>
            ) : null}
            {!phone && slideshow !== 'off' ? speeds : null}
            {facts?.place || facts?.placeName ? (
              <button type="button" onClick={calm(() => showInfo(true))} className={`${SWITCH} hover:bg-panel-soft`} data-gallery-has-place title="In diesem Foto steht, wo es gemacht wurde">
                <Icon className="size-[17px]">
                  <path d="M8 14s4-3.7 4-6.9a4 4 0 10-8 0C4 10.3 8 14 8 14zM8 8.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" />
                </Icon>
                <span className="max-lg:sr-only">Standort</span>
              </button>
            ) : null}
            <button type="button" aria-pressed={info} onClick={() => showInfo(!info)} title="Infos zur Datei (I)" className={`${SWITCH} ${info ? 'bg-ink text-on-ink' : 'hover:bg-panel-soft'}`} data-gallery-info-toggle>
              <Icon className="size-[17px]">
                <circle cx="8" cy="8" r="5.8" />
                <path d="M8 7.4v3.4M8 5.2v.1" />
              </Icon>
              <span className="max-lg:sr-only">Infos</span>
            </button>
          </div>
          {phone && slideshow !== 'off' ? <div className={`${CAPSULE} drop p-[4px]`}>{speeds}</div> : null}
        </div>
      </div>
      {slideshow !== 'off' ? (
        <div className="absolute inset-x-0 top-0 z-30 h-[3px] overflow-hidden bg-white/15" aria-hidden>
          <div ref={progressBarRef} data-gallery-slideshow-progress className="h-full w-full origin-left bg-stage-ink/85" style={{ transform: 'scaleX(0)' }} />
        </div>
      ) : null}

      {/* -- foot: how large, what was done, the pictures around, what can be done ------------------------------------- */}
      <div
        className={`pointer-events-none absolute bottom-0 left-0 z-20 flex flex-col items-center gap-[8px] pb-[max(12px,var(--edge-bottom))] pl-[max(12px,var(--edge-left))] pr-[max(12px,var(--edge-right))] [@media(max-height:540px)]:pb-[max(8px,var(--edge-bottom))] ${info && !phone ? 'right-[332px]' : 'right-0'}`}
      >
        {said ? (
          <p role="status" data-gallery-said className={`${CAPSULE} rise m-0 flex max-w-full items-center gap-[12px] rounded-card px-[16px] py-[9px] text-small`}>
            <span className="min-w-0">{said.said}</span>
            {said.undo ? (
              <button type="button" onClick={() => (said.undo?.(), setSaid(null))} className="press shrink-0 rounded-nav font-semibold underline decoration-rule underline-offset-[3px] hover:decoration-ink">
                Rückgängig
              </button>
            ) : null}
          </p>
        ) : null}
        {zoomed ? (
          <div className={`${CAPSULE} rise flex items-center gap-[2px] p-[4px]`}>
            <button type="button" aria-label="Kleiner" onClick={() => applyZoom(stepGalleryZoom(viewRef.current.scale, 'out'))} className="press grid size-[36px] place-items-center rounded-pill hover:bg-panel-soft">
              <Icon>
                <path d="M3.5 8h9" />
              </Icon>
            </button>
            <button
              type="button"
              data-gallery-zoom-badge
              onClick={resetZoom}
              title="Zoom zurücksetzen (0)"
              aria-label={`Zoom ${formatGalleryZoom(view.scale)}, klicken zum Zurücksetzen`}
              className="press value h-[36px] min-w-[64px] rounded-pill px-[8px] text-small font-semibold hover:bg-panel-soft"
            >
              {formatGalleryZoom(view.scale)}
            </button>
            <button type="button" aria-label="Grösser" onClick={() => applyZoom(stepGalleryZoom(viewRef.current.scale, 'in'))} className="press grid size-[36px] place-items-center rounded-pill hover:bg-panel-soft">
              <Icon>
                <path d="M8 3.5v9M3.5 8h9" />
              </Icon>
            </button>
          </div>
        ) : null}
        <div inert={!bars} className={`flex w-full flex-col items-center gap-[8px] ${showBars} ${bars ? '' : 'translate-y-[10px] opacity-0'}`}>
          {panel ? (
            <div
              role="group"
              aria-label={panel === 'move' ? 'Verschieben nach' : panel === 'remove' ? 'Bild löschen' : 'Mehr'}
              data-gallery-panel={panel}
              className="rise pointer-events-auto flex max-h-[min(50dvh,380px)] w-full max-w-[560px] flex-col gap-[12px] overflow-y-auto rounded-card bg-canvas p-[16px] text-ink shadow-[var(--shadow-lift)] ring-1 ring-rule"
            >
              {panel === 'move' ? (
                <>
                  <p className="m-0 text-small font-semibold">Verschieben nach</p>
                  <FolderChoice
                    folders={targets}
                    onPick={async (target) => {
                      await moveImage(item.id, target.id)
                      onNote(`„${fileName(item)}“ liegt jetzt in „${target.name}“.`)
                      setSaid({
                        said: `Nach „${target.name}“ verschoben.`,
                        undo: () => {
                          onNote(null)
                          void moveImage(item.id, folder.id).then(onChanged)
                        },
                      })
                      after()
                    }}
                  />
                </>
              ) : panel === 'remove' ? (
                <>
                  <p className="m-0 max-w-[60ch] text-small text-prose">
                    <strong className="font-semibold text-ink">Dieses Bild löschen?</strong>{' '}
                    {item.driveId ? 'Es verschwindet auf allen Geräten. In Drive liegt es danach 30 Tage im Papierkorb.' : 'Das lässt sich nicht zurücknehmen.'}
                  </p>
                  <div className="flex flex-wrap gap-[8px]">
                    <Button
                      size="sm"
                      onClick={async () => {
                        await removeImage(item.id)
                        haptic('success')
                        after()
                      }}
                    >
                      {item.driveId ? 'Löschen, auch aus Drive' : 'Wirklich löschen'}
                    </Button>
                    <Button size="sm" variant="quiet" autoFocus onClick={() => setPanel(null)}>
                      Behalten
                    </Button>
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-3 gap-[6px]">{behind.map(actButton)}</div>
              )}
            </div>
          ) : items.length > 1 && !zoomed && !said ? (
            <Strip items={items} index={index} onIndex={goTo} room={room.w} />
          ) : null}
          <div
            role="toolbar"
            aria-label="Mit diesem Bild"
            className="pointer-events-auto grid w-full max-w-[460px] auto-cols-fr grid-flow-col gap-[2px] rounded-card bg-canvas p-[4px] text-ink shadow-[var(--shadow-lift)] ring-1 ring-rule sm:flex sm:w-auto sm:max-w-full lg:rounded-pill"
          >
            {inBar.map(actButton)}
            {behind.length > 0
              ? actButton({
                  id: 'more',
                  label: 'Mehr',
                  title: 'Mehr mit diesem Bild',
                  glyph: <path d="M3.6 8h.01M8 8h.01M12.4 8h.01" strokeWidth="2.4" />,
                  on: panel === 'more',
                  run: calm(() => setPanel((was) => (was === 'more' ? null : 'more'))),
                })
              : null}
          </div>
        </div>
      </div>

      {info && bars ? <FileInfo item={item} folder={folder} blob={blob} width={width} height={height} facts={facts} onForgetPlace={() => void forgetPlace()} onClose={() => showInfo(false)} /> : null}
      {reading ? <ReadTextDialog blob={reading} name={fileName(item)} onClose={() => (setReading(null), window.setTimeout(() => root.current?.focus(), 0))} /> : null}
      {covering ? (
        <CoverTarget
          item={item}
          open
          onClose={() => (setCovering(false), window.setTimeout(() => root.current?.focus(), 0))}
          onDone={setSaid}
        />
      ) : null}
    </div>,
    document.body,
  )
}
