/**
 * The reader's library: what a folder of comics holds, as series and
 * chapters, and the pages of a chapter when one is opened.
 *
 * Made for what Mihon writes, and for anything laid out like it. Mihon keeps
 * `downloads/<Quelle>/<Titel>/<Kapitel>` (a folder of page images, or a .cbz
 * when „Als CBZ speichern“ is on) and `local/<Titel>/<Kapitel>`, with a
 * `cover.jpg` beside the chapters; `autobackup` holds its backups and is not a
 * library. The rules are plain functions over a list of paths, so
 * `scripts/verify-reader.mts` checks them under Node.
 *
 * A folder is read for names only. Pages are listed when a chapter is opened,
 * and a page's bytes when it comes into view: a library of tens of thousands
 * of images costs a list of names, not their weight.
 */

import { CATCH_UP, chapterId, note } from './wrappedLog'
import { openPdf, openRar, sniffArchive } from './comicFormats'
import { EpubError, openEpub } from './epub'
import { blobSource, openZip, type ByteSource, type OpenedZip, type ZipEntryInfo } from './zipRead'
import type { DirectoryHandle } from './folder'
import { getLesen, setLesen } from './lesenStore'
import { hereText, removedText, standsText } from './placesText'
import { whenNotReading } from './readingNow'
import { vaultWritable } from './vault'

export const IMAGE_EXT = /\.(jpe?g|jfif|png|webp|gif|avif|bmp)$/i
export const ARCHIVE_EXT = /\.(cbz|zip|cbr|rar|pdf)$/i
/** Comic formats that are not read: counted, so the page can say so. */
export const UNSUPPORTED_EXT = /\.(7z|cb7)$/i
/** Books (1.3.10): text, read by `BookReader` — a volume is a chapter of its series. */
export const BOOK_EXT = /\.epub$/i

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' })
export const naturalCompare = (a: string, b: string) => collator.compare(a, b)

/** More names than this and the folder is rather a drive. */
export const MANGA_SCAN_LIMIT = 400_000

/** What a place the reader reads from offers: every file's path, and the file when asked. */
export interface MangaRoot {
  name: string
  /** Which place this is (`device:Name`, `drive:<id>`): kept covers and names belong to it. */
  id?: string
  /** Drive: path → [file id, size], so the names can be kept and used again without a walk. */
  driveIds?: Record<string, [string, number] | [string, number, number]>
  /** Every file below the place, `/` between the parts. */
  paths: string[]
  /** Stopped at `MANGA_SCAN_LIMIT` names. */
  truncated: boolean
  /** Random access to a file's bytes — a .cbz. */
  byteSource(path: string): Promise<ByteSource>
  /** Quellen: a chapter that is not a file here, opened page by page from its source (null for a file). */
  openOnline?(chapter: Chapter): Promise<PageSet> | null
  /**
   * Quellen (1.3.1): chapters read online, queued for download from inside the reader — where the app keeps them
   * (phone, Drive or both, as set under „Speichern“). The number queued.
   */
  keep?(chapters: Chapter[]): Promise<number>
  /** A file whole — a page image. */
  blob(path: string): Promise<Blob>
  /** When each file was put there (ms), where the listing says it — Drive, „Quellen“, a picked folder (1.3.2). */
  times?: Record<string, number>
  /** The same, asked one file at a time where the listing does not say it — a folder on the device. */
  timeOf?(path: string): Promise<number | null>
}

export interface Chapter {
  /** Unique across the library. */
  id: string
  title: string
  /** 12 or 12.5; `null` when the name says no number. */
  number: number | null
  /** The .cbz / .cbr / .pdf / .epub itself, or the folder of page images. */
  path: string
  type: 'cbz' | 'cbr' | 'pdf' | 'folder' | 'epub'
}

export interface Series {
  id: string
  title: string
  /** Where it came from in Mihon's `downloads`; '' for one's own files. */
  source: string
  /** The folder holding the chapters. */
  dir: string
  chapters: Chapter[]
  /** A cover image beside the chapters, if there is one. */
  cover: string | null
}

export interface Library {
  series: Series[]
  /** Comic files of a kind this does not read (.cbr, .pdf …). */
  unsupported: number
}

/* -------------------------------------------------------------------------- */
/* Telling the library from what is not                                         */
/* -------------------------------------------------------------------------- */

/** A name a system or an app leaves behind, or a download that is not finished (`_tmp`). */
export const skippedName = (name: string) => /^(\.|__macosx$|desktop\.ini$|thumbs\.db$)/i.test(name) || /_tmp$/i.test(name)
/** Mihon's backups and caches sit beside `downloads`; they are no comics. */
/** Not walked at all; Mihon's `autobackup` is walked (its backups can be imported) but never part of the library. */
export const skippedScanTop = (name: string) => /^cache$/i.test(name)
export const skippedTop = (name: string) => /^(autobackup|cache)$/i.test(name)

