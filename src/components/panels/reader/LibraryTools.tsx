/**
 * What „Mehr“ in the library opens, as the Merkliste has it: the log of
 * chapters read, a few numbers, a dice for what to read next, and a backup
 * file of places and settings. Each is the body of a dialog.
 */

import { saveBytes } from '../../../lib/download'
import { useMemo, useRef, useState } from 'react'

import { chapterLabel, nextChapter, seriesKey, standKey, unreadCount, type ReadStand, type Series } from '../../../lib/manga'
import { BackupFileError, exportBackup, importBackup, readingLog, readingStats } from '../../../lib/mangaLog'
import { displayName, statusFor, useSeriesPrefs } from '../../../lib/mangaSeries'
import { Button } from '../../ui/primitives'
import { whenLabel } from '../merklisteShared'

type Stands = Record<string, ReadStand>

const day = (at: number) => new Date(at).toLocaleDateString('de-CH', { day: 'numeric', month: 'numeric', year: '2-digit' })

/** The chapters read, newest first, each with its day. A click opens the series. */
export function ReadingLog({ series, stands, onOpen }: { series: Series[]; stands: Stands; onOpen: (series: Series) => void }) {
  const prefs = useSeriesPrefs((state) => state.map)
  const events = useMemo(() => readingLog(series, stands, 100), [series, stands])
  if (events.length === 0) {
    return <p className="m-0 text-small leading-[1.55] text-prose">Noch nichts im Verlauf. Er füllt sich, wenn Sie Kapitel bis zur letzten Seite lesen — von Hand Markiertes und aus Mihon Übernommenes hat keinen Tag.</p>
  }
  return (
    <ul className="m-0 flex max-w-none list-none flex-col p-0">
      {events.map((event) => {
        const one = series.find((entry) => entry.title === event.series)
        return (
          <li key={`${event.series}|${event.chapter}|${event.at}`} className="max-w-none border-b border-line">
            <button type="button" disabled={!one} onClick={() => one && onOpen(one)} className="press flex w-full min-w-0 items-baseline gap-[12px] px-[4px] py-[9px] text-left text-small hover:bg-panel-soft">
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium text-ink">{displayName(event.series, prefs[seriesKey(event.series)] ?? {})}</span>
                <span className="text-prose"> · {event.chapter}</span>
              </span>
              <span className="value shrink-0 text-micro text-muted" title={day(event.at)}>
                {whenLabel(event.at)}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** A few numbers: what is here, what was read, and when. */
export function ReadingNumbers({ series, stands }: { series: Series[]; stands: Stands }) {
  const stats = useMemo(() => readingStats(series, stands), [series, stands])
  const prefs = useSeriesPrefs((state) => state.map)
  const rows: [string, string][] = [
    ['Serien', String(stats.series)],
    ['Kapitel', stats.chapters.toLocaleString('de-DE')],
    ['Gelesen', `${stats.read.toLocaleString('de-DE')} (${stats.chapters ? Math.round((stats.read / stats.chapters) * 100) : 0} %)`],
    ['In den letzten 7 Tagen', String(stats.week)],
    ['In diesem Monat', String(stats.month)],
    ['In diesem Jahr', String(stats.year)],
  ]
  return (
    <div className="flex flex-col gap-[16px]">
      <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-[24px] gap-y-[8px] text-body">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-prose">{label}</dt>
            <dd className="value m-0 text-right font-semibold text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {stats.top.length > 0 ? (
        <div className="flex flex-col gap-[6px] border-t border-line pt-[12px]">
          <span className="text-small font-semibold text-ink">Am meisten in den letzten 30 Tagen</span>
          <ol className="m-0 flex max-w-none list-none flex-col gap-[4px] p-0 text-small text-prose">
            {stats.top.map((entry) => (
              <li key={entry.series} className="flex max-w-none justify-between gap-[12px]">
                <span className="truncate">{displayName(entry.series, prefs[seriesKey(entry.series)] ?? {})}</span>
                <span className="value shrink-0 text-muted">{entry.chapters}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <p className="m-0 text-micro leading-[1.5] text-muted">Gezählt wird, was bis zur letzten Seite gelesen wurde und einen Tag hat. Von Hand Markiertes und aus Mihon Übernommenes zählt als gelesen, aber in keinem Zeitraum.</p>
    </div>
  )
}

/** The dice: a series to read next, among those begun or put off. */
export function ReadingDice({ series, stands, onRead }: { series: Series[]; stands: Stands; onRead: (series: Series, index: number) => void }) {
  const prefs = useSeriesPrefs((state) => state.map)
  const pool = useMemo(
    () =>
      series.filter((one) => {
        const mine = prefs[seriesKey(one.title)] ?? {}
        const unread = unreadCount(one, stands)
        const status = statusFor(mine, unread, one.chapters.length, one.chapters.some((chapter) => stands[standKey(one.title, chapter.title)]))
        return unread > 0 && (status === 'reading' || status === 'later')
      }),
    [series, stands, prefs],
  )
  const [pick, setPick] = useState(() => (pool.length ? Math.floor(Math.random() * pool.length) : -1))
  if (pool.length === 0) return <p className="m-0 text-small leading-[1.55] text-prose">Nichts zum Würfeln: Es gibt keine Serie mit ungelesenen Kapiteln, die am Lesen oder auf „Später“ steht.</p>
  const one = pool[Math.min(pick, pool.length - 1)]
  const next = nextChapter(one, stands)
  const index = next ? one.chapters.indexOf(next) : 0
  const mine = prefs[seriesKey(one.title)] ?? {}
  return (
    <div className="flex flex-col gap-[14px]">
      <div className="flex flex-col gap-[2px]">
        <span className="text-subheading font-semibold text-ink">{displayName(one.title, mine)}</span>
        <span className="text-small text-prose">
          {next ? chapterLabel(next, index).label : ''} · {unreadCount(one, stands)} ungelesen{one.source ? ` · ${one.source}` : ''}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-[8px]">
        <Button onClick={() => onRead(one, index)}>Lesen: {next ? chapterLabel(next, index).label : ''}</Button>
        <Button variant="quiet" disabled={pool.length < 2} onClick={() => setPick((current) => (current + 1 + Math.floor(Math.random() * (pool.length - 1))) % pool.length)}>
          Nochmal würfeln
        </Button>
      </div>
    </div>
  )
}

/** The backup: places and settings to a file, and back from one. What is here stays. */
export function BackupTools({ onImported }: { onImported: () => void }) {
  const picker = useRef<HTMLInputElement>(null)
  const [note, setNote] = useState<{ ok: boolean; text: string; undo?: () => void } | null>(null)
  const save = () => {
    saveBytes(exportBackup(), `Sondra-${new Date().toISOString().slice(0, 10)}.sqlite`, 'application/vnd.sqlite3')
    setNote({ ok: true, text: 'Die Sicherung ist gespeichert — eine SQLite-Datenbank mit „Lesen“ und der Merkliste.' })
  }
  const load = async (file: File) => {
    try {
      const result = importBackup(new Uint8Array(await file.arrayBuffer()))
      onImported()
      setNote(
        result.stands === 0 && result.series === 0
          ? { ok: true, text: 'Alles aus dieser Sicherung ist schon da.' }
          : {
              ok: true,
              text: `${result.stands} gelesene Stände und ${result.series} Serieneinstellungen kamen dazu (was hier neuer war, blieb).`,
              undo: () => {
                result.undo()
                onImported()
                setNote({ ok: true, text: 'Zurückgenommen — alles wie vor dem Einlesen.' })
              },
            },
      )
    } catch (error) {
      setNote({ ok: false, text: error instanceof BackupFileError ? 'Das ist keine Sicherung von „Lesen“.' : 'Die Datei liess sich nicht lesen.' })
    }
  }
  return (
    <div className="flex flex-col gap-[14px]">
      <p className="m-0 max-w-[60ch] text-small leading-[1.55] text-prose">
        Alles, was Sie hier eingestellt und gelesen haben — Stände, Bewertungen, Notizen, Schlagwörter, eigene Cover und Ansichten — in eine Datei, zum Aufheben oder für ein anderes Gerät. Beim Einlesen wird zusammengeführt wie in der Merkliste: je Stand und Serie gewinnt die spätere Änderung, was nur eine Seite hat, bleibt — und es lässt sich zurücknehmen. Die Datei ist eine SQLite-Datenbank (wie die der Merkliste); ältere Sicherungen als JSON lassen sich weiter einlesen. Sie verlässt dieses Gerät nur, wenn Sie sie selbst weitergeben.
      </p>
      <div className="flex flex-wrap items-center gap-[8px]">
        <Button onClick={save}>Sicherung speichern</Button>
        <input ref={picker} type="file" accept=".sqlite,.sqlite3,.db,.json,application/vnd.sqlite3,application/x-sqlite3,application/json" className="hidden" aria-hidden tabIndex={-1} onChange={(event) => (event.target.files?.[0] && void load(event.target.files[0]), (event.target.value = ''))} />
        <Button variant="quiet" onClick={() => picker.current?.click()}>
          Sicherung einlesen …
        </Button>
      </div>
      {note ? (
        <p role={note.ok ? 'status' : 'alert'} className={`m-0 text-small ${note.ok ? 'text-prose' : 'font-medium text-ink'}`}>
          {note.text}
          {note.undo ? (
            <button type="button" onClick={note.undo} className="press ml-[10px] rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
              Rückgängig
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  )
}
