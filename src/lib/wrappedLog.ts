/**
 * The journal for Sondra Wrapped (1.3.5): every episode ticked off, every chapter read to its last page, every
 * finished download and every picture from the reader — noted the moment it happens, for the year it happens in.
 *
 * Wrapped read only what the lists keep, and the lists do not keep everything: a chapter's place is dropped after
 * thousands of others, an episode ticked in the season window has no date, a series removed takes its dates with it,
 * and a download was only counted from 1.3.4. The journal keeps each of these as its own line, so the year adds up.
 * Wrapped joins it with what the lists still know (`computeWrapped`), each thing once by its id.
 *
 * Kept like „Lesen“ (`setLesen`: localStorage, IndexedDB and in the Windows app a file), under the PIN like the
 * rest of it. Off with a switch under Einstellungen → Über Sondra; nothing is noted then.
 *
 * Since 1.3.8 the journal is the same on every device of the account (`driveShared.ts`, the file
 * `Sondra/Wrapped/Sondra-Tagebuch.json`): watching on the laptop and reading on the phone add up to one year.
 * `mergeJournals` joins two, each act once by its id; „Festgehaltenes löschen“ leaves a mark (`cleared`) so another
 * device does not bring back what was deleted.
 */

import { create } from 'zustand'
import { getLesen, setLesen } from './lesenStore'
import { onVaultOpen, vaultWritable } from './vault'

export const LOG_KEY = 'sondra:lesen:tagebuch'
const OFF_KEY = 'sondra:wrapped:aus'
/** Years kept: the one under way and the one Wrapped looks back on — and one more for a late look. */
const YEARS_KEPT = 3

export type ActKind = 'ep' | 'ch' | 'dl' | 'pic'

/** One thing done. `id` makes it count once however often it is noted. */
export interface Act {
  id: string
  /** When. */
  t: number
  k: ActKind
  /** Episode: the Merkliste entry's id; chapter: the stand key (with a profile's prefix); picture: the record's id. */
  ref?: string
  /** What to call it: the series. */
  s?: string
  /** Episode: minutes; chapter: pages; download: bytes. */
  n?: number
}

export interface Journal {
  v: 1
  /** When noting began (on the first device of the account): before that, only the lists count. */
  since: number
  /** „Festgehaltenes löschen“: nothing done up to this moment counts, on any device (1.3.8). */
  cleared?: number
  years: Record<string, Act[]>
}

export const useWrappedLog = create<{ on: boolean; version: number }>(() => ({ on: readOn(), version: 0 }))

function readOn(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) !== '1'
  } catch {
    return true
  }
}

export function setWrappedLogOn(on: boolean): void {
  try {
    if (on) localStorage.removeItem(OFF_KEY)
    else localStorage.setItem(OFF_KEY, '1')
  } catch {
    /* only for this visit */
  }
  useWrappedLog.setState({ on })
}

export function readJournal(): Journal | null {
  try {
    const parsed = JSON.parse(getLesen(LOG_KEY) ?? 'null') as Journal | null
    return parsed && parsed.v === 1 && parsed.years && typeof parsed.years === 'object' ? parsed : null
  } catch {
    return null
  }
}

/** What was noted in a year. */
export function actsOf(year: number): Act[] {
  return readJournal()?.years[String(year)] ?? []
}

export function journalSince(): number | null {
  return readJournal()?.since ?? null
}

/** Done while the journal was locked (a download, a screenshot): noted once it opens. */
let waiting: Act[] = []
onVaultOpen(() => {
  const acts = waiting
  waiting = []
  note(acts)
  useWrappedLog.setState((state) => ({ version: state.version + 1 }))
})

/** Notes what was done; the same id twice in a year is kept once (the first time). */
export function note(acts: Act[]): void {
  if (!useWrappedLog.getState().on || acts.length === 0) return
  if (!vaultWritable()) {
    waiting.push(...acts)
    return
  }
  try {
    const journal: Journal = readJournal() ?? { v: 1, since: Date.now(), years: {} }
    let changed = false
    for (const act of acts) {
      if (!act.id || !Number.isFinite(act.t)) continue
      const year = String(new Date(act.t).getFullYear())
      const list = (journal.years[year] ??= [])
      if (list.some((other) => other.id === act.id)) continue
      list.push(act)
      changed = true
    }
    if (!changed) return
    for (const year of Object.keys(journal.years).sort().slice(0, -YEARS_KEPT)) delete journal.years[year]
    setLesen(LOG_KEY, JSON.stringify(journal))
    useWrappedLog.setState((state) => ({ version: state.version + 1 }))
  } catch {
    // Only a journal: what the lists keep still counts.
  }
}

/** Everything noted, gone (the lists keep what they keep) — and, through Drive, on the other devices too. */
export function clearJournal(): void {
  const now = Date.now()
  setLesen(LOG_KEY, JSON.stringify({ v: 1, since: now, cleared: now, years: {} } satisfies Journal))
  useWrappedLog.setState((state) => ({ version: state.version + 1 }))
}

/* -- The same on every device (1.3.8) ------------------------------------------------------------------------- */

const KINDS: ActKind[] = ['ep', 'ch', 'dl', 'pic']

