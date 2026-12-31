/**
 * The person's Comick library, copied over to Sondra (1.3.17, Wunsch: „alle Sachen, die man auf Comick gespeichert hat,
 * auf Sondra rüberkopieren … dann unter Quellen auffindbar“).
 *
 * Each title becomes a kept one in „Quellen“ (`COMICK_SOURCE`), with its cover, how far it is read there and how it
 * stands, and is linked to its Comick title. It is not read from Comick: Comick gives a tracker its list, not its
 * pages. In the Android app the title is then connected to an installed source (`connectBooks`), and what was read
 * comes along by number.
 *
 * Copying takes nothing away on either side, and what is set here already — stars, a stand — stays.
 */

import { COMICK_SOURCE, type QBook } from './bookList'
import { comickLinkOf, linkCopied, sameName, type ComickTitle } from './comick'
import { seriesKey } from './manga'
import { lesenTitles, prefsOf, setManySeriesPrefs } from './mangaSeries'
import { keepBooks, migrate, useBooks } from './quellenLibrary'
import { sharedNames } from './lesenShelf'
import { soleKey } from './titleTwins'
import { quellen, type QManga, type QSource } from './quellen'

/**
 * Where a title of the Comick library stands in Sondra already: copied before, kept from a source, in the library — or
 * twice at Comick itself, under another entry of the same name.
 */
export type CopyState = 'copied' | 'source' | 'library' | 'twice' | 'new'

export interface CopyRow extends ComickTitle {
  here: CopyState
  /** The name Sondra has it under: what is set goes there, not to a second entry. */
  as?: string
}

/**
 * The library beside what Sondra has. Since 1.3.18 a title is the same however it is written („(Official)“, an accent,
 * a hyphen, `titleTwins.ts`) or when it is linked to this very Comick title — until then only the exact name counted,
 * and what had come from a source under a slightly other one stood there twice after copying.
 */
export function compareTitles(titles: ComickTitle[], books = useBooks.getState().books, library = lesenTitles()): CopyRow[] {
  const copied = new Map(books.filter((book) => book.source === COMICK_SOURCE).map((book) => [book.url, book.title]))
  const kept = new Map<string, string>()
  const shelf = new Map<string, string>()
  const know = (map: Map<string, string>, title: string) => {
    const link = comickLinkOf(title)
    for (const key of [soleKey(title), soleKey(prefsOf(title).name?.trim() || title), ...(link ? [`#${link.hid}`] : [])]) if (!map.has(key)) map.set(key, title)
  }
  for (const book of books) if (book.source !== COMICK_SOURCE) know(kept, book.title)
  for (const title of library) know(shelf, title)
  // Of two of one name at Comick the one read further is the one to have.
  const first = new Map<string, ComickTitle>()
  for (const title of titles) {
    const key = soleKey(title.title)
    const have = first.get(key)
    if (!have || (!copied.has(have.hid) && (copied.has(title.hid) || title.upTo > have.upTo))) first.set(key, title)
  }
  return titles.map((title): CopyRow => {
    const key = soleKey(title.title)
    const find = (map: Map<string, string>) => map.get(`#${title.hid}`) ?? map.get(key)
    if (copied.has(title.hid)) return { ...title, here: 'copied' }
    const source = find(kept)
    if (source !== undefined) return { ...title, here: 'source', as: source }
    const own = find(shelf)
    if (own !== undefined) return { ...title, here: 'library', as: own }
    const other = first.get(key)!
    if (other.hid !== title.hid) return { ...title, here: 'twice', as: other.title }
    return { ...title, here: 'new' }
  })
}

/** Whether a row is chosen by itself: what is not over here yet, and no second time what is. */
export const chosenAtFirst = (row: CopyRow): boolean => row.here !== 'copied' && row.here !== 'twice'

export const asBook = (title: ComickTitle, now = Date.now()): QBook => ({
  source: COMICK_SOURCE,
  sourceName: 'Comick',
  lang: 'all',
  url: title.hid,
  title: title.title,
  thumbnail: title.cover,
  added: now,
  ...(title.upTo > 0 ? { upTo: title.upTo } : {}),
  ...(title.state ? { state: title.state } : {}),
  ...(title.web ? { web: title.web } : {}),
  ...(title.also ? { also: title.also } : {}),
})

/**
 * Copies the chosen titles over. What Sondra has already — kept from a source, in the library, or as the other of two at
 * Comick — is not put there a second time: it only gets its link to Comick, its stars and stand. Answers how many are
 * new in „Quellen“, how many were brought up to date and how many were only linked.
 */
