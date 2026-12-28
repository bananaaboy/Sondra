/**
 * What is set per series in „Lesen“: its cover and the part of it a tile
 * shows, the tile's shape, a name of one's own, the kind (manga, manhwa,
 * comic) and how it is read — mode, direction, width. Filed under the series'
 * title like the places (`seriesKey`), so the same series read from a folder
 * today and from Drive tomorrow keeps its settings.
 *
 * Covers chosen from a file live here as small images (`coverFromFile`), like
 * the Merkliste's; a failed write is reported, not swallowed.
 */

import type { ArchiveMark } from './archive'
import { create } from 'zustand'

import type { CoverFrame, TileFormat } from './merkliste'
import { seriesKey } from './manga'
import { getLesen, setLesen } from './lesenStore'
import { DEFAULT_SETTINGS, readSettings, type ReaderSettings } from './mangaMemory'
import { readerHand, type Hand } from './readerDevice'
import { onVaultOpen } from './vault'

export type SeriesKind = 'manga' | 'manhwa' | 'comic'

/** Where the person says a series stands — their word, not Sondra's guess (the guess is only the start). */
export type ReadStatus = 'reading' | 'later' | 'paused' | 'done' | 'dropped'
export const READ_STATUS_OPTIONS: { value: ReadStatus; label: string }[] = [
  { value: 'reading', label: 'Am Lesen' },
  { value: 'later', label: 'Später' },
  { value: 'paused', label: 'Pausiert' },
  { value: 'done', label: 'Fertig' },
  { value: 'dropped', label: 'Abgebrochen' },
]

/** A marked page inside a chapter of a series (1.3.6). Travels in `extra_json` and Drive sync. */
export interface PageBookmark {
  id: string
  /** Chapter title (`chapter.title`), stable across folders and Drive. */
  chapter: string
  /** 0-based page index inside the chapter. */
  page: number
  /** Optional short note. */
  note?: string
  createdAt: number
  updatedAt: number
  /** Tombstone timestamp when removed, so Drive sync does not bring it back. */
  deletedAt?: number
}

export interface SeriesPrefs {
  /** An address or a small data URL; the folder's own `cover.jpg` is used when absent. */
  cover?: string
  coverFrame?: CoverFrame
  /** Tile shape; manga volumes (5:7) unless set. */
  format?: TileFormat
  /** Shown in place of the folder's name. */
  name?: string
  kind?: SeriesKind
  /**
   * How this series is read, over the kind's and the general setting — at the desk; `reader.phone` is the phone's
   * own (1.3.1: „von Desktop und Handy getrennte Einstellungen, weil die logisch nicht gleich sind“). In the one JSON
   * column `reader_json`, so it travels as before.
   */
  reader?: SeriesReader
  /** Set by hand; without it the series stands where its reading says (`statusFor`). */
  status?: ReadStatus
  /** 1–5 stars. */
  rating?: number
  notes?: string
  tags?: string[]
  /** When it was last changed — the newest wins when two devices meet (`lesenMerge.ts`). */
  updatedAt?: number
  /** 1.3.3: put into the archive or taken out by hand (`lib/archive.ts`); travels in `extra_json`. */
  archive?: ArchiveMark
  /** 1.3.10: locked by itself, see `SavedLinkItem.locked`; travels in `extra_json`. */
  locked?: boolean
  /** 1.3.6: marked pages in chapters of this series (including tombstones for sync); travels in `extra_json`. */
  bookmarks?: PageBookmark[]
}

const KEY = 'sondra:lesen:serien'

function load(): Record<string, SeriesPrefs> {
  try {
    const parsed: unknown = JSON.parse(getLesen(KEY) ?? '{}')
    const map = parsed && typeof parsed === 'object' ? (parsed as Record<string, SeriesPrefs & { favorite?: boolean }>) : {}
    // An earlier fassung had a favourite mark; it is a rating of five now.
    for (const entry of Object.values(map)) {
      if (entry.favorite) entry.rating ??= 5
      delete entry.favorite
    }
    return map as Record<string, SeriesPrefs>
  } catch {
    return {}
  }
}

interface SeriesState {
  map: Record<string, SeriesPrefs>
  /** The last write did not fit (a cover from a file is the usual cause). */
  full: boolean
}

