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
import { DEFAULT_SETTINGS, readSettings, type ReaderSettings } from './mangaMemory'

export type SeriesKind = 'manga' | 'manhwa' | 'comic'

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
  favorite?: boolean
}

const KEY = 'sondra:lesen:serien'

function load(): Record<string, SeriesPrefs> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, SeriesPrefs>) : {}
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
  let full = false
  try {
    localStorage.setItem(KEY, JSON.stringify(map))
  } catch {
    full = true
  }
  useSeriesPrefs.setState({ map, full })
}

export const prefsOf = (title: string, map = useSeriesPrefs.getState().map): SeriesPrefs => map[seriesKey(title)] ?? {}

/** A change to one series; a key set to `undefined` is taken away, and an empty entry goes. */
export function setSeriesPrefs(title: string, patch: Partial<SeriesPrefs>): void {
  const key = seriesKey(title)
  const next: SeriesPrefs = { ...(useSeriesPrefs.getState().map[key] ?? {}), ...patch }
  for (const field of Object.keys(next) as (keyof SeriesPrefs)[]) {
    if (next[field] === undefined || next[field] === '' || (field === 'reader' && Object.keys(next.reader ?? {}).length === 0)) delete next[field]
  }
  const map = { ...useSeriesPrefs.getState().map }
  if (Object.keys(next).length === 0) delete map[key]
  else map[key] = next
  write(map)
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

/** The title to show. */
export const displayName = (title: string, prefs: SeriesPrefs) => prefs.name?.trim() || title
