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
      (field === 'tags' && (next.tags ?? []).length === 0)
    ) {
      delete next[field]
    }
  }
  const map = { ...useSeriesPrefs.getState().map }
  delete next.updatedAt
  // Emptied, it stays as a stamp: a device that still holds the old settings must not bring them back.
  map[key] = { ...next, updatedAt: Date.now() }
  write(map)
}

/** One change to many series, written once (`BulkEdit`): each gets the patch its present settings give. */
export function setManySeriesPrefs(titles: string[], patch: (prefs: SeriesPrefs) => Partial<SeriesPrefs> | null): void {
  const map = { ...useSeriesPrefs.getState().map }
  const now = Date.now()
  let changed = false
  for (const title of titles) {
    const key = seriesKey(title)
    const before = map[key] ?? {}
    const change = patch(before)
    if (!change) continue
    const next: SeriesPrefs = { ...before, ...change }
    for (const field of Object.keys(next) as (keyof SeriesPrefs)[]) {
      if (next[field] === undefined || next[field] === '' || next[field] === 0 || (field === 'tags' && (next.tags ?? []).length === 0)) delete next[field]
    }
    delete next.updatedAt
    map[key] = { ...next, updatedAt: now }
    changed = true
  }
  if (changed) write(map)
}

export type SeriesReader = Partial<ReaderSettings> & { phone?: Partial<ReaderSettings> }

const deskPart = (reader: SeriesReader | undefined): Partial<ReaderSettings> => {
  const { phone: _phone, ...rest } = reader ?? {}
  void _phone
  return rest
}
/** The series' own choices for this hand: the phone's once it has them, else the shared ones from before 1.3.1. */
export function ownReader(reader: SeriesReader | undefined, hand: Hand = readerHand()): Partial<ReaderSettings> {
  if (hand === 'phone' && reader?.phone) return reader.phone
  return deskPart(reader)
}

/** A change to how one series is read — for the hand it is read with now. */
export function setSeriesReader(title: string, patch: Partial<ReaderSettings>, hand: Hand = readerHand()): void {
  const reader = prefsOf(title).reader ?? {}
  if (hand === 'phone') {
    setSeriesPrefs(title, { reader: { ...reader, phone: { ...ownReader(reader, 'phone'), ...patch } } })
    return
  }
  // The phone keeps what it read with until now; a change at the desk does not reach it.
  setSeriesPrefs(title, { reader: { ...deskPart(reader), ...patch, phone: reader.phone ?? deskPart(reader) } })
}

/** Back to the kind's (or the general) way — for this hand only. */
export function clearSeriesReader(title: string, hand: Hand = readerHand()): void {
  const reader = prefsOf(title).reader ?? {}
  if (hand === 'phone') setSeriesPrefs(title, { reader: { ...deskPart(reader), phone: {} } })
  else setSeriesPrefs(title, { reader: { phone: reader.phone ?? deskPart(reader) } })
}

/** Whether a series reads its own way on this hand. */
export const readsOwnWay = (prefs: SeriesPrefs, hand: Hand = readerHand()) => Object.keys(ownReader(prefs.reader, hand)).length > 0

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
export const PRESETS_BUILT_IN: Record<Hand, Record<SeriesKind, Partial<ReaderSettings>>> = {
  desk: {
    manga: { mode: 'single', rtl: true, fit: 'height' },
    manhwa: { mode: 'strip', rtl: false, width: 75 },
    comic: { mode: 'single', rtl: false, fit: 'height' },
  },
  phone: {
    manga: { mode: 'single', rtl: true, fit: 'width' },
    manhwa: { mode: 'strip', rtl: false, width: 100 },
    comic: { mode: 'single', rtl: false, fit: 'width' },
  },
}
export const PRESETS_KEY = 'sondra:lesen:arten'
type Presets = Record<Hand, Record<SeriesKind, Partial<ReaderSettings>>>

export function readKindPresets(): Presets {
  try {
    const own = JSON.parse(getLesen(PRESETS_KEY) ?? '{}') as Partial<Record<Hand, Partial<Record<SeriesKind, Partial<ReaderSettings>>>>>
    const out = {} as Presets
    for (const hand of ['desk', 'phone'] as Hand[])
      out[hand] = Object.fromEntries((['manga', 'manhwa', 'comic'] as SeriesKind[]).map((kind) => [kind, { ...PRESETS_BUILT_IN[hand][kind], ...(own[hand]?.[kind] ?? {}) }])) as Record<SeriesKind, Partial<ReaderSettings>>
    return out
  } catch {
    return PRESETS_BUILT_IN
  }
}

export const useKindPresets = create<{ presets: Presets }>(() => ({ presets: readKindPresets() }))

export function setKindPreset(hand: Hand, kind: SeriesKind, patch: Partial<ReaderSettings> | null): void {
  let own: Partial<Record<Hand, Partial<Record<SeriesKind, Partial<ReaderSettings>>>>> = {}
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

/** How a series is read: the general setting (this hand's), then its kind's preset, then what was set for it. */
export function readerFor(prefs: SeriesPrefs, general?: ReaderSettings, hand: Hand = readerHand(), title?: string, source?: string): ReaderSettings {
  const { kind } = kindOf(prefs, title, source)
  return { ...DEFAULT_SETTINGS, ...(general ?? readSettings(hand)), ...(kind ? readKindPresets()[hand][kind] : {}), ...ownReader(prefs.reader, hand) }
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
