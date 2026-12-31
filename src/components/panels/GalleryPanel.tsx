/**
 * „Galerie“ (`#galerie`, `lib/gallery.ts`): pictures in folders that show as
 * tabs. „Screenshots“ is always the first — the reader puts what it captures
 * there. Others are made here, or are folders of this device added to read
 * from (as many as one likes, each a tab, its subfolders included): kept and
 * offered again where the browser can keep a folder (Edge, Chrome, the Windows
 * app), copied in once where it cannot (Firefox, Safari, the Android app).
 *
 * A picture opens in the viewer (`GalleryViewer.tsx`). The pictures keep their
 * form — rows that grow with each picture's width instead of 3:4 crops —, with
 * a search, an order, three layouts and two sizes (`sondra:galerie:ansicht`).
 * Pictures can be dropped on the page. Many are taken as in „Serien“ and
 * „Lesen“ (`BulkEdit.tsx`, 1.3.17): „Auswählen“, a long press, Strg or Umschalt.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import {
  addDeviceFolder,
  createFolder,
  folderReadable,
  importImages,
  isGalleryFavorite,
  listFolders,
  listItems,
  lockFolder,
  moveImage,
  removeFolder,
  removeImage,
  renameFolder,
  SCREENSHOTS,
  setGalleryEditLink,
  setGalleryFavorite,
  toggleGalleryFavorite,
  useGalleryMeta,
  type FileSystemDirectoryHandleLike,
  type GalleryFolder,
  type GalleryItem,
} from '../../lib/gallery'
import { saveBytes } from '../../lib/download'
import { connectDrive, driveLinked, useDrive } from '../../lib/googleDrive'
import { onGalleryChange, syncGalleryWithDrive, useGallerySync } from '../../lib/galleryDrive'
import { later } from '../../lib/later'
import { shapeFor, type ShapeName } from '../../lib/shapes'
import { useVault } from '../../lib/useVault'
import { useSession } from '../../state/store'
import { askAction, BULK_GLYPHS, BulkDock, countOf, PickButton, useBulkPick, type BulkAction, type BulkDone } from '../BulkEdit'
import { GalleryThumb, ratioOf } from '../GalleryThumb'
import { travel } from '../../lib/travel'
import { Glide } from '../Glide'
import { FavoriteIcon, favoriteTargetOf, fileName, FolderChoice, GalleryViewer, Icon, mimeOf, usePhone, withoutPlace } from '../GalleryViewer'
import { createZip } from '../../lib/zip'
import { MenuItem, MoreMenu } from '../MerkParts'
import { Button, Dialog, TextInput } from '../ui/primitives'
import { EmptyState, ToolHead } from '../PageHead'
import { Loading, ShapeArt } from '../ShapeArt'
import { LockItem, PrivateEntry, LockGlyph } from '../VaultGate'

const CoverTarget = later<{ item: GalleryItem; open: boolean; onClose: () => void; onDone: (done: BulkDone) => void }>(() => import('../GalleryPicker').then((module) => module.CoverTarget))

type PickerWindow = Window & { showDirectoryPicker?: (options?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandleLike> }
const canPick = typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function'

const OPEN_GALERIE_KEY = 'sondra:open-galerie'
const OPEN_GALERIE_EVENT = 'sondra:galerie-open'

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


const FOLDER_GLYPH = <path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
const BIN_GLYPH = <path d="M5 7h14M9.6 6.8V4.6h4.8v2.2M6.8 7.2l.9 12h8.6l.9-12M10.2 10.6v5.4M13.8 10.6v5.4" />

/** One question in a window: its picture, what it means, and the ways out of it. */
function AskWindow({ shapes, glyph, children }: { shapes: [ShapeName, ShapeName, ShapeName]; glyph: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-[18px] sm:flex-row sm:items-center sm:gap-[28px]">
      <ShapeArt shapes={shapes} glyph={glyph} className="size-[84px] sm:size-[124px]" />
      <div className="flex w-full min-w-0 flex-1 flex-col gap-[16px]">{children}</div>
    </div>
  )
}