export const useSeriesPrefs = create<SeriesState>(() => ({ map: load(), full: false }))

function write(map: Record<string, SeriesPrefs>) {
  // Also kept where the browser's small storage is not the limit (`lesenStore`); `full` only says localStorage could not take it.
  const full = !setLesen(KEY, JSON.stringify(map))
  useSeriesPrefs.setState({ map, full })
}

/** After `hydrateLesen` found the settings newer elsewhere. */
export const reloadSeriesPrefs = () => useSeriesPrefs.setState({ map: load() })

export const prefsOf = (title: string, map = useSeriesPrefs.getState().map): SeriesPrefs => map[seriesKey(title)] ?? {}

/** A change to one series; a key set to `undefined` is taken away, and an empty entry goes. */
export function setSeriesPrefs(title: string, patch: Partial<SeriesPrefs>): void {
  const key = seriesKey(title)
  const next: SeriesPrefs = { ...(useSeriesPrefs.getState().map[key] ?? {}), ...patch }
  for (const field of Object.keys(next) as (keyof SeriesPrefs)[]) {
    if (
      next[field] === undefined ||
      field === 'updatedAt' ||
      next[field] === '' ||
      next[field] === 0 ||
      (field === 'reader' && Object.keys(next.reader ?? {}).length === 0) ||
      (field === 'tags' && (next.tags ?? []).length === 0) ||
      (field === 'bookmarks' && (next.bookmarks ?? []).length === 0)
    ) {
      delete next[field]
    }
  }
  const map = { ...useSeriesPrefs.getState().map }
  delete next.updatedAt
  // Emptied, it stays as a stamp: a device that still holds the old settings must not bring them back.
  map[key] = { ...next, updatedAt: Math.max(Date.now(), (map[key]?.updatedAt ?? 0) + 1) }
  write(map)
}

/** One change to many series, written once (`BulkEdit`): each gets the patch its present settings give. */
export function setManySeriesPrefs(titles: string[], patch: (prefs: SeriesPrefs, title: string) => Partial<SeriesPrefs> | null): void {
  const map = { ...useSeriesPrefs.getState().map }
  const now = Date.now()
  let changed = false
  for (const title of titles) {
    const key = seriesKey(title)
    const before = map[key] ?? {}
    const change = patch(before, title)
    if (!change) continue
    const next: SeriesPrefs = { ...before, ...change }
    for (const field of Object.keys(next) as (keyof SeriesPrefs)[]) {
      if (
        next[field] === undefined ||
        next[field] === '' ||
        next[field] === 0 ||
        (field === 'tags' && (next.tags ?? []).length === 0) ||
        (field === 'bookmarks' && (next.bookmarks ?? []).length === 0)
      ) {
        delete next[field]
      }
    }
    delete next.updatedAt
    map[key] = { ...next, updatedAt: Math.max(now, (map[key]?.updatedAt ?? 0) + 1) }
    changed = true
  }
  if (changed) write(map)
}

/** `deskAt`/`phoneAt` (1.3.5): when each hand's part was last set — two devices merge each part on its own. */
export type SeriesReader = Partial<ReaderSettings> & { phone?: Partial<ReaderSettings>; deskAt?: number; phoneAt?: number }

const deskPart = (reader: SeriesReader | undefined): Partial<ReaderSettings> => {
  const { phone: _phone, deskAt: _deskAt, phoneAt: _phoneAt, ...rest } = reader ?? {}
  void _phone
  void _deskAt
  void _phoneAt
  return rest
}
const phoneOf = (reader: SeriesReader) => (reader.phone ? { phone: reader.phone, phoneAt: reader.phoneAt } : {})
const deskOf = (reader: SeriesReader) => ({ ...deskPart(reader), ...(reader.deskAt ? { deskAt: reader.deskAt } : {}) })

