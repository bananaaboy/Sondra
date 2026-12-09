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

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import {
  addDeviceFolder,
  createFolder,
  folderReadable,
  importImages,
  listFolders,
  listItems,
  moveImage,
  removeFolder,
  removeImage,
  renameFolder,
  SCREENSHOTS,
  type FileSystemDirectoryHandleLike,
  type GalleryFolder,
  type GalleryItem,
} from '../../lib/gallery'
import { saveBytes } from '../../lib/download'
import { saveResultToDrive, useDrive } from '../../lib/googleDrive'
import { onGalleryChange, syncGalleryWithDrive, useGallerySync } from '../../lib/galleryDrive'
import { CoverTarget } from '../GalleryPicker'
import { GalleryThumb, ratioOf, useObjectUrl } from '../GalleryThumb'
import { SCENES } from '../StartArt'
import { createZip } from '../../lib/zip'
import { MenuItem, MoreMenu } from '../MerkParts'
import { Button, Dialog, Select, TextInput } from '../ui/primitives'

type PickerWindow = Window & { showDirectoryPicker?: (options?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandleLike> }
const canPick = typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function'

const mimeOf = (name: string) => (/\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : /\.gif$/i.test(name) ? 'image/gif' : 'image/jpeg')
const fileName = (item: GalleryItem) => {
  const base = item.name.split('/').pop() ?? item.name
  return /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(base) ? base : `${base}.png`
}

function Icon({ children, className = 'size-[16px]' }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  )
}

const DAY = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'long', year: 'numeric' })
const TIME = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })

function Viewer({
  items,
  index,
  folders,
  folder,
  onIndex,
  onClose,
  onChanged,
  onNote,
}: {
  items: GalleryItem[]
  index: number
  folders: GalleryFolder[]
  folder: GalleryFolder
  onIndex: (index: number) => void
  onClose: () => void
  onChanged: () => void
  onNote: (text: string) => void
}) {
  const item = items[index]
  const [blob, setBlob] = useState<Blob | null>(null)
  const [asking, setAsking] = useState(false)
  const [covering, setCovering] = useState(false)
  /** Fitted to the window, or at its own size to look closely (a click on the picture). */
  const [zoom, setZoom] = useState(false)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  /** What „Als Cover verwenden“ did, said in the viewer itself. */
  const [said, setSaid] = useState<string | null>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    let live = true
    setBlob(null)
    setAsking(false)
    setZoom(false)
    setSize(null)
    void item?.blob().then((value) => live && setBlob(value))
    return () => {
      live = false
    }
  }, [item])
  const url = useObjectUrl(blob)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => root.current?.focus(), [])

  if (!item) return null
  const go = (step: number) => onIndex(Math.min(items.length - 1, Math.max(0, index + step)))
  const editable = folder.kind === 'app'
  const targets = folders.filter((other) => other.kind === 'app' && other.id !== folder.id)
  const after = () => {
    onChanged()
    if (items.length <= 1) onClose()
    else onIndex(Math.min(index, items.length - 2))
  }
  const width = item.width ?? size?.w
  const height = item.height ?? size?.h
  const btn = 'press inline-flex items-center gap-[7px] rounded-nav bg-white/10 px-[10px] py-[7px] hover:bg-white/20 disabled:opacity-40 max-sm:px-[9px] max-sm:py-[9px]'
  const side =
    'press absolute top-1/2 z-[1] grid size-[48px] -translate-y-1/2 place-items-center rounded-pill bg-black/45 text-white backdrop-blur-[2px] transition-opacity hover:bg-black/65 disabled:pointer-events-none disabled:opacity-0'
  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label="Bild ansehen"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (covering) return
        if ((event.target as HTMLElement).tagName === 'SELECT') return
        if (event.key === 'Escape') (zoom ? setZoom(false) : onClose())
        else if (event.key === 'ArrowLeft') go(-1)
        else if (event.key === 'ArrowRight') go(1)
        else if (event.key === 'Home') onIndex(0)
        else if (event.key === 'End') onIndex(items.length - 1)
        else if (event.key === 'Delete' && editable) setAsking(true)
        else if (event.key === 'z' || event.key === 'Z') setZoom((on) => !on)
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
        <button type="button" disabled={!blob} onClick={() => setCovering(true)} className={`${btn} font-semibold`}>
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
          <span className="px-[6px] py-[7px] text-stage-ink/80" title="Liegt in Google Drive (Sondra/Dateien/Bilder) und ist auf allen Geräten in „Screenshots“.">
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
            <button type="button" onClick={() => setAsking(true)} className={btn}>
              <Icon>
                <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.5" />
              </Icon>
              <span className="max-sm:sr-only">Löschen</span>
            </button>
          )
        ) : null}
      </div>
      {said ? (
        <p role="status" className="m-0 px-[max(12px,var(--edge-left))] pt-[8px] text-small">
          {said}
        </p>
      ) : null}
      <div className="relative min-h-0 flex-1">
        <div
          className={`absolute inset-0 flex p-[12px] ${zoom ? 'items-start justify-start overflow-auto' : 'items-center justify-center overflow-hidden'}`}
          onPointerDown={(event) => {
            if (event.pointerType === 'touch' && !zoom) swipe.current = { x: event.clientX, y: event.clientY }
          }}
          onPointerUp={(event) => {
            const from = swipe.current
            swipe.current = null
            if (!from) return
            const dx = event.clientX - from.x
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(event.clientY - from.y)) go(dx < 0 ? 1 : -1)
          }}
        >
          {url ? (
            <img
              src={url}
              alt={item.name}
              onLoad={(event) => setSize({ w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight })}
              onClick={() => setZoom((on) => !on)}
              title={zoom ? 'Einpassen (Z)' : 'In Originalgrösse ansehen (Z)'}
              className={zoom ? 'm-auto max-w-none cursor-zoom-out' : 'max-h-full max-w-full cursor-zoom-in object-contain'}
            />
          ) : (
            <span className="m-auto text-small opacity-70">Lädt …</span>
          )}
        </div>
        <button type="button" disabled={index === 0} onClick={() => go(-1)} className={`${side} left-[12px]`} aria-label="Voriges Bild">
          <Icon className="size-[20px]">
            <path d="M10 3.5 5.5 8l4.5 4.5" />
          </Icon>
        </button>
        <button type="button" disabled={index >= items.length - 1} onClick={() => go(1)} className={`${side} right-[12px]`} aria-label="Nächstes Bild">
          <Icon className="size-[20px]">
            <path d="M6 3.5 10.5 8 6 12.5" />
          </Icon>
        </button>
      </div>
      <p className="m-0 flex max-w-none flex-wrap gap-x-[14px] border-t border-white/10 px-[max(12px,var(--edge-left))] pb-[max(8px,var(--edge-bottom))] pt-[8px] text-small opacity-80">
        {item.createdAt ? <span>{TIME.format(item.createdAt)}</span> : null}
        {item.from ? <span>aus {item.from}</span> : null}
        <span className="max-sm:hidden">← → blättern · Z vergrössern · Esc schliesst</span>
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
interface Look {
  sort: LookSort
  size: LookSize
}
const LOOK_KEY = 'sondra:galerie:ansicht'
function readLook(): Look {
  try {
    const raw = JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}') as Partial<Look>
    return { sort: raw.sort === 'old' || raw.sort === 'name' ? raw.sort : 'new', size: raw.size === 'gross' ? 'gross' : 'klein' }
  } catch {
    return { sort: 'new', size: 'klein' }
  }
}

