/**
 * Sondra Wrapped (1.3.4): a year of Sondra in numbers, from what this device already keeps — episodes ticked off
 * in the Merkliste (`history`), chapters read to the last page in „Lesen“ (the stands with a date), downloads
 * counted from 1.3.4 on, and the pictures taken in the reader. Nothing is guessed: what has no date does not count.
 *
 * Open from 1 January to 7 February, for the year that ended; outside that it says when. Everything goes through
 * the profile in use (hidden series never show) and stays on the device. Pure where it can be, so the checks run
 * under Node (`verify:wrapped`).
 */

import { yearRecap } from './recap'
import type { SavedLinkItem } from './merkliste'
import type { ReadStand } from './manga'
import { note, type Act } from './wrappedLog'

/* -- When ------------------------------------------------------------------------------------------------------ */

/** The last day of February's first week: from the 8th Wrapped is gone again. */
export const WRAPPED_UNTIL_DAY = 7

/** Whether Wrapped stands open on `now`, and for which year: January and the first week of February show the year before. */
export function wrappedWindow(now: Date = new Date()): { open: boolean; year: number } {
  const month = now.getMonth()
  const open = month === 0 || (month === 1 && now.getDate() <= WRAPPED_UNTIL_DAY)
  return { open, year: open ? now.getFullYear() - 1 : now.getFullYear() }
}

/** The year a preview before the window shows: the one under way (in February, after the window, as well). */
export const previewYear = (now: Date = new Date()): number => (wrappedWindow(now).open ? now.getFullYear() - 1 : now.getFullYear())

/* -- What the device counts beyond the lists ------------------------------------------------------------------- */

const COUNT_KEY = 'sondra:wrapped:zahlen'

interface YearCounts {
  downloads?: number
  bytes?: number
  /** When the first download of the year was counted: counting began with 1.3.4, so a year can start late. */
  since?: number
}

export function readCounts(): Record<string, YearCounts> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(COUNT_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, YearCounts>) : {}
  } catch {
    return {}
  }
}

/** A finished download, for the year it finished in. */
export function countDownload(bytes = 0, now = Date.now()): void {
  try {
    const counts = readCounts()
    const year = String(new Date(now).getFullYear())
    const was = counts[year] ?? {}
    counts[year] = {
      downloads: (was.downloads ?? 0) + 1,
      bytes: (was.bytes ?? 0) + (Number.isFinite(bytes) && bytes > 0 ? bytes : 0),
      since: was.since ?? (was.downloads ? undefined : now),
    }
    // Only the last five years are kept.
    for (const key of Object.keys(counts).sort().slice(0, -5)) delete counts[key]
    localStorage.setItem(COUNT_KEY, JSON.stringify(counts))
  } catch {
    // Only a count.
  }
  // And a line in the journal, which outlives the count's small corner of localStorage.
  note([{ id: `dl:${now}:${Math.random().toString(36).slice(2, 8)}`, t: now, k: 'dl', ...(bytes > 0 ? { n: bytes } : {}) }])
}

/* -- The numbers ----------------------------------------------------------------------------------------------- */

export interface WrappedSeries {
  title: string
  count: number
}

export type Persona = 'morgen' | 'tag' | 'abend' | 'nacht'

export interface Wrapped {
  year: number
  episodes: number
  minutes: number
  watchTop: WrappedSeries[]
  finishedWatching: number
  chapters: number
  pages: number
  readTop: WrappedSeries[]
  /** Episodes and chapters together, per month from January. */
  byMonth: { watch: number; read: number }[]
  busiestMonth: number | null
  /** The day with the most, and how many. */
  busiestDay: { day: string; count: number } | null
  /** The longest run of days in a row with at least one episode or chapter. */
  streak: number
  activeDays: number
  /** Episodes and chapters by the hour of the day. */
  byHour: number[]
  persona: Persona | null
  downloads: number
  bytes: number
  /** Set when downloads were only counted from part-way through the year: the scenes say „seit …“ instead of claiming the year. */
  downloadsSince: number | null
  pictures: number
  /** Whether there is anything to show at all. */
  empty: boolean
}

