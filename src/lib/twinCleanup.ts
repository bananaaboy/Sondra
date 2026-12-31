/**
 * Doubles in „Lesen“ gathered and cleaned away (1.3.18; which names are one and who stays: `titleTwins.ts`).
 *
 * An entry is a kept title, a series with chapters here, or both when the chapters come from the very source the title
 * is kept from. Cleaning one away hands what it knew to the one that stays — read chapters, stars, stand, tags, notes,
 * cover, the link to Comick — before it goes. Its downloaded chapters go too — the page says how many before anything
 * is deleted —, and only where Sondra put them itself: on the phone and in „Sondra/Lesen“ in Drive (there into Drive's
 * own bin). A folder of the person's own is never touched.
 */

import { comickLinkOf, linkComick, unlinkComick } from './comick'
import { driveReadable, untrashDriveFiles } from './googleDrive'
import { ownIn, useShelf, type OwnChapters, type Shelf } from './lesenShelf'
import { getLesen, setLesen } from './lesenStore'
import { buildLibrary, certainNumber, chapterKey, currentStandPrefix, isBook, isFinished, readStands, removeStands, saveStands, seriesKey, type ReadStand, type Series } from './manga'
import { mergePageBookmarks, prefsOf, setSeriesPrefs, type SeriesPrefs } from './mangaSeries'
import { keptPath } from './mihonPaths'
import { quellen, QuellenError, QUELLEN_HERE, type QKept } from './quellen'
import { binChaptersInDrive, checkKept, deleteChapters } from './quellenCheck'
import { COMICK_SOURCE, dropBooks, findBook, keepBooks, patchBook, readIn, useBooks, type QBook } from './quellenLibrary'
import { apartKey, findTwins, soleKey, type TwinEntry, type TwinGroup } from './titleTwins'

export interface TwinItem extends TwinEntry {
  book?: QBook
  series?: Series
  /** „MangaDex (EN)“, „Comick“, „Ihr Ordner“. */
  place: string
  /** Chapters of it Sondra may delete: their paths, and how many lie on the phone and in Drive. */
  own: OwnChapters | null
  /** Numbers of the chapters that are here. */
  numbers: number[]
}

/* -- Gathering --------------------------------------------------------------------------------------------------- */

const APART_KEY = 'sondra:lesen:keindoppel'

export function readApart(): Set<string> {
  try {
    const list: unknown = JSON.parse(getLesen(APART_KEY) ?? '[]')
    return new Set(Array.isArray(list) ? list.filter((one): one is string => typeof one === 'string') : [])
  } catch {
    return new Set()
  }
}
/** „Kein Doppel“: these entries are different works, and are not asked about again on this device. */
export function keepApart(ids: string[]): () => void {
  const before = readApart()
  const next = new Set(before)
  for (let i = 0; i < ids.length; i += 1) for (let j = 0; j < i; j += 1) next.add(apartKey(ids[i], ids[j]))
  setLesen(APART_KEY, JSON.stringify([...next].slice(-4000)))
  return () => void setLesen(APART_KEY, JSON.stringify([...before]))
}

/** The highest chapter read to the end per title (`seriesKey`), in the profile in use. */
function furthestRead(): Map<string, number> {
  const prefix = currentStandPrefix()
  const out = new Map<string, number>()
  for (const [whole, stand] of Object.entries(readStands())) {
    if (!isFinished(stand) || !whole.startsWith(prefix) || (!prefix && whole.startsWith('@'))) continue
    const key = whole.slice(prefix.length)
    const cut = key.indexOf('|')
    const number = certainNumber(key.slice(cut + 1))
    if (cut > 0 && number !== null && number > (out.get(key.slice(0, cut)) ?? 0)) out.set(key.slice(0, cut), number)
  }
  return out
}

