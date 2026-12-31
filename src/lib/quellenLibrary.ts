/**
 * What „Quellen“ keeps on the page (4.12.2026, Wunsch: „man soll auch merken
 * können ohne alles zu downloaden“, „einen Anbieter mit mehreren Sprachen in
 * einer Kachel“, „Sprachen filtern“, „eine Suche für alle“, „migrieren“):
 *
 * - the languages one reads (`sondra:quellen:sprachen`), which filter every list;
 * - the titles kept („Gemerkt“), with the source they are read from — kept with
 *   „Lesen“ (`lesenStore`), so they last like the places in the chapters;
 * - the extensions as one tile each, whatever number of languages they bring;
 * - a search over every source at once;
 * - moving a title to another source, with what was read and set for it;
 * - a chapter read without downloading it, as the reader opens any chapter.
 *
 * Pure where it can be; the app is asked through `quellen` only.
 */

import { create } from 'zustand'
import { BOOKS_GONE_KEY, BOOKS_KEY, bookKey, COMICK_SOURCE, readBookList, readGone, type QBook } from './bookList'
import { getLesen, onLesenChange, setLesen } from './lesenStore'
import { comickLinkOf, linkComick } from './comick'
import { chapterKey, markChapters, readStands, seriesKey, standKey, isFinished, type Chapter, type MangaRoot, type Series } from './manga'
import { prefsOf, setSeriesPrefs } from './mangaSeries'
import { onlinePageUrl, phoneRoot, quellen, QuellenError, type QChapter, type QInstalled, type QManga, type QSource } from './quellen'
import { markQueued, noteBookChapters, useNewChapters } from './newChapters'
import { onVaultOpen } from './vault'

/* -- Languages ------------------------------------------------------------------------------------------- */

const LANG_KEY = 'sondra:quellen:sprachen'

/** The languages of this browser (German first here), and English, which most sources have. */
function defaultLanguages(): string[] {
  const own = (typeof navigator === 'undefined' ? ['de'] : navigator.languages ?? [navigator.language]).map((code) => code.slice(0, 2).toLowerCase()).filter(Boolean)
  return [...new Set([...own, 'en'])]
}

interface LangState {
  /** Empty: every language. */
  langs: string[]
}

function loadLanguages(): string[] {
  try {
    const raw = localStorage.getItem(LANG_KEY)
    if (raw === null) return defaultLanguages()
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((code): code is string => typeof code === 'string') : defaultLanguages()
  } catch {
    return defaultLanguages()
  }
}

export const useLanguages = create<LangState>(() => ({ langs: loadLanguages() }))

export function setLanguages(langs: string[]): void {
  const unique = [...new Set(langs)]
  try {
    localStorage.setItem(LANG_KEY, JSON.stringify(unique))
  } catch {
    // Only a preference.
  }
  useLanguages.setState({ langs: unique })
}

/**
 * Whether a source (or an extension's language) is in the languages chosen. A source for every language
 * („all“, „multi“) always is; „other“ only when every language is shown. `zh-Hant` counts as `zh`.
 */
export function langShown(lang: string, langs: string[]): boolean {
  if (langs.length === 0) return true
  if (lang === 'all' || lang === 'multi') return true
  if (lang === 'other' || !lang) return false
  const base = lang.toLowerCase().split(/[-_]/)[0]
  return langs.includes(base)
}

/** The base code a source's language is chosen by (`pt-BR` → `pt`). */
export const baseLang = (lang: string) => lang.toLowerCase().split(/[-_]/)[0]

/* -- One tile per extension ------------------------------------------------------------------------------- */

export interface SourceGroup {
  ext: QInstalled
  /** Its sources in the chosen languages, the first chosen language first. */
  sources: QSource[]
  /** Every browsable source, whatever the language — for „Weitere Sprachen“. */
  all: QSource[]
}