function checkAct(raw: unknown): Act | null {
  if (!raw || typeof raw !== 'object') return null
  const act = raw as Partial<Act>
  if (typeof act.id !== 'string' || !act.id || act.id.length > 400) return null
  if (typeof act.t !== 'number' || !Number.isFinite(act.t) || !KINDS.includes(act.k as ActKind)) return null
  return {
    id: act.id,
    t: act.t,
    k: act.k as ActKind,
    ...(typeof act.ref === 'string' ? { ref: act.ref.slice(0, 400) } : {}),
    ...(typeof act.s === 'string' ? { s: act.s.replace(/[\x00-\x1f]/g, ' ').slice(0, 200) } : {}),
    ...(typeof act.n === 'number' && Number.isFinite(act.n) ? { n: act.n } : {}),
  }
}

/** A journal as another device wrote it, checked; null for anything that is not one. */
export function readJournalFile(raw: unknown): Journal | null {
  if (!raw || typeof raw !== 'object') return null
  const file = raw as Partial<Journal> & { kind?: unknown }
  if (file.v !== 1 || (file.kind !== undefined && file.kind !== 'sondra-tagebuch') || !file.years || typeof file.years !== 'object') return null
  const years: Record<string, Act[]> = {}
  for (const [year, list] of Object.entries(file.years)) {
    if (!/^\d{4}$/.test(year) || !Array.isArray(list)) continue
    years[year] = list.map(checkAct).filter((act): act is Act => act !== null)
  }
  return {
    v: 1,
    since: typeof file.since === 'number' && Number.isFinite(file.since) ? file.since : Date.now(),
    ...(typeof file.cleared === 'number' && Number.isFinite(file.cleared) ? { cleared: file.cleared } : {}),
    years,
  }
}

/**
 * Two journals as one: every act once by its id (the earlier time wins — that is when it was done), nothing from
 * before the later „löschen“, the earlier beginning, the newest `YEARS_KEPT` years.
 */
export function mergeJournals(a: Journal, b: Journal): Journal {
  const cleared = Math.max(a.cleared ?? 0, b.cleared ?? 0)
  const years: Record<string, Act[]> = {}
  for (const year of new Set([...Object.keys(a.years), ...Object.keys(b.years)])) {
    const byId = new Map<string, Act>()
    for (const act of [...(a.years[year] ?? []), ...(b.years[year] ?? [])]) {
      if (cleared && act.t <= cleared) continue
      const had = byId.get(act.id)
      if (!had || act.t < had.t) byId.set(act.id, act)
    }
    if (byId.size) years[year] = [...byId.values()].sort((x, y) => x.t - y.t || (x.id < y.id ? -1 : 1))
  }
  for (const year of Object.keys(years).sort().slice(0, -YEARS_KEPT)) delete years[year]
  const since = cleared ? Math.max(cleared, Math.min(a.since, b.since)) : Math.min(a.since, b.since)
  return { v: 1, since, ...(cleared ? { cleared } : {}), years }
}

/** This device's journal for the file (empty, but a journal, when nothing was noted yet). */
export function localJournal(): Journal {
  const journal = readJournal()
  return journal ? mergeJournals(journal, { v: 1, since: journal.since, years: {} }) : { v: 1, since: Date.now(), years: {} }
}

/** Puts a merged journal in place (a Drive round). */
export function applyJournal(journal: Journal): void {
  setLesen(LOG_KEY, JSON.stringify(journal))
  useWrappedLog.setState((state) => ({ version: state.version + 1 }))
}

/** How many of each kind a year holds — for the line in the settings. */
export function journalCounts(year: number): Record<ActKind, number> {
  const counts: Record<ActKind, number> = { ep: 0, ch: 0, dl: 0, pic: 0 }
  for (const act of actsOf(year)) counts[act.k] += 1
  return counts
}

/* -- What counts as done --------------------------------------------------------------------------------------- */

/** Episodes ticked in one change beyond this are catching up on the past, not watching today: they are not noted. */
export const CATCH_UP = 3

export const episodeId = (itemId: string, season: number, episode: number) => `ep:${itemId}:${season}:${episode}`
export const chapterId = (standKey: string) => `ch:${standKey}`

interface SeasonLike {
  number: number
  watched: number[]
}

/**
 * The episodes a change newly ticked off, as acts — none when it ticked more than `CATCH_UP` at once (a season
 * marked as seen to bring the list up to date was not watched today).
 */
export function newlyWatched(
  item: { id: string; title: string },
  before: SeasonLike[] | undefined,
  after: SeasonLike[] | undefined,
  minutes: (season: number, episode: number) => number,
  at = Date.now(),
): Act[] {
  if (!after) return []
  const had = new Map((before ?? []).map((season) => [season.number, new Set(season.watched)]))
  const acts: Act[] = []
  for (const season of after) {
    const old = had.get(season.number)
    for (const episode of season.watched) {
      if (old?.has(episode)) continue
      acts.push({ id: episodeId(item.id, season.number, episode), t: at, k: 'ep', ref: item.id, s: item.title, n: minutes(season.number, episode) })
    }
  }
  return acts.length > CATCH_UP ? [] : acts
}
