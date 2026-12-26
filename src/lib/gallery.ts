/**
 * The gallery in „Lesen“: pictures kept in folders that show as tabs. One
 * folder is always there — „Screenshots“, where the reader puts what it
 * captures —; others are made by hand, and a folder of this device can be
 * added to look at (read only, its handle remembered).
 *
 * Pictures live in IndexedDB of this browser (not in `localStorage`, which is
 * small and shared): the picture itself and a small preview for the grid.
 * From the viewer they can be saved to the device or to Drive.
 *
 * The pictures, their previews, their names and the names of the folders lie sealed (`vaultFiles.ts`): with this
 * device's key (1.3.13), or with the lock's while it covers the gallery — or for one folder locked by itself (1.3.10).
 * What stays readable is what the match with Drive and the order need: ids, times and measures. A folder of this
 * device is only hidden: its files are the system's.
 */

import { create } from 'zustand'
import { IMAGE_EXT, naturalCompare } from './manga'
import { onForget, onReseal, onVaultOpen, vaultWritable, privateHidden, sealedBy, vaultOpen, vaultSet } from './vault'
import { openBlob, openJson, sealBlob, sealJson, VaultClosedError, type SealedBy } from './vaultFiles'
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
  /** Locked by itself (1.3.10): shows only after the secret, whatever else is open. */
  locked?: boolean
  /** Not to be shown now: locked by itself, and nobody asked for it yet. Never stored. */
  closed?: boolean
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
  /** `blob` holds the sealed bytes as they lie there (`allRecords`, which must not open every picture). */
  still?: { type: string; size: number; by: SealedBy }
}

/** How a record lies there while it is sealed: name and origin, the picture, the preview. */
interface SealedPicture {
  about: Uint8Array<ArrayBuffer>
  blob: Blob | null
  type: string
  size: number
  thumb: Uint8Array<ArrayBuffer> | null
  /** Whose key; missing: the lock's. */
  by?: SealedBy
}
type StoredRecord = ImageRecord & { sealed?: SealedPicture }
type StoredFolder = GalleryFolder & { sealedName?: Uint8Array<ArrayBuffer>; sealedBy?: SealedBy }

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

/* -- Sealed and plain -------------------------------------------------------------------------------------- */

/** The folders locked by themselves, as last read. */
let lockedFolders: ReadonlySet<string> | null = null
async function folderLocked(id: string): Promise<boolean> {
  if (!lockedFolders) await rawFolders()
  return lockedFolders?.has(id) ?? false
}
/** Whose key a folder's pictures lie under: the lock's when it covers the gallery or the folder is locked by itself. */
const byOf = (locked: boolean): SealedBy | null => (vaultSet() && locked ? 'lock' : sealedBy('gallery'))
const sealsFolder = async (id: string): Promise<SealedBy | null> => byOf(vaultSet() && (await folderLocked(id)))
const formOfRecord = (stored: StoredRecord): SealedBy | null => (stored.sealed ? (stored.sealed.by ?? 'lock') : null)
const formOfFolder = (stored: StoredFolder): SealedBy | null => (stored.sealedName ? (stored.sealedBy ?? 'lock') : null)

