/**
 * What Sondra keeps on this device, and how much of it (1.3.10). Measured where it lies — each IndexedDB store read
 * through once, each cache by its answers — not guessed from the browser's one number for the whole site, which is
 * shown beside it. Nothing here opens what is sealed: a sealed piece weighs what it weighs.
 */
import { clearAllSessions } from './sessionStore'
import { dropFetchedPictures, fetchedPictures } from './gallery'
import { clearLesenCache } from './mangaCache'
import { ANDROID_BRIDGE } from './android'
import { weigh } from './weigh'

export type StoreId = 'galerie' | 'tresor' | 'kapitel' | 'cover' | 'modelle' | 'sitzung' | 'daten' | 'programm'

export interface StoreUse {
  id: StoreId
  bytes: number
  count?: number
  /** What can go without losing anything, or what a clean-up would take. */
  freeable?: number
  freeableCount?: number
}

export interface Measured {
  uses: StoreUse[]
  /** The browser's own number for the whole site, and what it would allow. */
  total: number | null
  quota: number | null
  /** The browser has promised not to clear this by itself when space runs out. */
  persisted: boolean | null
}

/** Opens a database only if it is there: one that is not must not be made by looking. */
function openThere(name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(name)
    } catch {
      return resolve(null)
    }
    let missing = false
    request.onupgradeneeded = () => {
      missing = true
      request.transaction?.abort()
    }
    request.onsuccess = () => (missing ? resolve(null) : resolve(request.result))
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
}

/** One entry at a time, so a store of films never stands in memory as a whole. */
export async function weighDatabase(name: string): Promise<number> {
  const db = await openThere(name)
  if (!db) return 0
  try {
    let sum = 0
    for (const store of Array.from(db.objectStoreNames)) {
      await new Promise<void>((resolve) => {
        const request = db.transaction(store, 'readonly').objectStore(store).openCursor()
        request.onsuccess = () => {
          const cursor = request.result
          if (!cursor) return resolve()
          sum += weigh(cursor.value)
          cursor.continue()
        }
        request.onerror = () => resolve()
      })
    }
    return sum
  } finally {
    db.close()
  }
}

const isModel = (cache: string) => /transformers|onnx|whisper|sondra-modelle/.test(cache)

async function weighCaches(): Promise<{ models: number; program: number }> {
  const sums = { models: 0, program: 0 }
  if (typeof caches === 'undefined') return sums
  for (const name of await caches.keys()) {
    const cache = await caches.open(name)
    for (const request of await cache.keys()) {
      const answer = await cache.match(request)
      if (!answer) continue
      const said = Number(answer.headers.get('content-length'))
      // Compressed on the way, the header names less than what lies here; a body is only read where none is named.
      const bytes = said > 0 && !answer.headers.get('content-encoding') ? said : (await answer.blob()).size
      sums[isModel(name) ? 'models' : 'program'] += bytes
    }
  }
  return sums
}

function weighLocal(): number {
  let sum = 0
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)!
      // As it lies there, sealed: asking `getItem` would open every value first (`vault.ts`).
      sum += key.length + String((localStorage as unknown as Record<string, unknown>)[key] ?? '').length
    }
  } catch {
    // Not readable: counted as nothing.
  }
  return sum
}

export async function measureStorage(): Promise<Measured> {
  const none = { bytes: 0, count: 0 }
  const [estimate, persisted, gallery, fetched, safe, session, covers, stands, database, stems, cached, chapters] = await Promise.all([
    navigator.storage?.estimate?.().catch(() => null) ?? null,
    navigator.storage?.persisted?.().catch(() => null) ?? null,
    weighDatabase('sondra-galerie'),
    fetchedPictures().catch(() => none),
    import('./tresor').then((module) => module.safeBytes()).catch(() => none),
    weighDatabase('sondra-sitzung'),
    weighDatabase('sondra-lesen-cache'),
    weighDatabase('sondra-lesen-daten'),
    weighDatabase('sondra-datenbank'),
    weighDatabase('sondra-ai-models'),
    weighCaches().catch(() => ({ models: 0, program: 0 })),
    ANDROID_BRIDGE ? import('./quellen').then((module) => module.quellen.settings()).catch(() => null) : null,
  ])
  const uses: StoreUse[] = [
    ...(chapters ? [{ id: 'kapitel' as const, bytes: chapters.used, freeable: chapters.freeable ?? 0, freeableCount: chapters.freeableCount ?? 0 }] : []),
    { id: 'galerie', bytes: gallery, freeable: fetched.bytes, freeableCount: fetched.count },
    { id: 'tresor', bytes: safe.bytes, count: safe.count },
    { id: 'sitzung', bytes: session },
    { id: 'modelle', bytes: cached.models + stems },
    { id: 'cover', bytes: covers },
    { id: 'daten', bytes: stands + database + weighLocal() },
    { id: 'programm', bytes: cached.program },
  ]
  return { uses, total: estimate?.usage ?? null, quota: estimate?.quota ?? null, persisted }
}

async function dropDatabase(name: string): Promise<void> {
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = request.onerror = request.onblocked = () => resolve()
  })
}

/** Takes away what can go: everything of a kind that Sondra can fetch or make again, or — said before — the kept session. */
export async function cleanUp(id: StoreId): Promise<void> {
  if (id === 'galerie') await dropFetchedPictures()
  else if (id === 'sitzung') await clearAllSessions()
  else if (id === 'cover') await clearLesenCache()
  else if (id === 'kapitel') await import('./quellen').then((module) => module.quellen.freePhone())
  else if (id === 'modelle') {
    for (const name of await caches.keys()) if (isModel(name)) await caches.delete(name)
    await dropDatabase('sondra-ai-models')
  }
}