const COVER_NAME = /^(cover|folder|poster|front)\.[a-z0-9]+$/i

/** Extension and the underscores some downloaders put between words are not part of the number. */
const bareName = (name: string) => name.replace(/\.(cbz|zip|cbr|rar|pdf)$/i, '').replace(/_/g, ' ')
const NUM = '0*(\\d+(?:[.,]\\d+)?)'
/** A keyword on its own — „Chapter 12“, „Ch.12.5“, „Kapitel 0007“, „chapter-3“ — never a stretch of a longer word („Deep 5“). */
const KEYWORD = new RegExp(`(?:^|[^\\p{L}])(?:kapitel|chapter|chap|ch|kap|episode|ep)\\.?\\s*[-:#]?\\s*${NUM}`, 'iu')
/** „c012“ as scanlation groups write it, and „#12“. */
const SHORT = new RegExp(`(?:^|[^\\p{L}])c${NUM}`, 'iu')
const HASH = new RegExp(`#\\s*${NUM}`)
const VOLUME = new RegExp(`(?:^|[^\\p{L}])(?:vol(?:ume)?|band|bd|v)\\.?\\s*${NUM}`, 'iu')
/** „012v2“: a second version of chapter 12, not volume 2. */
const VERSION = new RegExp(`^\\s*${NUM}\\s*v\\d+(?!\\p{L})`, 'iu')
/** „005 - The 100 Girls“, „12. Der Anfang“: a number set apart at the front is the chapter's, whatever its title counts. */
const LEADING = new RegExp(`^\\s*${NUM}(?:\\s*[-–—:)]|\\.)\\s`)
const LAST = /(\d+(?:\.\d+)?)(?!.*\d)/

/** A chapter's number from its name: „Chapter 12“, „Ch. 12.5“, „Kapitel 3“, „Band 2“, „12 - …“, else the last number. */
export function chapterNumber(name: string): number | null {
  const text = bareName(name)
  const match = KEYWORD.exec(text) ?? SHORT.exec(text) ?? HASH.exec(text) ?? VERSION.exec(text) ?? VOLUME.exec(text) ?? LEADING.exec(text) ?? LAST.exec(text)
  return match ? Number(match[1].replace(',', '.')) : null
}

/** The same, with the series' own title in front left out: „86 - 12“ in „86“ is chapter 12. */
function numberIn(seriesTitle: string, name: string): number | null {
  const own = seriesTitle.trim().toLowerCase()
  const rest = own && name.toLowerCase().startsWith(own) ? name.slice(own.length) : ''
  // Only where something but a longer number is left („86“ is no part of „860“).
  return (/^[^\p{L}\p{N}].*\d/u.test(rest) ? chapterNumber(rest.replace(/^[\s_\-–—:.]+/, '')) : null) ?? chapterNumber(name)
}

/** A whole volume („Band 3“, „Vol. 3“): its number counts volumes, and one holds several chapters. */
function isVolume(name: string): boolean {
  const text = bareName(name)
  return VOLUME.test(text) && !KEYWORD.test(text) && !SHORT.test(text) && !HASH.test(text) && !VERSION.test(text)
}

/** The number a tracker counts by — a chapter's, never a volume's; null where the name gives none. */
export const trackedNumber = (chapter: Pick<Chapter, 'title' | 'number'>): number | null => (isVolume(chapter.title) ? null : (chapter.number ?? chapterNumber(chapter.title)))

/**
 * The number of a chapter known only by its key (`chapterKey`: no punctuation left), or null where the name leaves room
 * for doubt. What is reported to Comick from it only ever goes forward, so a „100“ out of a title must not get there.
 */
export function certainNumber(normed: string): number | null {
  const match = KEYWORD.exec(normed) ?? SHORT.exec(normed)
  if (match) return Number(match[1])
  if (VOLUME.test(normed)) return null
  const all = normed.match(/\d+/g)
  return all?.length === 1 ? Number(all[0]) : null
}

/** A chapter's title as shown: the extension and Mihon's „Scanlator_“ prefix go. */
export function chapterTitle(fileName: string): string {
  const bare = fileName.replace(ARCHIVE_EXT, '')
  // Mihon writes „<Scanlator>_<Kapitel>“; what comes before the underscore is dropped only when it is a group's name — not „Chapter 12“ in „Chapter 12_Part 2“.
  const unprefixed = bare.replace(/^(?!(?:chapter|chap|ch|kapitel|kap|episode|ep|vol|volume)\b)[^_\d]+_(?=.*\d)/i, '')
  return unprefixed.trim() || bare
}