async function toStored(record: ImageRecord): Promise<StoredRecord> {
  const { still, ...rest } = record
  const by = await sealsFolder(record.folder)
  if (!by) return still ? { ...rest, blob: await openBlob(await bytesOf(record.blob!), still.type, still.by) } : rest
  if (by === 'lock' && !vaultOpen()) throw new VaultClosedError('Die Galerie')
  // Sealed bytes that need the same key go back as they are; otherwise the picture is opened and sealed anew.
  const blob = !record.blob ? null : !still ? await sealBlob(record.blob, by) : still.by === by ? record.blob : await sealBlob(await openBlob(await bytesOf(record.blob), still.type, still.by), by)
  return {
    ...rest,
    name: '',
    from: undefined,
    blob: null,
    thumb: null,
    sealed: {
      about: await sealJson({ name: record.name, from: record.from }, by),
      blob: blob instanceof Uint8Array ? new Blob([blob]) : blob,
      type: still?.type ?? record.blob?.type ?? '',
      size: still?.size ?? record.blob?.size ?? 0,
      thumb: record.thumb ? await sealBlob(record.thumb, by) : null,
      by,
    },
  }
}
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())
/** A record as it can be used; the picture itself stays sealed (`still`) until `pictureOf`. Null while it is locked. */
async function fromStored(stored: StoredRecord): Promise<ImageRecord | null> {
  const { sealed, ...rest } = stored
  if (!sealed) return rest
  const by = sealed.by ?? 'lock'
  if (by === 'lock' && !vaultOpen()) return null
  try {
    const { name, from } = await openJson<{ name: string; from?: string }>(sealed.about, by)
    return {
      ...rest,
      name,
      from,
      blob: sealed.blob,
      thumb: sealed.thumb ? await openBlob(sealed.thumb, 'image/jpeg', by) : null,
      ...(sealed.blob ? { still: { type: sealed.type, size: sealed.size, by } } : {}),
    }
  } catch {
    return null
  }
}
const readable = async (stored: StoredRecord[]): Promise<ImageRecord[]> => (await Promise.all(stored.map(fromStored))).filter((record): record is ImageRecord => record !== null)
/** The picture of a record, opened. */
export async function pictureOf(record: ImageRecord): Promise<Blob | null> {
  if (!record.blob || !record.still) return record.blob
  return openBlob(await bytesOf(record.blob), record.still.type, record.still.by)
}
/** Pictures that lie in Drive as well and whose bytes were fetched here: they can go and come again when looked at. */
async function eachFetched(take: (stored: StoredRecord) => Promise<void> | void): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  for (const id of await keysOf('images')) {
    const stored = await rawRecord(id)
    if (stored?.driveId && stored.syncedFolder === stored.folder && (stored.sealed ? stored.sealed.blob : stored.blob)) await take(stored)
  }
}
export async function fetchedPictures(): Promise<{ count: number; bytes: number }> {
  const sum = { count: 0, bytes: 0 }
  await eachFetched((stored) => {
    sum.count += 1
    sum.bytes += (stored.sealed ? stored.sealed.blob : stored.blob)?.size ?? 0
  })
  return sum
}
export const dropFetchedPictures = (): Promise<void> =>
  eachFetched(async (stored) => {
    const next: StoredRecord = stored.sealed ? { ...stored, sealed: { ...stored.sealed, blob: null } } : { ...stored, blob: null }
    await run(['images'], 'readwrite', (tx) => tx.objectStore('images').put(next))
  })

/** How big the picture is, sealed or not. */
export const pictureSize = (record: ImageRecord): number => record.still?.size ?? record.blob?.size ?? 0

async function folderToStored(folder: GalleryFolder): Promise<StoredFolder> {
  const { closed: _closed, ...rest } = folder
  void _closed
  const by = byOf(Boolean(folder.locked))
  if (!by) return rest
  if (by === 'lock' && !vaultOpen()) throw new VaultClosedError('Die Galerie')
  return { ...rest, name: '', sealedName: await sealJson(folder.name, by), sealedBy: by }
}
async function writeFolder(folder: GalleryFolder): Promise<void> {
  const stored = await folderToStored(folder)
  await run(['folders'], 'readwrite', (tx) => tx.objectStore('folders').put(stored))
  lockedFolders = null
}
async function rawFolders(): Promise<StoredFolder[]> {
  const stored = await run<StoredFolder[]>(
    ['folders'],
    'readonly',
    (tx) => tx.objectStore('folders').getAll(),
    (request) => (request?.result ?? []) as StoredFolder[],
  )
  lockedFolders = new Set(stored.filter((folder) => folder.locked).map((folder) => folder.id))
  return stored
}

const keysOf = (store: 'images' | 'folders') => run<IDBValidKey[]>([store], 'readonly', (tx) => tx.objectStore(store).getAllKeys(), (request) => (request?.result ?? []) as IDBValidKey[])
const rawRecord = (id: IDBValidKey) => run<StoredRecord | undefined>(['images'], 'readonly', (tx) => tx.objectStore('images').get(id), (request) => request?.result as StoredRecord | undefined)

/** Writes what lies in the wrong form again, one at a time: sealed where the lock covers it now, plain where not. */
async function resealGallery(only?: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  for (const folder of await rawFolders()) {
    if (only && folder.id !== only) continue
    if (formOfFolder(folder) === byOf(Boolean(folder.locked))) continue
    const name = folder.sealedName ? await openJson<string>(folder.sealedName, folder.sealedBy).catch(() => null) : folder.name
    if (name === null) continue
    const { sealedName: _name, sealedBy: _by, ...rest } = folder
    void _name
    void _by
    await writeFolder({ ...rest, name })
  }
  await rawFolders()
  for (const id of await keysOf('images')) {
    const stored = await rawRecord(id)
    if (!stored || (only && stored.folder !== only) || formOfRecord(stored) === (await sealsFolder(stored.folder))) continue
    const record = await fromStored(stored)
    if (record) await putRecord(record)
  }
}
onReseal(() => resealGallery(), 'files')
// Forgotten: what is sealed can never be opened again.
onForget(async () => {
  if (typeof indexedDB === 'undefined') return
  for (const id of await keysOf('images')) {
    const stored = await rawRecord(id)
    if (stored && formOfRecord(stored) === 'lock') await deleteRecordQuietly(String(id))
  }
  for (const folder of await rawFolders()) if (formOfFolder(folder) === 'lock' || folder.locked) await run(['folders'], 'readwrite', (tx) => tx.objectStore('folders').delete(folder.id))
  lockedFolders = null
})