/** One series' reading, merged from two devices: each hand's part from the side that set it last. */
export function mergeSeriesReader(a: SeriesReader | undefined, b: SeriesReader | undefined): SeriesReader | undefined {
  if (!a || !b) return a ?? b
  const desk = (b.deskAt ?? 0) > (a.deskAt ?? 0) ? b : a
  const phone = (b.phoneAt ?? 0) > (a.phoneAt ?? 0) ? b : a
  return { ...deskOf(desk), ...phoneOf(phone) }
}
/**
 * The series' own choices for this hand. Since 1.3.5 the phone never borrows the desk's: until something is set on
 * the phone it reads as the phone's presets say („Desktop und Handy getrennt … funktioniert nicht“ — a series set at
 * the desk read the same on the phone, whatever the phone's presets were).
 */
export function ownReader(reader: SeriesReader | undefined, hand: Hand = readerHand()): Partial<ReaderSettings> {
  if (hand === 'phone') return reader?.phone ?? {}
  return deskPart(reader)
}

/** A change to how one series is read — for the hand it is read with now. */
export function setSeriesReader(title: string, patch: Partial<ReaderSettings>, hand: Hand = readerHand()): void {
  const reader = prefsOf(title).reader ?? {}
  const now = Date.now()
  if (hand === 'phone') {
    setSeriesPrefs(title, { reader: { ...deskOf(reader), phone: { ...ownReader(reader, 'phone'), ...patch }, phoneAt: now } })
    return
  }
  // A change at the desk does not reach the phone.
  setSeriesPrefs(title, { reader: { ...deskPart(reader), ...patch, deskAt: now, ...phoneOf(reader) } })
}

/** Back to the kind's (or the general) way — for this hand only. */
export function clearSeriesReader(title: string, hand: Hand = readerHand()): void {
  const reader = prefsOf(title).reader ?? {}
  const now = Date.now()
  // The zoom stays: going back is about how the pages stand, not how close one reads.
  const zoom = ownReader(reader, hand).zoom
  const kept = zoom ? { zoom } : {}
  if (hand === 'phone') setSeriesPrefs(title, { reader: { ...deskOf(reader), phone: kept, phoneAt: now } })
  else setSeriesPrefs(title, { reader: { ...kept, deskAt: now, ...phoneOf(reader) } })
}

/** Whether a series reads its own way on this hand. */
export const readsOwnWay = (prefs: SeriesPrefs, hand: Hand = readerHand()) => Object.keys(ownReader(prefs.reader, hand)).some((key) => key !== 'zoom')

/* -- The kinds and their presets ------------------------------------------------------------------------------- */

/** Before 1.3.1 the one shape a kind read in; now the presets of the desk, and the start of the phone's. */
export const KIND_DEFAULTS: Record<SeriesKind, Partial<ReaderSettings>> = {
  manga: { mode: 'single', rtl: true },
  manhwa: { mode: 'strip', rtl: false },
  comic: { mode: 'single', rtl: false },
}
export const KIND_LABEL: Record<SeriesKind, string> = { manga: 'Manga', manhwa: 'Manhwa', comic: 'Comic' }

/**
 * What a new series of a kind reads like, per hand — set once under „Lesen auf diesem Gerät“, so a series that is
 * recognised is right from the first page (1.3.1). A phone held upright reads a manga page filling the width and a
 * manhwa at full width; the desk keeps a manhwa to a readable column.
 */
/**
 * `other` (1.3.5) is every series Sondra did not recognise — before, those read as the hidden general setting, and
 * changing the three presets did nothing for them, which is most of a library with plain folder names.
 */
export type PresetKind = SeriesKind | 'other'
export const PRESET_KINDS: PresetKind[] = ['manga', 'manhwa', 'comic', 'other']
export const PRESET_LABEL: Record<PresetKind, string> = { ...KIND_LABEL, other: 'Nicht erkannt' }
export const PRESETS_BUILT_IN: Record<Hand, Record<PresetKind, Partial<ReaderSettings>>> = {
  desk: {
    manga: { mode: 'single', rtl: true, fit: 'height' },
    manhwa: { mode: 'strip', rtl: false, width: 75 },
    comic: { mode: 'single', rtl: false, fit: 'height' },
    other: { mode: 'strip', rtl: false, width: 75 },
  },
  phone: {
    manga: { mode: 'single', rtl: true, fit: 'width' },
    manhwa: { mode: 'strip', rtl: false, width: 100 },
    comic: { mode: 'single', rtl: false, fit: 'width' },
    other: { mode: 'strip', rtl: false, width: 100 },
  },
}
export const PRESETS_KEY = 'sondra:lesen:arten'
type Presets = Record<Hand, Record<PresetKind, Partial<ReaderSettings>>>