/** The installed extensions as tiles: one per extension, never one per language. Those without a source in the chosen languages drop out. */
export function groupSources(installed: QInstalled[], langs: string[]): SourceGroup[] {
  const rank = (lang: string) => {
    if (lang === 'all' || lang === 'multi') return -1
    const at = langs.indexOf(baseLang(lang))
    return at < 0 ? langs.length : at
  }
  return installed
    .map((ext) => {
      const all = ext.sources.filter((source) => source.browsable)
      const sources = all.filter((source) => langShown(source.lang, langs)).sort((a, b) => rank(a.lang) - rank(b.lang) || a.lang.localeCompare(b.lang))
      return { ext, sources, all }
    })
    .filter((group) => group.sources.length > 0)
    .sort((a, b) => a.ext.name.localeCompare(b.ext.name))
}

/** Every source searched at once: the chosen languages, one per extension and language. */
export function searchableSources(installed: QInstalled[], langs: string[]): QSource[] {
  return groupSources(installed, langs).flatMap((group) => group.sources)
}

/* -- Icons, kept from the stores' catalogues -------------------------------------------------------------- */

const ICON_KEY = 'sondra:quellen:symbole'

export function readIcons(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(ICON_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {}
  } catch {
    return {}
  }
}

export function keepIcons(offers: { pkg: string; icon: string }[]): void {
  const icons = readIcons()
  let changed = false
  for (const offer of offers) {
    if (offer.icon && icons[offer.pkg] !== offer.icon) {
      icons[offer.pkg] = offer.icon
      changed = true
    }
  }
  if (!changed) return
  try {
    localStorage.setItem(ICON_KEY, JSON.stringify(icons))
  } catch {
    // Without them the tiles show a letter.
  }
}

/* -- Gemerkt: titles kept without downloading them -------------------------------------------------------- */

export { BOOKS_KEY, bookKey, COMICK_SOURCE, type QBook }

const loadBooks = () => readBookList(getLesen(BOOKS_KEY))

export const useBooks = create<{ books: QBook[] }>(() => ({ books: loadBooks() }))

/** After `hydrateLesen` found the list newer elsewhere. */
export const reloadBooks = () => useBooks.setState({ books: loadBooks() })
onVaultOpen(reloadBooks)
let writing = false
// A round with Drive, a backup read in: the list in the page follows what is kept (1.3.17).
onLesenChange((key) => {
  if (key === BOOKS_KEY && !writing) reloadBooks()
})

function writeBooks(books: QBook[]) {
  writing = true
  try {
    setLesen(BOOKS_KEY, JSON.stringify(books))
  } finally {
    writing = false
  }
  useBooks.setState({ books })
}

const goneBooks = () => {
  try {
    return readGone(JSON.parse(getLesen(BOOKS_GONE_KEY) ?? '{}'))
  } catch {
    return {}
  }
}
/** Now, or just after the title was taken off by a device whose clock runs ahead. */
const stampFor = (key: string, gone = goneBooks()) => Math.max(Date.now(), (gone[key] ?? 0) + 1)

export function findBook(source: string, url: string, books = useBooks.getState().books): QBook | undefined {
  return books.find((book) => book.source === source && book.url === url)
}

export function keepBook(source: QSource, sourceName: string, manga: QManga, chapters?: number): QBook {
  const books = useBooks.getState().books
  const have = findBook(source.id, manga.url, books)
  const book: QBook = {
    source: source.id,
    sourceName,
    lang: source.lang,
    url: manga.url,
    title: manga.title,
    thumbnail: manga.thumbnail ?? have?.thumbnail ?? null,
    ...(manga.memo || have?.memo ? { memo: manga.memo || have?.memo } : {}),
    added: have?.added ?? Date.now(),
    at: stampFor(bookKey(source.id, manga.url)),
    chapters: chapters ?? have?.chapters,
    checked: Date.now(),
  }
  writeBooks([book, ...books.filter((item) => item !== have)])
  return book
}