/** Locks one folder by itself, or takes that away; its pictures change form at once. */
export async function lockFolder(id: string, locked: boolean): Promise<void> {
  const folder = (await listFolders()).find((entry) => entry.id === id)
  if (!folder || folder.closed) return
  const { locked: _before, ...rest } = folder
  void _before
  const next: GalleryFolder = locked ? { ...rest, locked: true } : rest
  if (loose.has(id)) loose.set(id, next)
  else await writeFolder(next)
  await resealGallery(id)
}

/** Device folders whose handle could not be stored (no structured clone): kept for this visit. */
const loose = new Map<string, GalleryFolder>()

/* -- Folders -------------------------------------------------------------------------------------------- */

/** Whether this device's pictures can be read now: the match with Drive waits otherwise. */
export const galleryReadable = (): boolean => vaultWritable('gallery')
/** Drive ids of folders locked by themselves that cannot be read now: a round passes over them. */
export async function shutDriveFolders(): Promise<string[]> {
  if (vaultOpen()) return []
  return (await rawFolders()).filter((folder) => formOfFolder(folder) === 'lock' && folder.driveId).map((folder) => folder.driveId!)
}

/** The folders. `forDrive`: with their real names, also those locked by themselves — for the match with Drive, never to show. */
export async function listFolders({ forDrive = false }: { forDrive?: boolean } = {}): Promise<GalleryFolder[]> {
  const stored = (
    await Promise.all(
      (await rawFolders()).map(async ({ sealedName, sealedBy: by, ...folder }): Promise<GalleryFolder | null> => {
        const closed = !forDrive && Boolean(folder.locked) && privateHidden()
        const name = sealedName ? (by === 'device' || vaultOpen() ? await openJson<string>(sealedName, by).catch(() => null) : null) : folder.name
        if (closed) return { ...folder, name: 'Gesperrt', closed }
        return name === null ? null : { ...folder, name }
      }),
    )
  ).filter((folder): folder is GalleryFolder => folder !== null)
  const all = [...stored, ...[...loose.values()].filter((folder) => !stored.some((known) => known.id === folder.id))]
  const screenshots = all.find((folder) => folder.id === SCREENSHOTS) ?? { id: SCREENSHOTS, name: 'Screenshots', kind: 'app' as const, createdAt: 0 }
  return [screenshots, ...all.filter((folder) => folder.id !== SCREENSHOTS).sort((a, b) => a.createdAt - b.createdAt)]
}

export async function createFolder(name: string, driveId?: string): Promise<GalleryFolder> {
  const folder: GalleryFolder = { id: idOf(), name: cleanName(name) || 'Ordner', kind: 'app', createdAt: Date.now(), ...(driveId ? { driveId } : {}) }
  await writeFolder(folder)
  return folder
}

export async function renameFolder(id: string, name: string): Promise<void> {
  const clean = cleanName(name)
  if (!clean || id === SCREENSHOTS) return
  const folders = await listFolders()
  const folder = folders.find((entry) => entry.id === id)
  if (!folder || folder.closed) return
  const renamed = { ...folder, name: clean, ...(folder.driveId ? { renamed: true } : {}) }
  if (loose.has(id)) loose.set(id, renamed)
  else await writeFolder(renamed)
}

/** A folder's record as it is (for the match with Drive). */
export async function putFolder(folder: GalleryFolder): Promise<void> {
  if (folder.closed) return
  if (loose.has(folder.id)) loose.set(folder.id, folder)
  else await writeFolder(folder)
}

/** Called with the Drive id of an own folder removed here, so it goes from Drive (and every device) too. */
let onFolderRemoved: ((driveId: string) => void) | null = null
export function setFolderRemovedListener(listener: (driveId: string) => void): void {
  onFolderRemoved = listener
}

