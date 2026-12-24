/**
 * Imported release calendars (AniWorld, SerienStream, AniList, LiveChart, .ics):
 * fetches live schedules via `/api/resolve` (`{ calendar: true, url }`), lets the
 * user pick which series, languages, and fields appear in Sondra's Kalender,
 * refreshes on demand („Aktualisieren“) and automatically whenever Sondra opens.
 */

import { create } from 'zustand'

import { urlsMatchSeries, type SavedLinkItem } from './merkliste'
import { onVaultOpen } from './vault'

export type CalendarFeedMode = 'merkliste' | 'selected' | 'all'

export interface CalendarFeedFields {
  time: boolean
  episode: boolean
  language: boolean
  link: boolean
}

export interface CalendarFeed {
  id: string
  /** Canonical feed URL (e.g. `https://aniworld.to/animekalender`). */
  url: string
  provider: string
  /** Short display name, e.g. „AniWorld“, „SerienStream“. */
  label: string
  mode: CalendarFeedMode
  /** Selected normalized series keys (`seriesKey`) when `mode === 'selected'`. */
  selectedSeries: string[]
  /** Allowed language codes (`ger_dub`, `ger_sub`, `eng_sub`, `other`); empty = all. */
  languages: string[]
  /** Which fields from this release calendar to show in Kalender. */
  fields: CalendarFeedFields
  enabled: boolean
  updatedAt: number
  lastFetchedAt?: number
}

export interface CalendarFeedEntry {
  id: string
  /** Calendar date `YYYY-MM-DD` (UTC fallback when `airingAt` is absent). */
  date: string
  /** Wall clock `HH:MM` (empty when unknown). */
  time: string
  /** Optional UTC epoch seconds — rendered in the browser's local timezone. */
  airingAt?: number
  title: string
  seriesKey: string
  season: number | null
  episode: number | null
  langCode: string
  langLabel: string
  released: boolean
  url: string
  seriesUrl: string
  coverUrl: string
}

export interface CalendarFeedSeriesOption {
  key: string
  title: string
  seriesUrl: string
  coverUrl: string
  count: number
  languages: string[]
}

export interface CalendarFeedPreview {
  provider: string
  providerLabel: string
  sourceUrl: string
  fetchedAt: number
  entries: CalendarFeedEntry[]
  series: CalendarFeedSeriesOption[]
}

export interface FeedDayMatch {
  feed: CalendarFeed
  entry: CalendarFeedEntry
  date: string
  time: string
}

export const CALENDAR_FEED_PRESETS: { label: string; url: string; hint: string }[] = [
  { label: 'AniWorld', url: 'https://aniworld.to/animekalender', hint: 'Anime-Releases (DE, Ger-Sub, Eng-Sub)' },
  { label: 'SerienStream', url: 'https://serienstream.to/serienkalender', hint: 'Serien-Releases (DE, EN)' },
  { label: 'AniList', url: 'https://anilist.co/airing', hint: 'Japanische Ausstrahlungszeiten' },
  { label: 'LiveChart', url: 'https://www.livechart.me/schedule', hint: 'Internationaler Anime-Sendeplan' },
]

export const DEFAULT_FEED_FIELDS: CalendarFeedFields = {
  time: true,
  episode: true,
  language: true,
  link: true,
}

