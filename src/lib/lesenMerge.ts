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
}

export const emptyLesen = (): LesenFile => ({ kind: 'sondra-lesen', version: 1, savedAt: 0, stands: {}, removed: {}, series: {}, settings: null, comickLinks: {} })

const MAX_STANDS = 5000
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
  return file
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
  // Links to Comick titles: what each side has, this side's choice where both have one.
  file.comickLinks = { ...remote.comickLinks, ...local.comickLinks }
  file.savedAt = Math.max(local.savedAt, remote.savedAt)
  return { file, received }
}

/** What two files hold, without when they were saved: equal means nothing needs writing. */
export function lesenKey(file: LesenFile): string {
  const sorted = <T>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : 1)))
  return JSON.stringify({ stands: sorted(file.stands), removed: sorted(file.removed), series: sorted(file.series), settings: file.settings, comickLinks: sorted(file.comickLinks) })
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
})
export const lesenToTables = (file: LesenFile): SqliteLesenSnapshot => ({
  savedAt: file.savedAt,
  stands: file.stands,
  removed: file.removed,
  series: file.series as Record<string, Record<string, unknown>>,
  settings: file.settings,
  comickLinks: file.comickLinks,
})
