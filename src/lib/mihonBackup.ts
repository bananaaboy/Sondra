/**
 * What Mihon's backup knows about reading, taken into „Lesen“: which chapters
 * of which series were read. A Mihon backup (`autobackup/mihon_….tachibk`, or
 * one made by hand) is a gzip-compressed Protocol Buffers message; it is read
 * here with a small reader for the wire format, not a protobuf library, and
 * only the few fields that matter are looked at — the rest is skipped, so a
 * backup from a newer Mihon still opens.
 *
 *   Backup          1  backupManga (repeated)
 *   BackupManga     1  source        2  url      3  title     16  chapters (repeated)
 *   BackupChapter   2  name          4  read     6  lastPageRead      9  chapterNumber
 *
 * The field numbers are those of Mihon's `BackupManga` / `BackupChapter`
 * (kotlinx.serialization `@ProtoNumber`), written down from its source — NOT
 * checked against a backup file made by a real Mihon. The importer says so,
 * and refuses what it cannot make sense of rather than guessing.
 *
 * Only finished chapters are taken over: a place inside a chapter would need
 * its page count, which the backup does not have. A chapter the reader
 * already holds a place for is left as it is.
 */

import type { Library, ReadStand } from './manga'
import { standKey, isBook } from './manga'

export interface BackupChapter {
  name: string
  number: number | null
  read: boolean
  lastPage: number
}
export interface BackupSeries {
  title: string
  source: string
  chapters: BackupChapter[]
}
export interface MihonBackup {
  series: BackupSeries[]
}

export class BackupError extends Error {
  code: 'empty' | 'not-a-backup' | 'too-large'
  constructor(code: BackupError['code']) {
    super(code)
    this.code = code
  }
}
export const backupProblem = (error: unknown): string =>
  error instanceof BackupError
    ? error.code === 'empty'
      ? 'Die Datei ist leer.'
      : error.code === 'too-large'
        ? 'Die Sicherung ist zu gross, um sie zu lesen.'
        : 'Das ist keine Sicherung von Mihon, die Sondra lesen kann.'
    : 'Die Sicherung liess sich nicht lesen.'

/** 64 MB of backup, unpacked, is far more than any library needs. */
const LIMIT = 64 * 1024 * 1024

/* -- The wire format --------------------------------------------------------------------------------- */

interface Field {
  number: number
  /** A varint's value, a fixed32/64 as its bytes' number, or the bytes of a length-delimited field. */
  value: number | Uint8Array
  wire: number
}

function* fields(bytes: Uint8Array): Generator<Field> {
  let at = 0
  const varint = (): number => {
    let result = 0
    let shift = 0
    for (;;) {
      if (at >= bytes.length || shift > 63) throw new BackupError('not-a-backup')
      const byte = bytes[at++]
      // Numbers here stay below 2^53; larger ones (timestamps) lose low bits, which nothing reads.
      result += (byte & 0x7f) * 2 ** shift
      if (!(byte & 0x80)) return result
      shift += 7
    }
  }
  while (at < bytes.length) {
    const key = varint()
    const wire = key % 8
    const number = Math.floor(key / 8)
    if (number < 1) throw new BackupError('not-a-backup')
    if (wire === 0) yield { number, wire, value: varint() }
    else if (wire === 1) {
      if (at + 8 > bytes.length) throw new BackupError('not-a-backup')
      at += 8
      yield { number, wire, value: 0 }
    } else if (wire === 2) {
      const length = varint()
      if (at + length > bytes.length) throw new BackupError('not-a-backup')
      yield { number, wire, value: bytes.subarray(at, at + length) }
      at += length
    } else if (wire === 5) {
      if (at + 4 > bytes.length) throw new BackupError('not-a-backup')
      yield { number, wire, value: new DataView(bytes.buffer, bytes.byteOffset + at, 4).getFloat32(0, true) }
      at += 4
    } else throw new BackupError('not-a-backup')
  }
}

const text = (value: number | Uint8Array) => (typeof value === 'number' ? '' : new TextDecoder('utf-8').decode(value))

function chapterOf(bytes: Uint8Array): BackupChapter {
  const chapter: BackupChapter = { name: '', number: null, read: false, lastPage: 0 }
  for (const field of fields(bytes)) {
    if (field.number === 2 && field.wire === 2) chapter.name = text(field.value)
    else if (field.number === 4 && field.wire === 0) chapter.read = field.value !== 0
    else if (field.number === 6 && field.wire === 0) chapter.lastPage = Number(field.value)
    else if (field.number === 9 && field.wire === 5 && typeof field.value === 'number' && field.value >= 0) chapter.number = Math.round(field.value * 1000) / 1000
  }
  return chapter
}

