/**
 * What makes „Lesen“ quick the second time (4.12.2026: „braucht immer seine
 * Zeit, bis es alle Kapitel gefunden hat“, „Covers schneller laden“).
 *
 * - **The names of the last reading of a place**, kept in IndexedDB
 *   (`sondra-lesen-cache`, store `scans`): the library stands at once from
 *   them, and the place is read again behind it; only when that finds other
 *   names does the library change. For Drive the file ids and sizes are kept
 *   too — bytes are fetched by id.
 * - **Covers, made small once** (store `covers`): the picture a tile shows is
 *   a JPEG of at most 600 px height, not the whole page from inside a .cbz
 *   (from Drive that was a download each time). Kept in this module's memory
 *   for the session as well, so a tile coming back needs no read at all.
 *
 * Both lie sealed and their keys — which name the series — are hashes
 * (1.3.10 behind the lock, 1.3.13 always: `vaultFiles.ts`). When the lock
 * comes, goes or stops covering „Lesen“ the whole cache is emptied and fills
 * again; it is a cache. What a version before 1.3.13 left readable is sealed
 * once, in the background.
 *
 * Nothing here is needed: a browser without IndexedDB reads as before.
 */

import { smallPicture } from './coverTiles'
import { onForget, onReseal, sealedBy, seals, vaultOpen } from './vault'
import { openBlob, openJson, sealBlob, sealJson, type SealedBy } from './vaultFiles'

const DB = 'sondra-lesen-cache'
const SCANS = 'scans'
const COVERS = 'covers'
/** When each chapter of a series was put there, asked of the device once (1.3.2). */
const DATES = 'dates'
/** Covers kept on the device; the oldest go first. */
const COVERS_KEPT = 1500

export interface KeptScan {
  paths: string[]
  truncated: boolean
  /** Drive: path → [file id, size]. */
  drive?: Record<string, [string, number] | [string, number, number]>
  at: number
}

let opening: Promise<IDBDatabase | null> | null = null
function db(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB, 2)
      request.onupgradeneeded = (event) => {
        if (event.oldVersion < 1) {
          request.result.createObjectStore(SCANS)
          request.result.createObjectStore(COVERS)
        }
        if (event.oldVersion < 2) request.result.createObjectStore(DATES)
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opening
}