/** An app folder with its pictures, or the tab of a device folder (its files stay where they are). */
export async function removeFolder(id: string, quietly = false): Promise<void> {
  if (id === SCREENSHOTS) return
  const known = quietly ? undefined : (await listFolders({ forDrive: true })).find((folder) => folder.id === id)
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
    await writeFolder(folder)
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
  await putRecord(record)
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
    if (record.blob) return (await pictureOf(record))!
    if (!fetchRemote) throw new Error('Dieses Bild liegt in Google Drive — melden Sie Drive an.')
    fetched ??= fetchRemote(record).then(async (bytes) => {
      // Kept here from now on: the next visit shows it without Drive.
      const { width, height, thumb } = await measure(bytes)
      record = { ...record, still: undefined, blob: bytes, thumb: record.thumb ?? thumb, width: width || record.width, height: height || record.height }
      await putRecord(record).catch(() => undefined)
      return bytes
    })
    return fetched
  }
  return { id: record.id, name: record.name, createdAt: record.createdAt, width: record.width || undefined, height: record.height || undefined, blob, thumb: record.thumb, from: record.from, driveId: record.driveId, remote: !record.blob }
}

/* -- For the match with Drive (`galleryDrive.ts`) ------------------------------------------------------------- */

export async function allRecords(): Promise<ImageRecord[]> {
  return readable(await run<StoredRecord[]>(['images'], 'readonly', (tx) => tx.objectStore('images').getAll(), (request) => (request?.result ?? []) as StoredRecord[]))
}

export async function putRecord(record: ImageRecord): Promise<void> {
  const stored = await toStored(record)
  await run(['images'], 'readwrite', (tx) => tx.objectStore('images').put(stored))
}

export async function getRecord(id: string): Promise<ImageRecord | undefined> {
  const stored = await rawRecord(id)
  return stored ? ((await fromStored(stored)) ?? undefined) : undefined
}

export { idOf as newImageId, measure as measureImage }

/** The pictures of a folder, newest first (a device folder: by name). */
/** At most this many pictures of a device folder, its subfolders included. */
export const DEVICE_LIMIT = 5000
/** Folders a device folder's walk passes over: Sondra's own bin, system folders. */
const SKIPPED_DIRS = /^(\.|__MACOSX$|Sondra-Papierkorb$|\$RECYCLE\.BIN$|System Volume Information$)/

export async function listItems(folder: GalleryFolder): Promise<GalleryItem[]> {
  if (folder.closed) return []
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
  const records = await readable(
    await run<StoredRecord[]>(
      ['images'],
      'readonly',
      (tx) => tx.objectStore('images').index('folder').getAll(IDBKeyRange.only(folder.id)),
      (request) => (request?.result ?? []) as StoredRecord[],
    ),
  )
  return records.sort((a, b) => b.createdAt - a.createdAt).map(itemOf)
}

export async function moveImage(id: string, folder: string): Promise<void> {
  const record = await getRecord(id)
  if (record) await putRecord({ ...record, folder })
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
  if (record && isGalleryFavorite({ id: record.id, driveId: record.driveId })) {
    setGalleryFavorite({ id: record.id, driveId: record.driveId }, false)
  }
  if (record?.driveId) onRemoved?.(record.driveId)
}