/** Everything „Lesen“ holds as entries that can stand double. `shown`: a series the profile hides is not among them. */
export function twinItems(books: QBook[], library: { series: Series; own: OwnChapters | null }[], shown: (key: string) => boolean = () => true, read = furthestRead()): TwinItem[] {
  const about = (title: string) => {
    const prefs = prefsOf(title)
    return { title, names: prefs.name ? [prefs.name] : [], comick: comickLinkOf(title)?.hid ?? null, read: read.get(seriesKey(title)) ?? 0 }
  }
  const items: TwinItem[] = books
    .filter((book) => shown(seriesKey(book.title)))
    .map((book) => ({
      ...about(book.title),
      ...(book.source === COMICK_SOURCE ? { comick: book.url } : {}),
      id: `${book.source} ${book.url}`,
      also: book.also,
      readable: book.source !== COMICK_SOURCE,
      loaded: 0,
      read: Math.max(read.get(seriesKey(book.title)) ?? 0, book.upTo ?? 0),
      added: book.added,
      book,
      place: book.source === COMICK_SOURCE ? 'Comick' : book.sourceName,
      own: null,
      numbers: [],
    }))
  const at = (source: string, title: string) => `${seriesKey(source)}|${seriesKey(title)}`
  const bySource = new Map(items.filter((item) => item.readable).map((item) => [at(item.book!.sourceName, item.title), item]))
  const byName = new Map<string, TwinItem>()
  for (const item of [...items].sort((a, b) => Number(b.readable) - Number(a.readable) || a.added - b.added)) if (!byName.has(soleKey(item.title))) byName.set(soleKey(item.title), item)
  for (const { series, own } of library) {
    // A novel beside the manga of its name is not its double.
    if (isBook(series) || !shown(seriesKey(series.title))) continue
    const numbers = series.chapters.map((chapter) => chapter.number).filter((number): number is number => number !== null)
    // The kept title it was loaded from. A folder of the person's own is on this device alone: it is no rival of a title
    // that is kept on all of them, but where that title's chapters are.
    const home = (series.source ? bySource.get(at(series.source, series.title)) : undefined) ?? (own ? undefined : byName.get(soleKey(series.title)))
    if (home && !home.series) {
      Object.assign(home, { series, own, numbers, loaded: series.chapters.length, readable: true, place: own ? home.place : `${home.place} · Ihr Ordner` })
      continue
    }
    items.push({
      ...about(series.title),
      id: `reihe ${series.dir || series.id}`,
      readable: true,
      loaded: series.chapters.length,
      added: 0,
      series,
      place: series.source || (own ? 'Sondra/Lesen' : 'Ihr Ordner'),
      own,
      numbers,
    })
  }
  return items
}

/** The library's part: in the Android app its own list of loaded chapters, and whatever „Lesen“ has open. */
async function libraryNow(): Promise<{ series: Series; own: OwnChapters | null }[]> {
  const shelf = useShelf.getState().shelf
  const out: { series: Series; own: OwnChapters | null }[] = []
  const seen = new Set<string>()
  if (QUELLEN_HERE) {
    const [files, settings] = await Promise.all([quellen.kept().catch((): QKept[] => []), quellen.settings().catch(() => null)])
    const where = new Map(files.map((file) => [keptPath(file.path), file]))
    for (const series of buildLibrary([...where.keys()]).series) {
      seen.add(series.dir)
      const paths = series.chapters.map((chapter) => chapter.path)
      out.push({
        series,
        // An app before 1.2.19 cannot delete chapters.
        own: settings?.check ? { paths, phone: paths.filter((path) => where.get(path)?.phone !== false).length, drive: paths.filter((path) => where.get(path)?.drive).length } : null,
      })
    }
  }
  if (shelf) for (const series of shelf.series) if (!seen.has(series.dir)) out.push({ series, own: QUELLEN_HERE ? null : ownIn(shelf, series) })
  return out
}

export interface Twins {
  sure: TwinGroup<TwinItem>[]
  maybe: TwinGroup<TwinItem>[]
}

export async function gatherTwins(shown?: (key: string) => boolean): Promise<Twins> {
  return findTwins(twinItems(useBooks.getState().books, await libraryNow(), shown), readApart())
}

/** What is known without asking anybody: how many titles are too many, for the line that offers the cleaning (not in which order: nothing read is looked up). */
export function countTwins(books: QBook[], shelf: Shelf | null, shown?: (key: string) => boolean): { sure: number; maybe: number } {
  const { sure, maybe } = findTwins(twinItems(books, (shelf?.series ?? []).map((series) => ({ series, own: ownIn(shelf!, series) })), shown, new Map()), readApart())
  return { sure: sure.reduce((sum, group) => sum + group.entries.length - 1, 0), maybe: maybe.length }
}

/** Chapters of `item` that none of the others that stay has, by number — what would be lost with its files. */
export function onlyIn(item: TwinItem, staying: TwinItem[]): number {
  const have = new Set(staying.flatMap((one) => one.numbers.map((number) => Math.round(number * 1000))))
  return item.numbers.filter((number) => !have.has(Math.round(number * 1000))).length
}