function compareChapters(a: Chapter, b: Chapter): number {
  if (a.number !== null && b.number !== null && a.number !== b.number) return a.number - b.number
  if ((a.number === null) !== (b.number === null)) return a.number === null ? 1 : -1
  return naturalCompare(a.title, b.title)
}

interface DirInfo {
  images: string[]
  archives: string[]
  books: string[]
}

/** „Overlord, Vol. 3 (Light Novel)“ → „Overlord“ and 3; „Frieren 02“ → „Frieren“ and 2 when there are more of it. */
export function bookVolume(fileName: string): { stem: string; number: number | null; bare: boolean } {
  const name = fileName.replace(BOOK_EXT, '').replace(/_/g, ' ').trim()
  const marked = /^(.*?)[\s,;:–—([-]*(?<![\p{L}\p{N}])(?:band|bd|vol(?:ume)?|buch|book|teil|part|tome|v)\.?\s*0*(\d+(?:[.,]\d+)?)(?![\p{L}\p{N}])/iu.exec(name) ?? /^(.*?)\s*#\s*0*(\d+(?:[.,]\d+)?)(?!\d)/.exec(name)
  if (marked) return { stem: marked[1].trim(), number: Number(marked[2].replace(',', '.')), bare: false }
  const ending = /^(.*\p{L}.*?)[\s–—-]+0*(\d{1,3})$/u.exec(name)
  return ending ? { stem: ending[1].trim(), number: Number(ending[2]), bare: true } : { stem: name, number: null, bare: false }
}

/** The books of one folder as series: volumes of one name together, each other book by itself. */
function shelve(dir: string, names: string[], rootName: string): Series[] {
  const groups = new Map<string, { title: string; books: { name: string; number: number | null }[] }>()
  const read = names.map((name) => ({ name, ...bookVolume(name) }))
  const alike = new Map<string, number>()
  for (const book of read) alike.set(norm(book.stem), (alike.get(norm(book.stem)) ?? 0) + 1)
  const folder = dir.slice(dir.lastIndexOf('/') + 1) || rootName
  for (const book of read) {
    // „Fahrenheit 451“ alone is a title, not volume 451 of „Fahrenheit“.
    const whole = book.bare && alike.get(norm(book.stem)) === 1
    const title = whole ? book.name.replace(BOOK_EXT, '') : book.stem || folder
    const group = groups.get(norm(title)) ?? { title, books: [] }
    group.books.push({ name: book.name, number: whole ? null : book.number })
    groups.set(norm(title), group)
  }
  return [...groups].map(([key, group]) => ({
    id: `${dir || rootName}#buch:${key}`,
    title: group.title,
    source: '',
    dir,
    cover: null,
    chapters: group.books.map(({ name, number }) => {
      const path = dir ? `${dir}/${name}` : name
      return { id: path, title: name.replace(BOOK_EXT, ''), number, path, type: 'epub' as const }
    }),
  }))
}

/** A series of books, not of comics: volumes instead of chapters, text instead of pictures. */
export const isBook = (series: { chapters: readonly Pick<Chapter, 'type'>[] }): boolean => series.chapters[0]?.type === 'epub'
/** What its parts are called: „3 Bände“, „12 Kapitel“. */
export const partsOf = (series: { chapters: readonly Pick<Chapter, 'type'>[] }, count: number): string => (isBook(series) ? (count === 1 ? 'Band' : 'Bände') : 'Kapitel')

/**
 * The library in a list of file paths.
 *
 * A chapter is a .cbz/.zip/.cbr/.rar/.pdf, or a folder that holds page images and has no
 * folder of images below it — a folder with a `cover.jpg` beside chapter
 * folders or archives is a series, and the picture is its cover, not a
 * one-page chapter. A series is the folder its chapters lie in.
 */
export function buildLibrary(paths: string[], rootName = 'Ordner'): Library {
  const dirs = new Map<string, DirInfo>()
  const children = new Map<string, Set<string>>()
  let unsupported = 0
  const dirOf = (dir: string) => {
    let info = dirs.get(dir)
    if (!info) {
      info = { images: [], archives: [], books: [] }
      dirs.set(dir, info)
      // Every folder on the way is known to its parent, so the walk up from a page finds the series.
      let child = dir
      while (child) {
        const parent = child.includes('/') ? child.slice(0, child.lastIndexOf('/')) : ''
        const siblings = children.get(parent) ?? new Set<string>()
        siblings.add(child)
        children.set(parent, siblings)
        if (dirs.has(parent)) break
        child = parent
      }
    }
    return info
  }

  for (const path of paths) {
    const parts = path.split('/')
    if (parts.some(skippedName) || skippedTop(parts[0])) continue
    const name = parts.pop() as string
    const dir = parts.join('/')
    if (IMAGE_EXT.test(name)) dirOf(dir).images.push(name)
    else if (ARCHIVE_EXT.test(name)) dirOf(dir).archives.push(name)
    else if (BOOK_EXT.test(name)) dirOf(dir).books.push(name)
    else if (UNSUPPORTED_EXT.test(name)) unsupported += 1
  }

  const hasImages = new Map<string, boolean>()
  const imagesBelow = (dir: string): boolean => {
    const known = hasImages.get(dir)
    if (known !== undefined) return known
    const info = dirs.get(dir)
    const found = Boolean(info && info.images.length > 0) || [...(children.get(dir) ?? [])].some(imagesBelow)
    hasImages.set(dir, found)
    return found
  }
  const isChapterDir = (dir: string) => {
    const info = dirs.get(dir)
    return Boolean(info && info.images.length > 0 && info.archives.length === 0 && ![...(children.get(dir) ?? [])].some(imagesBelow))
  }

  const series = new Map<string, Series>()
  const ensure = (dir: string): Series => {
    let entry = series.get(dir)
    if (!entry) {
      const parts = dir ? dir.split('/') : []
      const title = parts.length > 0 ? parts[parts.length - 1] : rootName
      // Mihon: downloads/<Quelle>/<Titel> — the folder between is where it came from.
      const at = parts.findIndex((part) => part.toLowerCase() === 'downloads')
      const source = at >= 0 && at + 2 === parts.length - 1 ? parts[at + 1] : ''
      const cover = dirs.get(dir)?.images.find((image) => COVER_NAME.test(image))
      entry = { id: dir || rootName, title, source, dir, chapters: [], cover: cover ? (dir ? `${dir}/${cover}` : cover) : null }
      series.set(dir, entry)
    }
    return entry
  }

  for (const [dir, info] of dirs) {
    for (const name of info.archives) {
      const title = chapterTitle(name)
      const path = dir ? `${dir}/${name}` : name
      const entry = ensure(dir)
      entry.chapters.push({ id: path, title, number: numberIn(entry.title, name), path, type: /\.(cbr|rar)$/i.test(name) ? 'cbr' : /\.pdf$/i.test(name) ? 'pdf' : 'cbz' })
    }
    if (isChapterDir(dir)) {
      const parent = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : ''
      const name = dir.includes('/') ? dir.slice(dir.lastIndexOf('/') + 1) : dir
      const title = chapterTitle(name)
      const entry = ensure(parent)
      entry.chapters.push({ id: dir, title, number: numberIn(entry.title, name), path: dir, type: 'folder' })
    }
  }

  const all = [...series.values()].filter((entry) => entry.chapters.length > 0)
  const comics = new Set(all.map((entry) => norm(entry.title)))
  for (const [dir, info] of dirs) {
    // The novel beside the manga of the same name is a series of its own: covers, stars and places go by the title.
    for (const book of info.books.length > 0 ? shelve(dir, info.books, rootName) : []) all.push(comics.has(norm(book.title)) ? { ...book, title: `${book.title} (Buch)` } : book)
  }
  for (const entry of all) entry.chapters.sort(compareChapters)
  all.sort((a, b) => naturalCompare(a.title, b.title) || naturalCompare(a.source, b.source))
  return { series: all, unsupported }
}

/* -------------------------------------------------------------------------- */
/* The pages of a chapter                                                      */
/* -------------------------------------------------------------------------- */

const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp' }
const mimeOf = (name: string) => MIME[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream'

export interface PageSet {
  count: number
  /** The page's bytes; fetched when asked, not before. */
  load(index: number): Promise<Blob>
  /** Lets go of what a format held open (a PDF's document). */
  dispose?(): void
}

export async function openChapter(root: MangaRoot, chapter: Chapter): Promise<PageSet> {
  // A chapter read from a source without downloading it (Quellen): its pages come one by one from the app.
  const online = root.openOnline?.(chapter)
  if (online) return online
  if (chapter.type === 'folder') {
    const prefix = `${chapter.path}/`
    const pages = root.paths
      .filter((path) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/') && IMAGE_EXT.test(path) && !skippedName(path.slice(prefix.length)))
      .sort(naturalCompare)
    return { count: pages.length, load: (index) => root.blob(pages[index]) }
  }
  const source = await root.byteSource(chapter.path)
  if (chapter.type === 'epub') {
    // Its text is `BookReader`'s; here it is only ever asked for the picture on its front.
    const book = await openEpub(source)
    return {
      count: 1,
      async load() {
        const cover = await book.cover()
        if (!cover) throw new EpubError('empty')
        return cover
      },
    }
  }
  // The first bytes decide, not the name: a .cbr is often a ZIP, and a .cbz now and then a RAR.
  const kind = await sniffArchive(source)
  if (kind === 'rar') {
    const rar = await openRar(source)
    const pages = rar.names.filter((name) => IMAGE_EXT.test(name) && !name.split('/').some(skippedName)).sort(naturalCompare)
    return {
      count: pages.length,
      async load(index) {
        return new Blob([(await rar.read(pages[index])) as Uint8Array<ArrayBuffer>], { type: mimeOf(pages[index]) })
      },
    }
  }
  if (kind === 'pdf') {
    const pdf = await openPdf(source)
    // As wide as the screen can show a page, at the screen's own pixels, but not beyond what a phone's memory holds.
    const width = Math.min(2400, Math.round((typeof window === 'undefined' ? 1000 : window.innerWidth) * Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1)))
    return { count: pdf.count, load: (index) => pdf.render(index, Math.max(900, width)), dispose: () => pdf.destroy() }
  }
  const zip: OpenedZip = await openZip(source)
  const pages: ZipEntryInfo[] = zip.entries.filter((entry) => !entry.directory && IMAGE_EXT.test(entry.name) && !entry.name.split('/').some(skippedName)).sort((a, b) => naturalCompare(a.name, b.name))
  return {
    count: pages.length,
    async load(index) {
      const bytes = await zip.read(pages[index])
      return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeOf(pages[index].name) })
    },
  }
}

/* -------------------------------------------------------------------------- */
/* A folder on this device                                                      */
/* -------------------------------------------------------------------------- */

/** The folder the browser handed over, read for names only. */
/** How many folders are listed at once: a Mihon library is thousands of small folders, one after the other took long. */
const WALK_PARALLEL = 8

export async function scanMangaFolder(root: DirectoryHandle, { onProgress, signal }: { onProgress?: (names: number) => void; signal?: AbortSignal } = {}): Promise<MangaRoot> {
  const paths: string[] = []
  let truncated = false
  let running = 0
  const waiting: (() => void)[] = []
  // Folders are listed several at a time; each waits for a free place, not for the whole branch before it.
  const slot = async () => {
    while (running >= WALK_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve))
    running += 1
  }
  const free = () => {
    running -= 1
    waiting.shift()?.()
  }
  let reported = 0
  const walk = async (dir: DirectoryHandle, prefix: string): Promise<void> => {
    const below: Promise<void>[] = []
    await slot()
    try {
      for await (const child of dir.values()) {
        if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError')
        if (paths.length >= MANGA_SCAN_LIMIT) {
          truncated = true
          break
        }
        // Not walked at all: a hidden folder, a download not finished, Mihon's backups beside `downloads`.
        if (skippedName(child.name) || (prefix === '' && skippedScanTop(child.name))) continue
        const path = prefix ? `${prefix}/${child.name}` : child.name
        if (child.kind === 'directory') below.push(walk(child, path))
        else {
          paths.push(path)
          if (paths.length - reported >= 500) {
            reported = paths.length
            onProgress?.(paths.length)
          }
        }
      }
    } finally {
      free()
    }
    await Promise.all(below)
  }
  await walk(root, '')
  onProgress?.(paths.length)
  // The order of the walk depends on which folder answered first; the library sorts by itself, this keeps names stable.
  paths.sort()
  return deviceRoot(root, paths, truncated)
}

