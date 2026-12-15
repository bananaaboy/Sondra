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
 * rest of it, on this device only. Off with a switch under Einstellungen → Über Sondra; nothing is noted then.
 */

import { create } from 'zustand'
import { getLesen, setLesen } from './lesenStore'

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

interface Journal {
  v: 1
  /** When this device began to note: before that, only the lists count. */
  since: number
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

/** Notes what was done; the same id twice in a year is kept once (the first time). */
export function note(acts: Act[]): void {
  if (!useWrappedLog.getState().on || acts.length === 0) return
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

/** Everything noted, gone (the lists keep what they keep). */
export function clearJournal(): void {
  setLesen(LOG_KEY, JSON.stringify({ v: 1, since: Date.now(), years: {} } satisfies Journal))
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
