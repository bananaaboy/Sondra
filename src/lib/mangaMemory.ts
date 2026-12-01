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
