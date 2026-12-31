/**
 * „Kalender“: the week, at a glance. The series that come out on a day (with
 * optional release window, hiatus break and return date), imported release
 * calendars (AniWorld, SerienStream, AniList, LiveChart, .ics), and the
 * person's own entries, each with a date, a time, a repeat and a reminder.
 *
 * Seven columns on a desk, one list of days on a phone — the same entries, the
 * same click: a day opens a new entry, an entry opens itself. Nothing is
 * boxed but the entries; days are told apart by a line and the air between.
 */

import { useMerkView } from '../../lib/profiles'
import { useEffect, useMemo, useState } from 'react'

import {
  addDays,
  dayHeading,
  dayLong,
  deleteEvent,
  isTime,
  itemsOn,
  REMIND_OPTIONS,
  REPEAT_OPTIONS,
  saveEvent,
  todayYmd,
  useCalendar,
  weekDates,
  weekLabel,
  weekStart,
  WEEKDAYS_LONG,
  type CalEvent,
  type DayItem,
  type Repeat,
} from '../../lib/calendar'
import {
  CALENDAR_FEED_PRESETS,
  DEFAULT_FEED_FIELDS,
  deleteCalendarFeed,
  feedMatchesOn,
  fetchCalendarFeedPreview,
  formatFeedEntrySubtitle,
  matchesFeedFilter,
  normalizeSeriesMatchKey,
  refreshAllCalendarFeeds,
  saveCalendarFeed,
  useCalendarFeeds,
  type CalendarFeed,
  type CalendarFeedEntry,
  type CalendarFeedFields,
  type CalendarFeedMode,
  type CalendarFeedPreview,
  type FeedDayMatch,
} from '../../lib/calendarFeeds'
import { positionLabel, episodeKindOf } from '../../lib/merkRows'
import {
  ACTIVE_AIRING_STATUSES,
  createMerkItem,
  merkItems,
  noteMerkAdded,
  requestLookup,
  requestOpenSeries,
  setMerkItems,
  updateMerkItem,
  urlsMatchSeries,
  type Airing,
  type SavedLinkItem,
} from '../../lib/merkliste'
import { useSession } from '../../state/store'
import { ChoiceRow } from '../editor/EditorShell'
import { requestNotificationPermission } from '../../lib/notifications'
import { PushSettingsLink } from '../PushSettings'
import { Button, Dialog, Field, Reveal, Select, TextInput } from '../ui/primitives'
import { EmptyState, ToolHead } from '../PageHead'
import { ShapeMark } from '../ShapeArt'
import { driveLinked, useDrive } from '../../lib/googleDrive'
import { webLink } from '../../lib/webLink'

