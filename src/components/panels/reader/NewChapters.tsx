/**
 * „Neue Kapitel“ (1.3.1): a list of what came in, by series, newest first —
 * found by „Neue Kapitel suchen“ or when „Lesen“ reads its place again — with
 * „Lesen“ on each chapter. In the Android app the kept titles of „Quellen“
 * with new chapters stand below. How it looks for new chapters is set here
 * too (when, which series).
 */

import { chapterLabel, currentStandPrefix, isFinished, seriesKey, type ReadStand, type Series } from '../../../lib/manga'
import { clearNewChapters, dropReadNew, setNewChapterSettings, useNewChapters, type NewChapter } from '../../../lib/newChapters'
import { useBookCheck, useBooks, type QBook } from '../../../lib/quellenLibrary'
import { Button, Toggle } from '../../ui/primitives'

function when(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60_000)
  if (minutes < 1) return 'gerade eben'
  if (minutes < 60) return `vor ${minutes} Min.`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `vor ${hours} Std.`
  return new Date(at).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })
}

export function NewChaptersDialog({
  entries,
  series,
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
  const books = useBooks((state) => state.books).filter((book) => (book.fresh ?? 0) > 0)
  const checking = useBookCheck()
  const byKey = new Map(series.map((entry) => [seriesKey(entry.title), entry]))

  // By series, the series with the newest find first; inside, the chapter with the highest number first.
  const groups = new Map<string, NewChapter[]>()
  for (const entry of entries) groups.set(seriesKey(entry.series), [...(groups.get(seriesKey(entry.series)) ?? []), entry])
  const ordered = [...groups.values()].sort((a, b) => Math.max(...b.map((e) => e.at)) - Math.max(...a.map((e) => e.at)))
  const readCount = entries.filter((entry) => isFinished(stands[currentStandPrefix() + entry.key])).length

  return (
    <div className="flex flex-col gap-[20px]" data-new-chapters-list>
      <div className="flex flex-wrap items-center gap-[10px]">
        <Button size="sm" onClick={onSearch} disabled={refreshing || Boolean(checking)}>
          {refreshing || checking ? 'Sucht …' : 'Jetzt suchen'}
        </Button>
        <span className="text-small text-prose">
          {refreshing ? 'Liest den Ordner neu — die Bibliothek bleibt dabei offen.' : lastCheck ? `Zuletzt gesucht ${when(lastCheck)}.` : 'Gesucht wird beim Öffnen von „Lesen“ und auf Knopfdruck.'}
        </span>
      </div>

      {ordered.length === 0 && books.length === 0 ? (
        <p className="m-0 max-w-[48ch] text-body text-prose">Keine neuen Kapitel. Was dazukommt — etwa was die App in „Sondra/Lesen“ lädt —, steht hier, bis Sie es gelesen haben.</p>
      ) : null}

      {ordered.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-[18px] p-0">
          {ordered.map((group) => {
            const entry = byKey.get(seriesKey(group[0].series))
            const unread = group.filter((item) => !isFinished(stands[currentStandPrefix() + item.key])).length
            return (
              <li key={group[0].series} className="flex max-w-none flex-col gap-[8px] border-t border-line pt-[14px]">
                <div className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[4px]">
                  {entry ? (
                    <button type="button" onClick={() => onSeries(entry)} className="press min-w-0 truncate text-left text-subheading text-ink hover:underline">
                      {named(entry)}
                    </button>
                  ) : (
                    <span className="min-w-0 truncate text-subheading text-ink">{group[0].series}</span>
                  )}
                  <span className="value text-small text-prose">
                    {unread > 0 ? `${unread} ungelesen` : 'alles gelesen'} · {when(Math.max(...group.map((item) => item.at)))}
                  </span>
                </div>
                <ul className="m-0 flex list-none flex-col gap-[2px] p-0">
                  {[...group]
                    .sort((a, b) => (b.number ?? 0) - (a.number ?? 0))
                    .map((item) => {
                      const index = entry ? entry.chapters.findIndex((chapter) => seriesKey(chapter.title) === seriesKey(item.chapter)) : -1
                      const done = isFinished(stands[currentStandPrefix() + item.key])
                      const label = index >= 0 && entry ? chapterLabel(entry.chapters[index], index).label : item.chapter
                      return (
                        <li key={item.key} className="flex max-w-none items-center gap-[10px] rounded-nav px-[8px] py-[6px] hover:bg-panel-soft">
                          <span aria-hidden className={`size-[8px] shrink-0 rounded-pill ${done ? 'ring-1 ring-inset ring-rule' : 'bg-ink'}`} />
                          <span className={`min-w-0 flex-1 truncate text-body ${done ? 'text-prose' : 'font-semibold text-ink'}`}>{label}</span>
                          {done ? <span className="text-small text-prose">gelesen</span> : null}
                          {entry && index >= 0 ? (
                            <Button size="sm" variant={done ? 'ghost' : 'quiet'} onClick={() => onRead(entry, index)}>
                              Lesen
                            </Button>
                          ) : (
                            <span className="text-small text-muted">nicht mehr da</span>
                          )}
                        </li>
                      )
                    })}
                </ul>
              </li>
            )
          })}
        </ul>
      ) : null}

      {quellen && books.length > 0 ? (
        <section className="flex flex-col gap-[8px] border-t border-line pt-[14px]">
          <h3 className="text-subheading text-ink">In „Quellen“ gemerkt</h3>
          <ul className="m-0 flex list-none flex-col gap-[2px] p-0">
            {books.map((book) => (
              <li key={`${book.source}|${book.url}`} className="flex max-w-none items-center gap-[10px] rounded-nav px-[8px] py-[6px] hover:bg-panel-soft">
                <span aria-hidden className="size-[8px] shrink-0 rounded-pill bg-ink" />
                <span className="min-w-0 flex-1 truncate text-body font-semibold text-ink">{book.title}</span>
                <span className="value text-small text-prose">{book.fresh} neu</span>
                {onBook ? (
                  <Button size="sm" variant="quiet" onClick={() => onBook(book)}>
                    Öffnen
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {entries.length > 0 ? (
        <div className="flex flex-wrap gap-[8px]">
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

      <section className="flex flex-col gap-[10px] border-t border-line pt-[14px]" aria-label="Wie gesucht wird">
        <h3 className="text-subheading text-ink">Wie gesucht wird</h3>
        <Toggle label="Beim Öffnen von „Lesen“ suchen" hint="Die Bibliothek steht sofort, der Ordner wird dahinter neu gelesen." checked={settings.onOpen} onChange={(onOpen) => setNewChapterSettings({ onOpen })} />
        <Toggle
          label="Nur Serien, die ich lese"
          hint="Fertige und abgebrochene Serien zählen nicht als neu."
          checked={settings.onlyFollowed}
          onChange={(onlyFollowed) => setNewChapterSettings({ onlyFollowed })}
        />
        {quellen ? (
          <Toggle
            label="Auch gemerkte Titel in „Quellen“ fragen"
            hint="„Jetzt suchen“ fragt dann jede Quelle nach neuen Kapiteln — dauert länger."
            checked={settings.sources}
            onChange={(sources) => setNewChapterSettings({ sources })}
          />
        ) : null}
      </section>
    </div>
  )
}
