/**
 * What the reader knows of one's reading, as lists and numbers: the log of
 * chapters read (newest first), the year's count, and a backup file of
 * the places and the per-series settings — for another device or a fresh
 * browser. Pure functions over the places (`lib/manga.ts`), apart from the
 * backup's import, which writes.
 *
 * A place dated 1 was marked by hand or taken from a Mihon backup: it counts
 * as read, but belongs to no day and stays out of the log and the periods.
 */

import { lesenStep } from './lesenDrive'
import { BOOKS_GONE_KEY, BOOKS_KEY } from './bookList'
import { emptyLesen, lesenFromTables, type LesenFile } from './lesenMerge'
import { buildSondraDb } from './sondraDb'
import { coerceToSqliteBytes, deserializeSondraSqlite } from './sqlite'
import { chapterLabel, foldPlaces, isFinished, readStands, standKey, type ReadStand, type Series } from './manga'
import { getLesen, setLesen } from './lesenStore'
import { reloadSeriesPrefs, useSeriesPrefs, type SeriesPrefs } from './mangaSeries'

const REAL = 1_000

export interface ReadEvent {
  series: string
  chapter: string
  at: number
}

/** The chapters read to the end that have a day, newest first. */
export function readingLog(series: Series[], stands: Record<string, ReadStand>, limit = 100): ReadEvent[] {
  const events: ReadEvent[] = []
  for (const one of series) {
    one.chapters.forEach((chapter, index) => {
      const stand = stands[standKey(one.title, chapter.title)]
      if (stand && isFinished(stand) && stand.at > REAL) events.push({ series: one.title, chapter: chapterLabel(chapter, index).label, at: stand.at })
    })
  }
  return events.sort((a, b) => b.at - a.at).slice(0, limit)
}

export interface ReadingStats {
  series: number
  chapters: number
  /** Read to the end, by hand or by reading. */
  read: number
  /** With a day: the last seven days, this calendar month, this year. */
  week: number
  month: number
  year: number
  /** Series with the most chapters read in the last thirty days. */
  top: { series: string; chapters: number }[]
}

export function readingStats(series: Series[], stands: Record<string, ReadStand>, now = Date.now()): ReadingStats {
  const date = new Date(now)
  const monthStart = new Date(date.getFullYear(), date.getMonth(), 1).getTime()
  const yearStart = new Date(date.getFullYear(), 0, 1).getTime()
  const stats: ReadingStats = { series: series.length, chapters: 0, read: 0, week: 0, month: 0, year: 0, top: [] }
  const recent = new Map<string, number>()
  for (const one of series) {
    stats.chapters += one.chapters.length
    for (const chapter of one.chapters) {
      const stand = stands[standKey(one.title, chapter.title)]
      if (!stand || !isFinished(stand)) continue
      stats.read += 1
      if (stand.at <= REAL) continue
      if (stand.at >= now - 7 * 86_400_000) stats.week += 1
      if (stand.at >= monthStart) stats.month += 1
      if (stand.at >= yearStart) stats.year += 1
      if (stand.at >= now - 30 * 86_400_000) recent.set(one.title, (recent.get(one.title) ?? 0) + 1)
    }
  }
  stats.top = [...recent.entries()]
    .map(([title, chapters]) => ({ series: title, chapters }))
    .sort((a, b) => b.chapters - a.chapters || a.series.localeCompare(b.series))
    .slice(0, 5)
  return stats
}

/* -- A backup file ------------------------------------------------------------------------------------ */

const KIND = 'sondra-lesen'

/**
 * The backup: Sondra's one database (`Sondra.sqlite`, `sondraDb.ts`) — the
 * same SQLite file the Merkliste and Drive use, with everything of „Lesen“ in
 * its `lesen_*` tables and the Merkliste beside it.
 */
export function exportBackup(): Uint8Array {
  return buildSondraDb()
}

export class BackupFileError extends Error {}

/** What a backup put in place can be taken back to: the values of the keys as they were before. */
export interface BackupUndo {
  stands: number
  series: number
  undo: () => void
}

const BACKUP_KEYS = ['sondra:lesen:stand', 'sondra:lesen:entfernt', 'sondra:lesen:serien', 'sondra:lesen:einstellungen', 'sondra:comick:links', BOOKS_KEY, BOOKS_GONE_KEY]

/**
 * Takes a backup file in — the SQLite database, or the JSON file earlier
 * versions wrote — as the Merkliste takes one: merged, per thing the later
 * change wins (a place, a series with its cover, stars and notes), what only
 * one side has is kept, nothing here is lost. Answers how many places and
 * series came from the file, and how to take it back.
 */
export function importBackup(input: string | Uint8Array): BackupUndo {
  let file: LesenFile
  const sqlite = coerceToSqliteBytes(input)
  if (sqlite) {
    let lesen: ReturnType<typeof deserializeSondraSqlite>['lesen']
    try {
      lesen = deserializeSondraSqlite(sqlite).lesen
    } catch {
      throw new BackupFileError('not-sqlite')
    }
    if (!lesen) throw new BackupFileError('not-ours')
    file = lesenFromTables(lesen)
  } else {
    let data: { kind?: unknown; stands?: unknown; series?: unknown }
    try {
      data = JSON.parse(typeof input === 'string' ? input : new TextDecoder().decode(input))
    } catch {
      throw new BackupFileError('not-json')
    }
    if (!data || data.kind !== KIND || typeof data.stands !== 'object' || typeof data.series !== 'object' || !data.stands || !data.series) throw new BackupFileError('not-ours')
    file = emptyLesen()
    for (const [key, value] of Object.entries(data.stands as Record<string, Partial<ReadStand>>)) {
      if (typeof value?.page !== 'number' || typeof value.total !== 'number' || typeof value.at !== 'number') continue
      file.stands[key] = { page: Math.max(0, Math.floor(value.page)), total: Math.max(1, Math.floor(value.total)), at: value.at, ...(typeof value.mt === 'number' ? { mt: value.mt } : {}) }
    }
    for (const [key, value] of Object.entries(data.series as Record<string, SeriesPrefs>)) if (value && typeof value === 'object') file.series[key] = value
  }
  foldPlaces()
  const before = Object.fromEntries(BACKUP_KEYS.map((key) => [key, getLesen(key)]))
  const haveStands = readStands()
  const haveSeries = useSeriesPrefs.getState().map
  lesenStep(file)
  const after = readStands()
  const afterSeries = useSeriesPrefs.getState().map
  const stands = Object.keys(after).filter((key) => JSON.stringify(after[key]) !== JSON.stringify(haveStands[key])).length
  const series = Object.keys(afterSeries).filter((key) => JSON.stringify(afterSeries[key]) !== JSON.stringify(haveSeries[key])).length
  return {
    stands,
    series,
    undo: () => {
      // Every key as it was; one that was empty before is empty again.
      for (const [key, value] of Object.entries(before)) setLesen(key, value ?? (key === BOOKS_KEY ? '[]' : '{}'))
      reloadSeriesPrefs()
    },
  }
}

