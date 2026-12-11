/**
 * „Neue Kapitel“ in „Lesen“ (1.3.1): what a read of the library found that the
 * read before did not — a chapter the Android app downloaded into
 * „Sondra/Lesen“, one copied into the folder. Kept as a list (newest first),
 * so it stays to look at after the read; an entry goes when it is read or
 * cleared. Nothing is fetched for this: it is the difference of two lists of
 * names.
 */

import { create } from 'zustand'
import { buildLibrary, chapterKey, currentStandPrefix, isFinished, type ReadStand, type Series } from './manga'
import { getLesen, setLesen } from './lesenStore'

export const NEW_KEY = 'sondra:lesen:neu'
const KEPT = 400

export interface NewChapter {
  /** `chapterKey` of series and chapter: the same chapter found again is the same entry (in every profile). */
  key: string
  series: string
  chapter: string
  number: number | null
  /** When it was found. */
  at: number
  /** When the source says it came out (titles kept in „Quellen“; a folder has only the time of its file). */
  date?: number
  /** A title kept in „Quellen“ (1.3.3): where it is, its picture, and whether it was queued to download by itself. */
  book?: { source: string; url: string; thumbnail: string | null; chapter: string }
  queued?: boolean
}

export interface NewChapterSettings {
  /** Look for new chapters when „Lesen“ opens (a read of the source behind the library). */
  onOpen: boolean
  /** Only series one is reading (or plans to) count; finished and dropped ones stay quiet. */
  onlyFollowed: boolean
  /** In the app: also ask the kept titles of „Quellen“. */
  sources: boolean
  /** In the app (1.3.3): new chapters of kept titles go into the download queue by themselves, as Mihon does. */
  autoDownload: boolean
}

export const NEW_SETTINGS_KEY = 'sondra:lesen:neu-einstellungen'
const DEFAULTS: NewChapterSettings = { onOpen: true, onlyFollowed: false, sources: true, autoDownload: true }

function load(): NewChapter[] {
  try {
    const list = JSON.parse(getLesen(NEW_KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((entry): entry is NewChapter => typeof entry?.key === 'string' && typeof entry?.series === 'string').slice(0, KEPT) : []
  } catch {
    return []
  }
}

function loadSettings(): NewChapterSettings {
  try {
    return { ...DEFAULTS, ...(JSON.parse(getLesen(NEW_SETTINGS_KEY) ?? '{}') as Partial<NewChapterSettings>) }
  } catch {
    return DEFAULTS
  }
}

export const useNewChapters = create<{ list: NewChapter[]; settings: NewChapterSettings; lastCheck: number | null }>(() => ({ list: load(), settings: loadSettings(), lastCheck: null }))

export const reloadNewChapters = () => useNewChapters.setState({ list: load(), settings: loadSettings() })

function keep(list: NewChapter[]) {
  const trimmed = list.slice(0, KEPT)
  setLesen(NEW_KEY, JSON.stringify(trimmed))
  useNewChapters.setState({ list: trimmed })
}

export function setNewChapterSettings(patch: Partial<NewChapterSettings>): void {
  const settings = { ...useNewChapters.getState().settings, ...patch }
  setLesen(NEW_SETTINGS_KEY, JSON.stringify(settings))
  useNewChapters.setState({ settings })
}

/**
 * The chapters in `after` that `before` did not have. `before` empty means the
 * first read of a place: nothing is new then (everything would be).
 */
export function chaptersAdded(before: string[], after: string[], name = 'Ordner'): Series[] {
  if (before.length === 0) return []
  const had = new Set(buildLibrary(before, name).series.flatMap((series) => series.chapters.map((chapter) => chapterKey(series.title, chapter.title))))
  return buildLibrary(after, name)
    .series.map((series) => ({ ...series, chapters: series.chapters.filter((chapter) => !had.has(chapterKey(series.title, chapter.title))) }))
    .filter((series) => series.chapters.length > 0)
}

/** Puts what a read found at the top of the list; answers how many were new to it. */
export function noteNewChapters(found: Series[], at = Date.now()): number {
  const list = load()
  const known = new Set(list.map((entry) => entry.key))
  const fresh: NewChapter[] = []
  for (const series of found)
    for (const chapter of series.chapters) {
      const key = chapterKey(series.title, chapter.title)
      if (known.has(key)) continue
      known.add(key)
      fresh.push({ key, series: series.title, chapter: chapter.title, number: chapter.number, at })
    }
  if (fresh.length > 0) keep([...fresh.sort((a, b) => (b.number ?? 0) - (a.number ?? 0)), ...list])
  useNewChapters.setState({ lastCheck: at })
  return fresh.length
}

/**
 * New chapters of a title kept in „Quellen“ (1.3.3): they stand in the same list as what a folder brought, with
 * the source's picture and date; `queued` says they went to the download queue by themselves.
 */
export function noteBookChapters(
  book: { source: string; url: string; title: string; thumbnail: string | null },
  chapters: { url: string; name: string; number: number; date: number }[],
  queued: boolean,
  at = Date.now(),
): number {
  const list = load()
  const known = new Set(list.map((entry) => entry.key))
  const fresh: NewChapter[] = []
  for (const chapter of chapters) {
    const key = chapterKey(book.title, chapter.name)
    if (known.has(key)) continue
    known.add(key)
    fresh.push({
      key,
      series: book.title,
      chapter: chapter.name,
      number: Number.isFinite(chapter.number) && chapter.number >= 0 ? chapter.number : null,
      at,
      ...(chapter.date > 0 ? { date: chapter.date } : {}),
      book: { source: book.source, url: book.url, thumbnail: book.thumbnail, chapter: chapter.url },
      ...(queued ? { queued: true } : {}),
    })
  }
  if (fresh.length > 0) keep([...fresh.sort((a, b) => (b.number ?? 0) - (a.number ?? 0)), ...list])
  return fresh.length
}

/** What is still unread of the list — by the stands of the profile in use. */
export const unreadNew = (list: NewChapter[], stands: Record<string, ReadStand>) => list.filter((entry) => !isFinished(stands[currentStandPrefix() + entry.key]))

/** Marks entries of the list as in the download queue (by `chapterKey`). */
export function markQueued(keys: Iterable<string>): void {
  const wanted = new Set(keys)
  if (wanted.size === 0) return
  keep(load().map((entry) => (wanted.has(entry.key) && !entry.queued ? { ...entry, queued: true } : entry)))
}

export function clearNewChapters(series?: string): void {
  keep(series ? load().filter((entry) => entry.series !== series) : [])
}

/** Takes the read ones off the list. */
export function dropReadNew(stands: Record<string, ReadStand>): void {
  keep(unreadNew(load(), stands))
}