/** Many titles kept at once, written once (copied from Comick): new ones stand first, known ones take what is new. */
export function keepBooks(list: QBook[]): void {
  if (list.length === 0) return
  const gone = goneBooks()
  const fresh = new Map(list.map((book) => [bookKey(book.source, book.url), { ...book, at: stampFor(bookKey(book.source, book.url), gone) }]))
  const rest = useBooks.getState().books.map((book) => {
    const next = fresh.get(bookKey(book.source, book.url))
    if (!next) return book
    fresh.delete(bookKey(book.source, book.url))
    return { ...book, ...next, added: book.added }
  })
  writeBooks([...fresh.values(), ...rest])
}

/** Takes titles off the list, and says how to take that back. What was read of them stays. */
export function dropBooks(list: Pick<QBook, 'source' | 'url'>[]): () => void {
  const keys = new Set(list.map((book) => bookKey(book.source, book.url)))
  const books = useBooks.getState().books
  const going = books.filter((book) => keys.has(bookKey(book.source, book.url)))
  const now = Date.now()
  const gone = goneBooks()
  // Remembered, so another device's copy does not bring them back with the next round.
  setLesen(BOOKS_GONE_KEY, JSON.stringify({ ...gone, ...Object.fromEntries(going.map((book) => [bookKey(book.source, book.url), Math.max(now, book.at ?? 0)])) }))
  writeBooks(books.filter((book) => !keys.has(bookKey(book.source, book.url))))
  return () => keepBooks(going)
}
export const dropBook = (source: string, url: string): void => void dropBooks([{ source, url }])

/** One field or more of a kept title changed by hand (a double cleaned away hands on what it knew, 1.3.18). */
export function patchBook(source: string, url: string, patch: Partial<Pick<QBook, 'upTo' | 'state' | 'web' | 'also'>>): void {
  const books = useBooks.getState().books
  const have = findBook(source, url, books)
  if (have) writeBooks(books.map((book) => (book === have ? { ...have, ...patch, at: stampFor(bookKey(source, url)) } : book)))
}

/**
 * „Read up to chapter 80“ as a kept title of a source holds it — handed on by a double that was cleaned away, before
 * anybody knew this source's chapters. Now they are known: those count as read, once.
 */
export function takeUpTo(source: string, url: string, title: string, chapters: QChapter[]): number {
  const book = findBook(source, url)
  if (!book?.upTo || book.source === COMICK_SOURCE || chapters.length === 0) return 0
  const read = readIn({ readNumbers: [], readUpTo: book.upTo }, chapters)
  const { count } = markChapters({ title }, read.map((chapter) => ({ title: chapter.name })), true)
  patchBook(source, url, { upTo: undefined })
  return count
}

/** The title was opened: what it has now is no longer new. */
export function sawBook(source: string, url: string, chapters: number, manga?: QManga): void {
  const books = useBooks.getState().books
  const have = findBook(source, url, books)
  if (!have) return
  const thumbnail = manga?.thumbnail ?? have.thumbnail
  const next: QBook = { ...have, chapters, checked: Date.now(), fresh: 0, thumbnail, ...(thumbnail !== have.thumbnail ? { at: Date.now() } : {}), ...(manga?.memo ? { memo: manga.memo } : {}) }
  if (have.chapters === next.chapters && !have.fresh && have.thumbnail === next.thumbnail && have.memo === next.memo) return
  writeBooks(books.map((book) => (book === have ? next : book)))
}

/** A round of `checkBooks` that runs now, with how far it is — the „Gemerkt“ row shows it, whoever started it. */
export const useBookCheck = create<{ done: number; total: number } | null>(() => null)

export interface CheckResult {
  fresh: number
  failed: number
  /** Titles with more new chapters than before this round, and how many more. */
  news: { title: string; added: number }[]
}

let checking: Promise<CheckResult> | null = null

