/**
 * The titles kept in „Quellen“ („Gemerkt“) as a list that travels: from the device where one was kept to every other
 * of the same Google account, in the shared SQLite file beside the places in the chapters (1.3.17). Until then the list
 * stayed on its device, whatever the notes in CLAUDE.md said.
 *
 * Per title the later change wins, and what was taken off stays off. What only one device knows — how many chapters
 * the source had when it was last opened, how many are new, the source's own note — does not travel: it changes with
 * every look, and a look must not write the file.
 *
 * Pure: no store, no storage (`quellenLibrary.ts` keeps the list, `lesenMerge.ts` merges it with the rest).
 */

import type { ReadStatus } from './mangaSeries'

/** Kept with „Lesen“, so it lasts as the places do (IndexedDB too, and the app's files on Windows). */
export const BOOKS_KEY = 'sondra:lesen:quellen'
/** When a title was taken off, by its key, so another device does not bring it back. */
export const BOOKS_GONE_KEY = 'sondra:lesen:quellenweg'

/** Stands for a source in the list: a title copied from the person's Comick library. It is found, not read from there. */
export const COMICK_SOURCE = 'comick'

export interface QBook {
  /** The source's id (64-bit, as a string), or `COMICK_SOURCE`. */
  source: string
  /** As the source names itself, with its language: „MangaDex (EN)“. */
  sourceName: string
  lang: string
  /** The title's address at the source; for Comick its id there. */
  url: string
  title: string
  thumbnail: string | null
  /** When it was kept. */
  added: number
  /** When it was last changed by the person — the later one wins between two devices. Missing before 1.3.17. */
  at?: number
  /** Copied from Comick: how far it is read there, and how it stands there. */
  upTo?: number
  state?: ReadStatus
  /** Its page at Comick, for „Bei Comick ansehen“. */
  web?: string
  /** Other names Comick knows the title by (1.3.18): how a double under another name is noticed. */
  also?: string[]
  /** Chapters the source had when last looked at — what is beyond it is new. */
  chapters?: number
  /** When it was last looked at (opened or checked for new chapters). */
  checked?: number
  /** New chapters found since it was last opened. */
  fresh?: number
  /** The source's own note on the title (`QManga.memo`), handed back when it is asked again. */
  memo?: string | null
}

export type TravellingBook = Omit<QBook, 'chapters' | 'checked' | 'fresh' | 'memo'>

export const bookKey = (source: string, url: string) => `${source}\u0000${url}`
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const STATES: readonly string[] = ['reading', 'later', 'paused', 'done', 'dropped']
const MAX = 5000
const MAX_NAMES = 12

/** Other names of a title, as text and not too many of them. */
export function readNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const names = raw.map((one) => (typeof one === 'string' ? one : isObject(one) && typeof one.title === 'string' ? one.title : '').trim()).filter((name) => name && name.length <= 200)
  return [...new Set(names)].slice(0, MAX_NAMES)
}

/** One book as it came from storage, a file or another device; null when it is none. */
export function readBook(raw: unknown): QBook | null {
  if (!isObject(raw) || typeof raw.source !== 'string' || !raw.source || typeof raw.url !== 'string' || !raw.url || typeof raw.title !== 'string') return null
  const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined)
  const optional = <K extends keyof QBook>(key: K, value: QBook[K] | undefined) => (value === undefined ? {} : { [key]: value })
  return {
    source: raw.source,
    sourceName: typeof raw.sourceName === 'string' ? raw.sourceName : '',
    lang: typeof raw.lang === 'string' ? raw.lang : '',
    url: raw.url,
    title: raw.title,
    thumbnail: typeof raw.thumbnail === 'string' && raw.thumbnail ? raw.thumbnail : null,
    added: number(raw.added) ?? 0,
    ...optional('at', number(raw.at)),
    ...optional('upTo', number(raw.upTo)),
    ...optional('state', typeof raw.state === 'string' && STATES.includes(raw.state) ? (raw.state as ReadStatus) : undefined),
    ...optional('web', typeof raw.web === 'string' && raw.web.startsWith('https://') ? raw.web : undefined),
    ...optional('also', readNames(raw.also).length > 0 ? readNames(raw.also) : undefined),
    ...optional('chapters', number(raw.chapters)),
    ...optional('checked', number(raw.checked)),
    ...optional('fresh', number(raw.fresh)),
    ...optional('memo', typeof raw.memo === 'string' ? raw.memo : undefined),
  }
}

