/**
 * „Neue Kapitel“ (1.3.1, neu gezeichnet in 1.3.3 nach dem Vorbild von Mihons „Updates“): what came in, by the
 * day it was found — „Heute“, „Gestern“, a date — one row per chapter with the series' picture, its name, the
 * chapter and when it came out (or came in). A tap reads it. New chapters of titles kept in „Quellen“ stand in
 * the same list and, in the Android app, go to the download queue by themselves (`autoDownload`); the row says
 * so. How it looks for new chapters sits folded at the end, not on top of the list.
 */

import { useState } from 'react'
import { chapterDay, chapterWhen } from '../../../lib/chapterDates'
import { chapterLabel, currentStandPrefix, isFinished, seriesKey, type MangaRoot, type ReadStand, type Series } from '../../../lib/manga'
import { clearNewChapters, dropReadNew, setNewChapterSettings, useNewChapters, type NewChapter } from '../../../lib/newChapters'
import { pictureUrl } from '../../../lib/quellen'
import { loadAllNew, useBookCheck, useBooks, type QBook } from '../../../lib/quellenLibrary'
import { useCoversShown } from '../../../lib/profiles'
import { Button, Toggle } from '../../ui/primitives'
import { SeriesThumb } from './SeriesParts'

function when(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60_000)
  if (minutes < 1) return 'gerade eben'
  if (minutes < 60) return `vor ${minutes} Min.`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `vor ${hours} Std.`
  return new Date(at).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })
}

const lower = (day: string) => (day === 'Heute' || day === 'Gestern' ? day.toLowerCase() : day)
const clock = (at: number) => new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })

function BookThumb({ book, title }: { book: NonNullable<NewChapter['book']>; title: string }) {
  const [failed, setFailed] = useState(false)
  const shown = useCoversShown()
  const src = shown ? pictureUrl(book.source, book.thumbnail) : null
  return (
    <span aria-hidden className="relative block w-[46px] shrink-0 overflow-hidden rounded-[8px] bg-panel-mid" style={{ aspectRatio: '5 / 7' }}>
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="size-full object-cover" />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-small font-semibold text-prose">{title.slice(0, 1)}</span>
      )}
    </span>
  )
}

