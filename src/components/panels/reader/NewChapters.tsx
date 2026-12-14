/**
 * „Neue Kapitel“ (1.3.1; nach Mihons „Updates“ in 1.3.3; neu geordnet in 1.3.4: „sehr laggy und suboptimal
 * designed … dass man gesehen hat … gedownloadete Kapitel zählen nicht als neue, eher als neu gedownloadet …
 * neue Kapitel sind die, die innerhalb der Woche rausgekommen sind“). Two parts, as pills:
 * - „Neu“: came out this week, neither read nor downloaded (the count on the button);
 * - „Neu geladen“: downloaded this week (a file in the library, or in the queue), not read yet.
 * One row per series and day — its picture once, its chapters as small buttons — instead of one row per
 * chapter with a picture each (a few hundred covers drawn at once was the lag). „Gesehen“ takes a row (or
 * everything) out of the count; seen rows stand folded below until read. Older than this week stands folded,
 * a page at a time. How it looks for new chapters sits folded at the end.
 */

import { memo, useMemo, useState } from 'react'
import { chapterDay, chapterWhen } from '../../../lib/chapterDates'
import { chapterLabel, currentStandPrefix, isFinished, seriesKey, type MangaRoot, type ReadStand, type Series } from '../../../lib/manga'
import { clearNewChapters, dropReadNew, markNewSeen, setNewChapterSettings, splitNew, useNewChapters, type NewChapter } from '../../../lib/newChapters'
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

/** Whether a chapter of the list is downloaded: found as a file (a folder's read), in the library, or in the queue. */
export function downloadedIn(series: Series[]): (entry: NewChapter) => boolean {
  const have = new Set(series.flatMap((item) => item.chapters.map((chapter) => `${seriesKey(item.title)}\u0000${seriesKey(chapter.title)}`)))
  return (entry) => !entry.book || Boolean(entry.queued) || have.has(`${seriesKey(entry.series)}\u0000${seriesKey(entry.chapter)}`)
}

/** One series on one day: the row of the list. */
interface Group {
  id: string
  day: string
  series: string
  items: NewChapter[]
  seen: boolean
}

function groupsOf(entries: NewChapter[], dateOf: (entry: NewChapter) => number): Group[] {
  const groups: Group[] = []
  const byId = new Map<string, Group>()
  for (const entry of [...entries].sort((a, b) => dateOf(b) - dateOf(a) || (b.number ?? 0) - (a.number ?? 0))) {
    const day = chapterDay(dateOf(entry))
    const id = `${day}|${seriesKey(entry.series)}|${entry.seen ? 's' : 'n'}`
    const known = byId.get(id)
    if (known) known.items.push(entry)
    else {
      const group = { id, day, series: entry.series, items: [entry], seen: Boolean(entry.seen) }
      byId.set(id, group)
      groups.push(group)
    }
  }
  for (const group of groups) group.items.sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
  return groups
}