/** „Heute“, „Gestern“, else the date: the heading of a day's pictures. */
function dayLabel(at: number): string {
  if (!at) return 'Ohne Datum'
  const day = new Date(at)
  const today = new Date()
  const start = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const days = Math.round((start(today) - start(day)) / 86_400_000)
  return days === 0 ? 'Heute' : days === 1 ? 'Gestern' : DAY.format(day)
}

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
  const [current, setCurrent] = useState<string>(SCREENSHOTS)
  const [items, setItems] = useState<GalleryItem[] | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'new' | 'rename' | 'remove' | null>(null)
  const [name, setName] = useState('')
  const [locked, setLocked] = useState(false)
  const [query, setQuery] = useState('')
  const [look, setLook] = useState<Look>(readLook)
  const [choosing, setChoosing] = useState(false)
  const [chosen, setChosen] = useState<Set<string>>(() => new Set())
  const [askingMany, setAskingMany] = useState(false)
  const [dragging, setDragging] = useState(false)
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
  useEffect(() => {
    void reloadFolders()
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
  useEffect(() => {
    setItems(null)
    setViewing(null)
    setChoosing(false)
    setChosen(new Set())
    setAskingMany(false)
    void reloadItems()
  }, [reloadItems])

  // „Screenshots“ is the folder „Sondra/Dateien/Bilder“ in Drive, the same on every device (1.3.1):
  // a round when it is shown and whenever Drive comes (back); what a round brings is read in.
  const driveUp = useDrive((drive) => Boolean(drive.connected))
  const syncing = useGallerySync()
  useEffect(() => onGalleryChange(() => void reloadItems()), [reloadItems])
  useEffect(() => {
    if (folder?.id === SCREENSHOTS && driveUp) void syncGalleryWithDrive()
  }, [folder?.id, driveUp])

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
  const needle = query.trim().toLowerCase()
  const sort: LookSort = folder?.kind === 'device' && look.sort !== 'name' ? 'name' : look.sort
  const shown = (items ?? [])
    .filter((item) => !needle || item.name.toLowerCase().includes(needle) || (item.from ?? '').toLowerCase().includes(needle))
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' })
        : sort === 'old'
          ? a.createdAt - b.createdAt
          : b.createdAt - a.createdAt,
    )
  // Days for what was taken here, subfolders for a folder of this device; one group needs no heading.
  const groups: { label: string; items: GalleryItem[] }[] = []
  for (const item of shown) {
    const label =
      folder?.kind === 'device' ? item.name.split('/').slice(0, -1).join(' / ') || folder.name : sort === 'name' ? '' : dayLabel(item.createdAt)
    const last = groups[groups.length - 1]
    if (last && last.label === label) last.items.push(item)
    else groups.push({ label, items: [item] })
  }
  const rowHeight = look.size === 'gross' ? (phone ? 180 : 260) : phone ? 112 : 168
  const editable = folder?.kind === 'app'
  const chosenItems = shown.filter((item) => chosen.has(item.id))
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
      <header className="flex flex-wrap items-center justify-between gap-x-[20px] gap-y-[12px] border-b border-line pb-[16px]">
        <div className="flex min-w-0 items-center gap-[16px]">
          <span className="hidden h-[64px] w-[114px] shrink-0 sm:block" aria-hidden>
            <GalleryArt />
          </span>
          <div className="min-w-0">
            <h2 className="display-md">Galerie</h2>
            <p className="mt-[2px] text-small text-prose">
              {folder?.id === SCREENSHOTS && driveUp
                ? syncing.running
                  ? 'Gleicht „Screenshots“ mit Drive ab … · '
                  : syncing.problem
                    ? `Drive: ${syncing.problem} · `
                    : 'Screenshots aus Drive, auf allen Geräten gleich · '
                : ''}
              Bilder aus dem Leser und aus Ordnern dieses Geräts
              {deviceCount > 0 ? ` · ${deviceCount === 1 ? 'ein Ordner' : `${deviceCount} Ordner`} vom Gerät` : ''}
              {' · '}Bilder lassen sich hierher ziehen
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-[8px]">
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
                <MenuItem onClick={() => setDialog('remove')}>{folder.kind === 'device' ? 'Reiter entfernen …' : 'Ordner löschen …'}</MenuItem>
              </div>
            ) : null}
          </MoreMenu>
        </div>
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
              title={entry.kind === 'device' ? 'Ordner auf diesem Gerät' : undefined}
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
              {entry.kind === 'device' ? <span className={active ? 'opacity-80' : 'text-prose'}> · Gerät</span> : null}
            </button>
          )
        })}
      </div>

      {busy || note ? (
        <p role="status" className="m-0 text-small text-prose">
          {busy ?? note}
        </p>
      ) : null}

      {locked && folder ? (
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
              {needle ? `${shown.length} von ${items.length.toLocaleString('de-DE')}` : items.length.toLocaleString('de-DE')} {items.length === 1 ? 'Bild' : 'Bilder'}
            </span>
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
              <Button size="sm" variant={choosing ? 'primary' : 'quiet'} aria-pressed={choosing} onClick={() => (choosing ? stopChoosing() : setChoosing(true))}>
                {choosing ? 'Fertig' : 'Auswählen'}
              </Button>
            </span>
          </div>

          {shown.length === 0 ? (
            <p className="m-0 text-body text-prose">Kein Bild heisst so.</p>
          ) : (
            <div className="flex flex-col gap-[20px]">
              {groups.map((group, groupIndex) => {
                const before = groups.slice(0, groupIndex).reduce((sum, entry) => sum + entry.items.length, 0)
                return (
                  <section key={`${group.label}-${groupIndex}`} aria-label={group.label || undefined} className="flex flex-col gap-[10px]">
                    {group.label && groups.length > 1 ? (
                      <h3 className="m-0 flex items-baseline gap-[8px] text-body font-semibold text-ink">
                        {group.label}
                        <span className="value text-small font-normal text-muted">{group.items.length}</span>
                      </h3>
                    ) : null}
                    {/* Rows that keep each picture's form: a tile grows with its width, the last row does not stretch. */}
                    <ul className="m-0 flex max-w-none list-none flex-wrap gap-[8px] p-0">
                      {group.items.map((item, index) => {
                        const ratio = Math.min(2.4, Math.max(0.45, ratioOf(item) ?? 0.75))
                        return (
                          <li
                            key={item.id}
                            className="cv-tile max-w-none"
                            style={{ flexGrow: ratio, flexBasis: `${Math.round(ratio * rowHeight)}px`, height: rowHeight, minWidth: 0 }}
                          >
                            <GalleryThumb
                              item={item}
                              flow
                              selected={choosing && chosen.has(item.id)}
                              label={choosing ? `${item.name} ${chosen.has(item.id) ? 'abwählen' : 'auswählen'}` : undefined}
                              onRatio={remeasure}
                              onOpen={() => (choosing ? toggle(item.id) : setViewing(before + index))}
                            />
                          </li>
                        )
                      })}
                      <li aria-hidden className="max-w-none" style={{ flexGrow: 1000, flexBasis: 0, height: 0 }} />
                    </ul>
                  </section>
                )
              })}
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
              <Button size="sm" variant="quiet" onClick={() => void zipChosen()}>
                Als ZIP speichern
              </Button>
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
        <Viewer items={shown} index={Math.min(viewing, shown.length - 1)} folders={folders} folder={folder} onIndex={setViewing} onClose={() => setViewing(null)} onChanged={() => void reloadItems()} onNote={setNote} />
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
