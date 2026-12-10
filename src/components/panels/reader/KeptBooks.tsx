/*
 * What is kept from „Quellen“, in the library of the Android app (1.2.20: „die wo gemerkt sind sollen auf Handy
 * immer in Bibliothek da sein und auf Desktop halt nur die wo geladen sind“). Shown whatever the library was
 * read from, even before any — a kept title needs no folder. A title whose chapters already lie in the library
 * stands there once, as that series. A tap opens it in „Quellen“, read from the source without downloading.
 * The website and the Windows app never show this: there the list of kept titles may arrive (it travels with
 * „Lesen“), but nothing can read from a source there.
 */
import { shows, useActiveProfile, useCoversShown } from '../../../lib/profiles'
import { useEffect, useMemo, useState } from 'react'
import { currentStandPrefix, isFinished, readStands, seriesKey } from '../../../lib/manga'
import { displayName, useSeriesPrefs } from '../../../lib/mangaSeries'
import { pictureUrl } from '../../../lib/quellen'
import { reloadBooks, useBooks, type QBook } from '../../../lib/quellenLibrary'
import { lesenReady } from '../../../lib/sondraDb'
import { CoverImage } from '../../CoverImage'

export function KeptBooks({ exclude, query, onOpen }: { exclude: Set<string>; query: string; onOpen: (book: QBook) => void }) {
  const books = useBooks((state) => state.books)
  // The kept titles as the newest copy has them (IndexedDB may hold a newer list than localStorage).
  useEffect(() => {
    void lesenReady()
      .then(reloadBooks)
      .catch(() => undefined)
  }, [])
  const prefsMap = useSeriesPrefs((state) => state.map)
  const profile = useActiveProfile()
  // Read once per render of the list: what was read to the end, by title.
  const readBy = useMemo(() => {
    const counts = new Map<string, number>()
    const prefix = currentStandPrefix()
    for (const [whole, stand] of Object.entries(readStands())) {
      // Only the stands of the profile in use (its own, or the shared ones).
      if (!isFinished(stand) || !whole.startsWith(prefix) || (!prefix && whole.startsWith('@'))) continue
      const key = whole.slice(prefix.length)
      const title = key.slice(0, key.indexOf('|'))
      counts.set(title, (counts.get(title) ?? 0) + 1)
    }
    return counts
    // Fresh whenever the list or the settings change; a stand changes with the reader, which re-renders the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [books, prefsMap])
  const needle = query.trim().toLowerCase()
  const shown = books
    .filter((book) => !exclude.has(seriesKey(book.title)) && shows(profile.lesen, seriesKey(book.title)))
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
                <Cover book={book} cover={prefs.cover ?? null} frame={prefs.coverFrame} mark={book.fresh ? `${book.fresh} neu` : null} />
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

/** The series' own cover when one was set in „Lesen“, else the source's picture, else the name. */
function Cover({ book, cover, frame, mark }: { book: QBook; cover: string | null; frame?: Parameters<typeof CoverImage>[0]['frame']; mark: string | null }) {
  const [failed, setFailed] = useState(false)
  const quiet = !useCoversShown()
  const src = quiet ? null : pictureUrl(book.source, book.thumbnail)
  if (quiet) cover = null
  return (
    <span className="relative block aspect-[2/3] w-full overflow-hidden rounded-card bg-panel-mid">
      {cover ? (
        <CoverImage src={cover} frame={frame} />
      ) : src && !failed ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="size-full object-cover" />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center p-[10px] text-center text-small text-prose">{book.title}</span>
      )}
      {mark ? <span className="absolute left-[6px] top-[6px] rounded-pill bg-ink px-[8px] py-[2px] text-micro font-semibold text-on-ink">{mark}</span> : null}
    </span>
  )
}
