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

import { create } from 'zustand'

import type { CoverFrame, TileFormat } from './merkliste'
import { seriesKey } from './manga'
import { getLesen, setLesen } from './lesenStore'
import { DEFAULT_SETTINGS, readSettings, type ReaderSettings } from './mangaMemory'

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
  /** How this series is read, over the kind's and the general setting. */
  reader?: Partial<ReaderSettings>
  /** Set by hand; without it the series stands where its reading says (`statusFor`). */
  status?: ReadStatus
  /** 1–5 stars. */
  rating?: number
  notes?: string
  tags?: string[]
  /** When it was last changed — the newest wins when two devices meet (`lesenMerge.ts`). */
  updatedAt?: number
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

/** A change to how one series is read. */
export function setSeriesReader(title: string, patch: Partial<ReaderSettings>): void {
  setSeriesPrefs(title, { reader: { ...prefsOf(title).reader, ...patch } })
}

/** The shape a kind reads in, before the series' own choices. */
export const KIND_DEFAULTS: Record<SeriesKind, Partial<ReaderSettings>> = {
  manga: { mode: 'single', rtl: true },
  manhwa: { mode: 'strip', rtl: false },
  comic: { mode: 'single', rtl: false },
}
export const KIND_LABEL: Record<SeriesKind, string> = { manga: 'Manga', manhwa: 'Manhwa', comic: 'Comic' }

/** How a series is read: the general setting, then its kind, then what was set for it. */
export function readerFor(prefs: SeriesPrefs, general: ReaderSettings = readSettings()): ReaderSettings {
  return { ...DEFAULT_SETTINGS, ...general, ...(prefs.kind ? KIND_DEFAULTS[prefs.kind] : {}), ...(prefs.reader ?? {}) }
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