export async function renameImage(id: string, name: string): Promise<void> {
  const clean = cleanName(name)
  if (!clean) return
  const record = await getRecord(id)
  if (record) await putRecord({ ...record, name: clean })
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

/* -- Favorites & gallery metadata ----------------------------------------------------------------------- */

export const GALLERY_META_KEY = 'sondra:galerie:meta'

export interface GalleryMetaEntry {
  favorite: boolean
  favoriteAt: number
}

export interface GalleryMetaFile {
  version: 1
  updatedAt: number
  items: Record<string, GalleryMetaEntry>
}

export type GalleryMetaTarget =
  | string
  | {
      id?: string
      driveId?: string
      name?: string
      folderId?: string
      folderKind?: 'app' | 'device'
      folderName?: string
    }

export function emptyGalleryMeta(): GalleryMetaFile {
  return { version: 1, updatedAt: 0, items: {} }
}

/** Stable metadata key for a gallery picture: Drive id across devices, device path on this device, or local id. */
export function galleryItemKey(target: GalleryMetaTarget): string {
  if (typeof target === 'string') return target.trim()
  if (target.driveId) return `drive:${target.driveId}`
  if (target.folderKind === 'device' || (target.id && target.id.includes('/'))) {
    const ref = target.id || `${target.folderId ?? ''}/${target.name ?? ''}`
    return ref ? `device:${ref}` : ''
  }
  if (target.id) return `local:${target.id}`
  if (target.folderId && target.name) return `path:${target.folderId}/${target.name}`
  if (target.name) return `name:${target.name}`
  return ''
}

function galleryItemAliases(target: GalleryMetaTarget): string[] {
  const primary = galleryItemKey(target)
  const keys = primary ? [primary] : []
  if (typeof target === 'string') return keys
  if (target.driveId && target.id) {
    const localKey = target.id.includes('/') ? `device:${target.id}` : `local:${target.id}`
    if (!keys.includes(localKey)) keys.push(localKey)
  }
  if (target.folderId && target.name) {
    const pathKey = `path:${target.folderId}/${target.name}`
    if (!keys.includes(pathKey)) keys.push(pathKey)
  }
  return keys
}

export function parseGalleryMeta(raw: unknown): GalleryMetaFile {
  let value = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return emptyGalleryMeta()
    }
  }
  if (!value || typeof value !== 'object') return emptyGalleryMeta()
  const obj = value as { updatedAt?: unknown; items?: unknown }
  const items: Record<string, GalleryMetaEntry> = {}
  let maxAt = 0
  if (obj.items && typeof obj.items === 'object' && !Array.isArray(obj.items)) {
    for (const [key, entry] of Object.entries(obj.items as Record<string, unknown>)) {
      const cleanKey = key.trim()
      if (!cleanKey || !entry || typeof entry !== 'object') continue
      const candidate = entry as { favorite?: unknown; favoriteAt?: unknown }
      if (typeof candidate.favorite !== 'boolean') continue
      const at = typeof candidate.favoriteAt === 'number' && Number.isFinite(candidate.favoriteAt) && candidate.favoriteAt >= 0 ? Math.floor(candidate.favoriteAt) : 0
      items[cleanKey] = { favorite: candidate.favorite, favoriteAt: at }
      if (at > maxAt) maxAt = at
    }
  }
  const declared = typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt >= 0 ? Math.floor(obj.updatedAt) : 0
  return { version: 1, updatedAt: Math.max(declared, maxAt), items }
}

/** Per-key timestamp merge: newer `favoriteAt` always wins; equal timestamps prefer `favorite: true`. */
export function mergeGalleryMeta(local: GalleryMetaFile, remote: GalleryMetaFile): GalleryMetaFile {
  const a = parseGalleryMeta(local)
  const b = parseGalleryMeta(remote)
  const items: Record<string, GalleryMetaEntry> = {}
  const keys = new Set([...Object.keys(a.items), ...Object.keys(b.items)])
  let updatedAt = Math.max(a.updatedAt, b.updatedAt)
  for (const key of keys) {
    const left = a.items[key]
    const right = b.items[key]
    let chosen: GalleryMetaEntry
    if (left && right) {
      if (left.favoriteAt > right.favoriteAt) chosen = left
      else if (right.favoriteAt > left.favoriteAt) chosen = right
      else chosen = { favorite: left.favorite || right.favorite, favoriteAt: left.favoriteAt }
    } else {
      chosen = (left ?? right)!
    }
    items[key] = { favorite: chosen.favorite, favoriteAt: chosen.favoriteAt }
    if (chosen.favoriteAt > updatedAt) updatedAt = chosen.favoriteAt
  }
  return { version: 1, updatedAt, items }
}

export function sameGalleryMeta(a: GalleryMetaFile, b: GalleryMetaFile): boolean {
  const aKeys = Object.keys(a.items)
  const bKeys = Object.keys(b.items)
  if (aKeys.length !== bKeys.length) return false
  for (const key of aKeys) {
    const left = a.items[key]
    const right = b.items[key]
    if (!right || left.favorite !== right.favorite || left.favoriteAt !== right.favoriteAt) return false
  }
  return true
}

function readStoredMeta(): GalleryMetaFile {
  if (typeof localStorage === 'undefined') return emptyGalleryMeta()
  try {
    return parseGalleryMeta(localStorage.getItem(GALLERY_META_KEY))
  } catch {
    return emptyGalleryMeta()
  }
}

function writeStoredMeta(meta: GalleryMetaFile): void {
  if (typeof localStorage === 'undefined') return
  try {
    if (Object.keys(meta.items).length === 0) localStorage.removeItem(GALLERY_META_KEY)
    else localStorage.setItem(GALLERY_META_KEY, JSON.stringify(meta))
  } catch {
    /* ignore storage quota or private-mode errors */
  }
}

export const useGalleryMeta = create<GalleryMetaFile>(() => readStoredMeta())