/** A place on this device whose names are known (just read, or kept from last time): bytes come from the handle. */
export function deviceRoot(root: DirectoryHandle, paths: string[], truncated: boolean): MangaRoot {
  const handles = new Map<string, DirectoryHandle>([['', root]])
  const file = async (path: string): Promise<File> => {
    const at = path.lastIndexOf('/')
    const dirPath = at >= 0 ? path.slice(0, at) : ''
    let dir = handles.get(dirPath)
    if (!dir) {
      dir = root
      let walked = ''
      for (const part of dirPath.split('/')) {
        walked = walked ? `${walked}/${part}` : part
        const known = handles.get(walked)
        dir = known ?? (await dir.getDirectoryHandle(part))
        handles.set(walked, dir)
      }
    }
    return (await dir.getFileHandle(path.slice(at + 1))).getFile()
  }
  return {
    name: root.name,
    id: `device:${root.name}`,
    paths,
    truncated,
    byteSource: async (path) => blobSource(await file(path)),
    blob: file,
    timeOf: async (path) => (await file(path)).lastModified || null,
  }
}

/** A folder from the file picker (`webkitdirectory`, the Android app): every file is already in hand. */
export function mangaFromFileList(list: ArrayLike<File>): MangaRoot {
  const all = Array.from(list) as (File & { webkitRelativePath?: string })[]
  // Single files have no folder around them.
  const name = (all[0]?.webkitRelativePath ?? '').split('/')[0] || 'Geöffnete Dateien'
  const byPath = new Map<string, File>()
  for (const file of all.slice(0, MANGA_SCAN_LIMIT)) {
    const relative = (file.webkitRelativePath || file.name).split('/').slice(1).join('/') || file.name
    byPath.set(relative, file)
  }
  return {
    name,
    id: `list:${name}`,
    paths: [...byPath.keys()],
    truncated: all.length > MANGA_SCAN_LIMIT,
    byteSource: async (path) => blobSource(byPath.get(path) as File),
    blob: async (path) => byPath.get(path) as File,
    times: Object.fromEntries([...byPath].filter(([, file]) => file.lastModified > 0).map(([path, file]) => [path, file.lastModified])),
  }
}