const GroupRow = memo(function GroupRow({
  group,
  owner,
  root,
  label,
  name,
  when,
  state,
  onChapter,
  onSeries,
  onSeen,
}: {
  group: Group
  owner: Series | undefined
  root: MangaRoot | null
  label: (entry: NewChapter) => string
  name: string
  when: string
  state: string | null
  onChapter: (entry: NewChapter) => (() => void) | null
  onSeries: (() => void) | null
  onSeen: (() => void) | null
}) {
  const [all, setAll] = useState(false)
  const shown = all ? group.items : group.items.slice(0, 6)
  const book = group.items.find((entry) => entry.book)?.book
  return (
    <li className={`flex max-w-none items-start gap-[12px] rounded-card px-[6px] py-[8px] ${group.seen ? 'opacity-60' : ''}`} data-new-group={group.seen ? 'seen' : 'unseen'}>
      <button type="button" onClick={onSeries ?? undefined} disabled={!onSeries} tabIndex={-1} aria-hidden className="press shrink-0 disabled:cursor-default">
        {owner && root ? <SeriesThumb root={root} series={owner} /> : book ? <BookThumb book={book} title={group.series} /> : <span className="block w-[46px] rounded-[8px] bg-panel-mid" style={{ aspectRatio: '5 / 7' }} />}
      </button>
      <span className="flex min-w-0 flex-1 flex-col gap-[6px]">
        <span className="flex min-w-0 items-baseline gap-[8px]">
          <button type="button" onClick={onSeries ?? undefined} disabled={!onSeries} className={`press min-w-0 truncate text-left text-body leading-snug text-ink hover:underline disabled:no-underline ${group.seen ? '' : 'font-semibold'}`}>
            {name}
          </button>
          {!group.seen ? <span aria-label="ungesehen" className="size-[8px] shrink-0 rounded-pill bg-ink" /> : null}
        </span>
        <span className="text-small text-prose">
          {group.items.length === 1 ? '1 Kapitel' : `${group.items.length} Kapitel`} · {when}
          {state ? ` · ${state}` : ''}
        </span>
        <span className="flex flex-wrap gap-[6px]">
          {shown.map((entry) => {
            const go = onChapter(entry)
            return (
              <button
                key={entry.key}
                type="button"
                onClick={go ?? undefined}
                disabled={!go}
                data-new-chapter="unread"
                title={entry.date ? `Erschienen ${chapterWhen(entry.date)}` : `Gefunden ${chapterWhen(entry.at)}`}
                className="press rounded-pill bg-panel-soft px-[10px] py-[3px] text-small font-medium text-ink ring-1 ring-inset ring-line hover:bg-panel-mid disabled:cursor-default disabled:opacity-70"
              >
                {label(entry)}
              </button>
            )
          })}
          {group.items.length > shown.length ? (
            <button type="button" onClick={() => setAll(true)} className="press rounded-pill px-[8px] py-[3px] text-small text-prose hover:text-ink">
              + {group.items.length - shown.length}
            </button>
          ) : null}
        </span>
      </span>
      {onSeen ? (
        <button
          type="button"
          onClick={onSeen}
          aria-label={`${name}: als gesehen markieren`}
          title="Gesehen — zählt nicht mehr als neu"
          data-new-seen
          className="press grid size-[36px] shrink-0 place-items-center rounded-pill text-prose ring-1 ring-inset ring-line hover:bg-panel-soft hover:text-ink"
        >
          <svg viewBox="0 0 16 16" aria-hidden className="size-[16px]" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z" />
            <path d="M6.3 8.1l1.2 1.2 2.3-2.5" />
          </svg>
        </button>
      ) : null}
    </li>
  )
})