/**
 * Every kept title asked for its chapters, two at a time; what is beyond the count it had when it was last
 * opened is „neu“. A title kept without a count gets the count it has now as its start. Says how far it is; a
 * source that does not answer leaves its title as it was. One round at a time: the button and the automatic
 * check (`quellenWatch.ts`) share it. `olderThan` leaves out titles looked at more recently.
 *
 * Until 5.12.2026 each round added what was beyond the count again, so a second round doubled „neu“, and a
 * title without a count never showed anything new.
 */
export function checkBooks(onProgress?: (done: number, total: number) => void, options: { olderThan?: number; signal?: AbortSignal } = {}): Promise<CheckResult> {
  if (checking) return checking
  checking = runCheck(onProgress, options).finally(() => {
    checking = null
    useBookCheck.setState(null, true)
  })
  return checking
}

async function runCheck(onProgress: ((done: number, total: number) => void) | undefined, { olderThan, signal }: { olderThan?: number; signal?: AbortSignal }): Promise<CheckResult> {
  const started = Date.now()
  // A title copied from Comick has no source that could be asked.
  const books = useBooks.getState().books.filter((book) => book.source !== COMICK_SOURCE && (olderThan === undefined || !book.checked || started - book.checked >= olderThan))
  let done = 0
  let failed = 0
  const results = new Map<string, QChapter[]>()
  const queue = [...books]
  useBookCheck.setState({ done: 0, total: books.length }, true)
  const worker = async () => {
    for (let book = queue.shift(); book; book = queue.shift()) {
      if (signal?.aborted) return
      try {
        const found = await quellen.manga(book.source, { url: book.url, title: book.title, thumbnail: book.thumbnail, memo: book.memo })
        results.set(bookKey(book.source, book.url), found.chapters)
      } catch {
        failed += 1
      }
      done += 1
      useBookCheck.setState({ done, total: books.length }, true)
      onProgress?.(done, books.length)
    }
  }
  await Promise.all([worker(), worker()])
  // Written once, on the list as it is now (something may have been kept or opened meanwhile).
  const now = Date.now()
  const news: CheckResult['news'] = []
  const arrived: { book: QBook; chapters: QChapter[] }[] = []
  let fresh = 0
  writeBooks(
    useBooks.getState().books.map((book) => {
      const found = results.get(bookKey(book.source, book.url))
      if (found === undefined) return book
      const count = found.length
      const chapters = book.chapters ?? count
      const next = Math.max(0, count - chapters)
      const added = next - (book.fresh ?? 0)
      if (added > 0) {
        news.push({ title: book.title, added })
        // The newest `next` chapters are what is beyond the count it had; of them, what is not read yet.
        const read = readChapters(book.title, found)
        const newest = [...found].sort((a, b) => b.number - a.number || b.date - a.date).slice(0, next)
        arrived.push({ book, chapters: newest.filter((chapter) => !read.has(chapter.url)) })
      }
      fresh += next
      return { ...book, chapters, fresh: next, checked: now }
    }),
  )
  // In the background: the notice of the round must not wait on the queue (or on Drive).
  if (arrived.length > 0) void takeArrived(arrived, now).catch(() => undefined)
  return { fresh, failed, news }
}

/**
 * What a round found goes into „Neue Kapitel“ (with picture and date) and — unless it is switched off — into the
 * download queue, where the app keeps it as „Speichern“ says (phone, Drive or both), as Mihon does with its
 * library. A chapter already on the phone or in Drive is not asked for again.
 */