/* -- Cleaning ------------------------------------------------------------------------------------------------------- */

const SETTINGS: (keyof SeriesPrefs)[] = ['cover', 'coverFrame', 'format', 'name', 'kind', 'reader', 'status', 'rating', 'archive', 'locked']

/** What one entry knew goes to the one that stays. Nothing set there is overwritten. Answers how to take it back. */
export function handOn(from: TwinItem, to: TwinItem): () => void {
  const back: (() => void)[] = []
  const other = seriesKey(from.title) !== seriesKey(to.title)

  if (other) {
    const old = prefsOf(from.title)
    const mine = prefsOf(to.title)
    const patch: Partial<SeriesPrefs> = {}
    // A frame belongs to its picture: both or neither.
    for (const field of SETTINGS) if (old[field] !== undefined && mine[field] === undefined && (field !== 'coverFrame' || mine.cover === undefined)) Object.assign(patch, { [field]: old[field] })
    const tags = [...(mine.tags ?? []), ...(old.tags ?? []).filter((tag) => !(mine.tags ?? []).some((have) => have.toLowerCase() === tag.toLowerCase()))]
    if (tags.length > (mine.tags ?? []).length) patch.tags = tags
    if (old.notes && !(mine.notes ?? '').includes(old.notes)) patch.notes = mine.notes ? `${mine.notes}\n${old.notes}` : old.notes
    const marks = mergePageBookmarks(mine.bookmarks, old.bookmarks)
    if (marks && JSON.stringify(marks) !== JSON.stringify(mine.bookmarks)) patch.bookmarks = marks
    if (Object.keys(patch).length > 0) {
      setSeriesPrefs(to.title, patch)
      back.push(() => setSeriesPrefs(to.title, Object.fromEntries(Object.keys(patch).map((field) => [field, mine[field as keyof SeriesPrefs]])) as Partial<SeriesPrefs>))
    }
  }
  // Where the title stood at Comick, unless something was set here: „Am Lesen“ says itself from what is read.
  const stand = from.book?.state
  if (stand && stand !== 'reading' && !prefsOf(to.title).status) {
    setSeriesPrefs(to.title, { status: stand })
    back.push(() => setSeriesPrefs(to.title, { status: undefined }))
  }

  if (!comickLinkOf(to.title)) {
    const link = comickLinkOf(from.title) ?? (from.book?.source === COMICK_SOURCE ? { hid: from.book.url, title: from.book.title } : null)
    if (link) {
      linkComick(to.title, link)
      back.push(() => unlinkComick(to.title))
    }
  }

  back.push(handReadOn(from, to))
  const book = to.book && findBook(to.book.source, to.book.url)
  if (book) {
    const patch = { ...(from.book?.web && !book.web ? { web: from.book.web } : {}), ...(from.book?.also && !book.also ? { also: from.book.also } : {}) }
    if (Object.keys(patch).length > 0) patchBook(book.source, book.url, patch)
  }
  return () => {
    for (const undo of back.reverse()) undo()
  }
}

/**
 * What was read: by chapter number, in every profile, where the chapters of the one that stays are known. Of a title
 * read from a source nobody has asked yet they are not; it keeps how far that was, and the chapters are marked when
 * its page is next opened (`takeUpTo`).
 */