export function copyTitles(rows: CopyRow[]): { added: number; updated: number; linked: number } {
  const now = Date.now()
  const picked = new Set(rows.map((row) => soleKey(row.title) + (row.here === 'twice' ? '' : '!')))
  const known = new Set(useBooks.getState().books.map((book) => soleKey(book.title)))
  // The second of two at Comick, without the first being here or chosen: then it is the one to have.
  const alone = (row: CopyRow) => row.here === 'twice' && !picked.has(`${soleKey(row.title)}!`) && !known.has(soleKey(row.title))
  const seen = new Set<string>()
  // A series of „Sondra/Lesen“ is there on every device already; one of a folder here is not, and is kept for the others.
  const shared = sharedNames()
  const books = rows.filter((row) => {
    if (row.here === 'new' || row.here === 'copied') return true
    if (row.here === 'library') return !shared.has(soleKey(row.as ?? row.title))
    if (!alone(row) || seen.has(soleKey(row.title))) return false
    seen.add(soleKey(row.title))
    return true
  })
  // The first of the list stands first, as Comick showed it.
  keepBooks(books.map((row, index) => asBook(row, now - index)))
  const own = new Set(books)
  // Under the name Sondra has it, and under its own where it is kept: a series of another spelling is this one too.
  const namesOf = (row: CopyRow) => [...new Set([...(own.has(row) ? [row.title] : []), row.here === 'twice' && own.has(row) ? row.title : (row.as ?? row.title)])]
  const byTitle = new Map(rows.flatMap((row) => namesOf(row).map((name) => [name, row] as const)))
  for (const row of rows) if (own.has(row)) byTitle.set(row.title, row)
  const shelf = new Set(lesenTitles().map(seriesKey))
  setManySeriesPrefs([...byTitle.keys()], (prefs, title) => {
    const row = byTitle.get(title)!
    // „Am Lesen“ says itself from what is read. For a series whose chapters lie here, only what the person must have
    // set there by hand: „Fertig“ for a shelf that holds more would freeze it.
    const stand = row.state && row.state !== 'reading' && (!shelf.has(seriesKey(title)) || row.state === 'paused' || row.state === 'dropped') ? row.state : undefined
    const patch = { ...(row.stars && !prefs.rating ? { rating: row.stars } : {}), ...(stand && !prefs.status ? { status: stand } : {}) }
    return Object.keys(patch).length > 0 ? patch : null
  })
  // The first of two of one name keeps the link; `linkCopied` never turns one to another title.
  linkCopied([...rows].sort((a, b) => Number(own.has(b)) - Number(own.has(a))).flatMap((row) => namesOf(row).map((as) => ({ hid: row.hid, title: row.title, upTo: row.upTo, as }))))
  return { added: books.filter((row) => row.here !== 'copied').length, updated: books.filter((row) => row.here === 'copied').length, linked: rows.length - books.length }
}

/* -- Connecting copied titles to a source (Android app) ------------------------------------------------------ */

export interface ConnectRun {
  done: number
  total: number
  /** The title being looked for now. */
  now: string
  connected: { title: string; source: string; read: number }[]
  /** No source has a title of exactly that name: left for the person to search. */
  without: string[]
  /** The sources did not answer. */
  failed: string[]
}

/**
 * Looks each title up in the sources, in their order, and connects it to the first that has one of exactly that name —
 * never to a near match, which would put another work in its place. What Comick has as read is read there too, by
 * chapter number. One title at a time, two sources at once.
 */
export async function connectBooks(books: QBook[], sources: { source: QSource; label: string }[], onRun: (run: ConnectRun) => void, signal?: AbortSignal): Promise<ConnectRun> {
  const run: ConnectRun = { done: 0, total: books.length, now: '', connected: [], without: [], failed: [] }
  const tell = () => onRun({ ...run, connected: [...run.connected], without: [...run.without], failed: [...run.failed] })
  for (const book of books) {
    if (signal?.aborted) break
    run.now = book.title
    tell()
    const names = [...new Set([book.title, prefsOf(book.title).name].filter((name): name is string => Boolean(name)))]
    let hit: { source: QSource; label: string; manga: QManga } | null = null
    let silent = 0
    for (let at = 0; at < sources.length && !hit && !signal?.aborted; at += 2) {
      const answers = await Promise.all(
        sources.slice(at, at + 2).map(async ({ source, label }) => {
          try {
            const found = await quellen.browse(source.id, 'popular', names[0], 1)
            const manga = found.mangas.find((one) => names.some((name) => sameName(one.title, name))) ?? found.mangas.find((one) => names.some((name) => soleKey(one.title) === soleKey(name)))
            return manga ? { source, label, manga } : null
          } catch {
            silent += 1
            return null
          }
        }),
      )
      hit = answers.find((answer) => answer !== null) ?? null
    }
    if (signal?.aborted) break
    if (!hit) (silent > 0 && silent === sources.length ? run.failed : run.without).push(book.title)
    else {
      try {
        const { manga, chapters } = await quellen.manga(hit.source.id, hit.manga)
        const { read } = migrate({ title: book.title, book, readNumbers: [], readUpTo: book.upTo }, { source: hit.source, sourceName: hit.label, manga, chapters }, { read: true, settings: true, keepOld: false })
        run.connected.push({ title: book.title, source: hit.label, read })
      } catch {
        run.failed.push(book.title)
      }
    }
    run.done += 1
    tell()
  }
  run.now = ''
  tell()
  return run
}
