/**
 * What the reader keeps of its folder: the folder handle, to offer it again
 * with one click next time (never read by itself), and how the reader is set.
 * Kept apart from the Ordner tab's folder — that one holds the films.
 */

import type { DirectoryHandle } from './folder'
import type { ReadStatus } from './mangaSeries'
import { getLesen, setLesen } from './lesenStore'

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
  /**
   * 1.3.5: the zoom a series was last read at, per hand like the rest (1 = none; 0.25–4). Only a series carries it —
   * never the general setting or a kind's preset — and it alone does not make a series „read its own way“.
   */
  zoom?: number
}

const KEY = 'sondra:lesen:einstellungen'
export const DEFAULT_SETTINGS: ReaderSettings = { mode: 'strip', rtl: false, fit: 'height', width: 100 }

/** The phone's own general setting (1.3.1); until set, the one of before. */
const PHONE_KEY = 'sondra:lesen:einstellungen-handy'

export function readSettings(hand: 'desk' | 'phone' = 'desk'): ReaderSettings {
  try {
    const parsed = JSON.parse((hand === 'phone' ? getLesen(PHONE_KEY) : null) ?? getLesen(KEY) ?? '{}') as Partial<ReaderSettings>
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

export function saveSettings(settings: ReaderSettings, hand: 'desk' | 'phone' = 'desk'): void {
  try {
    setLesen(hand === 'phone' ? PHONE_KEY : KEY, JSON.stringify(settings))
  } catch {
    // Only a preference.
  }
}

/* -- Where the library was read from, and how it is shown ------------------------------------------ */

const SOURCE_KEY = 'sondra:lesen:quelle'
const VIEW_KEY = 'sondra:lesen:ansicht'

export type LibraryFilter = 'all' | ReadStatus | 'archive'
export type LibrarySort = 'recent' | 'name' | 'unread' | 'rating'
/** 1.3.4: four ways, as in the Merkliste (`MerkView`); 1.3.5: five, with the tiles. */
export type LibraryLayout = 'poster' | 'kacheln' | 'kompakt' | 'liste' | 'tabelle'
const LAYOUTS: readonly string[] = ['poster', 'kacheln', 'kompakt', 'liste', 'tabelle']

export interface LibraryView {
  filter: LibraryFilter
  sort: LibrarySort
  layout: LibraryLayout
  /** Only series with chapters not read yet. */
  onlyUnread: boolean
  tag: string | null
}

/** The source opened last, so the page opens it again by itself. */
export function readLastSource(): 'device' | 'drive' | 'phone' | 'mihon' | null {
  try {
    const value = getLesen(SOURCE_KEY)
    return value === 'device' || value === 'drive' || value === 'phone' || value === 'mihon' ? value : null
  } catch {
    return null
  }
}
export function rememberLastSource(source: 'device' | 'drive' | 'phone' | 'mihon'): void {
  try {
    setLesen(SOURCE_KEY, source)
  } catch {
    // Only a preference.
  }
}

const STATUSES = ['reading', 'later', 'paused', 'done', 'dropped']

export function readView(): LibraryView {
  try {
    const parsed = JSON.parse(getLesen(VIEW_KEY) ?? '{}') as Partial<Record<keyof LibraryView, unknown>>
    return {
      filter: parsed.filter === 'archive' ? 'archive' : typeof parsed.filter === 'string' && STATUSES.includes(parsed.filter) ? (parsed.filter as ReadStatus) : 'all',
      sort: parsed.sort === 'name' || parsed.sort === 'unread' || parsed.sort === 'rating' ? parsed.sort : 'recent',
      layout: typeof parsed.layout === 'string' && LAYOUTS.includes(parsed.layout) ? (parsed.layout as LibraryLayout) : 'poster',
      onlyUnread: parsed.onlyUnread === true,
      tag: typeof parsed.tag === 'string' ? parsed.tag : null,
    }
  } catch {
    return { filter: 'all', sort: 'recent', layout: 'poster', onlyUnread: false, tag: null }
  }
}
export function saveView(view: LibraryView): void {
  try {
    setLesen(VIEW_KEY, JSON.stringify(view))
  } catch {
    // Only a preference.
  }
}