async function takeArrived(arrived: { book: QBook; chapters: QChapter[] }[], now: number): Promise<void> {
  const auto = useNewChapters.getState().settings.autoDownload
  // What an earlier round already put in the queue is not asked for again (it may not be kept yet).
  const queuedBefore = new Set(useNewChapters.getState().list.filter((entry) => entry.queued).map((entry) => entry.key))
  let direct: boolean | null = null
  for (const { book, chapters } of arrived) {
    const missing = chapters.filter((chapter) => !chapter.kept && !chapter.drive && !queuedBefore.has(chapterKey(book.title, chapter.name)))
    let queued = false
    if (auto && missing.length > 0) {
      try {
        if (direct === null) {
          const { directToDrive } = await import('./mihonDrive')
          direct = await directToDrive().catch(() => false)
        }
        await quellen.download(book.source, { url: book.url, title: book.title, thumbnail: book.thumbnail, memo: book.memo ?? null }, [...missing].sort((a, b) => a.number - b.number), direct)
        queued = true
      } catch {
        // An app that cannot take it now: the chapters stand in the list, to read online or load by hand.
      }
    }
    noteBookChapters(book, chapters, queued, now)
  }
  if (direct) void import('./mihonDrive').then(({ feedAppDrive }) => feedAppDrive()).catch(() => undefined)
}

/**
 * „Alle neuen laden“ (11.12.2026: „einen Button, der alle neuen Kapitel lädt, die noch nicht geladen sind“): every
 * new chapter of a kept title — in the list of „Neue Kapitel“, or counted as new on a title the list does not name —
 * that is not read, not on the phone, not in Drive and not already in the queue goes to the queue, oldest first, kept
 * as „Speichern“ says. The chapter list of each title is asked for again (the source's own note travels with it).
 */
export async function loadAllNew(onProgress?: (done: number, total: number) => void): Promise<{ queued: number; titles: number; failed: number }> {
  const { list } = useNewChapters.getState()
  const books = useBooks.getState().books
  const named = new Set(list.map((entry) => seriesKey(entry.series)))
  const wanted = new Map<string, { book: QBook; keys: Set<string> }>()
  for (const entry of list) {
    if (!entry.book || entry.queued) continue
    const book = books.find((item) => item.source === entry.book?.source && item.url === entry.book?.url)
    if (!book) continue
    const key = bookKey(book.source, book.url)
    const slot = wanted.get(key) ?? { book, keys: new Set<string>() }
    slot.keys.add(entry.key)
    wanted.set(key, slot)
  }
  // Titles counted as new that the list does not name (found before 1.3.3): their newest `fresh` chapters.
  for (const book of books) {
    const key = bookKey(book.source, book.url)
    if ((book.fresh ?? 0) > 0 && !wanted.has(key) && !named.has(seriesKey(book.title))) wanted.set(key, { book, keys: new Set() })
  }
  const already = new Set(list.filter((entry) => entry.queued).map((entry) => entry.key))
  let queued = 0
  let titles = 0
  let failed = 0
  let done = 0
  let direct: boolean | null = null
  onProgress?.(0, wanted.size)
  for (const { book, keys } of wanted.values()) {
    try {
      const found = await quellen.manga(book.source, { url: book.url, title: book.title, thumbnail: book.thumbnail, memo: book.memo })
      const read = readChapters(book.title, found.chapters)
      const candidates = keys.size > 0
        ? found.chapters.filter((chapter) => keys.has(chapterKey(book.title, chapter.name)))
        : [...found.chapters].sort((a, b) => b.number - a.number || b.date - a.date).slice(0, book.fresh ?? 0)
      const missing = candidates
        .filter((chapter) => !chapter.kept && !chapter.drive && !read.has(chapter.url) && !already.has(chapterKey(book.title, chapter.name)))
        .sort((a, b) => a.number - b.number)
      if (missing.length > 0) {
        if (direct === null) {
          const { directToDrive } = await import('./mihonDrive')
          direct = await directToDrive().catch(() => false)
        }
        await quellen.download(book.source, { url: book.url, title: book.title, thumbnail: book.thumbnail, memo: book.memo ?? null }, missing, direct)
        noteBookChapters(book, missing, true)
        markQueued(missing.map((chapter) => chapterKey(book.title, chapter.name)))
        queued += missing.length
        titles += 1
      }
    } catch {
      failed += 1
    }
    done += 1
    onProgress?.(done, wanted.size)
  }
  if (direct) void import('./mihonDrive').then(({ feedAppDrive }) => feedAppDrive()).catch(() => undefined)
  return { queued, titles, failed }
}