export function readKindPresets(): Presets {
  try {
    const own = JSON.parse(getLesen(PRESETS_KEY) ?? '{}') as Partial<Record<Hand, Partial<Record<PresetKind, Partial<ReaderSettings>>>>>
    const out = {} as Presets
    for (const hand of ['desk', 'phone'] as Hand[])
      out[hand] = Object.fromEntries(PRESET_KINDS.map((kind) => [kind, { ...PRESETS_BUILT_IN[hand][kind], ...(own[hand]?.[kind] ?? {}) }])) as Record<PresetKind, Partial<ReaderSettings>>
    return out
  } catch {
    return PRESETS_BUILT_IN
  }
}

export const useKindPresets = create<{ presets: Presets }>(() => ({ presets: readKindPresets() }))

export function setKindPreset(hand: Hand, kind: PresetKind, patch: Partial<ReaderSettings> | null): void {
  let own: Partial<Record<Hand, Partial<Record<PresetKind, Partial<ReaderSettings>>>>> = {}
  try {
    own = JSON.parse(getLesen(PRESETS_KEY) ?? '{}')
  } catch {
    own = {}
  }
  const handOwn = { ...(own[hand] ?? {}) }
  if (patch === null) delete handOwn[kind]
  else handOwn[kind] = { ...(handOwn[kind] ?? {}), ...patch }
  setLesen(PRESETS_KEY, JSON.stringify({ ...own, [hand]: handOwn }))
  useKindPresets.setState({ presets: readKindPresets() })
}

onVaultOpen(() => {
  reloadSeriesPrefs()
  useKindPresets.setState({ presets: readKindPresets() })
})

/* -- Recognising the kind --------------------------------------------------------------------------------------- */

const GUESS_KEY = 'sondra:lesen:arten-erkannt'
function guesses(): Record<string, SeriesKind> {
  try {
    const map = JSON.parse(getLesen(GUESS_KEY) ?? '{}')
    return map && typeof map === 'object' ? (map as Record<string, SeriesKind>) : {}
  } catch {
    return {}
  }
}

/**
 * The kind a series' name and source give away: a source in Korean (Mihon writes „Name (KO)“), „Webtoon“ or
 * „Manhwa“ in a name read as a strip; Japanese as manga; Chinese as manhua — read like a manhwa.
 */
export function kindFromName(title: string, source = ''): SeriesKind | null {
  const text = `${title} ${source}`
  if (/\((ko|kr|zh|zh-hans|zh-hant|cn)\)|\bwebtoons?\b|\bmanhwa\b|\bmanhua\b|\btoon\b|asura|flame ?scans|reaper ?scans/i.test(text)) return 'manhwa'
  if (/\((ja|jp)\)|\bmanga\b|\braw\b/i.test(text)) return 'manga'
  if (/\bcomics?\b|\bmarvel\b|\bdc\b|\bimage comics\b/i.test(text)) return 'comic'
  return null
}

/** The kind the pages showed: a chapter whose pages are long strips (taller than twice their width) is a manhwa. */
export function kindFromPages(ratios: number[]): SeriesKind | null {
  // Two loaded pages are enough: a strip page is so tall that on a wide screen only one or two are in reach at first.
  const known = ratios.filter((ratio) => ratio > 0).sort((a, b) => a - b)
  if (known.length < 2) return null
  const middle = known[Math.floor(known.length / 2)]
  return middle < 0.45 ? 'manhwa' : null
}

export function noteKind(title: string, kind: SeriesKind): void {
  const map = guesses()
  if (map[seriesKey(title)] === kind) return
  setLesen(GUESS_KEY, JSON.stringify({ ...map, [seriesKey(title)]: kind }))
  useSeriesPrefs.setState((state) => ({ ...state }))
}

/** The kind a series reads as: set by hand, else recognised (from its pages, its name, its source). */
export function kindOf(prefs: SeriesPrefs, title?: string, source?: string): { kind: SeriesKind | null; guessed: boolean } {
  if (prefs.kind) return { kind: prefs.kind, guessed: false }
  if (!title) return { kind: null, guessed: false }
  const kind = guesses()[seriesKey(title)] ?? kindFromName(title, source)
  return { kind: kind ?? null, guessed: kind !== null && kind !== undefined }
}

