/**
 * The gallery in „Lesen“: pictures kept in folders that show as tabs. One
 * folder is always there — „Screenshots“, where the reader puts what it
 * captures —; others are made by hand, and a folder of this device can be
 * added to look at (read only, its handle remembered).
 *
 * Pictures live in IndexedDB of this browser (not in `localStorage`, which is
 * small and shared): the picture itself and a small preview for the grid.
 * From the viewer they can be saved to the device or to Drive.
 */

import { IMAGE_EXT, naturalCompare } from './manga'
import { note } from './wrappedLog'

const DB = 'sondra-galerie'
export const SCREENSHOTS = 'screenshots'

export interface GalleryFolder {
  id: string
  name: string
  /** `app`: kept here; `device`: a folder of this device, looked at. */
  kind: 'app' | 'device'
  createdAt: number
  handle?: FileSystemDirectoryHandleLike
  /** An own folder kept in Drive as „Sondra/Dateien/Bilder/<Name>“ (1.3.4): the folder's id there. */
  driveId?: string
  /** Renamed here and not yet in Drive: the next round renames the folder there. */
  renamed?: boolean
}

/** What is used of a directory handle. */
export interface FileSystemDirectoryHandleLike {
  name: string
  values(): AsyncIterable<{ kind: 'file' | 'directory'; name: string; getFile?: () => Promise<File>; values?: FileSystemDirectoryHandleLike['values'] }>
  queryPermission?(options: { mode: 'read' }): Promise<'granted' | 'denied' | 'prompt'>
  requestPermission?(options: { mode: 'read' }): Promise<'granted' | 'denied' | 'prompt'>
}

interface ImageRecord {
  id: string
  folder: string
  name: string
  /** `null` for a picture known from Drive and not fetched yet (`galleryDrive.ts`). */
  blob: Blob | null
  thumb: Blob | null
  width: number
  height: number
  createdAt: number
  /** Where it was taken from, for a picture the reader captured. */
  from?: string
  /** The same picture in Drive („Sondra/Dateien/Bilder“), once the two are matched. */
  driveId?: string
  /** The folder it was in when last matched with Drive: another one now means it was moved here (1.3.4). */
  syncedFolder?: string
}

export type { ImageRecord }

export interface GalleryItem {
  id: string
  name: string
  createdAt: number
  width?: number
  height?: number
  /** The picture itself, when asked. */
  blob(): Promise<Blob>
  /** The small one for the grid, if one was made. */
  thumb: Blob | null
  from?: string
  /** Kept in Drive too: shown on every device of the account. */
  driveId?: string
  /** Not on this device yet: its bytes come from Drive when it is opened. */
  remote?: boolean
}

/* -- IndexedDB ------------------------------------------------------------------------------------------ */

