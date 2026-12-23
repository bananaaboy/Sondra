/**
 * The Tresor (1.3.10): files that lie really encrypted in Sondra. Each is cut into pieces of 1 MB, every piece sealed
 * with AES-GCM under the key of the files (`vaultFiles.ts`) and bound to its file and its number, so none can be
 * swapped or moved; names, sizes, dates and the small pictures are sealed too. IndexedDB `sondra-tresor` holds them.
 *
 * It opens only with the lock's secret — each time it is entered in a visit (`privateHidden`), whatever parts the
 * lock covers. A film is played by range: the service worker asks this page for pieces, and nothing opened is written
 * anywhere. It lives on this device only, and it is no backup: clearing the browser's data or „Vergessen“ takes it.
 */
import { create } from 'zustand'
import { onVaultState, privateHidden, vaultSet } from './vault'
import { fileKey, openJson, openPiece, sealJson, sealPiece, VaultClosedError } from './vaultFiles'

export interface SafeFile {
  id: string
  name: string
  type: string
  size: number
  /** Last changed, as the file said. */
  modified: number
  added: number
  /** A small picture of it, as a data address. */
  thumb?: string
  duration?: number
}
interface Row {
  id: string
  about: Uint8Array<ArrayBuffer>
  /** Its size, for the overview of the storage. */
  bytes: number
  /** Still being put in; a visit that ended before the last piece leaves it so, and the next one clears it. */
  open?: number
}

const DB = 'sondra-tresor'
export const PIECE = 1024 * 1024
const about = (id: string, piece: number) => `${id}/${piece}`

let opening: Promise<IDBDatabase> | null = null
function db(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('files', { keyPath: 'id' })
      request.result.createObjectStore('pieces')
    }
    request.onsuccess = () => {
      const base = request.result
      const gone = () => {
        base.close()
        opening = null
      }
      base.onversionchange = gone
      base.onclose = gone
      resolve(base)
    }
    request.onerror = () => {
      opening = null
      reject(request.error ?? new Error('Der Tresor liess sich nicht öffnen.'))
    }
  })
  return opening
}
async function run<T>(stores: string[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const base = await db()
  return new Promise((resolve, reject) => {
    const tx = base.transaction(stores, mode)
    let request: IDBRequest<T> | void
    try {
      request = work(tx)
    } catch (error) {
      tx.abort()
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }
    tx.oncomplete = () => resolve(request ? request.result : undefined)
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Schreiben abgebrochen'))
  })
}

const key = async () => {
  if (privateHidden() || !vaultSet()) throw new VaultClosedError('Der Tresor')
  const found = fileKey()
  if (!found) throw new VaultClosedError('Der Tresor')
  return found
}

interface SafeState {
  files: SafeFile[] | null
  /** What is going in now. */
  busy: { name: string; done: number; of: number; index: number; count: number } | null
  problem: string | null
}
export const useSafe = create<SafeState>(() => ({ files: null, busy: null, problem: null }))
// Locked: names and pictures leave the memory of the page too.
onVaultState(() => {
  if (privateHidden()) useSafe.setState({ files: null, problem: null })
})

const dropPieces = (tx: IDBTransaction, id: string) => tx.objectStore('pieces').delete(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]))

/** Reads the list; what an interrupted visit left half inside goes. */
export async function openSafe(): Promise<void> {
  if (!vaultSet()) return useSafe.setState({ files: [] })
  await key()
  const rows = ((await run<Row[]>(['files'], 'readonly', (tx) => tx.objectStore('files').getAll())) ?? [])
  const busy = useSafe.getState().busy !== null
  const files: SafeFile[] = []
  let unreadable = 0
  for (const row of rows) {
    if (row.open) {
      if (!busy && Date.now() - row.open > 60_000) await remove(row.id)
      continue
    }
    try {
      files.push(await openJson<SafeFile>(row.about))
    } catch {
      unreadable += 1
    }
  }
  if (privateHidden()) return
  useSafe.setState({ files, problem: unreadable > 0 ? `${unreadable} ${unreadable === 1 ? 'Datei liess' : 'Dateien liessen'} sich nicht entschlüsseln.` : null })
}

const remove = (id: string) =>
  run(['files', 'pieces'], 'readwrite', (tx) => {
    tx.objectStore('files').delete(id)
    dropPieces(tx, id)
  })

