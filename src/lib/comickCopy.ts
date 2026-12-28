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
import { linkCopied, linkKey, sameName, type ComickTitle } from './comick'
import { seriesKey } from './manga'
import { lesenTitles, prefsOf, setManySeriesPrefs } from './mangaSeries'
import { keepBooks, migrate, useBooks } from './quellenLibrary'
import { quellen, type QManga, type QSource } from './quellen'

/** Where a title of the Comick library stands in Sondra already. */
export type CopyState = 'copied' | 'source' | 'library' | 'new'

export interface CopyRow extends ComickTitle {
  here: CopyState
}

/** The library beside what Sondra has: what was copied before, what is kept from a source, what lies in the library. */
export function compareTitles(titles: ComickTitle[], books = useBooks.getState().books, library = lesenTitles()): CopyRow[] {
  const copied = new Set(books.filter((book) => book.source === COMICK_SOURCE).map((book) => book.url))
  const kept = new Set(books.filter((book) => book.source !== COMICK_SOURCE).map((book) => linkKey(book.title)))
  const shelf = new Set(library.map(linkKey))
  return titles.map((title) => {
    const key = linkKey(title.title)
    return { ...title, here: copied.has(title.hid) ? 'copied' : kept.has(key) ? 'source' : shelf.has(key) ? 'library' : 'new' }
  })
}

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
})

/**
 * Copies the chosen titles over. A title already kept from a source is not kept a second time: it only gets its link
 * to Comick, its stars and stand. Answers how many are new in „Quellen“ and how many were brought up to date.
 */
export function copyTitles(rows: CopyRow[]): { added: number; updated: number; linked: number } {
  const now = Date.now()
  const books = rows.filter((row) => row.here !== 'source')
  // The first of the list stands first, as Comick showed it.
  keepBooks(books.map((row, index) => asBook(row, now - index)))
  const byTitle = new Map(rows.map((row) => [row.title, row]))
  const shelf = new Set(lesenTitles().map(seriesKey))
  setManySeriesPrefs([...byTitle.keys()], (prefs, title) => {
    const row = byTitle.get(title)!
    // „Am Lesen“ says itself from what is read. For a series whose chapters lie here, only what the person must have
    // set there by hand: „Fertig“ for a shelf that holds more would freeze it.
    const stand = row.state && row.state !== 'reading' && (!shelf.has(seriesKey(title)) || row.state === 'paused' || row.state === 'dropped') ? row.state : undefined
    const patch = { ...(row.stars && !prefs.rating ? { rating: row.stars } : {}), ...(stand && !prefs.status ? { status: stand } : {}) }
    return Object.keys(patch).length > 0 ? patch : null
  })
  linkCopied(rows)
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
            const manga = found.mangas.find((one) => names.some((name) => sameName(one.title, name)))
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