function seriesOf(bytes: Uint8Array): BackupSeries {
  const series: BackupSeries = { title: '', source: '', chapters: [] }
  for (const field of fields(bytes)) {
    if (field.number === 3 && field.wire === 2) series.title = text(field.value)
    else if (field.number === 1 && field.wire === 0) series.source = String(field.value)
    else if (field.number === 16 && field.wire === 2 && typeof field.value !== 'number') series.chapters.push(chapterOf(field.value))
  }
  return series
}

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'))
  const reader = stream.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > LIMIT) {
      await reader.cancel()
      throw new BackupError('too-large')
    }
    parts.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const part of parts) (out.set(part, at), (at += part.length))
  return out
}

/** A Mihon backup, gzip-packed or not, as the series with their chapters. */
export async function parseBackup(raw: Uint8Array): Promise<MihonBackup> {
  if (raw.length === 0) throw new BackupError('empty')
  let bytes = raw
  if (raw[0] === 0x1f && raw[1] === 0x8b) {
    try {
      bytes = await gunzip(raw)
    } catch (error) {
      throw error instanceof BackupError ? error : new BackupError('not-a-backup')
    }
  }
  const series: BackupSeries[] = []
  for (const field of fields(bytes)) {
    if (field.number === 1 && field.wire === 2 && typeof field.value !== 'number') {
      const one = seriesOf(field.value)
      if (one.title) series.push(one)
    }
  }
  // A well-formed message with no series at all is not a Mihon backup.
  if (series.length === 0) throw new BackupError('not-a-backup')
  return { series }
}

/* -- Into the reader ------------------------------------------------------------------------------- */

export interface BackupResult {
  /** Stands to add (never replacing one that exists). */
  stands: Record<string, ReadStand>
  /** Series in the backup / of those, in the library / chapters marked as read. */
  inBackup: number
  matched: number
  marked: number
}

/** Titles compare without case, accents and punctuation — and an apostrophe joins its word („Journey’s“ = „Journeys“) instead of splitting it. */
const norm = (title: string) => standKey(title.replace(/['’‘`´]/g, ''), '')

/**
 * Which finished chapters the library gets from the backup. Series are
 * matched by title (case, accents and punctuation aside); a chapter by its
 * name, else by its number — Mihon names a downloaded folder after the
 * chapter, so the name usually carries over, and the number covers the rest.
 */
export function standsFromBackup(library: Pick<Library, 'series'>, backup: MihonBackup, existing: Record<string, ReadStand>, at = 1): BackupResult {
  const byTitle = new Map(library.series.filter((series) => !isBook(series)).map((series) => [norm(series.title), series]))
  const stands: Record<string, ReadStand> = {}
  let matched = 0
  let marked = 0
  for (const theirs of backup.series) {
    const series = byTitle.get(norm(theirs.title))
    if (!series) continue
    matched += 1
    const byName = new Map(series.chapters.map((chapter) => [standKey(series.title, chapter.title), chapter]))
    const byNumber = new Map<number, (typeof series.chapters)[number]>()
    for (const chapter of series.chapters) if (chapter.number !== null && !byNumber.has(chapter.number)) byNumber.set(chapter.number, chapter)
    for (const read of theirs.chapters) {
      if (!read.read) continue
      const chapter = byName.get(standKey(series.title, read.name)) ?? (read.number !== null && read.number > 0 ? byNumber.get(read.number) : undefined)
      if (!chapter) continue
      const key = standKey(series.title, chapter.title)
      if (existing[key] || stands[key]) continue
      // One page of one: the reader counts that as finished and shows „gelesen“. Dated as the oldest a place can be, so it never outranks what was read here and goes first if the list is trimmed.
      stands[key] = { page: 0, total: 1, at }
      marked += 1
    }
  }
  return { stands, inBackup: backup.series.length, matched, marked }
}

/** Backup files among a library's paths, the newest first (Mihon names them by date). */
export function backupPaths(paths: string[]): string[] {
  return paths
    .filter((path) => /(^|\/)autobackup\//i.test(path) || /\.tachibk(\.gz)?$|\.proto\.gz$/i.test(path))
    .filter((path) => /\.(tachibk|gz|proto)$/i.test(path))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
}