let db: Promise<IDBDatabase> | null = null
function open(): Promise<IDBDatabase> {
  db ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => {
      const handle = request.result
      handle.createObjectStore('folders', { keyPath: 'id' })
      handle.createObjectStore('images', { keyPath: 'id' }).createIndex('folder', 'folder')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return db
}

async function run<T>(stores: string[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest | void, result?: (request: IDBRequest | undefined) => T): Promise<T> {
  const handle = await open()
  return new Promise<T>((resolve, reject) => {
    const tx = handle.transaction(stores, mode)
    const request = work(tx) ?? undefined
    tx.oncomplete = () => resolve((result ? result(request) : undefined) as T)
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

const idOf = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** Device folders whose handle could not be stored (no structured clone): kept for this visit. */
const loose = new Map<string, GalleryFolder>()

/* -- Folders -------------------------------------------------------------------------------------------- */

export async function listFolders(): Promise<GalleryFolder[]> {
  const stored = await run<GalleryFolder[]>(
    ['folders'],
    'readonly',
    (tx) => tx.objectStore('folders').getAll(),
    (request) => (request?.result ?? []) as GalleryFolder[],
  )
  const all = [...stored, ...[...loose.values()].filter((folder) => !stored.some((known) => known.id === folder.id))]
  const screenshots = all.find((folder) => folder.id === SCREENSHOTS) ?? { id: SCREENSHOTS, name: 'Screenshots', kind: 'app' as const, createdAt: 0 }
  return [screenshots, ...all.filter((folder) => folder.id !== SCREENSHOTS).sort((a, b) => a.createdAt - b.createdAt)]
}

export async function createFolder(name: string, driveId?: string): Promise<GalleryFolder> {
  const folder: GalleryFolder = { id: idOf(), name: cleanName(name) || 'Ordner', kind: 'app', createdAt: Date.now(), ...(driveId ? { driveId } : {}) }
  await run(['folders'], 'readwrite', (tx) => tx.objectStore('folders').put(folder))
  return folder
}

export async function renameFolder(id: string, name: string): Promise<void> {
  const clean = cleanName(name)
  if (!clean || id === SCREENSHOTS) return
  const folders = await listFolders()
  const folder = folders.find((entry) => entry.id === id)
  if (!folder) return
  const renamed = { ...folder, name: clean, ...(folder.driveId ? { renamed: true } : {}) }
  if (loose.has(id)) loose.set(id, renamed)
  else await run(['folders'], 'readwrite', (tx) => tx.objectStore('folders').put(renamed))
}

/** A folder's record as it is (for the match with Drive). */
export async function putFolder(folder: GalleryFolder): Promise<void> {
  if (loose.has(folder.id)) loose.set(folder.id, folder)
  else await run(['folders'], 'readwrite', (tx) => tx.objectStore('folders').put(folder))
}

/** Called with the Drive id of an own folder removed here, so it goes from Drive (and every device) too. */
let onFolderRemoved: ((driveId: string) => void) | null = null
export function setFolderRemovedListener(listener: (driveId: string) => void): void {
  onFolderRemoved = listener
}

/** An app folder with its pictures, or the tab of a device folder (its files stay where they are). */
export async function removeFolder(id: string, quietly = false): Promise<void> {
  if (id === SCREENSHOTS) return
  const known = quietly ? undefined : (await listFolders()).find((folder) => folder.id === id)
  if (known?.kind === 'app' && known.driveId) onFolderRemoved?.(known.driveId)
  loose.delete(id)
  const handle = await open()
  await new Promise<void>((resolve, reject) => {
    const tx = handle.transaction(['folders', 'images'], 'readwrite')
    tx.objectStore('folders').delete(id)
    const index = tx.objectStore('images').index('folder')
    const cursor = index.openKeyCursor(IDBKeyRange.only(id))
    cursor.onsuccess = () => {
      const at = cursor.result
      if (!at) return
      tx.objectStore('images').delete(at.primaryKey)
      at.continue()
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

/** A folder of this device, as a tab. The handle is kept where the browser can store it. */
export async function addDeviceFolder(handle: FileSystemDirectoryHandleLike): Promise<GalleryFolder> {
  // The same folder chosen again is the tab it already has.
  for (const known of await listFolders()) {
    const same = known.kind === 'device' && known.handle && (await (known.handle as FileSystemDirectoryHandleLike & { isSameEntry?: (other: unknown) => Promise<boolean> }).isSameEntry?.(handle).catch(() => false))
    if (same) return known
  }
  const folder: GalleryFolder = { id: idOf(), name: cleanName(handle.name) || 'Ordner', kind: 'device', createdAt: Date.now(), handle }
  try {
    await run(['folders'], 'readwrite', (tx) => tx.objectStore('folders').put(folder))
  } catch {
    loose.set(folder.id, folder)
  }
  return folder
}

const cleanName = (name: string) =>
  name
    .replace(/[\u0000-\u001f]+/g, ' ')
    .trim()
    .slice(0, 60)

/* -- Pictures ------------------------------------------------------------------------------------------- */

async function measure(blob: Blob): Promise<{ width: number; height: number; thumb: Blob | null }> {
  try {
    const bitmap = await createImageBitmap(blob)
    const { width, height } = bitmap
    const scale = Math.min(1, 360 / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const thumb = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8))
    return { width, height, thumb }
  } catch {
    return { width: 0, height: 0, thumb: null }
  }
}

/** Puts a picture in a folder of this gallery; answers its id. */
export async function addImage(folder: string, blob: Blob, name: string, from?: string): Promise<string> {
  const { width, height, thumb } = await measure(blob)
  const record: ImageRecord = { id: idOf(), folder, name: cleanName(name) || 'Bild', blob, thumb, width, height, createdAt: Date.now(), from }
  await run(['images'], 'readwrite', (tx) => tx.objectStore('images').put(record))
  // A picture from the reader: one line in Wrapped's journal, which keeps it if the picture is deleted later.
  if (folder === SCREENSHOTS) note([{ id: `pic:${record.id}`, t: record.createdAt, k: 'pic', ref: record.id }])
  return record.id
}

/** Fetches the bytes of a picture known only from Drive (set by `galleryDrive.ts`, which knows Drive). */
let fetchRemote: ((record: ImageRecord) => Promise<Blob>) | null = null
export function setRemoteFetcher(fetcher: (record: ImageRecord) => Promise<Blob>): void {
  fetchRemote = fetcher
}

function itemOf(record: ImageRecord): GalleryItem {
  let fetched: Promise<Blob> | null = null
  const blob = async (): Promise<Blob> => {
    if (record.blob) return record.blob
    if (!fetchRemote) throw new Error('Dieses Bild liegt in Google Drive — melden Sie Drive an.')
    fetched ??= fetchRemote(record).then(async (bytes) => {
      // Kept here from now on: the next visit shows it without Drive.
      const { width, height, thumb } = await measure(bytes)
      record = { ...record, blob: bytes, thumb: record.thumb ?? thumb, width: width || record.width, height: height || record.height }
      await putRecord(record).catch(() => undefined)
      return bytes
    })
    return fetched
  }
  return { id: record.id, name: record.name, createdAt: record.createdAt, width: record.width || undefined, height: record.height || undefined, blob, thumb: record.thumb, from: record.from, driveId: record.driveId, remote: !record.blob }
}

/* -- For the match with Drive (`galleryDrive.ts`) ------------------------------------------------------------- */

export async function allRecords(): Promise<ImageRecord[]> {
  return run<ImageRecord[]>(['images'], 'readonly', (tx) => tx.objectStore('images').getAll(), (request) => (request?.result ?? []) as ImageRecord[])
}

export async function putRecord(record: ImageRecord): Promise<void> {
  await run(['images'], 'readwrite', (tx) => tx.objectStore('images').put(record))
}

export async function getRecord(id: string): Promise<ImageRecord | undefined> {
  return run<ImageRecord | undefined>(['images'], 'readonly', (tx) => tx.objectStore('images').get(id), (request) => request?.result as ImageRecord | undefined)
}

export { idOf as newImageId, measure as measureImage }

/** The pictures of a folder, newest first (a device folder: by name). */
/** At most this many pictures of a device folder, its subfolders included. */
export const DEVICE_LIMIT = 5000
/** Folders a device folder's walk passes over: Sondra's own bin, system folders. */
const SKIPPED_DIRS = /^(\.|__MACOSX$|Sondra-Papierkorb$|\$RECYCLE\.BIN$|System Volume Information$)/

export async function listItems(folder: GalleryFolder): Promise<GalleryItem[]> {
  if (folder.kind === 'device' && folder.handle) {
    // The folder and every folder in it: a gallery of „Bilder“ has its years and trips below.
    const items: GalleryItem[] = []
    const walk = async (handle: FileSystemDirectoryHandleLike, prefix: string, depth: number) => {
      for await (const entry of handle.values()) {
        if (items.length >= DEVICE_LIMIT) return
        if (entry.kind === 'directory') {
          if (depth < 8 && !SKIPPED_DIRS.test(entry.name) && entry.values) await walk(entry as unknown as FileSystemDirectoryHandleLike, `${prefix}${entry.name}/`, depth + 1)
          continue
        }
        if (!IMAGE_EXT.test(entry.name) || !entry.getFile) continue
        const getFile = entry.getFile.bind(entry)
        items.push({ id: `${folder.id}/${prefix}${entry.name}`, name: `${prefix}${entry.name}`, createdAt: 0, blob: getFile, thumb: null })
      }
    }
    await walk(folder.handle, '', 0)
    return items.sort((a, b) => naturalCompare(a.name, b.name))
  }
  const records = await run<ImageRecord[]>(
    ['images'],
    'readonly',
    (tx) => tx.objectStore('images').index('folder').getAll(IDBKeyRange.only(folder.id)),
    (request) => (request?.result ?? []) as ImageRecord[],
  )
  return records.sort((a, b) => b.createdAt - a.createdAt).map(itemOf)
}

export async function moveImage(id: string, folder: string): Promise<void> {
  const handle = await open()
  await new Promise<void>((resolve, reject) => {
    const tx = handle.transaction(['images'], 'readwrite')
    const store = tx.objectStore('images')
    const get = store.get(id)
    get.onsuccess = () => {
      if (get.result) store.put({ ...(get.result as ImageRecord), folder })
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

/** Called with the Drive id of a picture removed here, so it goes from Drive (and every device) too. */
let onRemoved: ((driveId: string) => void) | null = null
export function setRemovedListener(listener: (driveId: string) => void): void {
  onRemoved = listener
}

/** Out of this gallery only (Drive already lost it). */
export async function deleteRecordQuietly(id: string): Promise<void> {
  await run(['images'], 'readwrite', (tx) => tx.objectStore('images').delete(id))
}

export async function removeImage(id: string): Promise<void> {
  const record = await getRecord(id).catch(() => undefined)
  await run(['images'], 'readwrite', (tx) => tx.objectStore('images').delete(id))
  if (record?.driveId) onRemoved?.(record.driveId)
}

export async function renameImage(id: string, name: string): Promise<void> {
  const clean = cleanName(name)
  if (!clean) return
  const handle = await open()
  await new Promise<void>((resolve, reject) => {
    const tx = handle.transaction(['images'], 'readwrite')
    const store = tx.objectStore('images')
    const get = store.get(id)
    get.onsuccess = () => {
      if (get.result) store.put({ ...(get.result as ImageRecord), name: clean })
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

/** A permission the browser may have dropped for a device folder: answers whether it is held, asking only when `ask` (from a click). */
export async function folderReadable(folder: GalleryFolder, ask: boolean): Promise<boolean> {
  const handle = folder.handle
  if (folder.kind !== 'device' || !handle) return true
  try {
    if ((await handle.queryPermission?.({ mode: 'read' })) === 'granted') return true
    if (ask && (await handle.requestPermission?.({ mode: 'read' })) === 'granted') return true
    return handle.queryPermission === undefined
  } catch {
    return false
  }
}

/**
 * Pictures taken into a folder of this gallery (they are copied: the folder
 * they came from may go away) — from „Bilder hinzufügen“, or a whole folder
 * where the browser cannot keep one (Firefox, Safari, the Android app). Answers
 * how many were images.
 */
export async function importImages(folder: string, files: Iterable<File>, onProgress?: (done: number) => void): Promise<number> {
  let done = 0
  for (const file of files) {
    if (!IMAGE_EXT.test(file.name) && !file.type.startsWith('image/')) continue
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath
    // The folder's own name is the tab's; below it, the path stays part of the name.
    const name = path && path.includes('/') ? path.slice(path.indexOf('/') + 1) : file.name
    await addImage(folder, file, name)
    done += 1
    onProgress?.(done)
  }
  return done
}

/** A small picture for the grid, made from a file of a device folder (only when its tile comes into view). */
export async function thumbOf(blob: Blob): Promise<Blob | null> {
  return (await measure(blob)).thumb
}