/* -------------------------------------------------------------------------- */
/* Where one stopped                                                            */
/* -------------------------------------------------------------------------- */

const STAND_KEY = 'sondra:lesen:stand'
/**
 * Where the open reader stands (1.3.19): one line of its own beside the long list, which is one value and written whole —
 * with some thousand places that held the scroll up at every page. It joins the list once the reader is closed or the page
 * is left (`foldPlaces`), and at the next start at the latest.
 */
const HERE_KEY = 'sondra:lesen:hier'
/**
 * How many places are kept — a shelf of several hundred long series read to the end. Until 1.3.14 it was 5 000, and
 * beyond that every chapter ticked by hand, taken over from Comick or from a Mihon backup was gone as it was written.
 */
export const STANDS_KEPT = 60_000

export interface ReadStand {
  /** The page last shown, from 0. */
  page: number
  total: number
  at: number
  /** When it was last written here (`at` stays what the history counts): the newest wins when two devices meet. */
  mt?: number
}

/** The same chapter read from `G:\` today and from Drive tomorrow keeps its place: by title, not by path. */
const normed = new Map<string, string>()
function norm(text: string): string {
  // Asked for every chapter of the shelf each time it is drawn, and always the same few thousand names.
  let known = normed.get(text)
  if (known === undefined) {
    known = text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
    if (normed.size > 200_000) normed.clear()
    normed.set(text, known)
  }
  return known
}
/** The chapter itself, whoever reads it: the same in every profile (Comick, „Neue Kapitel“). */
export const chapterKey = (seriesTitle: string, chapterTitle: string) => `${norm(seriesTitle)}|${norm(chapterTitle)}`
/**
 * Where a reading stand is kept: the chapter, under the prefix of a profile with its own progress (`lib/profiles.ts`
 * sets it; the shared stands have none). The one place a stand key is made.
 */