export function readBookList(text: string | null): QBook[] {
  try {
    const parsed: unknown = JSON.parse(text ?? '[]')
    return Array.isArray(parsed) ? parsed.map(readBook).filter((book): book is QBook => book !== null) : []
  } catch {
    return []
  }
}

/** When each title was taken off. */
export function readGone(raw: unknown): Record<string, number> {
  if (!isObject(raw)) return {}
  return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, number] => typeof entry[1] === 'number').slice(0, MAX))
}

/** A book as it travels, its fields always in this order: two files are compared as text. */
export function travellingBook(book: QBook): TravellingBook {
  const { source, sourceName, lang, url, title, thumbnail, added } = book
  return {
    source,
    sourceName,
    lang,
    url,
    title,
    thumbnail,
    added,
    at: book.at ?? added,
    ...(book.upTo !== undefined ? { upTo: book.upTo } : {}),
    ...(book.state !== undefined ? { state: book.state } : {}),
    ...(book.web !== undefined ? { web: book.web } : {}),
    ...(book.also && book.also.length > 0 ? { also: book.also } : {}),
  }
}

export const travellingBooks = (list: QBook[]): Record<string, TravellingBook> => Object.fromEntries(list.map((book) => [bookKey(book.source, book.url), travellingBook(book)]))

/** Books from a file, by key. */
export function readTravelling(raw: unknown): Record<string, TravellingBook> {
  if (!isObject(raw)) return {}
  const out: Record<string, TravellingBook> = {}
  for (const value of Object.values(raw).slice(0, MAX)) {
    const book = readBook(value)
    if (book) out[bookKey(book.source, book.url)] = travellingBook(book)
  }
  return out
}

const stamp = (book: TravellingBook) => book.at ?? book.added

/** Two devices' lists as one, the same whichever of them does it. */
export function mergeBooks(
  a: { books: Record<string, TravellingBook>; gone: Record<string, number> },
  b: { books: Record<string, TravellingBook>; gone: Record<string, number> },
): { books: Record<string, TravellingBook>; gone: Record<string, number> } {
  const books: Record<string, TravellingBook> = {}
  const gone: Record<string, number> = {}
  for (const key of [...new Set([...Object.keys(a.books), ...Object.keys(b.books), ...Object.keys(a.gone), ...Object.keys(b.gone)])].sort()) {
    const one = a.books[key]
    const other = b.books[key]
    let book = one ?? other
    if (one && other) {
      const later = stamp(other) - stamp(one) || (JSON.stringify(travellingBook(other)) > JSON.stringify(travellingBook(one)) ? 1 : -1)
      book = { ...(later > 0 ? other : one), added: Math.min(one.added, other.added) }
    }
    const off = Math.max(a.gone[key] ?? 0, b.gone[key] ?? 0)
    if (book && stamp(book) > off) books[key] = travellingBook(book)
    else if (off > 0) gone[key] = off
  }
  return { books, gone }
}

/** The list as this device keeps it after a merge: its own knowledge of each title stays, the newest kept stands first. */
export function withTravelled(list: QBook[], books: Record<string, TravellingBook>): QBook[] {
  const mine = new Map(list.map((book) => [bookKey(book.source, book.url), book]))
  return Object.entries(books)
    .map(([key, book]) => {
      const { chapters, checked, fresh, memo } = mine.get(key) ?? {}
      return { ...book, ...(chapters !== undefined ? { chapters } : {}), ...(checked !== undefined ? { checked } : {}), ...(fresh !== undefined ? { fresh } : {}), ...(memo ? { memo } : {}) }
    })
    .sort((a, b) => b.added - a.added || (a.title < b.title ? -1 : 1))
}