export function NewChaptersDialog({
  entries,
  series,
  root,
  stands,
  named,
  refreshing,
  quellen,
  onSearch,
  onRead,
  onSeries,
  onBook,
}: {
  /** The list as the library counts it (`onlyFollowed` applied). */
  entries: NewChapter[]
  series: Series[]
  /** Where the library is read from: the pictures come from there. */
  root: MangaRoot | null
  stands: Record<string, ReadStand>
  named: (series: Series) => string
  refreshing: boolean
  /** The Android app: kept titles of „Quellen“ are part of it. */
  quellen: boolean
  onSearch: () => void
  onRead: (series: Series, index: number) => void
  onSeries: (series: Series) => void
  onBook?: (book: QBook) => void
}) {
  const settings = useNewChapters((state) => state.settings)
  const lastCheck = useNewChapters((state) => state.lastCheck)
  const allBooks = useBooks((state) => state.books)
  const checking = useBookCheck()
  const byKey = new Map(series.map((entry) => [seriesKey(entry.title), entry]))
  const listed = new Set(entries.map((entry) => seriesKey(entry.series)))
  // Kept titles with something new that the list itself does not name (found before 1.3.3, or by an older round).
  const books = allBooks.filter((book) => (book.fresh ?? 0) > 0 && !listed.has(seriesKey(book.title)))
  const done = (entry: NewChapter) => isFinished(stands[currentStandPrefix() + entry.key])
  const readCount = entries.filter(done).length
  // What „Alle neuen laden“ would take: from a source, not read, not loaded, not in the queue yet.
  const loadable = entries.filter((entry) => entry.book && !entry.queued && !done(entry) && !(byKey.get(seriesKey(entry.series))?.chapters.some((chapter) => seriesKey(chapter.title) === seriesKey(entry.chapter)))).length + books.reduce((sum, book) => sum + (book.fresh ?? 0), 0)
  const [loading, setLoading] = useState<{ done: number; total: number } | null>(null)
  const [loadNote, setLoadNote] = useState<string | null>(null)
  const loadAll = async () => {
    setLoadNote(null)
    setLoading({ done: 0, total: 0 })
    try {
      const { queued, titles, failed } = await loadAllNew((done, total) => setLoading({ done, total }))
      setLoadNote(
        queued > 0
          ? `${queued === 1 ? '1 Kapitel' : `${queued} Kapitel`} aus ${titles === 1 ? '1 Titel' : `${titles} Titeln`} in der Schlange — abgelegt, wie unter „Speichern“ gewählt.${failed > 0 ? ` ${failed === 1 ? 'Eine Quelle' : `${failed} Quellen`} antwortete nicht.` : ''}`
          : failed > 0
            ? 'Die Quellen antworteten nicht — nichts wurde eingereiht.'
            : 'Alles Neue ist schon geladen oder in der Schlange.',
      )
    } finally {
      setLoading(null)
    }
  }

  // By the day it was found, newest first; inside a day the newest find first, then the highest chapter.
  const days: { day: string; items: NewChapter[] }[] = []
  for (const entry of [...entries].sort((a, b) => b.at - a.at || (b.number ?? 0) - (a.number ?? 0))) {
    const day = chapterDay(entry.at)
    const last = days[days.length - 1]
    if (last?.day === day) last.items.push(entry)
    else days.push({ day, items: [entry] })
  }

  const open = (entry: NewChapter) => {
    const owner = byKey.get(seriesKey(entry.series))
    const index = owner ? owner.chapters.findIndex((chapter) => seriesKey(chapter.title) === seriesKey(entry.chapter)) : -1
    if (owner && index >= 0) return () => onRead(owner, index)
    const book = entry.book ? allBooks.find((item) => item.source === entry.book?.source && item.url === entry.book?.url) : undefined
    if (book && onBook) return () => onBook(book)
    if (owner) return () => onSeries(owner)
    return null
  }

  return (
    <div className="flex flex-col gap-[18px]" data-new-chapters-list>
      <div className="flex flex-wrap items-center justify-between gap-[10px]">
        <span className="text-small text-prose">
          {refreshing ? 'Liest neu — die Bibliothek bleibt offen.' : checking ? `Fragt die Quellen … ${checking.done} von ${checking.total}` : lastCheck ? `Zuletzt gesucht ${when(lastCheck)}` : 'Gesucht wird beim Öffnen von „Lesen“.'}
        </span>
        <span className="flex flex-wrap gap-[8px]">
          {quellen && (loadable > 0 || loading) ? (
            <Button size="sm" onClick={() => void loadAll()} disabled={Boolean(loading)} data-load-all-new>
              {loading ? (loading.total > 0 ? `Lädt … ${loading.done} von ${loading.total}` : 'Lädt …') : 'Alle neuen laden'}
            </Button>
          ) : null}
          <Button size="sm" variant={quellen && loadable > 0 ? 'quiet' : undefined} onClick={onSearch} disabled={refreshing || Boolean(checking)}>
            {refreshing || checking ? 'Sucht …' : 'Jetzt suchen'}
          </Button>
        </span>
      </div>
      {loadNote ? (
        <p className="m-0 text-small text-prose" role="status" data-load-all-note>
          {loadNote}
        </p>
      ) : null}

      {days.length === 0 && books.length === 0 ? (
        <div className="flex flex-col items-start gap-[6px] rounded-card bg-panel-soft px-[18px] py-[20px]">
          <p className="m-0 text-body font-semibold text-ink">Nichts Neues</p>
          <p className="m-0 max-w-[46ch] text-small text-prose">Was dazukommt — etwa was die App in „Sondra/Lesen“ lädt —, steht hier mit Bild und Datum, bis Sie es gelesen haben.</p>
        </div>
      ) : null}

      {days.map(({ day, items }) => (
        <section key={day} className="flex flex-col gap-[4px]" aria-label={day}>
          <h3 className="m-0 flex items-baseline justify-between gap-[10px] px-[4px] text-small font-semibold text-prose">
            <span>{day}</span>
            <span className="value font-normal">{items.length === 1 ? '1 Kapitel' : `${items.length} Kapitel`}</span>
          </h3>
          <ul className="m-0 flex list-none flex-col p-0">
            {items.map((entry) => {
              const owner = byKey.get(seriesKey(entry.series))
              const index = owner ? owner.chapters.findIndex((chapter) => seriesKey(chapter.title) === seriesKey(entry.chapter)) : -1
              const read = done(entry)
              const label = owner && index >= 0 ? chapterLabel(owner.chapters[index], index).label : entry.number !== null ? `Kapitel ${entry.number}` : entry.chapter
              const action = open(entry)
              const state = read ? 'gelesen' : owner && index >= 0 && entry.book ? 'geladen' : entry.queued ? 'wird geladen' : entry.book ? 'online' : null
              const date = entry.date ? `erschienen ${lower(chapterDay(entry.date))}` : `gefunden ${clock(entry.at)}`
              return (
                <li key={entry.key} className="max-w-none">
                  <button
                    type="button"
                    onClick={action ?? undefined}
                    disabled={!action}
                    data-new-chapter={read ? 'read' : 'unread'}
                    title={entry.date ? `Erschienen ${chapterWhen(entry.date)}` : `Gefunden ${chapterWhen(entry.at)}`}
                    className={`press flex w-full items-center gap-[12px] rounded-card px-[6px] py-[7px] text-left hover:bg-panel-soft focus-visible:bg-panel-soft disabled:cursor-default disabled:hover:bg-transparent ${read ? 'opacity-60' : ''}`}
                  >
                    {owner && root ? <SeriesThumb root={root} series={owner} /> : entry.book ? <BookThumb book={entry.book} title={entry.series} /> : <span aria-hidden className="block w-[46px] shrink-0 rounded-[8px] bg-panel-mid" style={{ aspectRatio: '5 / 7' }} />}
                    <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                      <span className={`truncate text-body leading-snug text-ink ${read ? '' : 'font-semibold'}`}>{owner ? named(owner) : entry.series}</span>
                      <span className="truncate text-small text-prose">
                        {label} · {date}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-[8px]">
                      {state ? <span className="text-micro font-medium text-prose">{state}</span> : null}
                      {read ? <span aria-hidden className="text-small text-prose">✓</span> : <span aria-label="ungelesen" className="size-[9px] rounded-pill bg-ink" />}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}

      {quellen && books.length > 0 ? (
        <section className="flex flex-col gap-[4px]" aria-label="In „Quellen“ gemerkt">
          <h3 className="m-0 px-[4px] text-small font-semibold text-prose">In „Quellen“ gemerkt</h3>
          <ul className="m-0 flex list-none flex-col p-0">
            {books.map((book) => (
              <li key={`${book.source}|${book.url}`} className="max-w-none">
                <button
                  type="button"
                  onClick={onBook ? () => onBook(book) : undefined}
                  disabled={!onBook}
                  className="press flex w-full items-center gap-[12px] rounded-card px-[6px] py-[7px] text-left hover:bg-panel-soft"
                >
                  <BookThumb book={{ source: book.source, url: book.url, thumbnail: book.thumbnail, chapter: '' }} title={book.title} />
                  <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                    <span className="truncate text-body font-semibold leading-snug text-ink">{book.title}</span>
                    <span className="truncate text-small text-prose">{book.fresh === 1 ? '1 neues Kapitel' : `${book.fresh} neue Kapitel`}</span>
                  </span>
                  <span aria-label="ungelesen" className="size-[9px] shrink-0 rounded-pill bg-ink" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {entries.length > 0 ? (
        <div className="flex flex-wrap gap-[8px] border-t border-line pt-[14px]">
          {readCount > 0 ? (
            <Button size="sm" variant="quiet" onClick={() => dropReadNew(stands)}>
              Gelesene aus der Liste nehmen
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => clearNewChapters()}>
            Liste leeren
          </Button>
        </div>
      ) : null}

      <details className="group border-t border-line pt-[12px]">
        <summary className="press flex cursor-pointer list-none items-center justify-between gap-[10px] text-small font-semibold text-ink">
          Wie gesucht und geladen wird
          <span aria-hidden className="text-prose transition-transform duration-[var(--dur-base)] group-open:rotate-180">⌄</span>
        </summary>
        <div className="flex flex-col gap-[10px] pt-[12px]" aria-label="Wie gesucht wird">
          <Toggle label="Beim Öffnen von „Lesen“ suchen" hint="Die Bibliothek steht sofort, der Ordner wird dahinter neu gelesen." checked={settings.onOpen} onChange={(onOpen) => setNewChapterSettings({ onOpen })} />
          <Toggle label="Nur Serien, die ich lese" hint="Fertige und abgebrochene Serien zählen nicht als neu." checked={settings.onlyFollowed} onChange={(onlyFollowed) => setNewChapterSettings({ onlyFollowed })} />
          {quellen ? (
            <>
              <Toggle
                label="Auch gemerkte Titel in „Quellen“ fragen"
                hint="„Jetzt suchen“ fragt dann jede Quelle nach neuen Kapiteln — dauert länger."
                checked={settings.sources}
                onChange={(sources) => setNewChapterSettings({ sources })}
              />
              <Toggle
                label="Neue Kapitel von selbst laden"
                hint="Wie Mihon: was eine Quelle neu nennt, kommt in die Schlange und wird abgelegt, wie unter „Speichern“ gewählt."
                checked={settings.autoDownload}
                onChange={(autoDownload) => setNewChapterSettings({ autoDownload })}
              />
            </>
          ) : null}
        </div>
      </details>
    </div>
  )
}