/** A picture's place on the page, and the one in the viewer. */
const tileOf = (id: string | undefined): Element | null => (id ? document.querySelector(`[data-pick="${CSS.escape(id)}"] button`) : null)
const bigPicture = (): Element | null => document.querySelector('[data-gallery-picture]')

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
  /** The one chosen picture on its way to be a cover, and what became of it. */
  const [covering, setCovering] = useState<GalleryItem | null>(null)
  const [news, setNews] = useState<BulkDone | null>(null)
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
  const stopPicking = useRef<() => void>(() => {})
  useEffect(() => {
    setItems(null)
    setViewing(null)
    setStartSlideshow(false)
    setOnlyFavorites(false)
    stopPicking.current()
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
  // The list belongs to its input, which is emptied right after: what is in it is taken at once, before anything waits.
  const takeFolderFiles = async (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (files.length === 0) return
    setBusy('Bilder werden übernommen …')
    try {
      const made = await createFolder(((files[0] as File & { webkitRelativePath?: string }).webkitRelativePath ?? '').split('/')[0] || 'Ordner')
      const count = await importImages(made.id, files, (done) => setBusy(`Bilder werden übernommen … ${done}`))
      await reloadFolders()
      setCurrent(made.id)
      setNote(count > 0 ? `${count} ${count === 1 ? 'Bild' : 'Bilder'} aus „${made.name}“ übernommen.` : `In „${made.name}“ lagen keine Bilder.`)
    } catch {
      setNote('Die Bilder liessen sich nicht speichern. Der Speicher des Browsers ist vielleicht voll.')
    } finally {
      setBusy(null)
    }
  }
  const takeFiles = async (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (files.length === 0) return
    setBusy('Bilder werden übernommen …')
    try {
      // On a slow device pictures can be here before the folders are read (1.3.17: they were gone without a word).
      const known = folder ?? (await listFolders()).find((entry) => entry.id === current) ?? null
      const target = known && known.kind === 'app' && !known.closed ? known : ((await listFolders()).find((entry) => entry.id === SCREENSHOTS) ?? null)
      if (!target) return
      const count = await importImages(target.id, files)
      await reloadFolders()
      if (target.id !== folder?.id) setCurrent(target.id)
      else await reloadItems()
      setNote(count > 0 ? `${count} ${count === 1 ? 'Bild' : 'Bilder'} in „${target.name}“.` : 'Das waren keine Bilder.')
    } catch {
      setNote('Die Bilder liessen sich nicht speichern. Der Speicher des Browsers ist vielleicht voll.')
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
  const drawn = shown.slice(0, limit)
  const rowHeight = look.size === 'gross' ? (phone ? 180 : 260) : phone ? 112 : 168
  const editable = folder?.kind === 'app'
  const pick = useBulkPick(shown.map((item) => item.id))
  stopPicking.current = pick.stop
  const chosenItems = shown.filter((item) => pick.chosen.has(item.id))
  const openViewerAt = (idx: number, slideshow = false) => {
    // The picture one touched grows into the viewer, and goes back into its place.
    travel(
      tileOf(shown[idx]?.id),
      () => {
        setStartSlideshow(slideshow)
        setViewing(idx)
      },
      bigPicture,
    )
  }
  const launchSlideshow = () => {
    if (shown.length === 0) return
    const firstPicked = pick.chosen.size > 0 ? shown.findIndex((item) => pick.chosen.has(item.id)) : 0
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
  /* -- What can be done with many ------------------------------------------------------------------------------- */
  const pictures = (count: number) => countOf(count, 'Ein Bild', 'Bilder')
  const appFolders = folders.filter((entry) => entry.kind === 'app' && !entry.closed)
  const reloadHere = () => void reloadItems()

  const favorChosen = (): BulkDone => {
    const on = !chosenItems.every(isFav)
    const before = chosenItems.map((item) => ({ item, was: isFav(item) }))
    for (const { item } of before) setGalleryFavorite(favoriteTargetOf(item, folder), on)
    const changed = before.filter((entry) => entry.was !== on)
    return {
      said: on ? `${pictures(changed.length)} bei den Favoriten.` : `${pictures(changed.length)} nicht mehr bei den Favoriten.`,
      undo: () => changed.forEach(({ item, was }) => setGalleryFavorite(favoriteTargetOf(item, folder), was)),
    }
  }
  const saveChosen = async (): Promise<BulkDone> => {
    try {
      if (chosenItems.length === 1) {
        const [item] = chosenItems
        const blob = await item.blob()
        saveBytes(blob, fileName(item), blob.type || mimeOf(item.name))
        return { said: 'Ein Bild gespeichert.' }
      }
      setBusy('Packt die Bilder …')
      // One picture after the other: a folder of this device can hold thousands of full-size photos.
      const entries: { name: string; data: Uint8Array }[] = []
      for (const item of chosenItems) {
        entries.push({ name: fileName(item), data: new Uint8Array(await (await item.blob()).arrayBuffer()) })
        setBusy(`Packt die Bilder … ${entries.length} von ${chosenItems.length}`)
      }
      const zip = createZip(entries)
      saveBytes(new Blob([zip], { type: 'application/zip' }), `Galerie-${folder?.name ?? 'Bilder'}.zip`, 'application/zip')
      return { said: `${entries.length} Bilder als ZIP gespeichert.` }
    } catch {
      return { said: chosenItems.length === 1 ? 'Das Bild liess sich nicht speichern.' : 'Die Bilder liessen sich nicht packen.' }
    } finally {
      setBusy(null)
    }
  }
  /** The place out of every chosen photo; what has none stays as it is. */
  const forgetPlaces = async (): Promise<BulkDone | null> => {
    if (!folder) return null
    setBusy('Sieht die Fotos durch …')
    let cleaned = 0
    let failed = 0
    for (const item of chosenItems) {
      try {
        if (await withoutPlace(item, folder, await item.blob())) cleaned += 1
      } catch {
        failed += 1
      }
    }
    setBusy(null)
    void reloadItems()
    return { said: `${cleaned === 0 && failed === 0 ? 'In keinem der gewählten Fotos steht ein Standort.' : `Standort aus ${cleaned === 1 ? 'einem Foto' : `${cleaned} Fotos`} entfernt.`}${failed ? ` Bei ${failed} ging es nicht.` : ''}` }
  }
  const moveChosen = async (target: GalleryFolder): Promise<BulkDone> => {
    const from = folder?.id
    const ids = chosenItems.map((item) => item.id)
    for (const id of ids) await moveImage(id, target.id)
    pick.stop()
    await reloadFolders()
    reloadHere()
    return {
      said: `${pictures(ids.length)} nach „${target.name}“ verschoben.`,
      undo: () => {
        if (!from) return
        void Promise.all(ids.map((id) => moveImage(id, from))).then(reloadHere)
      },
    }
  }
  /** Out of a folder of this device into one of the gallery: copied, so it reaches every device. */
  const copyChosen = async (target: GalleryFolder): Promise<BulkDone> => {
    let done = 0
    for (const item of chosenItems) {
      setBusy(`Bilder werden übernommen … ${done + 1} von ${chosenItems.length}`)
      const blob = await item.blob().catch(() => null)
      if (!blob) continue
      done += await importImages(target.id, [new File([blob], fileName(item), { type: blob.type || mimeOf(item.name) })])
    }
    setBusy(null)
    pick.stop()
    await reloadFolders()
    void syncGalleryWithDrive()
    return { said: `${pictures(done)} in „${target.name}“${linked ? ' — bald auf allen Geräten' : ''}.` }
  }
  const removeChosen = async (): Promise<BulkDone> => {
    const count = chosenItems.length
    for (const item of chosenItems) await removeImage(item.id)
    pick.stop()
    reloadHere()
    return { said: `${pictures(count)} gelöscht.` }
  }
  const one = chosenItems.length === 1 ? chosenItems[0] : null
  const allFavorites = chosenItems.length > 0 && chosenItems.every(isFav)
  const bulkActions: BulkAction[] = [
    { id: 'favorite', label: allFavorites ? 'Kein Favorit' : 'Favorit', title: allFavorites ? 'Aus den Favoriten nehmen' : 'Als Favoriten markieren', glyph: BULK_GLYPHS.stars, run: favorChosen },
    { id: 'save', label: one ? 'Speichern' : 'Als ZIP', title: one ? 'Auf Gerät speichern' : 'Als ZIP speichern', glyph: one ? BULK_GLYPHS.load : BULK_GLYPHS.zip, run: saveChosen },
    editable
      ? {
          id: 'move',
          label: 'Verschieben',
          title: 'Verschieben nach',
          glyph: BULK_GLYPHS.move,
          panel: (done) => <FolderChoice folders={appFolders.filter((entry) => entry.id !== folder?.id)} onPick={async (target) => done(await moveChosen(target))} />,
        }
      : {
          id: 'copy',
          label: 'Übernehmen',
          title: 'In einen Ordner der Galerie übernehmen',
          glyph: BULK_GLYPHS.move,
          panel: (done) => <FolderChoice folders={appFolders} onPick={async (target) => done(await copyChosen(target))} />,
        },
    { id: 'cover', label: 'Als Cover', title: one ? 'Als Cover verwenden …' : 'Als Cover verwenden — ein einzelnes Bild wählen', glyph: BULK_GLYPHS.cover, off: !one, run: () => setCovering(one) },
    { id: 'edit', label: 'Bearbeiten', title: one ? 'Im Bild-Werkzeug öffnen' : 'Im Bild-Werkzeug öffnen — ein einzelnes Bild wählen', glyph: <path d="M11.5 2.5l2 2-7.5 7.5-2.8.8.8-2.8zM9.8 4.2l2 2" />, off: !one, run: () => (one ? openInImageTool(one) : undefined) },
    ...(editable
      ? [
          { id: 'place', label: 'Ort weg', title: 'Standort aus den Fotos entfernen', glyph: BULK_GLYPHS.place, run: forgetPlaces },
          askAction({
            label: 'Löschen',
            question: (
              <>
                {one ? 'Das gewählte Bild' : `${chosenItems.length} Bilder`} löschen?{' '}
                {chosenItems.some((item) => item.driveId) ? 'Auf allen Geräten — in Drive liegen sie danach 30 Tage im Papierkorb.' : 'Das lässt sich nicht zurücknehmen.'}
              </>
            ),
            yes: `${chosenItems.length} wirklich löschen`,
            onYes: removeChosen,
          }),
        ]
      : []),
  ]
  // „Weitere … zeigen“ presses itself when it comes near the screen: a gallery is scrolled, not clicked through.
  useEffect(() => {
    const node = moreRef.current
    if (!node) return undefined
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setLimit((count) => count + PAGE), { rootMargin: '900px' })
    observer.observe(node)
    return () => observer.disconnect()
  })
  const deviceCount = folders.filter((entry) => entry.kind === 'device').length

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
        <EmptyState
          shapes={['squircle', 'cookie7', 'gem']}
          glyph={FOLDER_GLYPH}
          title={`„${folder.name}“ wartet auf Ihre Erlaubnis`}
          actions={
            <Button
              size="sm"
              onClick={async () => {
                if (await folderReadable(folder, true)) void reloadItems()
              }}
            >
              „{folder.name}“ wieder öffnen
            </Button>
          }
        >
          <p className="m-0">Der Browser fragt nach einem Neustart neu, ob Sondra diesen Ordner lesen darf.</p>
        </EmptyState>
      ) : items === null ? (
        <Loading>Lädt …</Loading>
      ) : items.length === 0 ? (
        <EmptyState shapes={['clover', 'gem', 'cookie5']} glyph={<path d="M4.5 17.5l4.5-5 3.5 3.5 2.5-2.5 4.5 4M5.5 5.5h13a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM15 9.5h.1" />}>
            <p className="m-0 max-w-[60ch] text-body text-prose">
              {folder?.id === SCREENSHOTS
                ? 'Noch nichts aufgenommen. Im Leser nimmt „Bild“ einen Ausschnitt auf, „Ganze Seite“ die ganze Seite — beides landet hier. Mit „Ordner hinzufügen“ liest die Galerie auch Ordner dieses Geräts.'
                : folder?.kind === 'device'
                  ? 'In diesem Ordner liegen keine Bilder.'
                  : 'Dieser Ordner ist leer. „Bilder hinzufügen“ legt Bilder hier hinein, und aus dem Betrachter lassen sich Bilder hierher verschieben.'}
            </p>
            {folder?.kind === 'app' ? <p className="m-0 text-small text-prose">Oder ziehen Sie Bilder einfach auf diese Seite.</p> : null}
        </EmptyState>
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
              className={`press inline-flex min-h-[36px] items-center gap-[6px] rounded-pill px-[13px] text-small transition-colors duration-[var(--dur-fast)] ${
                onlyFavorites
                  ? 'bg-ink font-semibold text-on-ink'
                  : 'bg-raised font-medium text-prose ring-1 ring-inset ring-line hover:bg-panel-soft hover:text-ink'
              }`}
            >
              <FavoriteIcon filled={onlyFavorites || favoriteCount > 0} className="size-[14px]" />
              <span className="max-sm:sr-only">Favoriten</span>
              <span className={`value ${onlyFavorites ? 'opacity-85' : 'text-muted'}`}>{favoriteCount}</span>
            </button>
            {items.length > 6 ? (
              <TextInput
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Nach Namen suchen"
                aria-label="Bilder nach Namen suchen"
                className="h-[38px] w-full py-[6px] font-sans max-sm:order-2 sm:h-[36px] sm:w-[240px]"
              />
            ) : null}
            <span className="flex flex-wrap items-center gap-[8px] max-sm:order-3 max-sm:w-full max-sm:justify-between sm:ml-auto">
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
            </span>
            {/* On a phone these two stand beside the count, above the search. */}
            <span className="flex items-center gap-[8px] max-sm:ml-auto">
              <Button size="sm" variant="quiet" data-gallery-slideshow disabled={shown.length === 0} onClick={launchSlideshow}>
                <Icon className="size-[14px]">
                  <path d="M5 3.5l7.5 4.5L5 12.5z" />
                </Icon>
                <span className="max-sm:sr-only">Diashow</span>
              </Button>
              <PickButton pick={pick} />
            </span>
          </div>

          {shown.length === 0 ? (
            onlyFavorites && !needle ? (
              <EmptyState
                shapes={['flower', 'cookie9', 'clover']}
                glyph={<path d="M12 4.2l2.4 5 5.4.7-4 3.8 1 5.4-4.8-2.7-4.8 2.7 1-5.4-4-3.8 5.4-.7z" />}
                title="Noch keine Favoriten"
                actions={
                  <Button size="sm" variant="quiet" onClick={() => setOnlyFavorites(false)}>
                    Alle Bilder zeigen
                  </Button>
                }
              >
                <p className="m-0">In „{folder?.name ?? 'diesem Ordner'}“ gibt es noch keine Favoriten. Markieren Sie Bilder mit dem Stern, damit sie hier erscheinen.</p>
              </EmptyState>
            ) : (
              <p className="m-0 text-body text-prose">{onlyFavorites ? 'Kein Favorit heisst so.' : 'Kein Bild heisst so.'}</p>
            )
          ) : (
            <div className="flex flex-col gap-[20px]" {...pick.capture}>
              <Glide watch={`${folder?.id ?? ''}|${look.mode}|${look.size}|${drawn.map((item) => item.id).join('|')}`}>
              {look.mode === 'liste' ? (
                <ul className="m-0 flex max-w-none list-none flex-col p-0" data-gallery-list>
                  {drawn.map((item, index) => {
                    const picked = pick.chosen.has(item.id)
                    return (
                      <li key={item.id} data-pick={item.id} className={`cv-row group/tile flex max-w-none items-center gap-[12px] border-b border-line py-[8px] last:border-b-0 [@media(pointer:coarse)]:select-none ${picked ? 'bg-panel-soft' : ''}`}>
                        <span className="size-[52px] shrink-0">
                          <GalleryThumb item={item} flow quiet onRatio={remeasure} onOpen={() => openViewerAt(index)} />
                        </span>
                        <button type="button" onClick={() => openViewerAt(index)} aria-pressed={pick.active ? picked : undefined} className="press flex min-w-0 flex-1 flex-col items-start rounded-nav px-[4px] py-[2px] text-left hover:bg-panel-soft">
                          <span className="w-full truncate text-body text-ink">{item.name.split('/').pop()}</span>
                          <span className="value w-full truncate text-small text-prose">
                            {[item.width && item.height ? `${item.width} × ${item.height}` : '', item.from ? `aus ${item.from}` : '', item.remote ? 'in Drive' : ''].filter(Boolean).join(' · ')}
                          </span>
                        </button>
                        {pick.active ? (
                          <span aria-hidden className={`mr-[8px] grid size-[28px] shrink-0 place-items-center [clip-path:var(--shape-flower)] ${picked ? 'bg-ink text-on-ink' : 'bg-panel-mid'}`}>
                            {picked ? (
                              <Icon className="size-[13px]">
                                <path d="M3.5 8.5l3 3 6-7" strokeWidth="2.2" />
                              </Icon>
                            ) : null}
                          </span>
                        ) : (
                          <FavoriteStar item={item} folder={folder} fav={isFav(item)} row />
                        )}
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <ul
                  className={`m-0 max-w-none list-none p-0 ${look.mode === 'raster' ? 'grid gap-[6px]' : 'flex flex-wrap gap-[8px]'}`}
                  style={look.mode === 'raster' ? { gridTemplateColumns: `repeat(auto-fill, minmax(${look.size === 'gross' ? (phone ? 150 : 220) : phone ? 96 : 140}px, 1fr))` } : undefined}
                  {...(look.mode === 'raster' ? { 'data-gallery-grid': '' } : {})}
                >
                  {drawn.map((item, index) => {
                    // Rows that keep each picture's form: a tile grows with its width, the last row does not stretch.
                    const ratio = Math.min(2.4, Math.max(0.45, ratioOf(item) ?? 0.75))
                    const picked = pick.chosen.has(item.id)
                    return (
                      <li
                        key={item.id}
                        data-pick={item.id}
                        className={`group/tile relative max-w-none [@media(pointer:coarse)]:select-none ${look.mode === 'raster' ? 'aspect-square' : ''}`}
                        style={look.mode === 'raster' ? undefined : { flexGrow: ratio, flexBasis: `${Math.round(ratio * rowHeight)}px`, height: rowHeight, minWidth: 0 }}
                      >
                        <GalleryThumb item={item} flow selected={picked} label={pick.active ? `${item.name} ${picked ? 'abwählen' : 'auswählen'}` : undefined} onRatio={remeasure} onOpen={() => openViewerAt(index)} />
                        <FavoriteStar item={item} folder={folder} fav={isFav(item)} />
                      </li>
                    )
                  })}
                  {look.mode === 'raster' ? null : <li aria-hidden className="max-w-none" style={{ flexGrow: 1000, flexBasis: 0, height: 0 }} />}
                </ul>
              )}
              </Glide>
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
      <BulkDock pick={pick} total={shown.length} label="Ausgewählte Bilder" actions={bulkActions} news={news} />
      {covering ? <CoverTarget item={covering} open onClose={() => setCovering(null)} onDone={setNews} /> : null}

      {viewing !== null && shown.length > 0 && folder ? (
        <GalleryViewer
          items={shown}
          index={Math.min(viewing, shown.length - 1)}
          folders={folders}
          folder={folder}
          initialSlideshow={startSlideshow}
          onIndex={setViewing}
          onClose={() => {
            const last = shown[Math.min(viewing, shown.length - 1)]?.id
            travel(
              bigPicture(),
              () => {
                setViewing(null)
                setStartSlideshow(false)
              },
              () => tileOf(last),
            )
            // The page stands where one left the pictures, with the last one under the keys.
            window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-pick="${CSS.escape(last ?? '')}"] button:not([aria-hidden])`)?.focus())
          }}
          onChanged={() => {
            void reloadFolders()
            void reloadItems()
          }}
          onNote={setNote}
          onOpenEditor={(item, loadedBlob) => openInImageTool(item, loadedBlob)}
        />
      ) : null}

      <Dialog open={dialog === 'new' || dialog === 'rename'} onClose={() => setDialog(null)} title={dialog === 'rename' ? 'Ordner umbenennen' : 'Neuer Ordner'} size="md">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void confirmName()
          }}
        >
          <AskWindow shapes={['clover', 'squircle', shapeFor(name.trim() || 'Ordner')]} glyph={FOLDER_GLYPH}>
            <label className="flex flex-col gap-[8px]">
              <span className="text-small text-prose">
                {dialog === 'rename' ? 'Wie soll der Ordner heissen?' : `Der Ordner steht als Reiter in der Galerie${linked ? ', auf allen Ihren Geräten' : ''}.`}
              </span>
              <TextInput value={name} onChange={(event) => setName(event.target.value)} aria-label="Name des Ordners" placeholder="Name" maxLength={60} autoFocus className="font-sans" enterKeyHint="done" />
            </label>
            <div className="flex flex-wrap gap-[8px]">
              <Button type="submit" disabled={!name.trim()}>
                {dialog === 'rename' ? 'Umbenennen' : 'Anlegen'}
              </Button>
              <Button type="button" variant="quiet" onClick={() => setDialog(null)}>
                Abbrechen
              </Button>
            </div>
          </AskWindow>
        </form>
      </Dialog>
      <Dialog open={dialog === 'remove'} onClose={() => setDialog(null)} title={folder?.kind === 'device' ? 'Reiter entfernen' : 'Ordner löschen'} size="md">
        <AskWindow shapes={['cookie9', 'squircle', 'gem']} glyph={folder?.kind === 'device' ? FOLDER_GLYPH : BIN_GLYPH}>
          <p className="m-0 text-body text-prose">
            {folder?.kind === 'device'
              ? `Der Reiter „${folder?.name}“ verschwindet. Die Dateien im Ordner auf dem Gerät bleiben, wo sie sind.`
              : `Der Ordner „${folder?.name}“ ${items && items.length > 0 ? `und ${items.length === 1 ? 'das Bild' : `die ${items.length} Bilder`} darin werden` : 'wird'} gelöscht${folder?.driveId ? ', auf allen Geräten. In Drive liegt er danach 30 Tage im Papierkorb.' : '. Das lässt sich nicht zurücknehmen.'}`}
          </p>
          <div className="flex flex-wrap gap-[8px]">
            <Button onClick={() => void dropFolder()}>{folder?.kind === 'device' ? 'Reiter entfernen' : 'Endgültig löschen'}</Button>
            <Button variant="quiet" onClick={() => setDialog(null)}>
              Behalten
            </Button>
          </div>
        </AskWindow>
      </Dialog>
    </div>
  )
}

/** The star of a picture on the page. Not marked, it shows itself only to a pointer: a finger marks in the viewer or with many. */
function FavoriteStar({ item, folder, fav, row = false }: { item: GalleryItem; folder: GalleryFolder | null; fav: boolean; row?: boolean }) {
  const words = fav ? 'Aus Favoriten entfernen' : 'Als Favorit markieren'
  return (
    <button
      type="button"
      data-gallery-favorite
      aria-pressed={fav}
      aria-label={words}
      title={words}
      onClick={(event) => {
        event.stopPropagation()
        toggleGalleryFavorite(favoriteTargetOf(item, folder))
      }}
      className={`press grid shrink-0 place-items-center rounded-pill transition-opacity duration-[var(--dur-fast)] ${row ? 'size-[36px]' : 'absolute left-[8px] top-[8px] z-[1] size-[30px]'} ${
        fav
          ? row
            ? 'text-ink hover:bg-panel-soft'
            : 'bg-canvas text-ink'
          : `opacity-0 group-hover/tile:opacity-100 group-focus-within/tile:opacity-100 focus-visible:opacity-100 [[data-picking]_&]:hidden [@media(hover:none)]:hidden ${row ? 'text-prose hover:bg-panel-soft hover:text-ink' : 'bg-canvas/85 text-prose hover:bg-canvas hover:text-ink'}`
      }`}
    >
      <FavoriteIcon filled={fav} className="size-[16px]" />
    </button>
  )
}