async function rawGet<T>(store: string, key: string): Promise<T | null> {
  const base = await db()
  if (!base) return null
  return new Promise((resolve) => {
    try {
      const request = base.transaction(store).objectStore(store).get(key)
      request.onsuccess = () => resolve((request.result as T | undefined) ?? null)
      request.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function rawPut(store: string, key: string, value: unknown): Promise<void> {
  const base = await db()
  if (!base) return
  await new Promise<void>((resolve) => {
    try {
      const tx = base.transaction(store, 'readwrite')
      tx.objectStore(store).put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}

/* -- Sealed --------------------------------------------------------------------------------------- */

interface Sealed {
  sealed: Uint8Array<ArrayBuffer>
  /** Set for a picture: its kind. */
  type?: string
  /** Whose key; missing: the lock's. */
  by?: SealedBy
}
const isSealed = (value: unknown): value is Sealed => typeof value === 'object' && value !== null && (value as Sealed).sealed instanceof Uint8Array

/** The key as it is stored: hashed while it lies sealed, so no title stands in it. */
async function placeOf(key: string): Promise<string> {
  if (sealedBy('lists') === null) return key
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`Sondra ${key}`)))
  return `x${Array.from(hash.subarray(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

async function get<T>(store: string, key: string): Promise<T | null> {
  if (seals('lists') && !vaultOpen()) return null
  const value = await rawGet<T | Sealed>(store, await placeOf(key))
  if (!isSealed(value)) return value
  try {
    return (value.type !== undefined ? await openBlob(value.sealed, value.type, value.by) : await openJson<T>(value.sealed, value.by)) as T
  } catch {
    return null
  }
}
async function put(store: string, key: string, value: unknown): Promise<void> {
  const by = sealedBy('lists')
  if (by === null) return rawPut(store, key, value)
  try {
    await rawPut(store, await placeOf(key), value instanceof Blob ? { sealed: await sealBlob(value, by), type: value.type, by } : { sealed: await sealJson(value, by), by })
  } catch {
    // Locked meanwhile: read again next time.
  }
}

/** Everything out: what lies there has the wrong form now, or was forgotten with the lock. */
async function emptyCache(): Promise<void> {
  const base = await db()
  if (!base) return
  await new Promise<void>((resolve) => {
    try {
      const tx = base.transaction([SCANS, COVERS, DATES], 'readwrite')
      for (const store of [SCANS, COVERS, DATES]) tx.objectStore(store).clear()
      tx.oncomplete = tx.onerror = tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}
/** How the kept covers and names lie there, by the first one: whose key, or readable; null for an empty cache. */
async function liesSealed(): Promise<SealedBy | 'readable' | null> {
  const base = await db()
  if (!base) return null
  for (const store of [SCANS, COVERS, DATES]) {
    const first = await new Promise<unknown>((resolve) => {
      try {
        const cursor = base.transaction(store).objectStore(store).openCursor()
        cursor.onsuccess = () => resolve(cursor.result?.value)
        cursor.onerror = () => resolve(undefined)
      } catch {
        resolve(undefined)
      }
    })
    if (first !== undefined) return isSealed(first) ? (first.by ?? 'lock') : 'readable'
  }
  return null
}
/** Seals, one after another, what a version before 1.3.13 kept readable: the covers need not all be made again. */
async function sealOld(): Promise<void> {
  const base = await db()
  if (!base) return
  for (const store of [SCANS, COVERS, DATES]) {
    const keys = await new Promise<IDBValidKey[]>((resolve) => {
      const request = base.transaction(store).objectStore(store).getAllKeys()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve([])
    })
    for (const key of keys) {
      const value = await rawGet<unknown>(store, String(key))
      if (value === null || isSealed(value)) continue
      await put(store, String(key), value)
      await new Promise<void>((resolve) => {
        const tx = base.transaction(store, 'readwrite')
        tx.objectStore(store).delete(key)
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve()
      })
    }
  }
}
onReseal(async () => {
  const lies = await liesSealed()
  const now = sealedBy('lists') ?? 'readable'
  if (lies === null || lies === now) return
  if (lies === 'readable' && now === 'device') await sealOld()
  else await emptyCache()
}, 'files')
onForget(emptyCache)

/** What „Speicher“ counts and clears (1.3.10). */
export { emptyCache as clearLesenCache }

/* -- When chapters were put there ------------------------------------------------------------------------ */

/** Path → ms for one series of a place, as asked before. */
export const keptDates = (key: string) => get<Record<string, number>>(DATES, key)
export const keepDates = (key: string, dates: Record<string, number>) => put(DATES, key, dates)

/* -- The names of a place --------------------------------------------------------------------------------- */

export const scanKey = (source: 'device' | 'drive', id: string) => `${source}:${id}`

export const keptScan = (key: string) => get<KeptScan>(SCANS, key)

export function keepScan(key: string, scan: Omit<KeptScan, 'at'>): void {
  void put(SCANS, key, { ...scan, at: Date.now() })
}

/** Whether two readings found the same files (order aside). */
export function sameNames(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const seen = new Set(a)
  return b.every((path) => seen.has(path))
}

/* -- Covers ------------------------------------------------------------------------------------------------ */

const inMemory = new Map<string, string>()
const pendingCovers = new Map<string, Promise<string | null>>()

/** The tallest a kept cover is: a tile is at most about 300 px tall, twice that for sharp screens. */
const COVER_HEIGHT = 600

async function shrink(blob: Blob): Promise<Blob> {
  // Beside the page's thread; where that cannot be, here.
  const made = await smallPicture(blob, COVER_HEIGHT)
  if (made) return made
  try {
    const bitmap = await createImageBitmap(blob)
    const scale = Math.min(1, COVER_HEIGHT / bitmap.height)
    if (scale >= 1 && blob.size < 200_000) {
      bitmap.close()
      return blob
    }
    // In halves down to the size (as `CoverImage` draws), so the small one is not sharpened by one big step.
    let width = bitmap.width
    let height = bitmap.height
    let source: CanvasImageSource = bitmap
    const target = { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) }
    while (width / 2 >= target.width) {
      const half = document.createElement('canvas')
      half.width = Math.round(width / 2)
      half.height = Math.round(height / 2)
      const context = half.getContext('2d')
      if (!context) break
      context.imageSmoothingQuality = 'high'
      context.drawImage(source, 0, 0, half.width, half.height)
      source = half
      width = half.width
      height = half.height
    }
    const canvas = document.createElement('canvas')
    canvas.width = target.width
    canvas.height = target.height
    const context = canvas.getContext('2d')
    if (!context) return blob
    context.imageSmoothingQuality = 'high'
    context.drawImage(source, 0, 0, target.width, target.height)
    bitmap.close()
    const small = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88))
    return small && small.size < blob.size ? small : blob
  } catch {
    return blob
  }
}

/** A cover made small at once, if this session or an earlier one made it. */
export function coverNow(key: string): string | null {
  return inMemory.get(key) ?? null
}

/**
 * The tile's picture for `key` (place, series and the file it comes from):
 * from memory, else the device's copy, else made from `load` and kept.
 * `load` runs only when neither has it.
 */
export function cover(key: string, load: () => Promise<Blob>): Promise<string | null> {
  const have = inMemory.get(key)
  if (have) return Promise.resolve(have)
  let pending = pendingCovers.get(key)
  if (!pending) {
    pending = (async () => {
      const kept = await get<Blob>(COVERS, key)
      if (kept) {
        const url = URL.createObjectURL(kept)
        inMemory.set(key, url)
        return url
      }
      const small = await shrink(await load())
      const url = URL.createObjectURL(small)
      inMemory.set(key, url)
      void put(COVERS, key, small).then(trimCovers)
      return url
    })()
    pendingCovers.set(key, pending)
    void pending.finally(() => pendingCovers.delete(key)).catch(() => undefined)
  }
  return pending
}

/**
 * The small picture itself, for the copy in Drive (`coverStore.ts`): the one kept here, else made from `load` and kept.
 * Nothing is shown, so nothing stays in memory.
 */
export async function smallCover(key: string, load: () => Promise<Blob>): Promise<Blob> {
  const kept = await get<Blob>(COVERS, key)
  if (kept) return kept
  const small = await shrink(await load())
  await put(COVERS, key, small)
  void trimCovers()
  return small
}

let trimming = false
async function trimCovers(): Promise<void> {
  if (trimming) return
  trimming = true
  try {
    const base = await db()
    if (!base) return
    await new Promise<void>((resolve) => {
      try {
        const store = base.transaction(COVERS, 'readwrite').objectStore(COVERS)
        const count = store.count()
        count.onsuccess = () => {
          let extra = count.result - COVERS_KEPT
          if (extra <= 0) return resolve()
          // Keys are not dated; the first ones in key order go — enough to keep it bounded.
          const cursor = store.openKeyCursor()
          cursor.onsuccess = () => {
            const at = cursor.result
            if (!at || extra <= 0) return resolve()
            store.delete(at.primaryKey)
            extra -= 1
            at.continue()
          }
          cursor.onerror = () => resolve()
        }
        count.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
  } finally {
    trimming = false
  }
}