const dayKey = (at: number) => {
  const date = new Date(at)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const nextDay = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

export function personaOf(byHour: number[]): Persona | null {
  const sum = (from: number, to: number) => {
    let total = 0
    for (let hour = from; hour < to; hour += 1) total += byHour[hour % 24] ?? 0
    return total
  }
  const parts: [Persona, number][] = [
    ['morgen', sum(5, 11)],
    ['tag', sum(11, 17)],
    ['abend', sum(17, 22)],
    ['nacht', sum(22, 29)],
  ]
  const best = parts.reduce((a, b) => (b[1] > a[1] ? b : a))
  return best[1] > 0 ? best[0] : null
}

export const PERSONA: Record<Persona, { name: string; line: string }> = {
  morgen: { name: 'Morgenmensch', line: 'Am meisten lief vor dem Mittag.' },
  tag: { name: 'Tagesprogramm', line: 'Am meisten lief am Nachmittag.' },
  abend: { name: 'Feierabend-Kino', line: 'Am meisten lief am Abend.' },
  nacht: { name: 'Nachteule', line: 'Am meisten lief nach zehn Uhr abends.' },
}

export interface WrappedInput {
  year: number
  /** The Merkliste as the profile in use sees it. */
  items: SavedLinkItem[]
  /** All stands of „Lesen“, every profile's mixed in. */
  stands: Record<string, ReadStand>
  /** The prefix of the profile in use ('' for the shared stands). */
  prefix: string
  /** Whether a series of „Lesen“ (its key, `seriesKey`) shows in the profile in use. */
  showsSeries: (key: string) => boolean
  /** The name to show for a series key; the key itself when none is known. */
  nameOf: (key: string) => string
  counts: Record<string, YearCounts>
  /** The pictures from the reader this year, by id (the gallery's Screenshots). */
  pictures: number | string[]
  /** What the journal noted this year (`wrappedLog.ts`): joined with the lists, each thing once. */
  acts?: Act[]
  /** Every entry of the Merkliste, whatever the profile shows: an episode of a hidden series stays hidden, one of a removed series still counts. */
  allItemIds?: Set<string>
}

/** The Merkliste with the journal's episodes put back into each entry's dates, and entries since removed as their own. */
function withJournal(items: SavedLinkItem[], acts: Act[], allIds: Set<string> | undefined): SavedLinkItem[] {
  const extra = new Map<string, { history: NonNullable<SavedLinkItem['history']>; title: string; durations: Record<string, number> }>()
  for (const act of acts) {
    if (act.k !== 'ep' || !act.ref) continue
    const parts = act.id.split(':')
    const episode = Number(parts[parts.length - 1])
    const season = Number(parts[parts.length - 2])
    if (!Number.isFinite(episode) || !Number.isFinite(season)) continue
    const row = extra.get(act.ref) ?? { history: [], title: act.s ?? 'Serie', durations: {} }
    row.history.push({ id: act.id, season, episode, at: act.t })
    if (act.n && act.n > 0) row.durations[`${season}:${episode}`] = act.n
    extra.set(act.ref, row)
  }
  if (extra.size === 0) return items
  const out = items.map((item) => {
    const row = extra.get(item.id)
    return row ? { ...item, history: [...(item.history ?? []), ...row.history] } : item
  })
  const shownIds = new Set(items.map((item) => item.id))
  for (const [id, row] of extra) {
    // Shown: joined above. On the list but hidden in this profile: stays out. Gone from the list: counts as its own.
    if (shownIds.has(id) || allIds?.has(id)) continue
    out.push({ id, title: row.title, url: '', history: row.history, durations: row.durations, status: 'watching' } as unknown as SavedLinkItem)
  }
  return out
}

export function computeWrapped(input: WrappedInput): Wrapped {
  const { year } = input
  const acts = (input.acts ?? []).filter((act) => new Date(act.t).getFullYear() === year)
  const items = withJournal(input.items, acts, input.allItemIds)
  const recap = yearRecap(items, year)
  const perDay = new Map<string, number>()
  const byHour = new Array<number>(24).fill(0)
  const byMonth = recap.byMonth.map((watch) => ({ watch, read: 0 }))

  // The Merkliste's dates, once per episode as the recap counts them.
  for (const item of items) {
    const seen = new Set<string>()
    for (const entry of [...(item.history ?? [])].sort((a, b) => a.at - b.at)) {
      if (!Number.isFinite(entry.at) || new Date(entry.at).getFullYear() !== year) continue
      const key = `${entry.season}:${entry.episode}`
      if (seen.has(key)) continue
      seen.add(key)
      perDay.set(dayKey(entry.at), (perDay.get(dayKey(entry.at)) ?? 0) + 1)
      byHour[new Date(entry.at).getHours()] += 1
    }
  }

  // „Lesen“: chapters read to the last page in this year, with a real date (1 is „read, no day“).
  const perSeries = new Map<string, number>()
  let chapters = 0
  let pages = 0
  // The places read to the end, and what the journal kept of chapters whose place is gone (pruned, or read again).
  const read = new Map<string, { at: number; total: number }>()
  for (const [rawKey, stand] of Object.entries(input.stands)) {
    if (!stand || !(stand.at > 1) || !(stand.total > 0) || stand.page < stand.total - 1) continue
    read.set(rawKey, { at: stand.at, total: stand.total })
  }
  for (const act of acts) {
    if (act.k !== 'ch' || !act.ref) continue
    const had = read.get(act.ref)
    if (!had || new Date(had.at).getFullYear() !== year) read.set(act.ref, { at: act.t, total: act.n ?? 0 })
  }
  for (const [rawKey, stand] of read) {
    let key = rawKey
    if (input.prefix) {
      if (!key.startsWith(input.prefix)) continue
      key = key.slice(input.prefix.length)
    } else if (key.startsWith('@')) continue
    const bar = key.indexOf('|')
    if (bar < 0) continue
    const series = key.slice(0, bar)
    if (!input.showsSeries(series)) continue
    const date = new Date(stand.at)
    if (date.getFullYear() !== year) continue
    chapters += 1
    pages += stand.total
    perSeries.set(series, (perSeries.get(series) ?? 0) + 1)
    byMonth[date.getMonth()].read += 1
    perDay.set(dayKey(stand.at), (perDay.get(dayKey(stand.at)) ?? 0) + 1)
    byHour[date.getHours()] += 1
  }

  let busiestDay: Wrapped['busiestDay'] = null
  for (const [day, count] of perDay) if (!busiestDay || count > busiestDay.count || (count === busiestDay.count && day < busiestDay.day)) busiestDay = { day, count }
  const days = [...perDay.keys()].sort()
  let streak = 0
  let run = 0
  let previous: string | null = null
  for (const day of days) {
    run = previous && nextDay(previous) === day ? run + 1 : 1
    streak = Math.max(streak, run)
    previous = day
  }
  const totals = byMonth.map((month) => month.watch + month.read)
  const most = Math.max(...totals)
  const counts = input.counts[String(year)] ?? {}
  const loggedDownloads = acts.filter((act) => act.k === 'dl')
  const downloads = Math.max(counts.downloads ?? 0, loggedDownloads.length)
  const bytes = Math.max(counts.bytes ?? 0, loggedDownloads.reduce((sum, act) => sum + (act.n ?? 0), 0))
  const pictureIds = new Set(typeof input.pictures === 'number' ? [] : input.pictures)
  for (const act of acts) if (act.k === 'pic' && act.ref) pictureIds.add(act.ref)
  const pictures = typeof input.pictures === 'number' ? Math.max(input.pictures, pictureIds.size) : pictureIds.size
  const readTop = [...perSeries.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([key, count]) => ({ title: input.nameOf(key), count }))
  const result: Wrapped = {
    year,
    episodes: recap.episodes,
    minutes: recap.minutes,
    watchTop: recap.top.map((row) => ({ title: row.title, count: row.episodes })),
    finishedWatching: recap.finished,
    chapters,
    pages,
    readTop,
    byMonth,
    busiestMonth: most > 0 ? totals.indexOf(most) : null,
    busiestDay,
    streak,
    activeDays: perDay.size,
    byHour,
    persona: personaOf(byHour),
    downloads,
    bytes,
    downloadsSince: counts.since && counts.since > new Date(input.year, 0, 2).getTime() ? counts.since : null,
    pictures,
    empty: false,
  }
  result.empty = result.episodes === 0 && result.chapters === 0 && result.downloads === 0 && result.pictures === 0
  return result
}

/* -- Words ----------------------------------------------------------------------------------------------------- */

export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
export const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']

export function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return `${d}. ${MONTHS[m - 1]} ${y}`
}

/** „31 Std.“, „2 Tage 4 Std.“ */
export function timeLabel(minutes: number): string {
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} Std.`
  const days = Math.floor(hours / 24)
  const rest = hours % 24
  return rest ? `${days} Tage ${rest} Std.` : `${days} Tage`
}

/** „seit 14. Dez.“ for a count that began part-way through the year, else ''. */
export function sinceLabel(at: number | null): string {
  if (!at) return ''
  const date = new Date(at)
  const month = MONTHS_SHORT[date.getMonth()]
  return ` seit ${date.getDate()}. ${month === 'Mai' ? month : `${month}.`}`
}

export function sizeLabel(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toLocaleString('de-CH', { maximumFractionDigits: 1 })} GB`
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`
  return `${Math.round(bytes / 1e3)} KB`
}