async function pictureOf(file: File): Promise<Pick<SafeFile, 'thumb' | 'duration'>> {
  const kind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : null
  if (!kind) return {}
  try {
    const { thumbnailFor } = await import('./thumbnails')
    const made = await thumbnailFor(file, kind, `tresor|${file.name}|${file.size}|${file.lastModified}`)
    const out: Pick<SafeFile, 'thumb' | 'duration'> = made.duration ? { duration: made.duration } : {}
    if (made.url) {
      const blob = await (await fetch(made.url)).blob()
      out.thumb = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(blob)
      })
    }
    return out
  } catch {
    return {}
  }
}

/** One file, sealed piece by piece: never more of it in memory than a few pieces. */
async function putOne(file: File, progress: (done: number) => void, signal?: AbortSignal): Promise<SafeFile> {
  const seal = await key()
  const id = crypto.randomUUID()
  const picture = await pictureOf(file)
  const entry: SafeFile = { id, name: file.name, type: file.type, size: file.size, modified: file.lastModified || Date.now(), added: Date.now(), ...picture }
  const row: Row = { id, about: await sealJson(entry), bytes: file.size, open: Date.now() }
  await run(['files'], 'readwrite', (tx) => void tx.objectStore('files').put(row))
  try {
    for (let n = 0; n * PIECE < file.size; n += 1) {
      signal?.throwIfAborted()
      const plain = await file.slice(n * PIECE, (n + 1) * PIECE).arrayBuffer()
      const sealed = await sealPiece(seal, plain, about(id, n))
      await run(['pieces'], 'readwrite', (tx) => void tx.objectStore('pieces').put(sealed, [id, n]))
      progress(Math.min(file.size, (n + 1) * PIECE))
    }
    const { open: _open, ...whole } = row
    void _open
    await run(['files'], 'readwrite', (tx) => void tx.objectStore('files').put(whole))
  } catch (error) {
    await remove(id).catch(() => undefined)
    throw error
  }
  return entry
}

let stopping: AbortController | null = null
export const stopPutting = () => stopping?.abort()

/** Files into the Tresor, one after the other. The originals stay where they are; gives back how many went in. */
export async function putInSafe(files: File[]): Promise<number> {
  if (files.length === 0 || stopping) return 0
  const controller = new AbortController()
  stopping = controller
  void navigator.storage?.persist?.().catch(() => undefined)
  let count = 0
  try {
    for (const [index, file] of files.entries()) {
      const step = (done: number) => useSafe.setState({ busy: { name: file.name, done, of: file.size, index: index + 1, count: files.length } })
      step(0)
      const entry = await putOne(file, step, controller.signal)
      count += 1
      if (!privateHidden()) useSafe.setState((state) => ({ files: [...(state.files ?? []), entry], problem: null }))
    }
  } catch (error) {
    if (!controller.signal.aborted) {
      const full = error instanceof DOMException && error.name === 'QuotaExceededError'
      useSafe.setState({ problem: full ? 'Der Speicher des Browsers ist voll — die Datei passt nicht mehr in den Tresor.' : error instanceof Error ? error.message : 'Das liess sich nicht in den Tresor legen.' })
    }
  } finally {
    stopping = null
    useSafe.setState({ busy: null })
  }
  return count
}

export async function removeFromSafe(ids: string[]): Promise<void> {
  await key()
  for (const id of ids) await remove(id)
  useSafe.setState((state) => ({ files: state.files?.filter((file) => !ids.includes(file.id)) ?? null }))
}
export async function renameInSafe(id: string, name: string): Promise<void> {
  const entry = useSafe.getState().files?.find((file) => file.id === id)
  if (!entry || !name.trim()) return
  const next = { ...entry, name: name.trim() }
  const row: Row = { id, about: await sealJson(next), bytes: next.size }
  await run(['files'], 'readwrite', (tx) => void tx.objectStore('files').put(row))
  useSafe.setState((state) => ({ files: state.files?.map((file) => (file.id === id ? next : file)) ?? null }))
}

/** The last pieces opened: a player asks for neighbouring ranges, often inside the same piece. */
const recent = new Map<string, Uint8Array<ArrayBuffer>>()
onVaultState(() => privateHidden() && recent.clear())
async function pieceOf(id: string, n: number): Promise<Uint8Array<ArrayBuffer>> {
  const name = about(id, n)
  const had = recent.get(name)
  if (had) return had
  const seal = await key()
  const data = await run<Uint8Array<ArrayBuffer>>(['pieces'], 'readonly', (tx) => tx.objectStore('pieces').get([id, n]))
  if (!data) throw new Error('Ein Stück dieser Datei fehlt im Tresor.')
  const plain = await openPiece(seal, data, name)
  recent.set(name, plain)
  if (recent.size > 6) recent.delete(recent.keys().next().value!)
  return plain
}