/** How many groups of older entries are drawn at once. */
const OLDER_PAGE = 30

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
  const byKey = useMemo(() => new Map(series.map((entry) => [seriesKey(entry.title), entry])), [series])
  const downloaded = useMemo(() => downloadedIn(series), [series])
  const { fresh, loaded, older } = useMemo(() => splitNew(entries, stands, downloaded), [entries, stands, downloaded])
  const listed = new Set(entries.map((entry) => seriesKey(entry.series)))
  // Kept titles with something new that the list itself does not name (found before 1.3.3, or by an older round).
  const books = allBooks.filter((book) => (book.fresh ?? 0) > 0 && !listed.has(seriesKey(book.title)))
  const done = (entry: NewChapter) => isFinished(stands[currentStandPrefix() + entry.key])
  const readCount = entries.filter(done).length
  const freshUnseen = fresh.filter((entry) => !entry.seen).length
  const loadedUnseen = loaded.filter((entry) => !entry.seen).length
  const [part, setPart] = useState<'fresh' | 'loaded'>(() => (freshUnseen === 0 && loadedUnseen > 0 ? 'loaded' : 'fresh'))
  const [olderShown, setOlderShown] = useState(OLDER_PAGE)
  // What „Alle neuen laden“ would take: from a source, not read, not loaded, not in the queue yet.
  // Whatever its date: „Alle neuen laden“ takes everything new that is not loaded, also from before this week.
  const loadable = [...fresh, ...older].filter((entry) => entry.book && !downloaded(entry)).length + books.reduce((sum, book) => sum + (book.fresh ?? 0), 0)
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

  const current = part === 'fresh' ? fresh : loaded
  // Fresh ones by the day they came out; loaded ones by the day they came in.
  const dateOf = part === 'fresh' ? (entry: NewChapter) => entry.date ?? entry.at : (entry: NewChapter) => entry.at
  const unseenGroups = useMemo(() => groupsOf(current.filter((entry) => !entry.seen), dateOf), [current, part]) // eslint-disable-line react-hooks/exhaustive-deps
  const seenGroups = useMemo(() => groupsOf(current.filter((entry) => entry.seen), dateOf), [current, part]) // eslint-disable-line react-hooks/exhaustive-deps
  const olderGroups = useMemo(() => groupsOf(older, (entry) => entry.date ?? entry.at), [older])

  const chapterOf = (entry: NewChapter) => {
    const owner = byKey.get(seriesKey(entry.series))
    const index = owner ? owner.chapters.findIndex((chapter) => seriesKey(chapter.title) === seriesKey(entry.chapter)) : -1
    return { owner, index }
  }
  const openChapter = (entry: NewChapter) => {
    const { owner, index } = chapterOf(entry)
    if (owner && index >= 0) return () => onRead(owner, index)
    const book = entry.book ? allBooks.find((item) => item.source === entry.book?.source && item.url === entry.book?.url) : undefined
    if (book && onBook) return () => onBook(book)
    if (owner) return () => onSeries(owner)
    return null
  }
  const label = (entry: NewChapter) => {
    const { owner, index } = chapterOf(entry)
    return owner && index >= 0 ? chapterLabel(owner.chapters[index], index).label : entry.number !== null ? `Kapitel ${entry.number}` : entry.chapter
  }
  const row = (group: Group, seenAction: boolean) => {
    const owner = byKey.get(seriesKey(group.series))
    const first = group.items[0]
    const book = first.book ? allBooks.find((item) => item.source === first.book?.source && item.url === first.book?.url) : undefined
    const series = owner ? () => onSeries(owner) : book && onBook ? () => onBook(book) : null
    const when = part === 'fresh' || !seenAction ? (first.date ? `erschienen ${lower(group.day)}` : `gefunden ${lower(group.day)}`) : `geladen ${lower(group.day)}`
    const state = group.items.every((entry) => entry.queued && !(chapterOf(entry).index >= 0)) ? 'wird geladen' : part === 'fresh' && first.book ? 'online' : null
    return (
      <GroupRow
        key={group.id}
        group={group}
        owner={owner}
        root={root}
        label={label}
        name={owner ? named(owner) : group.series}
        when={when}
        state={state}
        onChapter={openChapter}
        onSeries={series}
        onSeen={seenAction && !group.seen ? () => markNewSeen(group.items.map((entry) => entry.key)) : null}
      />
    )
  }
  const daysOf = (groups: Group[]) => {
    const days: { day: string; groups: Group[] }[] = []
    for (const group of groups) {
      const last = days[days.length - 1]
      if (last?.day === group.day) last.groups.push(group)
      else days.push({ day: group.day, groups: [group] })
    }
    return days
  }
  const pill = (value: 'fresh' | 'loaded', text: string, count: number) => (
    <button
      type="button"
      role="radio"
      aria-checked={part === value}
      onClick={() => setPart(value)}
      data-new-part={value}
      className={`press inline-flex items-center gap-[8px] rounded-pill px-[14px] py-[6px] text-small ${part === value ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft font-medium text-prose ring-1 ring-inset ring-line hover:text-ink'}`}
    >
      {text}
      <span className={`value rounded-pill px-[6px] text-micro ${part === value ? 'bg-on-ink/20' : 'bg-panel-mid text-ink'}`}>{count}</span>
    </button>
  )

  return (
    <div className="flex flex-col gap-[16px]" data-new-chapters-list>
      <div className="flex flex-wrap items-center justify-between gap-[10px]">
        <span role="radiogroup" aria-label="Was gezeigt wird" className="flex flex-wrap gap-[6px]">
          {pill('fresh', 'Neu', freshUnseen)}
          {pill('loaded', 'Neu geladen', loadedUnseen)}
        </span>
        <span className="flex flex-wrap gap-[8px]">
          {quellen && part === 'fresh' && (loadable > 0 || loading) ? (
            <Button size="sm" onClick={() => void loadAll()} disabled={Boolean(loading)} data-load-all-new>
              {loading ? (loading.total > 0 ? `Lädt … ${loading.done} von ${loading.total}` : 'Lädt …') : 'Alle neuen laden'}
            </Button>
          ) : null}
          <Button size="sm" variant="quiet" onClick={onSearch} disabled={refreshing || Boolean(checking)}>
            {refreshing || checking ? 'Sucht …' : 'Jetzt suchen'}
          </Button>
        </span>
      </div>
      <p className="m-0 -mt-[6px] text-small text-prose">
        {refreshing ? 'Liest neu — die Bibliothek bleibt offen.' : checking ? `Fragt die Quellen … ${checking.done} von ${checking.total}` : lastCheck ? `Zuletzt gesucht ${when(lastCheck)}` : 'Gesucht wird beim Öffnen von „Lesen“.'}
        {' · '}
        {part === 'fresh' ? 'Diese Woche erschienen, noch nicht gelesen und nicht geladen.' : 'Diese Woche geladen und noch nicht gelesen.'}
      </p>
      {loadNote ? (
        <p className="m-0 text-small text-prose" role="status" data-load-all-note>
          {loadNote}
        </p>
      ) : null}

      {unseenGroups.length === 0 && seenGroups.length === 0 && (part === 'loaded' || books.length === 0) ? (
        <div className="flex flex-col items-start gap-[6px] rounded-card bg-panel-soft px-[18px] py-[20px]">
          <p className="m-0 text-body font-semibold text-ink">{part === 'fresh' ? 'Diese Woche nichts Neues' : 'Diese Woche nichts geladen'}</p>
          <p className="m-0 max-w-[46ch] text-small text-prose">
            {part === 'fresh'
              ? 'Was eine Quelle diese Woche neu nennt und Sie weder gelesen noch geladen haben, steht hier.'
              : 'Was diese Woche dazukam — etwa was die App in „Sondra/Lesen“ lädt —, steht hier, bis Sie es gelesen haben.'}
          </p>
        </div>
      ) : null}

      {unseenGroups.length > 1 ? (
        <div className="-mb-[4px] flex justify-end">
          <Button size="sm" variant="ghost" onClick={() => markNewSeen(current.filter((entry) => !entry.seen).map((entry) => entry.key))} data-new-seen-all>
            Alle als gesehen markieren
          </Button>
        </div>
      ) : null}

      {daysOf(unseenGroups).map(({ day, groups }) => (
        <section key={day} className="flex flex-col gap-[2px]" aria-label={day}>
          <h3 className="m-0 flex items-baseline justify-between gap-[10px] border-b border-line px-[4px] pb-[4px] text-small font-semibold text-prose">
            <span>{day}</span>
            <span className="value font-normal">{groups.reduce((sum, group) => sum + group.items.length, 0)} Kapitel</span>
          </h3>
          <ul className="m-0 flex list-none flex-col p-0">{groups.map((group) => row(group, true))}</ul>
        </section>
      ))}

      {part === 'fresh' && quellen && books.length > 0 ? (
        <section className="flex flex-col gap-[4px]" aria-label="In „Quellen“ gemerkt">
          <h3 className="m-0 border-b border-line px-[4px] pb-[4px] text-small font-semibold text-prose">In „Quellen“ gemerkt</h3>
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

      {seenGroups.length > 0 ? (
        <details className="group border-t border-line pt-[10px]" data-new-seen-list>
          <summary className="press flex cursor-pointer list-none items-center justify-between gap-[10px] text-small font-semibold text-prose">
            Gesehen ({seenGroups.reduce((sum, group) => sum + group.items.length, 0)})
            <span aria-hidden className="transition-transform duration-[var(--dur-base)] group-open:rotate-180">⌄</span>
          </summary>
          <ul className="m-0 mt-[6px] flex list-none flex-col p-0">{seenGroups.map((group) => row(group, false))}</ul>
          <Button size="sm" variant="ghost" onClick={() => markNewSeen(current.filter((entry) => entry.seen).map((entry) => entry.key), false)}>
            Wieder als neu zeigen
          </Button>
        </details>
      ) : null}

      {olderGroups.length > 0 ? (
        <details className="group border-t border-line pt-[10px]">
          <summary className="press flex cursor-pointer list-none items-center justify-between gap-[10px] text-small font-semibold text-prose">
            Vor dieser Woche ({older.length})
            <span aria-hidden className="transition-transform duration-[var(--dur-base)] group-open:rotate-180">⌄</span>
          </summary>
          <ul className="m-0 mt-[6px] flex list-none flex-col p-0">{olderGroups.slice(0, olderShown).map((group) => row(group, false))}</ul>
          {olderGroups.length > olderShown ? (
            <Button size="sm" variant="quiet" onClick={() => setOlderShown((count) => count + OLDER_PAGE)}>
              Weitere zeigen
            </Button>
          ) : null}
        </details>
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