/** How a series is read: the general setting (this hand's), then its kind's preset (or „Nicht erkannt“), then what was set for it. */
export function readerFor(prefs: SeriesPrefs, general?: ReaderSettings, hand: Hand = readerHand(), title?: string, source?: string): ReaderSettings {
  const { kind } = kindOf(prefs, title, source)
  return { ...DEFAULT_SETTINGS, ...(general ?? readSettings(hand)), ...readKindPresets()[hand][kind ?? 'other'], ...ownReader(prefs.reader, hand) }
}

/** Make what a series reads like now the preset of its kind on this hand, and let the series follow it again. */
export function presetFromSeries(title: string, settings: ReaderSettings, kind: SeriesKind | null, hand: Hand = readerHand()): void {
  const { mode, rtl, fit, width } = settings
  setKindPreset(hand, kind ?? 'other', { mode, rtl, fit, width })
  clearSeriesReader(title, hand)
}

/** Tags as typed („Action, Isekai“): trimmed, without repeats, in the order given. */
export function parseTags(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of text.split(/[,;\n]/)) {
    const tag = part.trim().replace(/^#/, '')
    if (tag && !seen.has(tag.toLowerCase())) {
      seen.add(tag.toLowerCase())
      out.push(tag)
    }
  }
  return out
}

/**
 * Where a series stands: what was set for it, else what its reading says —
 * read to the end is „Fertig“, begun is „Am Lesen“, untouched is „Später“.
 */
export function statusFor(prefs: SeriesPrefs, unread: number, total: number, begun: boolean): ReadStatus {
  if (prefs.status) return prefs.status
  if (total > 0 && unread === 0) return 'done'
  return unread < total || begun ? 'reading' : 'later'
}

/** The title to show. */
export const displayName = (title: string, prefs: SeriesPrefs) => prefs.name?.trim() || title

/* -- The series of the library, by name, for pickers outside „Lesen“ (the gallery's „Als Cover verwenden“) -- */

const TITLES_KEY = 'sondra:lesen:titel'

/** The titles of the library last read — only names, for choosing a series where the library is not loaded. */
export function rememberLesenTitles(titles: string[]): void {
  try {
    const unique = [...new Set(titles)].slice(0, 3000)
    if (localStorage.getItem(TITLES_KEY) !== JSON.stringify(unique)) localStorage.setItem(TITLES_KEY, JSON.stringify(unique))
  } catch {
    // Only a convenience: without it the picker lists the series that have settings.
  }
}

export function lesenTitles(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(TITLES_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((title): title is string => typeof title === 'string') : []
  } catch {
    return []
  }
}

/* -- Page bookmarks („Stellen merken“, 1.3.6) ------------------------------------------------------------------- */

const MAX_BOOKMARKS_PER_SERIES = 500

/** Stable id for one page of one chapter, so two devices marking the same page merge cleanly. */
export const bookmarkId = (chapter: string, page: number): string => `${seriesKey(chapter)}#${Math.max(0, Math.floor(page))}`

const bookmarkStamp = (bookmark: PageBookmark): number => Math.max(bookmark.updatedAt || 0, bookmark.deletedAt || 0)

function sanitizeBookmark(raw: unknown): PageBookmark | null {
  if (!raw || typeof raw !== 'object') return null
  const entry = raw as Partial<PageBookmark>
  if (typeof entry.id !== 'string' || !entry.id || typeof entry.chapter !== 'string' || !entry.chapter) return null
  if (typeof entry.page !== 'number' || !Number.isFinite(entry.page)) return null
  const page = Math.max(0, Math.floor(entry.page))
  const updatedAt = typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt) ? entry.updatedAt : 0
  const createdAt = typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt) ? entry.createdAt : updatedAt
  const deletedAt = typeof entry.deletedAt === 'number' && Number.isFinite(entry.deletedAt) ? entry.deletedAt : undefined
  const note = typeof entry.note === 'string' ? entry.note.trim() : ''
  return {
    id: entry.id,
    chapter: entry.chapter,
    page,
    ...(deletedAt === undefined && note ? { note } : {}),
    createdAt,
    updatedAt,
    ...(deletedAt !== undefined ? { deletedAt } : {}),
  }
}