/** `start` to `end` (inclusive) of a file, opened. */
export async function safeRange(id: string, start: number, end: number): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(end - start + 1)
  for (let n = Math.floor(start / PIECE); n * PIECE <= end; n += 1) {
    const plain = await pieceOf(id, n)
    const from = Math.max(start, n * PIECE)
    const to = Math.min(end + 1, n * PIECE + plain.length)
    if (to <= from) break
    out.set(plain.subarray(from - n * PIECE, to - n * PIECE), from - start)
  }
  return out
}

/** The whole file, opened — for a picture, for handing it on. */
export async function safeBlob(id: string, onProgress?: (done: number) => void, signal?: AbortSignal): Promise<Blob> {
  const file = useSafe.getState().files?.find((entry) => entry.id === id)
  if (!file) throw new VaultClosedError('Der Tresor')
  const parts: Blob[] = []
  for (let n = 0; n * PIECE < file.size; n += 1) {
    signal?.throwIfAborted()
    parts.push(new Blob([await pieceOf(id, n)]))
    onProgress?.(Math.min(file.size, (n + 1) * PIECE))
  }
  return new Blob(parts, { type: file.type })
}

/** Out of the Tresor onto the disk, straight through where the browser can write a file itself. False: cancelled. */
export async function saveFromSafe(file: SafeFile, onProgress?: (done: number) => void): Promise<boolean> {
  type Picker = { showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle> }
  const pick = (window as unknown as Picker).showSaveFilePicker
  if (pick) {
    let handle: FileSystemFileHandle
    try {
      handle = await pick.call(window, { suggestedName: file.name })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return false
      throw error
    }
    const sink = await handle.createWritable()
    try {
      for (let n = 0; n * PIECE < file.size; n += 1) {
        await sink.write(await pieceOf(file.id, n))
        onProgress?.(Math.min(file.size, (n + 1) * PIECE))
      }
      await sink.close()
    } catch (error) {
      await sink.abort().catch(() => undefined)
      throw error
    }
    return true
  }
  const { saveBytes } = await import('./download')
  saveBytes(await safeBlob(file.id, onProgress), file.name, file.type)
  return true
}

/* -- Playing ------------------------------------------------------------------------------------------------- */

let answering = false
/** The worker asks for a range of a film; locked, it gets nothing. */
function answerRanges(): void {
  if (answering || !navigator.serviceWorker) return
  answering = true
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as { type?: string; id?: string; start?: number; end?: number } | null
    const port = event.ports[0]
    if (!port || data?.type !== 'safe-range' || typeof data.id !== 'string') return
    safeRange(data.id, Number(data.start), Number(data.end)).then(
      (bytes) => port.postMessage(bytes.buffer, [bytes.buffer]),
      () => port.postMessage(null),
    )
  })
  navigator.serviceWorker.startMessages?.()
}

/** The address to play a file of the Tresor from, or null when it has to be opened whole. */
export async function safeMediaUrl(file: { id: string; size: number; type: string }): Promise<string | null> {
  const worker = typeof navigator === 'undefined' ? null : navigator.serviceWorker?.controller
  if (!worker) return null
  const can = await new Promise<boolean>((resolve) => {
    const channel = new MessageChannel()
    const timer = window.setTimeout(() => resolve(false), 1500)
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer)
      resolve(event.data === 'safe-media')
    }
    worker.postMessage({ type: 'safe-ping' }, [channel.port2])
  })
  if (!can) return null
  answerRanges()
  const query = new URLSearchParams({ size: String(file.size), type: file.type || 'application/octet-stream' })
  return new URL(`safe-media/${encodeURIComponent(file.id)}?${query}`, document.baseURI).toString()
}

/* -- Handed over from elsewhere (the folder page) --------------------------------------------------------------- */

let waiting: File[] = []
export function takeWaiting(): File[] {
  const files = waiting
  waiting = []
  return files
}
export const waitForSafe = (files: File[]) => {
  waiting = files
}
/** Bytes the Tresor takes on this device, known even while it is locked. */
export async function safeBytes(): Promise<{ bytes: number; count: number }> {
  const rows = (await run<Row[]>(['files'], 'readonly', (tx) => tx.objectStore('files').getAll())) ?? []
  return { bytes: rows.reduce((sum, row) => sum + (row.bytes ?? 0), 0), count: rows.length }
}