let standPrefix: () => string = () => ''
export function setStandPrefix(prefix: () => string): void {
  standPrefix = prefix
}
export const standKey = (seriesTitle: string, chapterTitle: string) => `${standPrefix()}${chapterKey(seriesTitle, chapterTitle)}`
/** The prefix the stands of the profile in use carry ('' for the shared ones). */
export const currentStandPrefix = (): string => standPrefix()
/** The shared stand key of a profile's own one, or null when it is not one. */
export const profileOfStand = (key: string): string | null => (key.startsWith('@') ? key.slice(1, key.indexOf('@', 1)) : null)

const listed = (): Record<string, ReadStand> => standsText.read(getLesen(STAND_KEY))
let joined: { list: object; here: object; all: Record<string, ReadStand> } | null = null
/** Every place kept. The same object until one of them changes: not to be written into. */
export function readStands(): Record<string, ReadStand> {
  const list = listed()
  const text = getLesen(HERE_KEY)
  if (!text) return list
  const here = hereText.read(text)
  if (joined?.list !== list || joined.here !== here) joined = { list, here, all: { ...list, ...here } }
  return joined.all
}

/** Where the open reader stands now: kept at once, in a line of its own. */
export function savePlace(key: string, stand: ReadStand): void {
  if (!vaultWritable()) return
  const here = hereText.read(getLesen(HERE_KEY))
  const text = hereText.write({ ...here, [key]: { ...stand, mt: Math.max(Date.now(), (here[key]?.mt ?? 0) + 1) } })
  try {
    localStorage.setItem(HERE_KEY, text)
  } catch {
    // No room in the browser's storage: the long list knows other places to lie in.
    return saveStand(key, stand)
  }
  whenNotReading('places', foldPlaces)
}

/** What the reader left beside the list goes into it. */
export function foldPlaces(): void {
  const text = getLesen(HERE_KEY)
  if (!text || !vaultWritable()) return
  const here = hereText.read(text)
  const list = listed()
  const removed = readRemovedStands()
  const batch: Record<string, ReadStand> = {}
  for (const [key, stand] of Object.entries(here)) {
    noteFinished(key, stand, list[key])
    batch[key] = { ...stand, mt: Math.max(stand.mt ?? 0, (list[key]?.mt ?? 0) + 1, (removed[key] ?? 0) + 1) }
  }
  keepStands(list, batch)
  localStorage.removeItem(HERE_KEY)
}

