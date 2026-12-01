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

const DB = 'sondra-galerie'
export const SCREENSHOTS = 'screenshots'

export interface GalleryFolder {
  id: string
  name: string
  /** `app`: kept here; `device`: a folder of this device, looked at. */
  kind: 'app' | 'device'
  createdAt: number
  handle?: FileSystemDirectoryHandleLike
}

/** What is used of a directory handle. */
export interface FileSystemDirectoryHandleLike {
  name: string
  values(): AsyncIterable<{ kind: 'file' | 'directory'; name: string; getFile?: () => Promise<File> }>
  queryPermission?(options: { mode: 'read' }): Promise<'granted' | 'denied' | 'prompt'>
  requestPermission?(options: { mode: 'read' }): Promise<'granted' | 'denied' | 'prompt'>
}

interface ImageRecord {
  id: string
  folder: string
  name: string
  blob: Blob
  thumb: Blob | null
  width: number
  height: number
  createdAt: number
  /** Where it was taken from, for a picture the reader captured. */
  from?: string
}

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

export async function createFolder(name: string): Promise<GalleryFolder> {
  const folder: GalleryFolder = { id: idOf(), name: cleanName(name) || 'Ordner', kind: 'app', createdAt: Date.now() }
  await run(['folders'], 'readwrite', (tx) => tx.objectStore('folders').put(folder))
  return folder
}

export async function renameFolder(id: string, name: string): Promise<void> {
  const clean = cleanName(name)
  if (!clean || id === SCREENSHOTS) return
  const folders = await listFolders()
  const folder = folders.find((entry) => entry.id === id)
  if (!folder) return
  const renamed = { ...folder, name: clean }
  if (loose.has(id)) loose.set(id, renamed)
  else await run(['folders'], 'readwrite', (tx) => tx.objectStore('folders').put(renamed))
}

/** An app folder with its pictures, or the tab of a device folder (its files stay where they are). */
export async function removeFolder(id: string): Promise<void> {
  if (id === SCREENSHOTS) return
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
  return record.id
}

function itemOf(record: ImageRecord): GalleryItem {
  return { id: record.id, name: record.name, createdAt: record.createdAt, width: record.width, height: record.height, blob: async () => record.blob, thumb: record.thumb, from: record.from }
}

/** The pictures of a folder, newest first (a device folder: by name). */
export async function listItems(folder: GalleryFolder): Promise<GalleryItem[]> {
  if (folder.kind === 'device' && folder.handle) {
    const items: GalleryItem[] = []
    for await (const entry of folder.handle.values()) {
      if (entry.kind !== 'file' || !IMAGE_EXT.test(entry.name) || !entry.getFile) continue
      const getFile = entry.getFile.bind(entry)
      items.push({ id: `${folder.id}/${entry.name}`, name: entry.name, createdAt: 0, blob: getFile, thumb: null })
    }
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

export async function removeImage(id: string): Promise<void> {
  await run(['images'], 'readwrite', (tx) => tx.objectStore('images').delete(id))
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