/* -- Search over every source ----------------------------------------------------------------------------- */

export interface SearchRow {
  source: QSource
  state: 'waiting' | 'searching' | 'done' | 'failed'
  mangas: QManga[]
  problem?: unknown
}

/**
 * One query to every source, four at a time; each row is told as soon as its source answers. Rows with
 * titles come first in the view; a source that fails says so in its row and holds up nothing.
 */
export async function searchAll(sources: QSource[], query: string, onRow: (rows: SearchRow[]) => void, signal?: AbortSignal): Promise<void> {
  const rows: SearchRow[] = sources.map((source) => ({ source, state: 'waiting', mangas: [] }))
  const tell = () => onRow(rows.map((row) => ({ ...row })))
  tell()
  let next = 0
  const worker = async () => {
    while (next < rows.length && !signal?.aborted) {
      const row = rows[next++]
      row.state = 'searching'
      tell()
      try {
        const found = await quellen.browse(row.source.id, 'popular', query, 1)
        if (signal?.aborted) return
        row.mangas = found.mangas
        row.state = 'done'
      } catch (error) {
        row.state = 'failed'
        row.problem = error
      }
      tell()
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, rows.length) }, worker))
}

/** The rows as shown: those with titles first (in their order), then the empty ones, then those that failed. */
export function rankRows(rows: SearchRow[]): SearchRow[] {
  const order = (row: SearchRow) => (row.mangas.length > 0 ? 0 : row.state === 'searching' || row.state === 'waiting' ? 1 : row.state === 'done' ? 2 : 3)
  return rows.map((row, index) => ({ row, index })).sort((a, b) => order(a.row) - order(b.row) || a.index - b.index).map(({ row }) => row)
}

/* -- Reading without downloading -------------------------------------------------------------------------- */

/** The source's chapters as „Lesen“ has them: oldest first, a kept one read from the phone, the rest from the source. */
export function asSeries(source: QSource, sourceName: string, manga: QManga, chapters: QChapter[]): Series {
  const oldestFirst = [...chapters].reverse()
  return {
    id: `quellen:${source.id}:${manga.url}`,
    title: manga.title,
    source: sourceName,
    dir: '',
    cover: null,
    chapters: oldestFirst.map(
      (chapter): Chapter => ({
        id: chapter.url,
        title: chapter.name,
        number: chapter.number >= 0 ? chapter.number : null,
        path: chapter.kept && chapter.path ? chapter.path : `online:${chapter.url}`,
        type: chapter.kept && chapter.path ? 'cbz' : 'folder',
      }),
    ),
  }
}

/**
 * The reader's root and series for a title: kept chapters from the phone, the others page by page from the
 * source. An app of 1.2.12 names no `path` for a kept chapter; it is found on the phone's list by title and
 * chapter name (as Mihon names the file, with or without the scanlator in front).
 */