const metaListeners = new Set<(meta: GalleryMetaFile) => void>()

/** Subscribes to local user-driven metadata changes (used by Drive sync). */
export function onGalleryMetaChange(listener: (meta: GalleryMetaFile) => void): () => void {
  metaListeners.add(listener)
  return () => metaListeners.delete(listener)
}

export function readGalleryMeta(): GalleryMetaFile {
  return useGalleryMeta.getState()
}

export function reloadGalleryMeta(): GalleryMetaFile {
  const fresh = readStoredMeta()
  useGalleryMeta.setState(fresh, true)
  return fresh
}

export function applyGalleryMeta(next: GalleryMetaFile, options: { notifyLocal?: boolean } = {}): GalleryMetaFile {
  const clean = parseGalleryMeta(next)
  writeStoredMeta(clean)
  useGalleryMeta.setState(clean, true)
  if (options.notifyLocal) {
    for (const listener of metaListeners) listener(clean)
  }
  return clean
}

export const GALLERY_META_FILE = '.sondra-galerie.json'

/** Keeps only portable entries (`drive:` or explicit non-local keys) for syncing to Drive. */
export function driveSyncableMeta(meta: GalleryMetaFile): GalleryMetaFile {
  const clean = parseGalleryMeta(meta)
  const items: GalleryMetaFile['items'] = {}
  let updatedAt = 0
  for (const [key, entry] of Object.entries(clean.items)) {
    if (key.startsWith('device:') || key.startsWith('local:')) continue
    items[key] = entry
    if (entry.favoriteAt > updatedAt) updatedAt = entry.favoriteAt
  }
  return { version: 1, updatedAt, items }
}

export function isGalleryFavorite(target: GalleryMetaTarget, meta: GalleryMetaFile = useGalleryMeta.getState()): boolean {
  for (const key of galleryItemAliases(target)) {
    const entry = meta.items[key]
    if (entry !== undefined) return entry.favorite
  }
  return false
}

export function setGalleryFavorite(target: GalleryMetaTarget, favorite: boolean, at?: number): boolean {
  const key = galleryItemKey(target)
  if (!key) return false
  const current = useGalleryMeta.getState()
  let prevAt = current.items[key]?.favoriteAt ?? 0
  let stale: string | null = null
  if (typeof target !== 'string' && target.driveId && target.id) {
    const candidate = target.id.includes('/') ? `device:${target.id}` : `local:${target.id}`
    if (candidate !== key) {
      stale = candidate
      prevAt = Math.max(prevAt, current.items[candidate]?.favoriteAt ?? 0)
    }
  }
  const stamp = at !== undefined ? Math.max(0, Math.floor(at)) : Math.max(Date.now(), prevAt + 1)
  const items: Record<string, GalleryMetaEntry> = { ...current.items, [key]: { favorite, favoriteAt: stamp } }
  if (stale) delete items[stale]
  const next: GalleryMetaFile = { version: 1, updatedAt: Math.max(current.updatedAt, stamp), items }
  applyGalleryMeta(next, { notifyLocal: true })
  return favorite
}

export function toggleGalleryFavorite(target: GalleryMetaTarget, at?: number): boolean {
  const next = !isGalleryFavorite(target)
  return setGalleryFavorite(target, next, at)
}

/** Moves a metadata entry when a local picture gains or changes its Drive id, preserving the newer timestamp. */
export function promoteGalleryMetaKey(fromKey: string, toKey: string): boolean {
  const from = fromKey.trim()
  const to = toKey.trim()
  if (!from || !to || from === to) return false
  const current = useGalleryMeta.getState()
  const source = current.items[from]
  if (!source) return false
  const existing = current.items[to]
  const winner =
    !existing || source.favoriteAt > existing.favoriteAt
      ? source
      : existing.favoriteAt > source.favoriteAt
        ? existing
        : { favorite: source.favorite || existing.favorite, favoriteAt: source.favoriteAt }
  const items: Record<string, GalleryMetaEntry> = { ...current.items, [to]: winner }
  delete items[from]
  applyGalleryMeta({ version: 1, updatedAt: Math.max(current.updatedAt, winner.favoriteAt), items }, { notifyLocal: false })
  return true
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key === GALLERY_META_KEY) reloadGalleryMeta()
  })
}
onVaultOpen(() => void reloadGalleryMeta())

/* -- Bridge to the image editor (`ImagePanel.tsx`) ------------------------------------------------------ */

export interface GalleryEditLink {
  itemId: string
  folderId: string
  folderKind: 'app' | 'device'
  folderName?: string
  name: string
  assetId: string
  driveId?: string
}

