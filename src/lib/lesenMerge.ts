/**
 * What „Lesen“ keeps, as one file that devices of the same Google account
 * share, and how two copies of it become one.
 *
 * The rule is the Merkliste's: per thing, the side changed last wins; what was
 * taken away stays away (a place a chapter lost when it was marked unread);
 * what only one side knows is kept. Nothing is ever asked.
 *
 * Not in the file: where the library is read from, how it is shown, and the
 * sign-in to Comick — those belong to a device.
 */

import type { ReadStand } from './manga'
import { mergePageBookmarks, mergeSeriesReader, type PageBookmark, type SeriesPrefs } from './mangaSeries'
import type { SqliteLesenSnapshot } from './sqlite'
import { mergeBooks, readGone, readTravelling, type TravellingBook } from './bookList'

export { mergePageBookmarks, type PageBookmark }

export interface LesenFile {
  kind: 'sondra-lesen'
  version: 1
  savedAt: number
  stands: Record<string, ReadStand>
  /** When a place was taken away, per key. */
  removed: Record<string, number>
  series: Record<string, SeriesPrefs>
  /** The reader's general settings (as stored), and when they were set. */
  settings: { value: string; at: number } | null
  /** Series that are linked to a Comick title, as stored. */
  comickLinks: Record<string, unknown>
  /** Titles kept in „Quellen“ (1.3.17), by `bookKey`, and when others were taken off. A file without them says nothing about them. */
  books: Record<string, TravellingBook>
  booksGone: Record<string, number>
}

export const emptyLesen = (): LesenFile => ({ kind: 'sondra-lesen', version: 1, savedAt: 0, stands: {}, removed: {}, series: {}, settings: null, comickLinks: {}, books: {}, booksGone: {} })

const MAX_STANDS = 100_000
const MAX_SERIES = 3000

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const modified = (stand: ReadStand) => stand.mt ?? stand.at

/** Reads the file's text; null when it is not one of ours — then it is never overwritten. */
export function readLesenFile(text: string): LesenFile | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(raw) || raw.kind !== 'sondra-lesen' || raw.version !== 1) return null
  const file = emptyLesen()
  file.savedAt = typeof raw.savedAt === 'number' ? raw.savedAt : 0
  if (isObject(raw.stands)) {
    for (const [key, value] of Object.entries(raw.stands).slice(0, MAX_STANDS)) {
      if (!isObject(value) || typeof value.page !== 'number' || typeof value.total !== 'number' || typeof value.at !== 'number') continue
      file.stands[key] = { page: Math.max(0, Math.floor(value.page)), total: Math.max(1, Math.floor(value.total)), at: value.at, ...(typeof value.mt === 'number' ? { mt: value.mt } : {}) }
    }
  }
  if (isObject(raw.removed)) for (const [key, value] of Object.entries(raw.removed).slice(0, MAX_STANDS)) if (typeof value === 'number') file.removed[key] = value
  if (isObject(raw.series)) {
    for (const [key, value] of Object.entries(raw.series).slice(0, MAX_SERIES)) {
      if (isObject(value)) file.series[key] = value as SeriesPrefs
    }
  }
  if (isObject(raw.settings) && typeof raw.settings.value === 'string' && typeof raw.settings.at === 'number') file.settings = { value: raw.settings.value, at: raw.settings.at }
  if (isObject(raw.comickLinks)) file.comickLinks = raw.comickLinks
  file.books = readTravelling(raw.books)
  file.booksGone = readGone(raw.booksGone)
  return file
}

/** A series' title at Comick as it travels (`ComickLink` in `comick.ts`). An empty `hid`: taken off by hand. */
export interface TravellingLink {
  hid: string
  title: string
  /** When it was chosen or taken off by hand. */
  at?: number
  reported?: number
  pulledAt?: number
  meta?: string
  metaAt?: number
}

/**
 * Two devices' links of one series as one, the same whichever device does it (1.3.10) — before, each device kept its
 * own, so a title chosen on one never reached the other, one taken off came back, and two devices signed in to Comick
 * wrote the file over each other without end. The later choice counts; for the same title, what either device sent
 * to Comick or took over from there holds for both, so nobody sends or asks twice.
 */
export function mergeComickLink(one: unknown, other: unknown): TravellingLink | null {
  const read = (raw: unknown): TravellingLink | null => (isObject(raw) && typeof raw.hid === 'string' ? (raw as unknown as TravellingLink) : null)
  const a = read(one)
  const b = read(other)
  if (!a && !b) return null
  const most = (key: 'reported' | 'pulledAt', from: (TravellingLink | null)[]) => {
    const values = from.map((link) => link?.[key]).filter((value): value is number => typeof value === 'number')
    return values.length > 0 ? Math.max(...values) : undefined
  }
  let winner = (a ?? b)!
  if (a && b && a.hid !== b.hid) {
    const later = (b.at ?? 0) - (a.at ?? 0) || (b.pulledAt ?? 0) - (a.pulledAt ?? 0)
    winner = later > 0 || (later === 0 && b.hid < a.hid) ? b : a
  } else if (a && b && (b.at ?? 0) > (a.at ?? 0)) winner = b
  const same = [a, b].filter((link) => link?.hid === winner.hid)
  const sent = same.reduce((best, link) => ((link?.metaAt ?? 0) > (best?.metaAt ?? 0) ? link : best), null as TravellingLink | null)
  // Always in this order: two files are compared as text.
  const merged: Record<string, unknown> = { hid: winner.hid, title: String(winner.title ?? '') }
  const put = (key: string, value: unknown) => value !== undefined && (merged[key] = value)
  put('at', winner.at)
  put('reported', most('reported', same))
  put('pulledAt', most('pulledAt', same))
  put('meta', sent?.meta)
  put('metaAt', sent?.metaAt)
  return merged as unknown as TravellingLink
}