export async function openTitle(source: QSource, sourceName: string, manga: QManga, chapters: QChapter[]): Promise<{ root: MangaRoot; series: Series }> {
  const phone = chapters.some((chapter) => chapter.kept) ? await phoneRoot().catch(() => null) : null
  const found = chapters.map((chapter) => {
    if (!chapter.kept || chapter.path || !phone) return chapter
    const wanted = [chapter.name, chapter.scanlator ? `${chapter.scanlator}_${chapter.name}` : null].filter((name): name is string => Boolean(name)).map((name) => standKey(manga.title, name))
    const path = phone.paths.find((item) => {
      const parts = item.split('/')
      return /\.cbz$/i.test(item) && parts.length >= 3 && wanted.includes(standKey(parts[parts.length - 2], parts[parts.length - 1].replace(/\.cbz$/i, '')))
    })
    return path ? { ...chapter, path } : { ...chapter, kept: false }
  })
  const none = () => Promise.reject(new Error('Dieses Kapitel ist nicht geladen.'))
  const root: MangaRoot = {
    name: 'Quellen',
    id: `quellen:${source.id}`,
    paths: phone?.paths ?? [],
    truncated: false,
    blob: phone ? phone.blob : none,
    byteSource: phone ? phone.byteSource : none,
    openOnline(chapter) {
      if (!chapter.path.startsWith('online:')) return null
      const url = chapter.path.slice('online:'.length)
      return quellen.pages(source.id, url, chapters.find((item) => item.url === url)?.memo).then((count) => ({
        count,
        async load(index) {
          const response = await fetch(onlinePageUrl(source.id, url, index), { cache: 'no-store' })
          if (!response.ok) throw new Error((await response.text().catch(() => '')) || `Die Quelle gab Seite ${index + 1} nicht heraus.`)
          return response.blob()
        },
      }))
    },
    async keep(wanted) {
      const urls = new Set(wanted.filter((chapter) => chapter.path.startsWith('online:')).map((chapter) => chapter.path.slice('online:'.length)))
      const list = chapters.filter((chapter) => urls.has(chapter.url)).sort((a, b) => a.number - b.number)
      if (list.length === 0) return 0
      // Loaded late: the Drive side of „Quellen“ is not needed to read.
      const { directToDrive, feedAppDrive } = await import('./mihonDrive')
      const direct = await directToDrive()
      const { added } = await quellen.download(source.id, manga, list, direct)
      if (direct) void feedAppDrive()
      return added ?? list.length
    },
  }
  return { root, series: asSeries(source, sourceName, manga, found) }
}

/** Which chapters of a title are read to the end in „Lesen“ (the same places, whether read online or from the phone). */
export function readChapters(title: string, chapters: QChapter[]): Set<string> {
  const stands = readStands()
  return new Set(chapters.filter((chapter) => isFinished(stands[standKey(title, chapter.name)])).map((chapter) => chapter.url))
}

/* -- Moving a title to another source --------------------------------------------------------------------- */

export interface MigrateFrom {
  title: string
  /** Its kept entry, when it is one: it goes (migrate) or stays (copy). */
  book?: QBook
  /** What was read, by chapter number — from the source it leaves, or from the chapters on the phone. */
  readNumbers: number[]
  /** Read up to this chapter — all that Comick knows of a title copied from there. */
  readUpTo?: number
}

/** The chapters of the new source that count as read. */
export function readIn<C extends { number: number }>(from: Pick<MigrateFrom, 'readNumbers' | 'readUpTo'>, chapters: C[]): C[] {
  const numbers = new Set(from.readNumbers.map((n) => Math.round(n * 1000)))
  return chapters.filter((chapter) => chapter.number >= 0 && (numbers.has(Math.round(chapter.number * 1000)) || (from.readUpTo !== undefined && from.readUpTo > 0 && chapter.number <= from.readUpTo)))
}

export interface MigrateOptions {
  /** Take the read chapters over (by number). */
  read: boolean
  /** Take the stars, notes, status, cover and the rest of the series' settings over. */
  settings: boolean
  /** Migrate: the old entry leaves „Gemerkt“. Copy: both stay. */
  keepOld: boolean
}

/** The numbers of the chapters read to the end, for a title in „Lesen“'s places. */
export function readNumbersOf(title: string, chapters: { name: string; number: number }[]): number[] {
  const stands = readStands()
  return chapters.filter((chapter) => chapter.number >= 0 && isFinished(stands[standKey(title, chapter.name)])).map((chapter) => chapter.number)
}

