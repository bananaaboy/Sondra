/**
 * What the reader keeps of its folder: the folder handle, to offer it again
 * with one click next time (never read by itself), and how the reader is set.
 * Kept apart from the Ordner tab's folder — that one holds the films.
 */

import type { DirectoryHandle } from './folder'

const DB = 'sondra-lesen'
const STORE = 'kv'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function run<T>(mode: IDBTransactionMode, make: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = make(db.transaction(STORE, mode).objectStore(STORE))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

export async function rememberMangaFolder(handle: DirectoryHandle | null): Promise<void> {
  try {
    if (handle) await run('readwrite', (store) => store.put(handle, 'ordner'))
    else await run('readwrite', (store) => store.delete('ordner'))
  } catch {
    // Private window or storage blocked: the folder is asked for next time.
  }
}

export async function rememberedMangaFolder(): Promise<DirectoryHandle | null> {
  // A seam for the browser scenarios: a folder kept in memory cannot be stored in IndexedDB.
  const seam = (globalThis as { __sondraLesenRemembered?: DirectoryHandle }).__sondraLesenRemembered
  if (seam) return seam
  try {
    return ((await run('readonly', (store) => store.get('ordner'))) as DirectoryHandle | undefined) ?? null
  } catch {
    return null
  }
}

/* -- How it reads ---------------------------------------------------------------- */

export type ReadMode = 'strip' | 'single' | 'double'

export interface ReaderSettings {
  mode: ReadMode
  /** Manga: the next page lies to the left. */
  rtl: boolean
  /** Single page: fill the height or the width. */
  fit: 'height' | 'width'
  /** Strip: the width of a page, in percent of the window (30–100). */
  width: number
}

const KEY = 'sondra:lesen:einstellungen'
export const DEFAULT_SETTINGS: ReaderSettings = { mode: 'strip', rtl: false, fit: 'height', width: 100 }

export function readSettings(): ReaderSettings {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ReaderSettings>
    return {
      mode: parsed.mode === 'single' || parsed.mode === 'double' ? parsed.mode : 'strip',
      rtl: parsed.rtl === true,
      fit: parsed.fit === 'width' ? 'width' : 'height',
      width: typeof parsed.width === 'number' ? Math.max(30, Math.min(100, Math.round(parsed.width))) : 100,
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: ReaderSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // Only a preference.
  }
}

/* -- Where the library was read from, and how it is shown ------------------------------------------ */

const SOURCE_KEY = 'sondra:lesen:quelle'
const VIEW_KEY = 'sondra:lesen:ansicht'

export type LibraryFilter = 'all' | 'reading' | 'new' | 'done' | 'favorite'
export type LibrarySort = 'recent' | 'name' | 'unread'

/** The source opened last, so the page opens it again by itself. */
export function readLastSource(): 'device' | 'drive' | null {
  try {
    const value = localStorage.getItem(SOURCE_KEY)
    return value === 'device' || value === 'drive' ? value : null
  } catch {
    return null
  }
}
export function rememberLastSource(source: 'device' | 'drive'): void {
  try {
    localStorage.setItem(SOURCE_KEY, source)
  } catch {
    // Only a preference.
  }
}

export function readView(): { filter: LibraryFilter; sort: LibrarySort } {
  try {
    const parsed = JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') as { filter?: string; sort?: string }
    return {
      filter: parsed.filter === 'reading' || parsed.filter === 'new' || parsed.filter === 'done' || parsed.filter === 'favorite' ? parsed.filter : 'all',
      sort: parsed.sort === 'name' || parsed.sort === 'unread' ? parsed.sort : 'recent',
    }
  } catch {
    return { filter: 'all', sort: 'recent' }
  }
}
export function saveView(view: { filter: LibraryFilter; sort: LibrarySort }): void {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(view))
  } catch {
    // Only a preference.
  }
}