/** Ticks each half minute, so „heute“ moves on at midnight with the page open. */
function useToday(): string {
  const [today, setToday] = useState(() => todayYmd())
  useEffect(() => {
    const timer = window.setInterval(() => setToday(todayYmd()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  return today
}

const nextLabel = (item: SavedLinkItem) => positionLabel(item.season, item.episode, episodeKindOf(item.url) ?? 'series')

const FEED_LANGUAGE_OPTIONS: { code: string; label: string }[] = [
  { code: 'ger_dub', label: 'Deutsch' },
  { code: 'ger_sub', label: 'Deutsch Sub' },
  { code: 'eng_sub', label: 'Englisch Sub' },
]

const FEED_FIELD_OPTIONS: { key: keyof CalendarFeedFields; label: string }[] = [
  { key: 'time', label: 'Uhrzeit' },
  { key: 'episode', label: 'Staffel & Folge' },
  { key: 'language', label: 'Sprache' },
  { key: 'link', label: 'Link zur Folge' },
]

function formatClockTime(ts: number | undefined): string {
  if (!ts) return ''
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function feedModeSummary(feed: CalendarFeed): string {
  if (feed.mode === 'merkliste') return 'Meine Serien'
  if (feed.mode === 'all') return 'Alle'
  return `${feed.selectedSeries.length} gewählt`
}

function badgeShape(badge: DayItem['badge']): 'burst' | 'cookie5' | 'cookie7' {
  if (badge === 'hiatus') return 'cookie5'
  if (badge === 'return') return 'burst'
  return 'cookie7'
}

/** One entry of a day, a button: the time in the face of things entered, then the name. */
function Entry({ item, series, onOpen }: { item: DayItem; series: SavedLinkItem | undefined; onOpen: () => void }) {
  const isSeries = item.kind === 'series'
  const isFeed = item.kind === 'feed'
  const sub = isSeries ? (series ? nextLabel(series) : '') : isFeed ? (item.subLabel ?? '') : item.note
  return (
    <button
      type="button"
      onClick={onOpen}
      data-calendar-entry={item.kind}
      className="press rise flex w-full min-w-0 flex-col gap-[2px] rounded-nav bg-panel-soft px-[10px] py-[8px] text-left ring-1 ring-inset ring-line transition-colors duration-[var(--dur-fast)] hover:bg-panel-mid"
    >
      <span className="flex min-w-0 items-baseline gap-[8px]">
        {item.time ? (
          <span className="value shrink-0 text-micro text-ink">
            {item.time}
            {item.endTime ? `–${item.endTime}` : ''}
          </span>
        ) : null}
        <span className="min-w-0 truncate text-small font-semibold text-ink" title={item.title}>
          {item.title}
        </span>
      </span>
      {isSeries && item.badge && item.subLabel ? (
        <span className="flex min-w-0 items-center gap-[5px] text-micro font-medium text-ink" title={item.subLabel}>
          <ShapeMark shape={badgeShape(item.badge)} tint="bg-ink" className="size-[8px]" />
          <span className="truncate">{item.subLabel}</span>
        </span>
      ) : null}
      {sub ? (
        <span className="truncate text-micro text-prose" title={sub}>
          {isSeries ? `Nächste: ${sub}` : sub}
        </span>
      ) : null}
      {isFeed && item.feedLabel ? (
        <span className="flex min-w-0 items-center gap-[5px] text-micro text-muted">
          <ShapeMark shape="clover" tint="bg-ink/45" className="size-[7px]" />
          <span className="truncate">{item.feedLabel}</span>
        </span>
      ) : null}
      {item.remind !== undefined || item.repeat === 'weekly' || item.repeat === 'daily' ? (
        <span className="text-micro text-muted">
          {[item.repeat === 'weekly' ? 'jede Woche' : item.repeat === 'daily' ? 'jeden Tag' : null, item.remind !== undefined ? 'mit Erinnerung' : null]
            .filter(Boolean)
            .join(' · ')}
        </span>
      ) : null}
    </button>
  )
}

/* -- The form -------------------------------------------------------------------- */

type Draft =
  | { mode: 'event'; id?: string; title: string; date: string; time: string; endTime: string; repeat: Repeat; remind: string; note: string }
  | {
      mode: 'series'
      id: string
      weekday: number
      time: string
      remind: string
      from: string
      until: string
      returnDate: string
      returnNote: string
    }

const remindValue = (remind: number | undefined) => (remind === undefined ? '' : String(remind))
const remindOf = (value: string) => (value === '' ? undefined : Number(value))

function emptySeriesDraft(id: string): Extract<Draft, { mode: 'series' }> {
  return { mode: 'series', id, weekday: 0, time: '', remind: '', from: '', until: '', returnDate: '', returnNote: '' }
}

function EntryDialog({
  draft,
  onClose,
  series,
  onOpenSeries,
}: {
  draft: Draft | null
  onClose: () => void
  series: SavedLinkItem[]
  onOpenSeries: (id: string) => void
}) {
  const [form, setForm] = useState<Draft | null>(draft)
  const [problem, setProblem] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    setForm(draft)
    setProblem(null)
    setConfirmDelete(false)
  }, [draft])

  if (!form) {
    return (
      <Dialog open={false} onClose={onClose} title="Eintrag" size="md">
        {null}
      </Dialog>
    )
  }

  const isSeries = form.mode === 'series'
  const editing = (form.mode === 'event' && Boolean(form.id)) || (isSeries && Boolean(series.find((s) => s.id === form.id)?.airing))
  const patch = (next: Partial<Extract<Draft, { mode: 'event' }>> & Partial<Extract<Draft, { mode: 'series' }>>) => setForm({ ...form, ...next } as Draft)

  const switchMode = (mode: 'event' | 'series') => {
    if (mode === form.mode) return
    setProblem(null)
    setForm(
      mode === 'event'
        ? { mode: 'event', title: '', date: todayYmd(), time: '', endTime: '', repeat: 'none', remind: '', note: '' }
        : emptySeriesDraft(series[0]?.id ?? ''),
    )
  }

  const submit = () => {
    if (form.mode === 'event') {
      if (!form.title.trim()) return setProblem('Geben Sie dem Eintrag einen Namen.')
      if (!form.date) return setProblem('Wählen Sie ein Datum.')
      if (form.remind !== '' && !isTime(form.time)) return setProblem('Für eine Erinnerung braucht der Eintrag eine Uhrzeit.')
      if (form.endTime && isTime(form.time) && form.endTime <= form.time) return setProblem('Das Ende liegt vor dem Anfang.')
      const saved = saveEvent({
        id: form.id,
        title: form.title,
        date: form.date,
        time: isTime(form.time) ? form.time : undefined,
        endTime: isTime(form.endTime) ? form.endTime : undefined,
        repeat: form.repeat,
        note: form.note,
        remind: remindOf(form.remind),
      })
      if (!saved) return setProblem('Der Eintrag konnte nicht gespeichert werden.')
      // In a browser the notice needs a yes; the click that saved is the moment to ask.
      if (saved.remind !== undefined) void requestNotificationPermission()
    } else {
      if (!form.id) return setProblem('Wählen Sie eine Serie.')
      if (form.remind !== '' && !isTime(form.time)) return setProblem('Für eine Erinnerung braucht die Serie eine Sendezeit.')
      if (form.from && form.until && form.until < form.from) return setProblem('Das Enddatum vor der Pause liegt vor dem Startdatum.')
      if (form.until && form.returnDate && form.returnDate <= form.until) return setProblem('Das Rückkehrdatum muss nach dem Enddatum vor der Pause liegen.')
      if (remindOf(form.remind) !== undefined) void requestNotificationPermission()
      const airing: Airing = {
        weekday: form.weekday,
        ...(isTime(form.time) ? { time: form.time } : {}),
        ...(remindOf(form.remind) !== undefined ? { remind: remindOf(form.remind) } : {}),
        ...(form.from ? { from: form.from } : {}),
        ...(form.until ? { until: form.until } : {}),
        ...(form.returnDate ? { returnDate: form.returnDate } : {}),
        ...(form.returnNote.trim() ? { returnNote: form.returnNote.trim() } : {}),
      }
      updateMerkItem(form.id, { airing })
    }
    onClose()
  }

  const remove = () => {
    if (form.mode === 'event' && form.id) deleteEvent(form.id)
    if (form.mode === 'series') updateMerkItem(form.id, { airing: undefined })
    onClose()
  }

  return (
    <Dialog open onClose={onClose} title={editing ? 'Eintrag ändern' : 'Neuer Eintrag'} size="md">
      <form
        className="flex flex-col gap-[16px]"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        {!editing ? (
          <ChoiceRow
            value={form.mode}
            options={[
              { value: 'event', label: 'Termin' },
              { value: 'series', label: 'Serie, die jede Woche läuft', title: 'Eine Ihrer Serien mit ihrem Sendetag' },
            ]}
            onChange={switchMode}
          />
        ) : null}

        {form.mode === 'event' ? (
          <div className="grid grid-cols-1 gap-x-[32px] gap-y-[4px] sm:grid-cols-2">
            <Field label="Name" className="sm:col-span-2">
              <TextInput autoFocus autoComplete="off" maxLength={120} value={form.title} onChange={(e) => patch({ title: e.target.value })} />
            </Field>
            <Field label="Datum">
              <TextInput type="date" value={form.date} onChange={(e) => patch({ date: e.target.value })} />
            </Field>
            <Field label="Wiederholen">
              <Select value={form.repeat} onChange={(e) => patch({ repeat: e.target.value as Repeat })}>
                {REPEAT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Uhrzeit (leer: ganztägig)">
              <TextInput type="time" value={form.time} onChange={(e) => patch({ time: e.target.value, ...(e.target.value ? {} : { remind: '', endTime: '' }) })} />
            </Field>
            <Field label="Ende (leer: offen)">
              <TextInput type="time" disabled={!form.time} value={form.endTime} onChange={(e) => patch({ endTime: e.target.value })} />
            </Field>
            <Field label="Erinnerung" hint={form.time ? undefined : 'Dafür braucht der Eintrag eine Uhrzeit.'}>
              <Select disabled={!form.time} value={form.remind} onChange={(e) => patch({ remind: e.target.value })}>
                {REMIND_OPTIONS.map((o) => (
                  <option key={String(o.value)} value={o.value === null ? '' : String(o.value)}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Notiz">
              <TextInput autoComplete="off" maxLength={500} value={form.note} onChange={(e) => patch({ note: e.target.value })} />
            </Field>
          </div>
        ) : (
          <div className="flex flex-col gap-[8px]">
            <div className="grid grid-cols-1 gap-x-[32px] gap-y-[4px] sm:grid-cols-2">
              <Field label="Serie" className="sm:col-span-2" hint={series.length === 0 ? 'Unter „Serien“ steht noch keine.' : 'Sie erscheint jede Woche an diesem Tag, solange sie aktiv ist.'}>
                <Select disabled={editing} value={form.id} onChange={(e) => patch({ id: e.target.value })}>
                  {series.length === 0 ? <option value="">–</option> : null}
                  {series.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Wochentag">
                <Select value={String(form.weekday)} onChange={(e) => patch({ weekday: Number(e.target.value) })}>
                  {WEEKDAYS_LONG.map((name, index) => (
                    <option key={name} value={index}>
                      {name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Sendezeit (leer: unbekannt)">
                <TextInput type="time" value={form.time} onChange={(e) => patch({ time: e.target.value, ...(e.target.value ? {} : { remind: '' }) })} />
              </Field>
              <Field label="Erinnerung" hint={form.time ? undefined : 'Dafür braucht die Serie eine Sendezeit.'} className="sm:col-span-2">
                <Select disabled={!form.time} value={form.remind} onChange={(e) => patch({ remind: e.target.value })}>
                  {REMIND_OPTIONS.map((o) => (
                    <option key={String(o.value)} value={o.value === null ? '' : String(o.value)}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Reveal
              label="Zeitraum & Pause (Hiatus)"
              defaultOpen={Boolean(form.from || form.until || form.returnDate || form.returnNote)}
            >
              <div className="grid grid-cols-1 gap-x-[32px] gap-y-[4px] pt-[6px] sm:grid-cols-2">
                <Field label="Läuft ab">
                  <TextInput type="date" value={form.from} onChange={(e) => patch({ from: e.target.value })} />
                </Field>
                <Field label="Läuft bis (vor Pause)">
                  <TextInput type="date" value={form.until} onChange={(e) => patch({ until: e.target.value })} />
                </Field>
                <Field label="Geht weiter am">
                  <TextInput type="date" value={form.returnDate} onChange={(e) => patch({ returnDate: e.target.value })} />
                </Field>
                <Field label="Hinweis">
                  <TextInput autoComplete="off" maxLength={160} placeholder="z. B. Cour 2 oder Staffel 2" value={form.returnNote} onChange={(e) => patch({ returnNote: e.target.value })} />
                </Field>
              </div>
            </Reveal>
          </div>
        )}

        {problem ? (
          <p role="alert" className="m-0 text-small font-medium leading-[1.5] text-ink">
            <span aria-hidden className="mr-[8px] inline-block size-[8px] rounded-pill align-middle ring-2 ring-inset ring-ink" />
            {problem}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[8px]">
          <Button type="submit" disabled={isSeries && series.length === 0}>
            {editing ? 'Speichern' : 'Eintragen'}
          </Button>
          <Button type="button" variant="quiet" onClick={onClose}>
            Abbrechen
          </Button>
          {editing && form.mode === 'series' ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                onClose()
                onOpenSeries(form.id)
              }}
            >
              Zur Serie
            </Button>
          ) : null}
          {editing ? (
            confirmDelete ? (
              <Button type="button" variant="ghost" onClick={remove}>
                Wirklich {isSeries ? 'aus dem Kalender nehmen' : 'löschen'}?
              </Button>
            ) : (
              <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)}>
                {isSeries ? 'Aus dem Kalender nehmen' : 'Löschen'}
              </Button>
            )
          ) : null}
        </div>
      </form>
    </Dialog>
  )
}

/* -- Release calendar import & filter dialog ------------------------------------- */

function CalendarImportDialog({
  open,
  editingFeed,
  feeds,
  merkliste,
  onClose,
  onSelectEdit,
}: {
  open: boolean
  editingFeed: CalendarFeed | null
  feeds: CalendarFeed[]
  merkliste: SavedLinkItem[]
  onClose: () => void
  onSelectEdit: (feed: CalendarFeed | null) => void
}) {
  const cache = useCalendarFeeds((state) => state.cache)
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<CalendarFeedPreview | null>(null)

  const [label, setLabel] = useState('')
  const [mode, setMode] = useState<CalendarFeedMode>('merkliste')
  const [selectedSeries, setSelectedSeries] = useState<string[]>([])
  const [languages, setLanguages] = useState<string[]>([])
  const [fields, setFields] = useState<CalendarFeedFields>(DEFAULT_FEED_FIELDS)
  const [seriesQuery, setSeriesQuery] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)

  useEffect(() => {
    if (!open) return
    setError(null)
    setSeriesQuery('')
    setConfirmRemove(false)
    if (editingFeed) {
      setUrl(editingFeed.url)
      setLabel(editingFeed.label)
      setMode(editingFeed.mode)
      setSelectedSeries(editingFeed.selectedSeries)
      setLanguages(editingFeed.languages)
      setFields({ ...DEFAULT_FEED_FIELDS, ...editingFeed.fields })
      // Build immediate preview from cached entries while refreshing live in the background
      const cached = cache[editingFeed.id] ?? []
      const map = new Map<string, { key: string; title: string; seriesUrl: string; coverUrl: string; count: number; languages: Set<string> }>()
      for (const e of cached) {
        const key = e.seriesKey || normalizeSeriesMatchKey(e.title)
        if (!map.has(key)) {
          map.set(key, { key, title: e.title, seriesUrl: e.seriesUrl, coverUrl: e.coverUrl, count: 0, languages: new Set() })
        }
        const s = map.get(key)!
        s.count += 1
        if (e.langCode && e.langCode !== 'other') s.languages.add(e.langCode)
      }
      setPreview({
        provider: editingFeed.provider,
        providerLabel: editingFeed.label,
        sourceUrl: editingFeed.url,
        fetchedAt: editingFeed.lastFetchedAt ?? Date.now(),
        entries: cached,
        series: [...map.values()]
          .map((s) => ({ ...s, languages: [...s.languages] }))
          .sort((a, b) => a.title.localeCompare(b.title, 'de')),
      })
      void loadPreview(editingFeed.url, true)
    } else {
      setUrl('')
      setLabel('')
      setMode('merkliste')
      setSelectedSeries([])
      setLanguages([])
      setFields(DEFAULT_FEED_FIELDS)
      setPreview(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingFeed?.id])

  const loadPreview = async (targetUrl: string, keepSettings = false) => {
    const trimmed = targetUrl.trim()
    if (!trimmed) {
      setError('Geben Sie die Adresse eines Release-Kalenders ein.')
      return
    }
    setUrl(trimmed)
    setLoading(true)
    setError(null)
    try {
      const data = await fetchCalendarFeedPreview(trimmed)
      setPreview(data)
      if (!keepSettings) {
        setLabel(data.providerLabel || trimmed)
        setLanguages([])
        setFields(DEFAULT_FEED_FIELDS)
        // Pre-select series matching the user's Merkliste if any match; otherwise default to 'selected' or 'all' cleanly
        const merkMatchedKeys = data.series
          .filter((s) =>
            merkliste.some(
              (m) =>
                (s.seriesUrl && m.url && urlsMatchSeries(m.url, s.seriesUrl)) ||
                normalizeSeriesMatchKey(m.title) === s.key,
            ),
          )
          .map((s) => s.key)
        setSelectedSeries(merkMatchedKeys)
        setMode(merkMatchedKeys.length > 0 ? 'merkliste' : 'selected')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kalender konnte nicht geladen werden.')
    } finally {
      setLoading(false)
    }
  }

  const availableLanguages = useMemo(() => {
    if (!preview) return [] as string[]
    const set = new Set<string>()
    for (const e of preview.entries) {
      if (e.langCode && e.langCode !== 'other') set.add(e.langCode)
    }
    return FEED_LANGUAGE_OPTIONS.filter((opt) => set.has(opt.code)).map((opt) => opt.code)
  }, [preview])

  const filteredSeries = useMemo(() => {
    if (!preview) return []
    const q = seriesQuery.trim().toLowerCase()
    if (!q) return preview.series
    return preview.series.filter((s) => s.title.toLowerCase().includes(q))
  }, [preview, seriesQuery])

  const matchingCount = useMemo(() => {
    if (!preview) return 0
    const candidate = { mode, selectedSeries, languages, enabled: true }
    return preview.entries.filter((entry) => matchesFeedFilter(candidate, entry, merkliste)).length
  }, [preview, mode, selectedSeries, languages, merkliste])

  const toggleSeries = (key: string) => {
    setSelectedSeries((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  }

  const toggleLanguage = (code: string) => {
    setLanguages((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]))
  }

  const selectMerklisteSeries = () => {
    if (!preview) return
    const keys = preview.series
      .filter((s) =>
        merkliste.some(
          (m) =>
            (s.seriesUrl && m.url && urlsMatchSeries(m.url, s.seriesUrl)) ||
            normalizeSeriesMatchKey(m.title) === s.key,
        ),
      )
      .map((s) => s.key)
    setSelectedSeries(keys)
  }

  const handleSave = () => {
    if (!preview) return
    if (mode === 'selected' && selectedSeries.length === 0) {
      setError('Wählen Sie mindestens eine Serie aus oder wechseln Sie auf „Nur meine Serien“ bzw. „Alle“.')
      return
    }
    saveCalendarFeed(
      {
        id: editingFeed?.id,
        url: preview.sourceUrl || url,
        provider: preview.provider,
        label: label.trim() || preview.providerLabel || url,
        mode,
        selectedSeries,
        languages,
        fields,
        enabled: true,
        lastFetchedAt: preview.fetchedAt,
      },
      preview.entries,
    )
    onClose()
  }

  const handleRemove = () => {
    if (!editingFeed) return
    deleteCalendarFeed(editingFeed.id)
    onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} title={editingFeed ? `${editingFeed.label} anpassen` : 'Release-Kalender importieren'} size="lg">
      <div className="flex flex-col gap-[16px]">
        {/* Step 1: URL input + quick provider presets */}
        {!preview || !editingFeed ? (
          <div className="flex flex-col gap-[10px]">
            <form
              className="flex flex-col gap-[8px] sm:flex-row sm:items-end"
              onSubmit={(event) => {
                event.preventDefault()
                void loadPreview(url, Boolean(editingFeed))
              }}
            >
              <Field label="Adresse des Release-Kalenders" className="min-w-0 flex-1">
                <TextInput
                  data-calendar-feed-url
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  placeholder="https://aniworld.to/animekalender"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </Field>
              <Button type="submit" size="sm" data-calendar-feed-fetch disabled={loading} className="shrink-0 sm:mb-[4px]">
                {loading ? 'Lädt…' : 'Laden'}
              </Button>
            </form>

            {!editingFeed ? (
              <div className="flex flex-wrap items-center gap-[6px]">
                <span className="text-micro text-muted">Direkt wählen:</span>
                {CALENDAR_FEED_PRESETS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    disabled={loading}
                    onClick={() => void loadPreview(preset.url)}
                    title={preset.hint}
                    className="press inline-flex items-center gap-[6px] rounded-pill bg-panel-soft px-[10px] py-[4px] text-micro font-medium text-ink ring-1 ring-inset ring-line transition-colors hover:bg-panel-mid"
                  >
                    <ShapeMark shape="clover" tint="bg-ink/50" className="size-[7px]" />
                    {preset.label}
                  </button>
                ))}
              </div>
            ) : null}

            {!preview ? (
              <p className="m-0 text-small leading-[1.5] text-muted">
                Funktioniert mit AniWorld, SerienStream, AniList, LiveChart und .ics-Kalendern. Alle gewählten Daten werden bei jedem Öffnen von Sondra automatisch aktualisiert.
              </p>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="m-0 text-small font-medium leading-[1.5] text-ink">
            <span aria-hidden className="mr-[8px] inline-block size-[8px] rounded-pill align-middle ring-2 ring-inset ring-ink" />
            {error}
          </p>
        ) : null}

        {/* Existing sources overview when starting a fresh import */}
        {!editingFeed && !preview && feeds.length > 0 ? (
          <div className="flex flex-col gap-[8px] border-t border-line pt-[12px]">
            <p className="m-0 text-small font-semibold text-ink">Bereits eingebundene Kalender</p>
            <div className="flex flex-col gap-[6px]">
              {feeds.map((feed) => (
                <div key={feed.id} className="flex flex-wrap items-center justify-between gap-[8px] rounded-nav bg-panel-soft px-[12px] py-[8px] ring-1 ring-inset ring-line">
                  <div className="min-w-0">
                    <p className="m-0 truncate text-small font-semibold text-ink">{feed.label}</p>
                    <p className="m-0 truncate text-micro text-muted">
                      {feedModeSummary(feed)} · {feed.url}
                    </p>
                  </div>
                  <div className="flex items-center gap-[6px]">
                    <Button type="button" size="sm" variant="quiet" onClick={() => onSelectEdit(feed)}>
                      Anpassen
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => deleteCalendarFeed(feed.id)}>
                      Entfernen
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* Step 2: Choose what data from the fetched calendar to show */}
        {preview ? (
          <div className="flex flex-col gap-[16px] border-t border-line pt-[14px]">
            <div className="grid grid-cols-1 gap-x-[24px] gap-y-[8px] sm:grid-cols-2">
              <Field label="Bezeichnung im Kalender">
                <TextInput autoComplete="off" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
              </Field>
              <div className="flex flex-col justify-end pb-[6px]">
                <p className="m-0 text-small text-prose">
                  <strong className="font-semibold text-ink">{preview.entries.length}</strong> Einträge aus{' '}
                  <strong className="font-semibold text-ink">{preview.series.length}</strong> Serien gefunden
                </p>
                <p className="m-0 text-micro text-muted">
                  Davon passen aktuell <strong className="font-semibold text-ink">{matchingCount}</strong> zu Ihrer Auswahl.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-[8px]">
              <p className="m-0 text-small font-semibold text-ink">Welche Serien sollen erscheinen?</p>
              <ChoiceRow
                value={mode}
                options={[
                  { value: 'merkliste', label: 'Nur meine Serien', title: 'Zeigt automatisch, was auch unter „Serien“ steht' },
                  { value: 'selected', label: 'Auswahl', title: 'Bestimmte Serien aus diesem Kalender einzeln auswählen' },
                  { value: 'all', label: 'Alle', title: 'Alle Einträge dieses Kalenders anzeigen' },
                ]}
                onChange={(next) => {
                  setError(null)
                  setMode(next)
                }}
              />
            </div>

            {mode === 'selected' ? (
              <div className="flex flex-col gap-[8px] rounded-card bg-panel-soft p-[12px] ring-1 ring-inset ring-line">
                <div className="flex flex-wrap items-center gap-[8px]">
                  <TextInput
                    aria-label="Serien durchsuchen"
                    placeholder="Serien filtern…"
                    value={seriesQuery}
                    onChange={(e) => setSeriesQuery(e.target.value)}
                    className="min-w-[180px] flex-1"
                  />
                  <Button type="button" size="sm" variant="quiet" onClick={() => setSelectedSeries(preview.series.map((s) => s.key))}>
                    Alle
                  </Button>
                  {merkliste.length > 0 ? (
                    <Button type="button" size="sm" variant="quiet" onClick={selectMerklisteSeries}>
                      Aus „Serien“
                    </Button>
                  ) : null}
                  <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedSeries([])}>
                    Keine
                  </Button>
                </div>
                <div className="grid max-h-[220px] grid-cols-1 gap-[4px] overflow-y-auto pr-[4px] sm:grid-cols-2">
                  {filteredSeries.map((series) => {
                    const checked = selectedSeries.includes(series.key)
                    return (
                      <label
                        key={series.key}
                        data-feed-series-option={series.key}
                        className={`flex cursor-pointer items-center justify-between gap-[8px] rounded-nav px-[10px] py-[6px] text-small transition-colors ${
                          checked ? 'bg-panel-mid text-ink' : 'hover:bg-panel-mid/60 text-prose'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-[8px]">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSeries(series.key)}
                            className="size-[15px] shrink-0 accent-[var(--ink)]"
                          />
                          <span className="truncate font-medium">{series.title}</span>
                        </span>
                        <span className="value shrink-0 text-micro text-muted">{series.count}</span>
                      </label>
                    )
                  })}
                  {filteredSeries.length === 0 ? <p className="m-0 py-[8px] text-small text-muted">Keine passenden Serien gefunden.</p> : null}
                </div>
              </div>
            ) : null}

            {availableLanguages.length > 0 ? (
              <div className="flex flex-col gap-[6px]">
                <p className="m-0 text-small font-semibold text-ink">
                  Sprachen <span className="font-normal text-muted">(leer = alle)</span>
                </p>
                <div className="flex flex-wrap gap-[6px]">
                  {FEED_LANGUAGE_OPTIONS.filter((opt) => availableLanguages.includes(opt.code)).map((opt) => {
                    const active = languages.includes(opt.code)
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleLanguage(opt.code)}
                        className={`press rounded-pill px-[12px] py-[5px] text-small font-medium ring-1 ring-inset transition-colors ${
                          active ? 'bg-ink text-on-ink ring-ink' : 'bg-panel-soft text-prose ring-line hover:bg-panel-mid hover:text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}

            <div className="flex flex-col gap-[6px]">
              <p className="m-0 text-small font-semibold text-ink">Welche Daten im Kalender anzeigen?</p>
              <div className="flex flex-wrap gap-[6px]">
                {FEED_FIELD_OPTIONS.map((opt) => {
                  const active = fields[opt.key]
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={active}
                      data-feed-field={opt.key}
                      onClick={() => setFields((prev) => ({ ...prev, [opt.key]: !prev[opt.key] }))}
                      className={`press rounded-pill px-[12px] py-[5px] text-small font-medium ring-1 ring-inset transition-colors ${
                        active ? 'bg-ink text-on-ink ring-ink' : 'bg-panel-soft text-prose ring-line hover:bg-panel-mid hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[8px] border-t border-line pt-[12px]">
              <Button type="button" data-calendar-feed-save onClick={handleSave}>
                {editingFeed ? 'Änderungen speichern' : 'In den Kalender übernehmen'}
              </Button>
              <Button type="button" variant="quiet" onClick={onClose}>
                Abbrechen
              </Button>
              {editingFeed ? (
                confirmRemove ? (
                  <Button type="button" variant="ghost" onClick={handleRemove}>
                    Wirklich entfernen?
                  </Button>
                ) : (
                  <Button type="button" variant="ghost" onClick={() => setConfirmRemove(true)}>
                    Quelle entfernen
                  </Button>
                )
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  )
}

/* -- Feed entry detail dialog ---------------------------------------------------- */

function FeedEntryDialog({
  selected,
  merkliste,
  onClose,
  onOpenSeries,
  onDownload,
  onAddMerkliste,
  onEditFeed,
}: {
  selected: FeedDayMatch | null
  merkliste: SavedLinkItem[]
  onClose: () => void
  onOpenSeries: (id: string) => void
  onDownload: (entry: CalendarFeedEntry, matched?: SavedLinkItem) => void
  onAddMerkliste: (entry: CalendarFeedEntry) => void
  onEditFeed: (feed: CalendarFeed) => void
}) {
  if (!selected) {
    return (
      <Dialog open={false} onClose={onClose} title="Release" size="md">
        {null}
      </Dialog>
    )
  }
  const { feed, entry, date, time } = selected
  const matched = merkliste.find(
    (item) =>
      (entry.seriesUrl && item.url && urlsMatchSeries(item.url, entry.seriesUrl)) ||
      (entry.url && item.url && urlsMatchSeries(item.url, entry.url)) ||
      normalizeSeriesMatchKey(item.title) === (entry.seriesKey || normalizeSeriesMatchKey(entry.title)),
  )
  const subtitle = formatFeedEntrySubtitle(feed, entry)
  const targetUrl = webLink(entry.url) ?? webLink(entry.seriesUrl)

  return (
    <Dialog open onClose={onClose} title={entry.title} size="md">
      <div className="flex flex-col gap-[16px]">
        <div className="flex flex-col gap-[4px]">
          <p className="m-0 text-body font-medium text-ink">
            {dayLong(date)}
            {feed.fields.time && time ? ` · ${time} Uhr` : ''}
          </p>
          <p className="m-0 text-small text-prose">{subtitle}</p>
          <p className="m-0 flex items-center gap-[6px] text-micro text-muted">
            <ShapeMark shape="clover" tint="bg-ink/45" className="size-[8px]" />
            <span>Quelle: {feed.label}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-[8px]">
          {targetUrl ? (
            <Button
              type="button"
              onClick={() => {
                onClose()
                onDownload(entry, matched)
              }}
            >
              Im Downloader laden
            </Button>
          ) : null}
          {matched ? (
            <Button
              type="button"
              variant="quiet"
              onClick={() => {
                onClose()
                onOpenSeries(matched.id)
              }}
            >
              Zur Serie
            </Button>
          ) : (
            <Button
              type="button"
              variant="quiet"
              onClick={() => {
                onAddMerkliste(entry)
                onClose()
              }}
            >
              Zu meinen Serien
            </Button>
          )}
          {feed.fields.link && targetUrl ? (
            <a
              href={targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="press inline-flex items-center rounded-pill px-[12px] py-[7px] text-small font-medium text-prose underline decoration-rule underline-offset-[3px] hover:text-ink hover:decoration-ink"
            >
              Beim Anbieter öffnen
            </a>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              onClose()
              onEditFeed(feed)
            }}
          >
            Quelle anpassen
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

/* -- The week ----------------------------------------------------------------------- */

export function CalendarPanel() {
  const events = useCalendar((state) => state.events)
  const saveFailed = useCalendar((state) => state.saveFailed)
  const feeds = useCalendarFeeds((state) => state.feeds)
  const feedCache = useCalendarFeeds((state) => state.cache)
  const refreshingFeeds = useCalendarFeeds((state) => state.refreshing)
  const feedError = useCalendarFeeds((state) => state.lastError)
  const sharedThroughDrive = useDrive((state) => state.settings.kalender && driveLinked(state))
  const list = useMerkView()
  const setPanel = useSession((state) => state.setPanel)
  const today = useToday()
  const [start, setStart] = useState(() => weekStart(todayYmd()))
  const [draft, setDraft] = useState<Draft | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [editingFeed, setEditingFeed] = useState<CalendarFeed | null>(null)
  const [selectedFeedMatch, setSelectedFeedMatch] = useState<FeedDayMatch | null>(null)

  const activeSeriesStatuses = useMemo(() => new Set(ACTIVE_AIRING_STATUSES), [])
  const watched = useMemo(() => list.filter((item) => activeSeriesStatuses.has(item.status ?? 'watching')), [list, activeSeriesStatuses])
  const days = weekDates(start)
  const byId = useMemo(() => new Map(list.map((item) => [item.id, item])), [list])

  const week = useMemo(() => {
    const matchIndex = new Map<string, FeedDayMatch>()
    const mappedDays = days.map((ymd) => {
      const base = itemsOn(ymd, events, list)
      const feedMatches = feedMatchesOn(ymd, feeds, feedCache, list)
      const feedItems: DayItem[] = feedMatches.map((m) => {
        const key = `feed:${m.feed.id}:${m.entry.id}`
        matchIndex.set(key, m)
        return {
          key,
          kind: 'feed',
          id: m.entry.id,
          title: m.entry.title,
          date: ymd,
          ...(m.time ? { time: m.time } : {}),
          subLabel: formatFeedEntrySubtitle(m.feed, m.entry),
          feedId: m.feed.id,
          feedLabel: m.feed.label,
          url: m.entry.url,
          seriesUrl: m.entry.seriesUrl,
          coverUrl: m.entry.coverUrl,
          season: m.entry.season,
          episode: m.entry.episode,
          langLabel: m.entry.langLabel,
          showLink: m.feed.fields.link,
        }
      })
      const combined = [...base, ...feedItems].sort(
        (a, b) => (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title, 'de'),
      )
      return { ymd, items: combined }
    })
    return { days: mappedDays, matchIndex }
  }, [days, events, list, feeds, feedCache])

  const total = week.days.reduce((sum, day) => sum + day.items.length, 0)
  const isThisWeek = start === weekStart(today)
  const lastFetchedAt = useMemo(
    () => feeds.reduce((max, f) => Math.max(max, f.lastFetchedAt ?? 0), 0) || undefined,
    [feeds],
  )

  const addOn = (ymd: string) => setDraft({ mode: 'event', title: '', date: ymd, time: '', endTime: '', repeat: 'none', remind: '', note: '' })
  const open = (item: DayItem) => {
    if (item.kind === 'feed') {
      const match = week.matchIndex.get(item.key)
      if (match) setSelectedFeedMatch(match)
      return
    }
    if (item.kind === 'series') {
      const entry = byId.get(item.id)
      const airing = entry?.airing
      setDraft({
        mode: 'series',
        id: item.id,
        weekday: airing?.weekday ?? 0,
        time: airing?.time ?? '',
        remind: remindValue(airing?.remind),
        from: airing?.from ?? '',
        until: airing?.until ?? '',
        returnDate: airing?.returnDate ?? '',
        returnNote: airing?.returnNote ?? '',
      })
      return
    }
    const event = events.find((entry) => entry.id === item.id) as CalEvent | undefined
    if (event) {
      setDraft({
        mode: 'event',
        id: event.id,
        title: event.title,
        date: event.date,
        time: event.time ?? '',
        endTime: event.endTime ?? '',
        repeat: event.repeat,
        remind: remindValue(event.remind),
        note: event.note ?? '',
      })
    }
  }

  const openSeries = (id: string) => {
    requestOpenSeries(id)
    setPanel('merkliste')
  }

  const openFeedImport = (feed: CalendarFeed | null = null) => {
    setEditingFeed(feed)
    setImportOpen(true)
  }

  const downloadFeedEntry = (entry: CalendarFeedEntry, matched?: SavedLinkItem) => {
    const target = entry.url || entry.seriesUrl
    if (!target) return
    const lookupItem = matched
      ? {
          ...matched,
          url: target,
          season: entry.season ?? matched.season,
          episode: entry.episode ?? matched.episode,
        }
      : createMerkItem({
          title: entry.title,
          url: target,
          cover: entry.coverUrl || undefined,
          season: entry.season ?? 1,
          episode: entry.episode ?? 1,
        })
    requestLookup(lookupItem)
    setPanel('downloader')
  }

  const addFeedEntryToMerkliste = (entry: CalendarFeedEntry) => {
    const target = entry.seriesUrl || entry.url
    const created = createMerkItem({
      title: entry.title,
      url: target,
      cover: entry.coverUrl || undefined,
      status: 'ongoing',
      season: entry.season && entry.season > 0 ? entry.season : 1,
      episode: entry.episode && entry.episode > 0 ? entry.episode : 1,
    })
    setMerkItems([created, ...merkItems()])
    noteMerkAdded([created.id])
  }

  return (
    <div className="flex flex-col gap-[20px]">
      <header>
        <ToolHead
          panel="calendar"
          title="Kalender"
          line={weekLabel(start)}
          live
          facts={total > 0 ? [{ value: String(total), label: total === 1 ? 'Eintrag in dieser Woche' : 'Einträge in dieser Woche' }] : undefined}
          actions={
            <>
              <Button size="sm" variant="quiet" aria-label="Eine Woche zurück" onClick={() => setStart(addDays(start, -7))}>
                ‹
              </Button>
              <Button size="sm" variant="quiet" disabled={isThisWeek} onClick={() => setStart(weekStart(today))}>
                Heute
              </Button>
              <Button size="sm" variant="quiet" aria-label="Eine Woche weiter" onClick={() => setStart(addDays(start, 7))}>
                ›
              </Button>
              {feeds.length > 0 ? (
                <Button
                  size="sm"
                  variant="quiet"
                  data-calendar-refresh
                  disabled={refreshingFeeds}
                  onClick={() => void refreshAllCalendarFeeds()}
                >
                  {refreshingFeeds ? 'Aktualisiert…' : 'Aktualisieren'}
                </Button>
              ) : null}
              <Button size="sm" variant="quiet" data-calendar-import onClick={() => openFeedImport(null)}>
                Importieren
              </Button>
              <Button size="sm" onClick={() => addOn(isThisWeek ? today : start)}>
                Eintrag
              </Button>
            </>
          }
        />
      </header>

      {/* Active imported release calendar sources — kept calm and compact, never a `<section>` with `<h3>`. */}
      {feeds.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-[8px] gap-y-[6px]" data-calendar-feeds-bar>
          <span className="text-micro text-muted">Importiert:</span>
          {feeds.map((feed) => (
            <button
              key={feed.id}
              type="button"
              onClick={() => openFeedImport(feed)}
              className="press inline-flex max-w-full items-center gap-[6px] rounded-pill bg-panel-soft px-[10px] py-[4px] text-micro font-medium text-ink ring-1 ring-inset ring-line transition-colors hover:bg-panel-mid"
              title={`${feed.label} anpassen (${feed.url})`}
            >
              <ShapeMark shape="clover" tint="bg-ink/55" className="size-[7px]" />
              <span className="truncate">{feed.label}</span>
              <span className="text-muted">· {feedModeSummary(feed)}</span>
            </button>
          ))}
          {lastFetchedAt ? <span className="text-micro text-muted">Stand {formatClockTime(lastFetchedAt)}</span> : null}
          {feedError ? <span className="text-micro font-medium text-ink">{feedError}</span> : null}
        </div>
      ) : null}

      {saveFailed ? (
        <p role="alert" className="m-0 text-small font-medium text-ink">
          Der Speicher dieses Browsers ist voll — neue Einträge gehen beim Schliessen verloren.
        </p>
      ) : null}

      {/* On a desk seven columns, on a phone one list of days. */}
      <div className="grid grid-cols-1 gap-x-[12px] gap-y-[4px] md:grid-cols-7">
        {week.days.map(({ ymd, items }) => {
          const isToday = ymd === today
          return (
            <section key={ymd} aria-label={dayLong(ymd)} className={`flex min-w-0 flex-col gap-[8px] border-t pt-[10px] ${isToday ? 'border-ink' : 'border-line'} md:min-h-[200px]`}>
              <div className="flex items-center justify-between gap-[8px]">
                <h3 className={`m-0 flex items-center text-small ${isToday ? 'font-semibold text-ink' : 'font-medium text-prose'}`}>
                  {isToday ? <ShapeMark shape="cookie9" tint="bg-ink" className="mr-[7px] size-[14px]" /> : null}
                  {dayHeading(ymd)}
                  {isToday ? <span className="ml-[6px] text-micro font-normal text-muted">heute</span> : null}
                </h3>
                <button
                  type="button"
                  aria-label={`Eintrag am ${dayLong(ymd)}`}
                  onClick={() => addOn(ymd)}
                  className="press icon-shape grid size-[28px] place-items-center text-muted transition-colors hover:text-ink"
                >
                  <svg viewBox="0 0 16 16" className="size-[14px]" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
                    <path d="M8 3.4v9.2M3.4 8h9.2" />
                  </svg>
                </button>
              </div>
              <div className="flex flex-col gap-[6px] pb-[8px] md:pb-0">
                {items.map((item) => (
                  <Entry key={item.key} item={item} series={item.kind === 'series' ? byId.get(item.id) : undefined} onOpen={() => open(item)} />
                ))}
              </div>
            </section>
          )
        })}
      </div>

      {total === 0 ? (
        <EmptyState shapes={['squircle', 'cookie9', 'cookie4']} glyph={<path d="M5 7h14v12.5H5zM5 11h14M8.5 4.5V8M15.5 4.5V8M12 13.4v3.8M10.1 15.3h3.8" />} title="Diese Woche ist leer.">
          <p className="m-0 text-small leading-[1.55] text-prose">
            Tragen Sie einen Termin ein — mit Uhrzeit und, wenn Sie wollen, einer Erinnerung — geben Sie einer Serie ihren Sendetag oder importieren Sie einen Release-Kalender per Link.
          </p>
          <div className="flex flex-wrap gap-[8px]">
            <Button size="sm" onClick={() => addOn(isThisWeek ? today : start)}>
              Termin eintragen
            </Button>
            {watched.length > 0 ? (
              <Button size="sm" variant="quiet" onClick={() => setDraft(emptySeriesDraft(watched[0].id))}>
                Serie mit Sendetag
              </Button>
            ) : null}
            <Button size="sm" variant="quiet" onClick={() => openFeedImport(null)}>
              Release-Kalender importieren
            </Button>
          </div>
        </EmptyState>
      ) : null}

      <footer className="flex flex-col gap-[6px] border-t border-line pt-[12px]">
        <p className="m-0 max-w-[38em] text-small leading-[1.5] text-muted">
          Erinnerungen kommen, solange Sondra offen ist. Importierte Release-Kalender werden beim Öffnen von Sondra automatisch aktualisiert.{' '}
          {sharedThroughDrive
            ? 'Ihre Einträge und Kalender-Quellen sind über Google Drive auf jedem Gerät dieselben.'
            : 'Ihre Einträge liegen in diesem Browser; mit Google Drive sind sie auf jedem Gerät dieselben (Einstellungen → Google Drive).'}
        </p>
        <PushSettingsLink />
        {total > 0 && watched.length > 0 && !list.some((item) => item.airing) ? (
          <p className="m-0 text-small text-muted">
            Serien erscheinen hier, wenn Sie ihnen einen Sendetag geben —{' '}
            <button
              type="button"
              onClick={() => setDraft(emptySeriesDraft(watched[0].id))}
              className="press rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
            >
              Sendetag eintragen
            </button>
            .
          </p>
        ) : null}
      </footer>

      <EntryDialog draft={draft} onClose={() => setDraft(null)} series={watched.length > 0 ? watched : list} onOpenSeries={openSeries} />

      <CalendarImportDialog
        open={importOpen}
        editingFeed={editingFeed}
        feeds={feeds}
        merkliste={list}
        onClose={() => {
          setImportOpen(false)
          setEditingFeed(null)
        }}
        onSelectEdit={(feed) => setEditingFeed(feed)}
      />

      <FeedEntryDialog
        selected={selectedFeedMatch}
        merkliste={list}
        onClose={() => setSelectedFeedMatch(null)}
        onOpenSeries={openSeries}
        onDownload={downloadFeedEntry}
        onAddMerkliste={addFeedEntryToMerkliste}
        onEditFeed={(feed) => openFeedImport(feed)}
      />
    </div>
  )
}