/** Read to the last page just now: a line in Wrapped's journal, which keeps it after the places themselves are pruned. */
function noteFinished(key: string, stand: ReadStand, before: ReadStand | undefined): void {
  if (stand.at > 1 && isFinished(stand) && !isFinished(before)) note([{ id: chapterId(key), t: stand.at, k: 'ch', ref: key, n: stand.total }])
}

export function saveStand(key: string, stand: ReadStand): void {
  noteFinished(key, stand, readStands()[key])
  saveStands({ [key]: stand })
}

/** Several places at once (a backup taken over): one read, one write. */
export function saveStands(batch: Record<string, ReadStand>): void {
  foldPlaces()
  keepStands(listed(), batch)
}

function keepStands(list: Record<string, ReadStand>, batch: Record<string, ReadStand>): void {
  const now = Date.now()
  const all = { ...list }
  const removed = readRemovedStands()
  // Written after what is known, also where another device's clock runs ahead: else the next round took its word for later.
  for (const [key, stand] of Object.entries(batch)) all[key] = { ...stand, mt: stand.mt ?? Math.max(now, (all[key]?.mt ?? 0) + 1, (removed[key] ?? 0) + 1) }
  const keys = Object.keys(all)
  if (keys.length <= STANDS_KEPT) return void setLesen(STAND_KEY, standsText.write(all))
  // Full: the oldest go — never one of those being written, they are what was just asked for.
  const kept = keys
    .sort((a, b) => Number(b in batch) - Number(a in batch) || all[b].at - all[a].at || (all[b].mt ?? 0) - (all[a].mt ?? 0))
    .slice(0, STANDS_KEPT)
  setLesen(STAND_KEY, standsText.write(Object.fromEntries(kept.map((key) => [key, all[key]]))))
}

/** When a place was taken away (a chapter marked unread), per key: another device must not bring it back. */
const REMOVED_KEY = 'sondra:lesen:entfernt'
export const readRemovedStands = (): Record<string, number> => removedText.read(getLesen(REMOVED_KEY))

/**
 * Places taken away again (a chapter marked unread). Only a chapter that had one leaves a mark: „Gelesen bis Kapitel
 * 10“ used to note all that follow as made unread, and what Comick then knew of them was never taken over.
 */
export function removeStands(keys: string[]): void {
  foldPlaces()
  const have = readStands()
  const gone = keys.filter((key) => key in have)
  if (gone.length === 0) return
  const all = { ...have }
  const removed = { ...readRemovedStands() }
  const now = Date.now()
  for (const key of gone) {
    removed[key] = Math.max(now, (all[key].mt ?? all[key].at) + 1)
    delete all[key]
  }
  setLesen(STAND_KEY, standsText.write(all))
  const marks = Object.keys(removed)
  if (marks.length > STANDS_KEPT) for (const key of marks.sort((a, b) => removed[a] - removed[b]).slice(0, marks.length - STANDS_KEPT)) delete removed[key]
  setLesen(REMOVED_KEY, removedText.write(removed))
}

/** What a marking by hand changed: how many chapters, and the way back. */
export interface Marked {
  count: number
  undo(): void
}

/**
 * Chapters marked read or unread by hand. Read ones get the oldest date a place
 * can have (1), so a bulk mark never outranks what was really read last; a
 * chapter that has a real place keeps it when marked read (its date is what
 * „zuletzt gelesen“ goes by).
 */
export const markChapters = (series: Pick<Series, 'title'>, chapters: Pick<Chapter, 'title'>[], read: boolean): Marked => markMany([{ title: series.title, chapters }], read)

/** The same for several series at once: written once. */
export function markMany(list: { title: string; chapters: Pick<Chapter, 'title'>[] }[], read: boolean): Marked {
  const before = readStands()
  const named = new Map<string, string>()
  for (const { title, chapters } of list) for (const chapter of chapters) named.set(standKey(title, chapter.title), title)
  const changed = [...named.keys()].filter((key) => (read ? !isFinished(before[key]) : key in before))
  if (changed.length === 0) return { count: 0, undo: () => undefined }
  if (read) {
    const batch: Record<string, ReadStand> = {}
    for (const key of changed) {
      const stand = before[key]
      batch[key] = stand ? { page: Math.max(0, stand.total - 1), total: Math.max(1, stand.total), at: stand.at } : { page: 0, total: 1, at: 1 }
    }
    // A chapter or three ticked by hand were read now; a whole run ticked at once is catching up (`CATCH_UP`).
    if (changed.length <= CATCH_UP) {
      const now = Date.now()
      note(changed.map((key) => ({ id: chapterId(key), t: now, k: 'ch' as const, ref: key, n: before[key]?.total || undefined, s: named.get(key) })))
    }
    saveStands(batch)
  } else removeStands(changed)
  return {
    count: changed.length,
    undo() {
      const back: Record<string, ReadStand> = {}
      const gone: string[] = []
      for (const key of changed) {
        const stand = before[key]
        // Stamped anew: the way back is the later change on every device.
        if (stand) back[key] = { page: stand.page, total: stand.total, at: stand.at }
        else gone.push(key)
      }
      if (Object.keys(back).length > 0) saveStands(back)
      removeStands(gone)
    },
  }
}