export interface Merged {
  file: LesenFile
  /** Places and series taken from the other side, for a line that says so. */
  received: { stands: number; series: number }
}

/** `local` is this device's copy, `remote` what Drive held; the merged file is what both should hold now. */
export function mergeLesen(local: LesenFile, remote: LesenFile): Merged {
  const file = emptyLesen()
  const received = { stands: 0, series: 0 }

  // Places: the later write wins; a removal later than the place keeps it removed.
  const keys = new Set([...Object.keys(local.stands), ...Object.keys(remote.stands), ...Object.keys(local.removed), ...Object.keys(remote.removed)])
  for (const key of keys) {
    const a = local.stands[key]
    const b = remote.stands[key]
    const stand = a && b ? (modified(b) > modified(a) ? b : a) : (a ?? b)
    const gone = Math.max(local.removed[key] ?? 0, remote.removed[key] ?? 0)
    if (stand && modified(stand) >= gone) {
      file.stands[key] = stand
      if (stand === b && stand !== a && JSON.stringify(a) !== JSON.stringify(b)) received.stands += 1
    } else if (gone > 0) {
      file.removed[key] = gone
      if (a && !(remote.removed[key] === undefined)) received.stands += 1
    }
  }

  // Series: the later change wins, wholesale (the cover is part of it).
  for (const key of new Set([...Object.keys(local.series), ...Object.keys(remote.series)])) {
    const a = local.series[key]
    const b = remote.series[key]
    const later = a && b ? ((b.updatedAt ?? 0) > (a.updatedAt ?? 0) ? b : a) : (a ?? b)
    // How it is read goes per hand (1.3.5): a change at the desk must not take back what the phone set.
    const reader = a && b ? mergeSeriesReader(a.reader, b.reader) : later.reader
    // Page bookmarks merge individually by id with tombstones (1.3.6).
    const bookmarks = a && b ? mergePageBookmarks(a.bookmarks, b.bookmarks) : later.bookmarks
    let winner = reader === later.reader ? later : { ...later, reader }
    if (bookmarks !== later.bookmarks) {
      if (bookmarks) winner = { ...winner, bookmarks }
      else {
        const cleaned = { ...winner }
        delete cleaned.bookmarks
        winner = cleaned
      }
    }
    file.series[key] = winner
    if (b && JSON.stringify(winner) !== JSON.stringify(a)) received.series += 1
  }

  file.settings = local.settings && remote.settings ? (remote.settings.at > local.settings.at ? remote.settings : local.settings) : (local.settings ?? remote.settings)
  // Links to Comick titles, one by one: the later choice, and what any device already sent or took over there.
  for (const key of new Set([...Object.keys(local.comickLinks), ...Object.keys(remote.comickLinks)])) {
    const link = mergeComickLink(local.comickLinks[key], remote.comickLinks[key])
    if (link) file.comickLinks[key] = link
  }
  const kept = mergeBooks({ books: local.books, gone: local.booksGone }, { books: remote.books, gone: remote.booksGone })
  file.books = kept.books
  file.booksGone = kept.gone
  file.savedAt = Math.max(local.savedAt, remote.savedAt)
  return { file, received }
}

/**
 * A value as text, its keys in one order: the database gives a series back in the order of its columns, the page keeps
 * it in the order it was set in. Compared as they came, the same series was a different one, and every round of such a
 * device wrote the file again (found in 1.3.10).
 */
const ordered = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(ordered)
  if (!isObject(value)) return value
  return Object.fromEntries(
    Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => [key, ordered(value[key])]),
  )
}

/** What two files hold, without when they were saved: equal means nothing needs writing. */
export function lesenKey(file: LesenFile): string {
  return JSON.stringify(ordered({ stands: file.stands, removed: file.removed, series: file.series, settings: file.settings, comickLinks: file.comickLinks, books: file.books, booksGone: file.booksGone }))
}

/** The tables of the shared SQLite file (`lib/sqlite.ts`) as a file of „Lesen“, and back. */
export const lesenFromTables = (tables: SqliteLesenSnapshot): LesenFile => ({
  kind: 'sondra-lesen',
  version: 1,
  savedAt: tables.savedAt,
  stands: tables.stands,
  removed: tables.removed,
  series: tables.series as Record<string, SeriesPrefs>,
  settings: tables.settings,
  comickLinks: tables.comickLinks,
  books: readTravelling(tables.books),
  booksGone: readGone(tables.booksGone),
})
export const lesenToTables = (file: LesenFile): SqliteLesenSnapshot => ({
  savedAt: file.savedAt,
  stands: file.stands,
  removed: file.removed,
  series: file.series as Record<string, Record<string, unknown>>,
  settings: file.settings,
  comickLinks: file.comickLinks,
  books: file.books as unknown as Record<string, Record<string, unknown>>,
  booksGone: file.booksGone,
})