const FEEDS_KEY = 'sondra:kalender:quellen'
const FEEDS_REMOVED_KEY = 'sondra:kalender:quellen:entfernt'
const CACHE_KEY = 'sondra:kalender:importiert'
export const FEEDS_MAX = 20
const ENTRIES_PER_FEED_MAX = 600
const REMOVED_KEPT = 400 * 24 * 60 * 60_000

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function normalizeSeriesMatchKey(title: string): string {
  return String(title || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Converts an entry's UTC epoch timestamp (if present) into local `YYYY-MM-DD` and `HH:MM`. */
export function entryLocalDateTime(entry: Pick<CalendarFeedEntry, 'date' | 'time' | 'airingAt'>): { date: string; time: string } {
  if (typeof entry.airingAt === 'number' && Number.isFinite(entry.airingAt) && entry.airingAt > 0) {
    const dt = new Date(entry.airingAt * 1000)
    if (!Number.isNaN(dt.getTime())) {
      return {
        date: `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`,
        time: `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`,
      }
    }
  }
  return { date: entry.date, time: entry.time }
}

export function normalizeCalendarFeed(raw: unknown): CalendarFeed | null {
  if (!raw || typeof raw !== 'object') return null
  const f = raw as Partial<CalendarFeed>
  const url = typeof f.url === 'string' ? f.url.trim().slice(0, 500) : ''
  if (!url || !/^https?:\/\//i.test(url)) return null
  const mode: CalendarFeedMode = f.mode === 'all' || f.mode === 'selected' ? f.mode : 'merkliste'
  const rawFields = (f.fields && typeof f.fields === 'object' ? f.fields : {}) as Partial<CalendarFeedFields>
  return {
    id:
      typeof f.id === 'string' && f.id.trim()
        ? f.id.trim().slice(0, 60)
        : `feed-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    url,
    provider: typeof f.provider === 'string' && f.provider.trim() ? f.provider.trim().slice(0, 40) : 'custom',
    label: typeof f.label === 'string' && f.label.trim() ? f.label.trim().slice(0, 80) : url,
    mode,
    selectedSeries: Array.isArray(f.selectedSeries)
      ? [...new Set(f.selectedSeries.filter((s): s is string => typeof s === 'string' && s.trim().length > 0))].slice(0, 500)
      : [],
    languages: Array.isArray(f.languages)
      ? [...new Set(f.languages.filter((s): s is string => typeof s === 'string' && s.trim().length > 0))].slice(0, 10)
      : [],
    fields: {
      time: rawFields.time !== false,
      episode: rawFields.episode !== false,
      language: rawFields.language !== false,
      link: rawFields.link !== false,
    },
    enabled: f.enabled !== false,
    updatedAt: typeof f.updatedAt === 'number' && Number.isFinite(f.updatedAt) ? f.updatedAt : Date.now(),
    ...(typeof f.lastFetchedAt === 'number' && Number.isFinite(f.lastFetchedAt) ? { lastFetchedAt: f.lastFetchedAt } : {}),
  }
}

function normalizeEntry(raw: unknown): CalendarFeedEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const e = raw as Partial<CalendarFeedEntry>
  const title = typeof e.title === 'string' ? e.title.trim().slice(0, 160) : ''
  const date = typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : ''
  if (!title || !date) return null
  return {
    id: typeof e.id === 'string' && e.id ? e.id.slice(0, 160) : `${date}:${title}`,
    date,
    time: typeof e.time === 'string' && /^\d{2}:\d{2}$/.test(e.time) ? e.time : '',
    ...(typeof e.airingAt === 'number' && Number.isFinite(e.airingAt) ? { airingAt: e.airingAt } : {}),
    title,
    seriesKey: typeof e.seriesKey === 'string' && e.seriesKey ? e.seriesKey : normalizeSeriesMatchKey(title),
    season: typeof e.season === 'number' && Number.isFinite(e.season) ? e.season : null,
    episode: typeof e.episode === 'number' && Number.isFinite(e.episode) ? e.episode : null,
    langCode: typeof e.langCode === 'string' && e.langCode ? e.langCode : 'other',
    langLabel: typeof e.langLabel === 'string' ? e.langLabel : '',
    released: Boolean(e.released),
    url: typeof e.url === 'string' ? e.url : '',
    seriesUrl: typeof e.seriesUrl === 'string' ? e.seriesUrl : '',
    coverUrl: typeof e.coverUrl === 'string' ? e.coverUrl : '',
  }
}

function cleanFeedsRemoved(raw: unknown, now = Date.now()): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>)
      .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]) && now - entry[1] < REMOVED_KEPT && entry[0].length <= 60)
      .sort((a, b) => b[1] - a[1])
      .slice(0, FEEDS_MAX * 4),
  )
}

function readFeeds(): CalendarFeed[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(FEEDS_KEY) ?? '[]')
    return Array.isArray(parsed)
      ? parsed.map(normalizeCalendarFeed).filter((f): f is CalendarFeed => f !== null).slice(0, FEEDS_MAX)
      : []
  } catch {
    return []
  }
}

function readCache(): Record<string, CalendarFeedEntry[]> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, CalendarFeedEntry[]> = {}
    for (const [id, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue
      out[id] = list.map(normalizeEntry).filter((e): e is CalendarFeedEntry => e !== null).slice(0, ENTRIES_PER_FEED_MAX)
    }
    return out
  } catch {
    return {}
  }
}

export function readFeedsRemoved(): Record<string, number> {
  try {
    return cleanFeedsRemoved(JSON.parse(localStorage.getItem(FEEDS_REMOVED_KEY) ?? '{}'))
  } catch {
    return {}
  }
}

function writeFeedsRemoved(removed: Record<string, number>): void {
  try {
    localStorage.setItem(FEEDS_REMOVED_KEY, JSON.stringify(cleanFeedsRemoved(removed)))
  } catch {}
}

export const useCalendarFeeds = create<{
  feeds: CalendarFeed[]
  cache: Record<string, CalendarFeedEntry[]>
  refreshing: boolean
  lastError: string | null
}>(() => ({
  feeds: typeof localStorage === 'undefined' ? [] : readFeeds(),
  cache: typeof localStorage === 'undefined' ? {} : readCache(),
  refreshing: false,
  lastError: null,
}))

onVaultOpen(() =>
  useCalendarFeeds.setState({
    feeds: readFeeds(),
    cache: readCache(),
    lastError: null,
  }),
)

function writeFeeds(feeds: CalendarFeed[]): void {
  try {
    localStorage.setItem(FEEDS_KEY, JSON.stringify(feeds))
  } catch {}
  useCalendarFeeds.setState({ feeds })
}

function writeCache(cache: Record<string, CalendarFeedEntry[]>): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
  } catch {}
  useCalendarFeeds.setState({ cache })
}

/** Merges two sets of feed configs across devices (later `updatedAt` wins, tombstones respected). */
export function mergeCalendarFeeds(
  aFeeds: CalendarFeed[],
  bFeeds: CalendarFeed[],
  aRemoved: Record<string, number>,
  bRemoved: Record<string, number>,
): { feeds: CalendarFeed[]; removed: Record<string, number> } {
  const removed = { ...aRemoved }
  for (const [id, at] of Object.entries(bRemoved)) removed[id] = Math.max(removed[id] ?? 0, at)
  const byId = new Map<string, CalendarFeed>()
  for (const feed of [...aFeeds, ...bFeeds]) {
    const had = byId.get(feed.id)
    if (!had || feed.updatedAt > had.updatedAt) byId.set(feed.id, feed)
  }
  const feeds = [...byId.values()]
    .filter((f) => !(removed[f.id] !== undefined && removed[f.id] >= f.updatedAt))
    .sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
    .slice(0, FEEDS_MAX)
  for (const feed of feeds) delete removed[feed.id]
  return { feeds, removed: cleanFeedsRemoved(removed) }
}

/** Applies merged feeds from Drive sync (or backup restore) and kicks off a background fetch for new feeds. */
export function applyCalendarFeeds(feeds: CalendarFeed[], removed: Record<string, number>): void {
  const prevCache = useCalendarFeeds.getState().cache
  const validIds = new Set(feeds.map((f) => f.id))
  const nextCache: Record<string, CalendarFeedEntry[]> = {}
  for (const [id, list] of Object.entries(prevCache)) {
    if (validIds.has(id)) nextCache[id] = list
  }
  writeFeedsRemoved(removed)
  writeFeeds(feeds)
  writeCache(nextCache)
  // Fetch any newly synced feed whose cache is empty (browser only)
  if (typeof window !== 'undefined' && feeds.some((f) => f.enabled && !nextCache[f.id]?.length)) {
    void refreshAllCalendarFeeds()
  }
}

/** Fetches a release calendar preview from `/api/resolve` for any supported calendar URL. */
export async function fetchCalendarFeedPreview(rawUrl: string, signal?: AbortSignal): Promise<CalendarFeedPreview> {
  const trimmed = rawUrl.trim()
  const targetUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  const res = await fetch('/api/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: targetUrl, calendar: true }),
    signal,
  })
  const data = (await res.json().catch(() => null)) as
    | (CalendarFeedPreview & { status?: string; message?: string; error?: string })
    | null
  if (!res.ok || !data || data.status !== 'calendar') {
    throw new Error(data?.message || `Kalender konnte nicht geladen werden (HTTP ${res.status}).`)
  }
  const entries = (Array.isArray(data.entries) ? data.entries : [])
    .map(normalizeEntry)
    .filter((e): e is CalendarFeedEntry => e !== null)
    .slice(0, ENTRIES_PER_FEED_MAX)
  const series = Array.isArray(data.series) ? data.series : []
  return {
    provider: data.provider || 'custom',
    providerLabel: data.providerLabel || targetUrl,
    sourceUrl: data.sourceUrl || targetUrl,
    fetchedAt: typeof data.fetchedAt === 'number' ? data.fetchedAt : Date.now(),
    entries,
    series,
  }
}

/** Saves (adds or updates) a feed configuration and optionally stores its freshly fetched entries. */
export function saveCalendarFeed(
  raw: Partial<CalendarFeed>,
  initialEntries?: CalendarFeedEntry[],
): CalendarFeed | null {
  const normalized = normalizeCalendarFeed({ ...raw, updatedAt: Date.now() })
  if (!normalized) return null
  const current = useCalendarFeeds.getState().feeds
  const others = current.filter((f) => f.id !== normalized.id)
  if (others.length >= FEEDS_MAX) return null
  const next = [...others, normalized]
  writeFeeds(next)
  if (initialEntries) {
    const cache = { ...useCalendarFeeds.getState().cache }
    cache[normalized.id] = initialEntries.slice(0, ENTRIES_PER_FEED_MAX)
    writeCache(cache)
  }
  return normalized
}

export function deleteCalendarFeed(id: string): void {
  writeFeedsRemoved({ ...readFeedsRemoved(), [id]: Date.now() })
  writeFeeds(useCalendarFeeds.getState().feeds.filter((f) => f.id !== id))
  const cache = { ...useCalendarFeeds.getState().cache }
  delete cache[id]
  writeCache(cache)
}

/** Refreshes one configured feed from its live source. */
export async function refreshCalendarFeed(id: string): Promise<boolean> {
  const feed = useCalendarFeeds.getState().feeds.find((f) => f.id === id)
  if (!feed) return false
  try {
    const preview = await fetchCalendarFeedPreview(feed.url)
    const cache = { ...useCalendarFeeds.getState().cache, [feed.id]: preview.entries }
    writeCache(cache)
    const feeds = useCalendarFeeds.getState().feeds.map((f) =>
      f.id === feed.id
        ? {
            ...f,
            url: preview.sourceUrl || f.url,
            lastFetchedAt: preview.fetchedAt,
          }
        : f,
    )
    writeFeeds(feeds)
    return true
  } catch (err) {
    useCalendarFeeds.setState({
      lastError: err instanceof Error ? err.message : 'Kalender konnte nicht aktualisiert werden.',
    })
    return false
  }
}

let activeRefresh: Promise<{ ok: number; failed: number }> | null = null

/** Refreshes all enabled imported release calendars (deduplicated while in flight). */
export function refreshAllCalendarFeeds(): Promise<{ ok: number; failed: number }> {
  if (activeRefresh) return activeRefresh
  const enabled = useCalendarFeeds.getState().feeds.filter((f) => f.enabled)
  if (enabled.length === 0) return Promise.resolve({ ok: 0, failed: 0 })

  useCalendarFeeds.setState({ refreshing: true, lastError: null })
  activeRefresh = (async () => {
    let ok = 0
    let failed = 0
    const results = await Promise.all(
      enabled.map(async (feed) => {
        try {
          const preview = await fetchCalendarFeedPreview(feed.url)
          return { feed, preview, error: null as string | null }
        } catch (err) {
          return {
            feed,
            preview: null,
            error: err instanceof Error ? err.message : 'Kalender nicht erreichbar.',
          }
        }
      }),
    )

    const nextCache = { ...useCalendarFeeds.getState().cache }
    const fetchedAtMap = new Map<string, { at: number; url: string }>()
    let firstError: string | null = null

    for (const r of results) {
      if (r.preview) {
        ok += 1
        nextCache[r.feed.id] = r.preview.entries
        fetchedAtMap.set(r.feed.id, { at: r.preview.fetchedAt, url: r.preview.sourceUrl || r.feed.url })
      } else {
        failed += 1
        if (!firstError && r.error) firstError = `${r.feed.label}: ${r.error}`
      }
    }

    writeCache(nextCache)
    if (fetchedAtMap.size > 0) {
      const nextFeeds = useCalendarFeeds.getState().feeds.map((f) => {
        const hit = fetchedAtMap.get(f.id)
        return hit ? { ...f, url: hit.url, lastFetchedAt: hit.at } : f
      })
      writeFeeds(nextFeeds)
    }
    useCalendarFeeds.setState({ refreshing: false, lastError: firstError })
    return { ok, failed }
  })().finally(() => {
    activeRefresh = null
  })
  return activeRefresh
}

/**
 * Pure filter: evaluates whether one entry passes a feed's user selection
 * (series mode + language filter).
 */
export function matchesFeedFilter(
  feed: Pick<CalendarFeed, 'mode' | 'selectedSeries' | 'languages' | 'enabled'>,
  entry: CalendarFeedEntry,
  merkliste: Pick<SavedLinkItem, 'title' | 'url'>[],
): boolean {
  if (!feed.enabled) return false
  if (feed.languages.length > 0 && entry.langCode !== 'other' && !feed.languages.includes(entry.langCode)) {
    return false
  }
  if (feed.mode === 'all') return true
  if (feed.mode === 'selected') {
    const key = entry.seriesKey || normalizeSeriesMatchKey(entry.title)
    return feed.selectedSeries.includes(key)
  }
  // mode === 'merkliste': match by normalized title OR canonical series URL
  const entryKey = entry.seriesKey || normalizeSeriesMatchKey(entry.title)
  return merkliste.some((item) => {
    if (entry.seriesUrl && item.url && urlsMatchSeries(item.url, entry.seriesUrl)) return true
    if (entry.url && item.url && urlsMatchSeries(item.url, entry.url)) return true
    const itemKey = normalizeSeriesMatchKey(item.title)
    if (!itemKey || !entryKey) return false
    return itemKey === entryKey || (itemKey.length >= 5 && entryKey.includes(itemKey)) || (entryKey.length >= 5 && itemKey.includes(entryKey))
  })
}

/** Pure selector: returns all filtered release-calendar entries falling on `ymd`. */
export function feedMatchesOn(
  ymd: string,
  feeds: CalendarFeed[],
  cache: Record<string, CalendarFeedEntry[]>,
  merkliste: Pick<SavedLinkItem, 'title' | 'url'>[],
): FeedDayMatch[] {
  const out: FeedDayMatch[] = []
  for (const feed of feeds) {
    if (!feed.enabled) continue
    const entries = cache[feed.id] ?? []
    for (const entry of entries) {
      if (!matchesFeedFilter(feed, entry, merkliste)) continue
      const local = entryLocalDateTime(entry)
      if (local.date !== ymd) continue
      out.push({ feed, entry, date: local.date, time: feed.fields.time ? local.time : '' })
    }
  }
  return out
}

/** Formats the subtitle line of an imported calendar entry based on the feed's chosen fields. */
export function formatFeedEntrySubtitle(feed: Pick<CalendarFeed, 'fields' | 'label'>, entry: CalendarFeedEntry): string {
  const parts: string[] = []
  if (feed.fields.episode) {
    if (entry.season === 0 && entry.episode) parts.push(`Film ${entry.episode}`)
    else if (entry.season && entry.episode) parts.push(`S${String(entry.season).padStart(2, '0')}E${String(entry.episode).padStart(2, '0')}`)
    else if (entry.episode) parts.push(`Folge ${entry.episode}`)
  }
  if (feed.fields.language && entry.langLabel) {
    parts.push(entry.langLabel)
  }
  if (parts.length === 0) parts.push(feed.label)
  return parts.join(' · ')
}

/**
 * Starts the app-open auto-refresh: whenever Sondra starts with at least one
 * imported release calendar configured, fetches the latest schedules silently
 * in the background (and retries when returning online).
 */
export function watchCalendarFeedsOnStart(): () => void {
  if (typeof window === 'undefined') return () => {}
  const kick = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    if (useCalendarFeeds.getState().feeds.some((f) => f.enabled)) {
      void refreshAllCalendarFeeds()
    }
  }
  // Small delay so initial render paints immediately before background fetch
  const timer = window.setTimeout(kick, 450)
  window.addEventListener('online', kick)
  return () => {
    window.clearTimeout(timer)
    window.removeEventListener('online', kick)
  }
}