function capBookmarks(list: PageBookmark[]): PageBookmark[] {
  if (list.length <= MAX_BOOKMARKS_PER_SERIES) return list
  const active = list.filter((entry) => entry.deletedAt === undefined)
  const tombstones = list.filter((entry) => entry.deletedAt !== undefined).sort((a, b) => bookmarkStamp(b) - bookmarkStamp(a))
  const kept = [...active, ...tombstones.slice(0, Math.max(0, MAX_BOOKMARKS_PER_SERIES - active.length))]
  return kept.slice(0, MAX_BOOKMARKS_PER_SERIES).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/**
 * Merges two bookmark lists of one series by `id`.
 * Newer `updatedAt` (or `deletedAt`) wins; tombstones stay tombstones so removed
 * bookmarks are not brought back from another device.
 */
export function mergePageBookmarks(a: PageBookmark[] | undefined, b: PageBookmark[] | undefined): PageBookmark[] | undefined {
  if (!a && !b) return undefined
  if (!b) return a && a.length > 0 ? a : undefined
  if (!a) return b.length > 0 ? b : undefined
  if (JSON.stringify(a) === JSON.stringify(b)) return a.length > 0 ? a : undefined
  const merged = new Map<string, PageBookmark>()
  const consider = (raw: PageBookmark) => {
    const item = sanitizeBookmark(raw)
    if (!item) return
    const prev = merged.get(item.id)
    if (!prev) {
      merged.set(item.id, item)
      return
    }
    const prevStamp = bookmarkStamp(prev)
    const nextStamp = bookmarkStamp(item)
    if (nextStamp > prevStamp) merged.set(item.id, item)
    else if (nextStamp === prevStamp && item.deletedAt !== undefined && prev.deletedAt === undefined) merged.set(item.id, item)
  }
  for (const item of a) consider(item)
  for (const item of b) consider(item)
  const sorted = [...merged.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
  return sorted.length > 0 ? capBookmarks(sorted) : undefined
}

/**
 * Active (non-deleted) bookmarks of a series.
 * When `chapters` is given, sorted in reading order (chapter index, then page);
 * otherwise sorted newest first (`updatedAt` descending).
 */
export function activeBookmarks(prefs: SeriesPrefs | undefined, chapters?: readonly { title: string }[]): PageBookmark[] {
  const active = (prefs?.bookmarks ?? []).filter((entry): entry is PageBookmark => Boolean(entry && typeof entry.id === 'string' && entry.deletedAt === undefined))
  if (chapters && chapters.length > 0) {
    const order = new Map<string, number>()
    chapters.forEach((chapter, index) => {
      const key = seriesKey(chapter.title)
      if (!order.has(key)) order.set(key, index)
    })
    return [...active].sort((a, b) => {
      const ca = order.get(seriesKey(a.chapter)) ?? Number.MAX_SAFE_INTEGER
      const cb = order.get(seriesKey(b.chapter)) ?? Number.MAX_SAFE_INTEGER
      if (ca !== cb) return ca - cb
      if (a.page !== b.page) return a.page - b.page
      return a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    })
  }
  return [...active].sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/** Active bookmarks of one series from the store, sorted. */
export function listSeriesBookmarks(title: string, chapters?: readonly { title: string }[]): PageBookmark[] {
  return activeBookmarks(prefsOf(title), chapters)
}

/** Finds an active bookmark at a specific chapter and 0-based page inside `prefs`. */
export function bookmarkAt(prefs: SeriesPrefs | undefined, chapter: string, page: number): PageBookmark | null {
  const pageIndex = Math.max(0, Math.floor(page))
  const id = bookmarkId(chapter, pageIndex)
  const chapterNorm = seriesKey(chapter)
  return (
    (prefs?.bookmarks ?? []).find(
      (entry) => entry && entry.deletedAt === undefined && (entry.id === id || (seriesKey(entry.chapter) === chapterNorm && entry.page === pageIndex)),
    ) ?? null
  )
}

/** Finds an active bookmark at a specific chapter and 0-based page from the store. */
export function findSeriesBookmark(title: string, chapter: string, page: number): PageBookmark | null {
  return bookmarkAt(prefsOf(title), chapter, page)
}

/**
 * Creates or updates a page bookmark for a series.
 * Passing `note: ''` clears an existing note; omitting `note` keeps the current
 * note on an existing active bookmark or leaves it unset on a new one.
 */
export function setSeriesBookmark(title: string, chapter: string, page: number, note?: string): PageBookmark {
  const pageIndex = Math.max(0, Math.floor(page))
  const id = bookmarkId(chapter, pageIndex)
  const chapterNorm = seriesKey(chapter)
  const existingList = prefsOf(title).bookmarks ?? []
  const matchIndex = existingList.findIndex((entry) => entry.id === id || (seriesKey(entry.chapter) === chapterNorm && entry.page === pageIndex))
  const prev = matchIndex >= 0 ? existingList[matchIndex] : undefined
  const now = Date.now()
  const updatedAt = prev ? Math.max(now, bookmarkStamp(prev) + 1) : now
  const createdAt = prev && prev.deletedAt === undefined ? prev.createdAt : updatedAt
  const resolvedNote = note !== undefined ? note.trim() : prev && prev.deletedAt === undefined ? prev.note?.trim() : undefined
  const saved: PageBookmark = {
    id: prev?.id ?? id,
    chapter,
    page: pageIndex,
    ...(resolvedNote ? { note: resolvedNote } : {}),
    createdAt,
    updatedAt,
  }
  const next = matchIndex >= 0 ? existingList.map((entry, idx) => (idx === matchIndex ? saved : entry)) : [...existingList, saved]
  next.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  setSeriesPrefs(title, { bookmarks: capBookmarks(next) })
  return saved
}

/** Updates only the optional note of an active bookmark by its `id`. */
export function updateSeriesBookmarkNote(title: string, id: string, note: string): PageBookmark | null {
  const existingList = prefsOf(title).bookmarks ?? []
  const matchIndex = existingList.findIndex((entry) => entry.id === id && entry.deletedAt === undefined)
  if (matchIndex < 0) return null
  const prev = existingList[matchIndex]
  const updatedAt = Math.max(Date.now(), bookmarkStamp(prev) + 1)
  const trimmed = note.trim()
  const saved: PageBookmark = {
    id: prev.id,
    chapter: prev.chapter,
    page: prev.page,
    ...(trimmed ? { note: trimmed } : {}),
    createdAt: prev.createdAt,
    updatedAt,
  }
  const next = existingList.map((entry, idx) => (idx === matchIndex ? saved : entry))
  setSeriesPrefs(title, { bookmarks: next })
  return saved
}

/**
 * Removes a bookmark by `id` or by `(chapter, page)`, keeping a tombstone
 * (`deletedAt`) so Drive sync propagates the removal to other devices.
 */
export function removeSeriesBookmark(title: string, idOrChapter: string, page?: number): boolean {
  const existingList = prefsOf(title).bookmarks ?? []
  const pageIndex = page !== undefined ? Math.max(0, Math.floor(page)) : undefined
  const targetId = pageIndex !== undefined ? bookmarkId(idOrChapter, pageIndex) : idOrChapter
  const chapterNorm = pageIndex !== undefined ? seriesKey(idOrChapter) : null
  const matchIndex = existingList.findIndex((entry) =>
    pageIndex === undefined
      ? entry.id === targetId
      : entry.id === targetId || (seriesKey(entry.chapter) === chapterNorm && entry.page === pageIndex),
  )
  if (matchIndex < 0) return false
  const prev = existingList[matchIndex]
  if (prev.deletedAt !== undefined) return false
  const stamp = Math.max(Date.now(), bookmarkStamp(prev) + 1)
  const tombstone: PageBookmark = {
    id: prev.id,
    chapter: prev.chapter,
    page: prev.page,
    createdAt: prev.createdAt,
    updatedAt: stamp,
    deletedAt: stamp,
  }
  const next = existingList.map((entry, idx) => (idx === matchIndex ? tombstone : entry))
  next.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  setSeriesPrefs(title, { bookmarks: capBookmarks(next) })
  return true
}