export interface SaveEditedResult {
  id: string
  folderId: string
  mode: 'copy' | 'replace'
  name: string
}

export const useGalleryEditLink = create<{ link: GalleryEditLink | null }>(() => ({ link: null }))

export function setGalleryEditLink(link: GalleryEditLink | null): void {
  useGalleryEditLink.setState({ link })
}

export function getGalleryEditLink(assetId?: string): GalleryEditLink | null {
  const link = useGalleryEditLink.getState().link
  if (!link) return null
  if (assetId !== undefined && link.assetId !== assetId) return null
  return link
}

export function clearGalleryEditLink(assetId?: string): void {
  const current = useGalleryEditLink.getState().link
  if (!current) return
  if (assetId !== undefined && current.assetId !== assetId) return
  useGalleryEditLink.setState({ link: null })
}

let onGallerySaved: (() => void) | null = null
export function setGallerySavedListener(listener: () => void): void {
  onGallerySaved = listener
}

/** Saves an edited picture from the image tool back into its gallery folder (as a copy or replacing the original). */
export async function saveEditedToGallery(
  blob: Blob,
  name: string,
  mode: 'copy' | 'replace',
  linkOverride?: GalleryEditLink | null,
): Promise<SaveEditedResult> {
  const link = linkOverride ?? getGalleryEditLink()
  if (!link) throw new Error('Kein Galerie-Bild zum Zurückspeichern verknüpft.')
  const effectiveMode: 'copy' | 'replace' = link.folderKind === 'app' ? mode : 'copy'
  const folders = await listFolders()
  const hasFolder = link.folderKind === 'app' && folders.some((entry) => entry.kind === 'app' && entry.id === link.folderId)
  const targetFolderId = hasFolder ? link.folderId : SCREENSHOTS
  const finalName = cleanName(name) || cleanName(link.name.split('/').pop() ?? link.name) || 'Bild'

  if (effectiveMode === 'replace') {
    const existing = await getRecord(link.itemId)
    if (existing) {
      const oldDriveId = existing.driveId
      if (oldDriveId) {
        promoteGalleryMetaKey(galleryItemKey({ driveId: oldDriveId }), galleryItemKey({ id: existing.id }))
      }
      const { width, height, thumb } = await measure(blob)
      const updated: ImageRecord = {
        ...existing,
        still: undefined,
        folder: targetFolderId,
        name: finalName,
        blob,
        thumb,
        width,
        height,
        driveId: undefined,
        syncedFolder: undefined,
      }
      await putRecord(updated)
      if (oldDriveId) onRemoved?.(oldDriveId)
      const active = useGalleryEditLink.getState().link
      if (active && active.assetId === link.assetId) {
        setGalleryEditLink({ ...active, folderId: targetFolderId, name: finalName, driveId: undefined })
      }
      onGallerySaved?.()
      return { id: existing.id, folderId: targetFolderId, mode: 'replace', name: finalName }
    }
  }

  const id = await addImage(targetFolderId, blob, finalName)
  onGallerySaved?.()
  return { id, folderId: targetFolderId, mode: 'copy', name: finalName }
}

/* -- Pure viewer helpers: slideshow & pinch-zoom / pan -------------------------------------------------- */

export const SLIDESHOW_SECONDS = [3, 5, 8, 12] as const
export type SlideshowSeconds = (typeof SLIDESHOW_SECONDS)[number]
export const DEFAULT_SLIDESHOW_SECONDS: SlideshowSeconds = 5

export function nextSlideshowIndex(current: number, total: number, loop = true): number | null {
  if (!Number.isFinite(total) || total <= 0) return null
  const count = Math.floor(total)
  const safe = Math.min(count - 1, Math.max(0, Number.isFinite(current) ? Math.floor(current) : 0))
  if (safe + 1 < count) return safe + 1
  return loop ? 0 : null
}

export function slideshowProgress(elapsedMs: number, intervalSeconds: number): number {
  if (!Number.isFinite(intervalSeconds) || intervalSeconds <= 0) return 0
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0
  return Math.min(1, elapsedMs / (intervalSeconds * 1000))
}

export const GALLERY_ZOOM_MIN = 1
export const GALLERY_ZOOM_MAX = 4
export const GALLERY_DOUBLE_TAP_ZOOM = 2.5
export const GALLERY_ZOOM_STOPS = [1, 1.25, 1.5, 2, 2.5, 3, 4] as const

export interface GalleryViewTransform {
  scale: number
  x: number
  y: number
}

