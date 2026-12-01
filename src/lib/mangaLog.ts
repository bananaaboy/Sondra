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

import { buildSondraDb } from './sondraDb'
import { coerceToSqliteBytes, deserializeSondraSqlite } from './sqlite'
import { chapterLabel, isFinished, readStands, saveStands, standKey, type ReadStand, type Series } from './manga'
import { setLesen } from './lesenStore'
import { useSeriesPrefs, type SeriesPrefs } from './mangaSeries'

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

/**
 * Takes a backup file in — the SQLite database, or the JSON file earlier
 * versions wrote. What is here already stays: a place that exists is kept, a
 * series that has settings keeps them; only what is missing is added.
 * Answers how many places and series were new.
 */
export function importBackup(input: string | Uint8Array): { stands: number; series: number } {
  let data: { kind?: unknown; stands?: unknown; series?: unknown }
  const sqlite = coerceToSqliteBytes(input)
  if (sqlite) {
    let lesen: ReturnType<typeof deserializeSondraSqlite>['lesen']
    try {
      lesen = deserializeSondraSqlite(sqlite).lesen
    } catch {
      throw new BackupFileError('not-sqlite')
    }
    if (!lesen) throw new BackupFileError('not-ours')
    data = { kind: KIND, stands: lesen.stands, series: lesen.series }
  } else {
    try {
      data = JSON.parse(typeof input === 'string' ? input : new TextDecoder().decode(input))
    } catch {
      throw new BackupFileError('not-json')
    }
  }
  if (!data || data.kind !== KIND || typeof data.stands !== 'object' || typeof data.series !== 'object' || !data.stands || !data.series) throw new BackupFileError('not-ours')
  const have = readStands()
  const stands: Record<string, ReadStand> = {}
  for (const [key, value] of Object.entries(data.stands as Record<string, ReadStand>)) {
    const stand = value as Partial<ReadStand>
    if (have[key] || typeof stand?.page !== 'number' || typeof stand.total !== 'number' || typeof stand.at !== 'number') continue
    stands[key] = { page: Math.max(0, Math.floor(stand.page)), total: Math.max(1, Math.floor(stand.total)), at: stand.at }
  }
  saveStands(stands)

  let added = 0
  const map = { ...useSeriesPrefs.getState().map }
  for (const [key, value] of Object.entries(data.series as Record<string, SeriesPrefs>)) {
    if (map[key] || !value || typeof value !== 'object') continue
    map[key] = value
    added += 1
  }
  if (added > 0) {
    setLesen('sondra:lesen:serien', JSON.stringify(map))
    useSeriesPrefs.setState({ map })
  }
  return { stands: Object.keys(stands).length, series: added }
}