/** What the reading of one series amounts to, asked for a dozen times on every page that shows it. */
export interface SeriesProgress {
  /** Chapters not read to the end. */
  unread: number
  /** Any chapter opened or ticked. */
  begun: boolean
  /** When a chapter was last read (1: only ticked by hand, 0: never). */
  lastAt: number
}
/** Counted once per series and set of places: `readStands` hands out the same object until a place changes. */
const counted = new WeakMap<object, WeakMap<object, { prefix: string; title: string; progress: SeriesProgress }>>()
export function progressOf(series: Pick<Series, 'title' | 'chapters'>, stands: Record<string, ReadStand>): SeriesProgress {
  const prefix = standPrefix()
  let of = counted.get(stands)
  if (!of) counted.set(stands, (of = new WeakMap()))
  const known = of.get(series.chapters)
  if (known && known.prefix === prefix && known.title === series.title) return known.progress
  const progress: SeriesProgress = { unread: 0, begun: false, lastAt: 0 }
  for (const chapter of series.chapters) {
    const stand = stands[standKey(series.title, chapter.title)]
    if (!isFinished(stand)) progress.unread += 1
    if (!stand) continue
    progress.begun = true
    if (stand.at > progress.lastAt) progress.lastAt = stand.at
  }
  of.set(series.chapters, { prefix, title: series.title, progress })
  return progress
}

/** How many chapters of a series are not read to the end. */
export const unreadCount = (series: Pick<Series, 'title' | 'chapters'>, stands: Record<string, ReadStand>): number => progressOf(series, stands).unread

/** A series' title as the places and the per-series settings are filed under. */
export const seriesKey = (title: string) => norm(title)

/** 12 → „12“, 12.5 → „12,5“. */
const formatNumber = (n: number) => String(Math.round(n * 1000) / 1000).replace('.', ',')

/**
 * What to call a chapter in a list: „Kapitel 12“ when its name says a number,
 * with the name itself beneath when it says more than that („Chapter 12: The
 * Hunt“); else its place in the list — never a hash or a file name left to
 * stand alone. `index` counts from 0.
 */
export function chapterLabel(chapter: Pick<Chapter, 'title' | 'number'> & { type?: Chapter['type'] }, index: number): { label: string; sub: string | null } {
  if (chapter.type === 'epub') return chapter.number === null ? { label: chapter.title, sub: null } : { label: `Band ${formatNumber(chapter.number)}`, sub: chapter.title }
  const number = chapter.number ?? chapterNumber(chapter.title)
  const label = number !== null ? `Kapitel ${formatNumber(number)}` : `Kapitel ${index + 1}`
  const rest = chapter.title.replace(/\b(kapitel|chapter|chap|ch|kap|episode|ep|vol|volume|band|bd)\b\.?/gi, '').replace(/[\d#.,:;_\-–—\s]+/g, '')
  const readable = /\s/.test(chapter.title.trim()) || chapter.title.length <= 24
  // A name that is only „Chapter 12“ adds nothing; a hash adds noise.
  return { label, sub: rest && readable && !/^[a-f0-9]{8,}$/i.test(chapter.title.trim()) ? chapter.title : null }
}

/** Read to the end: the last page was shown. */
export const isFinished = (stand: ReadStand | undefined) => Boolean(stand && stand.total > 0 && stand.page >= stand.total - 1)

/** The chapter to go on with: the one begun and not finished, else the first not finished, else the first. */
export function nextChapter(series: Series, stands: Record<string, ReadStand>): Chapter | null {
  const stand = (chapter: Chapter) => stands[standKey(series.title, chapter.title)]
  const begun = series.chapters.filter((chapter) => stand(chapter) && !isFinished(stand(chapter))).sort((a, b) => (stand(b)?.at ?? 0) - (stand(a)?.at ?? 0))[0]
  return begun ?? series.chapters.find((chapter) => !isFinished(stand(chapter))) ?? series.chapters[0] ?? null
}