function handReadOn(from: TwinItem, to: TwinItem): () => void {
  const stands = readStands()
  const other = seriesKey(from.title) !== seriesKey(to.title)
  const batch: Record<string, ReadStand> = {}
  const chapters = to.series?.chapters ?? []
  if (chapters.length > 0) {
    if (other) {
      const byNumber = new Map(chapters.flatMap((chapter) => (chapter.number === null ? [] : [[Math.round(chapter.number * 1000), chapter] as const])))
      const mark = `${seriesKey(from.title)}|`
      for (const [whole, stand] of Object.entries(stands)) {
        const prefix = whole.startsWith('@') ? whole.slice(0, whole.indexOf('@', 1) + 1) : ''
        if (!whole.startsWith(mark, prefix.length)) continue
        const number = certainNumber(whole.slice(prefix.length + mark.length))
        const chapter = number === null ? undefined : byNumber.get(Math.round(number * 1000))
        if (!chapter) continue
        const key = `${prefix}${chapterKey(to.title, chapter.title)}`
        const have = stands[key]
        // Read to the end beats a page in the middle; else the later one.
        if (!have || (!isFinished(have) && (isFinished(stand) || stand.at > have.at))) batch[key] = { page: stand.page, total: stand.total, at: stand.at }
      }
    }
    const upTo = from.book?.upTo ?? 0
    if (upTo > 0) {
      const known = chapters.flatMap((chapter) => (chapter.number === null ? [] : [{ number: chapter.number, title: chapter.title }]))
      for (const chapter of readIn({ readNumbers: [], readUpTo: upTo }, known)) {
        const key = `${currentStandPrefix()}${chapterKey(to.title, chapter.title)}`
        if (!isFinished(batch[key] ?? stands[key])) batch[key] = { page: 0, total: 1, at: 1 }
      }
    }
  }
  const back: (() => void)[] = []
  if (Object.keys(batch).length > 0) {
    saveStands(batch)
    back.push(() => {
      const before = Object.fromEntries(Object.keys(batch).flatMap((key) => (stands[key] ? [[key, { page: stands[key].page, total: stands[key].total, at: stands[key].at }]] : [])))
      if (Object.keys(before).length > 0) saveStands(before)
      removeStands(Object.keys(batch).filter((key) => !stands[key]))
    })
  }
  // As it stands now: another double may have handed on something just before.
  const book = to.book && findBook(to.book.source, to.book.url)
  if (book && from.read > (book.upTo ?? 0) && (other || from.book?.upTo) && (book.source === COMICK_SOURCE || chapters.length === 0)) {
    patchBook(book.source, book.url, { upTo: from.read })
    back.push(() => patchBook(book.source, book.url, { upTo: book.upTo }))
  }
  return () => {
    for (const undo of back.reverse()) undo()
  }
}

export interface CleanResult {
  /** Titles gone from „Gemerkt“, series gone from the library. */
  titles: number
  chapters: number
  phoneFailed: number
  driveFailed: number
  /** The way back; chapters deleted from the phone do not come with it (`forGood`). */
  undo: () => Promise<void>
  forGood: number
}

/** Whether Sondra can take an entry away: a kept title, or chapters it put there itself. */
export const removable = (item: TwinItem): boolean => Boolean(item.book || (item.own && item.own.paths.length > 0))

/**
 * The chosen doubles go, with the chapters Sondra loaded of them: those first (if Drive refuses, nothing else has
 * happened yet), then what they knew is handed on, then the titles leave „Gemerkt“.
 */
export async function cleanTwins(groups: { keep: TwinItem; drop: TwinItem[] }[]): Promise<CleanResult> {
  const drops = groups.flatMap((group) => group.drop)
  const result: CleanResult = { titles: 0, chapters: 0, phoneFailed: 0, driveFailed: 0, forGood: 0, undo: async () => undefined }
  const back: (() => void)[] = []
  let binned: string[] = []

  const going = drops.filter((item) => item.own && item.own.paths.length > 0)
  const paths = going.flatMap((item) => item.own!.paths)
  if (paths.length > 0) {
    const inDrive = going.some((item) => item.own!.drive > 0)
    // Without Drive they would go from the phone and stand there again from Drive.
    if (inDrive && !driveReadable()) throw new QuellenError('drive-signin')
    if (QUELLEN_HERE) {
      const done = await deleteChapters(paths, { phone: true, drive: inDrive })
      Object.assign(result, { chapters: done.deleted, phoneFailed: done.phoneFailed, driveFailed: done.driveFailed })
      result.forGood = Math.max(0, going.reduce((sum, item) => sum + item.own!.phone, 0) - done.phoneFailed)
      binned = done.binned
    } else {
      const done = await binChaptersInDrive(paths)
      binned = done.ids
      result.driveFailed = paths.filter((path) => done.stayed.has(path)).length
      result.chapters = paths.length - result.driveFailed
    }
    useShelf.setState((state) => ({ stale: state.stale + 1 }))
  }

  for (const { keep, drop } of groups) for (const item of drop) back.push(handOn(item, keep))
  const books = drops.flatMap((item) => (item.book ? [item.book] : []))
  if (books.length > 0) dropBooks(books)
  result.titles = drops.length

  result.undo = async () => {
    if (books.length > 0) keepBooks(books)
    for (const undo of back.reverse()) undo()
    if (binned.length > 0) {
      await untrashDriveFiles(binned)
      if (QUELLEN_HERE) await checkKept(null).catch(() => undefined)
      useShelf.setState((state) => ({ stale: state.stale + 1 }))
    }
  }
  return result
}
