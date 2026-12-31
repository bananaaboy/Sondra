/*
 * What is kept from „Quellen“, in the library of the Android app (1.2.20: „die wo gemerkt sind sollen auf Handy
 * immer in Bibliothek da sein und auf Desktop halt nur die wo geladen sind“). Shown whatever the library was
 * read from, even before any — a kept title needs no folder. A title whose chapters already lie in the library
 * stands there once, as that series. A tap opens it in „Quellen“, read from the source without downloading.
 * What was copied from Comick is not here but in „Quellen“ (1.3.17): it is found there, and read once connected to a
 * source. The website and the Windows app never show this: nothing can read from a source there.
 */
import { useLesenShown } from '../../../lib/profiles'
import { useEffect } from 'react'
import { seriesKey } from '../../../lib/manga'
import { displayName, useSeriesPrefs } from '../../../lib/mangaSeries'
import { COMICK_SOURCE, reloadBooks, useBooks, type QBook } from '../../../lib/quellenLibrary'
import { lesenReady } from '../../../lib/sondraDb'
import { soleKey } from '../../../lib/titleTwins'
import { BookCover, useReadCounts } from './KeptShelf'

/** `exclude`: the names of the library's series (`soleKey`) — a title written a little differently is no second one. */
export function KeptBooks({ exclude, query, onOpen }: { exclude: Set<string>; query: string; onOpen: (book: QBook) => void }) {
  const books = useBooks((state) => state.books)
  // The kept titles as the newest copy has them (IndexedDB may hold a newer list than localStorage).
  useEffect(() => {
    void lesenReady()
      .then(reloadBooks)
      .catch(() => undefined)
  }, [])
  const prefsMap = useSeriesPrefs((state) => state.map)
  const lesenShows = useLesenShown()
  const readBy = useReadCounts()
  const needle = query.trim().toLowerCase()
  const shown = books
    .filter((book) => book.source !== COMICK_SOURCE && !exclude.has(soleKey(book.title)) && lesenShows(seriesKey(book.title)))
    .filter((book) => !needle || `${book.title} ${displayName(book.title, prefsMap[seriesKey(book.title)] ?? {})} ${book.sourceName}`.toLowerCase().includes(needle))
  if (shown.length === 0) return null
  return (
    <section aria-label="Gemerkt aus „Quellen“" className="flex flex-col gap-[14px]" data-lesen-gemerkt>
      <div className="flex flex-col gap-[4px] border-b border-line pb-[10px]">
        <h3 className="m-0 flex items-baseline gap-[10px] text-subheading text-ink">
          Gemerkt aus „Quellen“
          <span className="value text-small text-muted">{shown.length}</span>
        </h3>
        <p className="m-0 text-small text-prose">Gelesen wird direkt aus der Quelle — auf dem Handy liegt davon nichts.</p>
      </div>
      <ul className="rise-list m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-x-[14px] gap-y-[24px] p-0 sm:grid-cols-[repeat(auto-fill,minmax(156px,1fr))] sm:gap-x-[18px]">
        {shown.map((book) => {
          const prefs = prefsMap[seriesKey(book.title)] ?? {}
          const read = readBy.get(seriesKey(book.title)) ?? 0
          return (
            <li key={`${book.source}:${book.url}`} className="max-w-none">
              <button type="button" onClick={() => onOpen(book)} className="press group flex w-full flex-col gap-[6px] text-left" data-book={book.title}>
                <BookCover book={book}>
                  {book.fresh ? <span className="absolute left-[6px] top-[6px] rounded-pill bg-ink px-[8px] py-[2px] text-micro font-semibold text-on-ink">{book.fresh} neu</span> : null}
                </BookCover>
                <span className="line-clamp-2 text-small font-medium text-ink group-hover:underline">{displayName(book.title, prefs)}</span>
                <span className="truncate text-micro text-muted">
                  {read > 0 ? `${read} gelesen · ` : ''}
                  {book.sourceName}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