export function clampGalleryZoom(scale: number, min = GALLERY_ZOOM_MIN, max = GALLERY_ZOOM_MAX): number {
  if (!Number.isFinite(scale)) return min
  return Math.min(max, Math.max(min, scale))
}

export function clampGalleryPan(
  pan: { x: number; y: number },
  scale: number,
  viewport: { width: number; height: number },
  content: { width: number; height: number },
): { x: number; y: number } {
  const s = clampGalleryZoom(scale)
  const vw = Number.isFinite(viewport.width) && viewport.width > 0 ? viewport.width : 0
  const vh = Number.isFinite(viewport.height) && viewport.height > 0 ? viewport.height : 0
  const cw = Number.isFinite(content.width) && content.width > 0 ? content.width : 0
  const ch = Number.isFinite(content.height) && content.height > 0 ? content.height : 0
  if (s <= 1) return { x: 0, y: 0 }
  const maxX = Math.max(0, (cw * s - vw) / 2)
  const maxY = Math.max(0, (ch * s - vh) / 2)
  const rawX = Number.isFinite(pan.x) ? pan.x : 0
  const rawY = Number.isFinite(pan.y) ? pan.y : 0
  const x = Math.min(maxX, Math.max(-maxX, rawX))
  const y = Math.min(maxY, Math.max(-maxY, rawY))
  return { x: x || 0, y: y || 0 }
}

/** Zooms towards `point` (relative to the viewport origin) keeping the picture point under the pointer steady. */
export function zoomAroundPoint(
  current: GalleryViewTransform,
  nextScale: number,
  point: { x: number; y: number },
  center: { x: number; y: number },
  viewport: { width: number; height: number },
  content: { width: number; height: number },
): GalleryViewTransform {
  const prevScale = clampGalleryZoom(current.scale)
  const scale = clampGalleryZoom(nextScale)
  if (scale <= 1) return { scale: 1, x: 0, y: 0 }
  const fx = point.x - center.x
  const fy = point.y - center.y
  const ix = (fx - current.x) / prevScale
  const iy = (fy - current.y) / prevScale
  const clamped = clampGalleryPan({ x: fx - ix * scale, y: fy - iy * scale }, scale, viewport, content)
  return { scale, x: clamped.x, y: clamped.y }
}

/** Applies a two-finger pinch gesture (scale + midpoint drag) relative to the gesture start snapshot. */
export function pinchGalleryTransform(
  start: GalleryViewTransform,
  startMid: { x: number; y: number },
  currentMid: { x: number; y: number },
  ratio: number,
  center: { x: number; y: number },
  viewport: { width: number; height: number },
  content: { width: number; height: number },
): GalleryViewTransform {
  const prevScale = clampGalleryZoom(start.scale)
  const factor = Number.isFinite(ratio) && ratio > 0 ? ratio : 1
  const scale = clampGalleryZoom(prevScale * factor)
  if (scale <= 1) return { scale: 1, x: 0, y: 0 }
  const ix = (startMid.x - center.x - start.x) / prevScale
  const iy = (startMid.y - center.y - start.y) / prevScale
  const rawX = currentMid.x - center.x - ix * scale
  const rawY = currentMid.y - center.y - iy * scale
  const clamped = clampGalleryPan({ x: rawX, y: rawY }, scale, viewport, content)
  return { scale, x: clamped.x, y: clamped.y }
}

export function toggleDoubleTapZoom(
  current: GalleryViewTransform,
  point: { x: number; y: number },
  center: { x: number; y: number },
  viewport: { width: number; height: number },
  content: { width: number; height: number },
): GalleryViewTransform {
  if (current.scale > 1.05) return { scale: 1, x: 0, y: 0 }
  return zoomAroundPoint(current, GALLERY_DOUBLE_TAP_ZOOM, point, center, viewport, content)
}

export function stepGalleryZoom(scale: number, direction: 'in' | 'out'): number {
  const current = clampGalleryZoom(scale)
  if (direction === 'in') {
    return GALLERY_ZOOM_STOPS.find((stop) => stop > current + 0.01) ?? GALLERY_ZOOM_MAX
  }
  for (let i = GALLERY_ZOOM_STOPS.length - 1; i >= 0; i -= 1) {
    if (GALLERY_ZOOM_STOPS[i] < current - 0.01) return GALLERY_ZOOM_STOPS[i]
  }
  return GALLERY_ZOOM_MIN
}

export function formatGalleryZoom(scale: number): string {
  return `${Math.round(clampGalleryZoom(scale) * 100)} %`
}