/**
 * The title now read from another source: kept there, with what was read (chapters with the same number)
 * and its settings, if wanted. Nothing on the phone is deleted — chapters downloaded from the old source
 * stay in „Download/Sondra/Lesen“.
 */
export function migrate(from: MigrateFrom, to: { source: QSource; sourceName: string; manga: QManga; chapters: QChapter[] }, options: MigrateOptions): { read: number } {
  let read = 0
  if (options.read) {
    const hit = readIn(from, to.chapters)
    if (hit.length > 0) markChapters({ title: to.manga.title }, hit.map((chapter) => ({ title: chapter.name })), true)
    read = hit.length
  }
  if (options.settings && from.title !== to.manga.title) {
    const old = prefsOf(from.title)
    const mine = prefsOf(to.manga.title)
    // Only what the new one does not have yet: nothing set there is overwritten.
    const patch = Object.fromEntries(Object.entries(old).filter(([field, value]) => field !== 'updatedAt' && value !== undefined && (mine as Record<string, unknown>)[field] === undefined))
    if (Object.keys(patch).length > 0) setSeriesPrefs(to.manga.title, patch)
    // The Comick title goes along, as Mihon takes its trackers: the work is the same, only its name here is another.
    const link = comickLinkOf(from.title)
    if (link && !comickLinkOf(to.manga.title)) linkComick(to.manga.title, link)
  }
  // Where the title stood at Comick, unless something was set here: „Am Lesen“ says itself from what is read.
  if (options.settings && from.book?.state && from.book.state !== 'reading' && !prefsOf(to.manga.title).status) setSeriesPrefs(to.manga.title, { status: from.book.state })
  keepBook(to.source, to.sourceName, to.manga, to.chapters.length)
  if (from.book && !options.keepOld && !(from.book.source === to.source.id && from.book.url === to.manga.url)) dropBook(from.book.source, from.book.url)
  return { read }
}

/* -- A migration asked for from „Lesen“ ------------------------------------------------------------------- */

export interface MigrateRequest {
  title: string
  readNumbers: number[]
  readUpTo?: number
  /** The kept entry it starts from, which goes when the title is moved. */
  book?: QBook
}

let pendingMigrate: MigrateRequest | null = null
/** „Migrieren …“ on a series in „Lesen“: Quellen opens with a search for it. */
export function requestMigrate(request: MigrateRequest): void {
  pendingMigrate = request
}
export function takeMigrate(): MigrateRequest | null {
  const request = pendingMigrate
  pendingMigrate = null
  return request
}

/* -- A title from its web address (1.2.20) ------------------------------------------------------------------ */

/** Whether text is one web address — then the search field opens it instead of searching for it. */
export function webAddress(text: string): string | null {
  const found = /https?:\/\/[^\s<>"']+/i.exec(text.trim())
  if (!found) return null
  try {
    const url = new URL(found[0].replace(/[).,;!?]+$/, ''))
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}

/**
 * An address to open in „Quellen“, from a link shared with Sondra or typed elsewhere: „Lesen“ switches to
 * „Quellen“ and that opens it (a store, not a module variable — „Lesen“ may already be open).
 */
export const usePendingAddress = create<{ url: string | null }>(() => ({ url: null }))
export const requestAddress = (url: string) => usePendingAddress.setState({ url })
export function takeAddress(): string | null {
  const url = usePendingAddress.getState().url
  if (url) usePendingAddress.setState({ url: null })
  return url
}

/** A kept title tapped in the library of „Lesen“ (1.2.20): „Quellen“ opens its page. */
export const usePendingBook = create<{ book: QBook | null }>(() => ({ book: null }))
export const requestBook = (book: QBook) => usePendingBook.setState({ book })
export function takeBook(): QBook | null {
  const book = usePendingBook.getState().book
  if (book) usePendingBook.setState({ book: null })
  return book
}

/** An error as the app says it, for a row. */
export const isRejected = (error: unknown) => error instanceof QuellenError && error.code === 'rejected'
