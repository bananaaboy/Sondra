/**
 * Archiv (1.3.3, Wunsch: „man soll sagen können, wann etwas archiviert werden soll … bei Merkliste und Lesen“).
 * An archived series is not gone: it stands under „Archiv“ instead of in the list, with everything it had. It
 * gets there by hand („Archivieren“) or by a rule of this device — finished for so long, dropped for so long,
 * nothing happened for so long. Taken out by hand, it stays out until something happens to it again; after that
 * the rules count from the new activity.
 *
 * The rules are a setting of this device (`sondra:archiv`, under the PIN); a mark set by hand belongs to the
 * series and travels with it (Merkliste: `archive` on the entry; „Lesen“: `archive` in the series' prefs).
 */

import { create } from 'zustand'
import { onVaultOpen } from './vault'

export type ArchivePart = 'merk' | 'lesen'

/** Days; `null` = never. 0 = at once. */
export interface ArchiveRules {
  done: number | null
  dropped: number | null
  idle: number | null
}

export interface ArchiveMark {
  state: 'in' | 'out'
  at: number
}

export type ArchiveReason = 'hand' | 'done' | 'dropped' | 'idle'

export const ARCHIVE_KEY = 'sondra:archiv'
const OFF: ArchiveRules = { done: null, dropped: null, idle: null }
const DAY = 86_400_000

const days = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null)

function load(): Record<ArchivePart, ArchiveRules> {
  try {
    const raw = JSON.parse(localStorage.getItem(ARCHIVE_KEY) ?? '{}') as Partial<Record<ArchivePart, Partial<ArchiveRules>>>
    const one = (part?: Partial<ArchiveRules>): ArchiveRules => ({ done: days(part?.done), dropped: days(part?.dropped), idle: days(part?.idle) })
    return { merk: one(raw.merk), lesen: one(raw.lesen) }
  } catch {
    return { merk: OFF, lesen: OFF }
  }
}

export const useArchiveRules = create<Record<ArchivePart, ArchiveRules>>(() => load())
onVaultOpen(() => useArchiveRules.setState(load(), true))

export function setArchiveRules(part: ArchivePart, patch: Partial<ArchiveRules>): void {
  const next = { ...useArchiveRules.getState(), [part]: { ...useArchiveRules.getState()[part], ...patch } }
  try {
    localStorage.setItem(ARCHIVE_KEY, JSON.stringify(next))
  } catch {
    // Kept for this visit: the list still follows it.
  }
  useArchiveRules.setState(next, true)
}

export const rulesOn = (rules: ArchiveRules) => rules.done !== null || rules.dropped !== null || rules.idle !== null

export function normalizeMark(raw: unknown): ArchiveMark | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const mark = raw as Partial<ArchiveMark>
  return (mark.state === 'in' || mark.state === 'out') && typeof mark.at === 'number' && Number.isFinite(mark.at) ? { state: mark.state, at: mark.at } : undefined
}

/**
 * Why a series is in the archive, or `null`. `status` in the words both lists share (`done`, `dropped`, …);
 * `activity` is when anything last happened to it (watched, read, changed).
 */
export function archivedBy(input: { status: string; activity: number; mark?: ArchiveMark }, rules: ArchiveRules, now = Date.now()): ArchiveReason | null {
  const { status, activity, mark } = input
  if (mark?.state === 'in') return 'hand'
  // A minute of slack: the change that sets the mark moves the series' own time too.
  if (mark?.state === 'out' && mark.at + 60_000 >= activity) return null
  const quiet = (now - Math.max(activity, mark?.at ?? 0)) / DAY
  if (status === 'done' && rules.done !== null && quiet >= rules.done) return 'done'
  if (status === 'dropped' && rules.dropped !== null && quiet >= rules.dropped) return 'dropped'
  if (rules.idle !== null && quiet >= rules.idle) return 'idle'
  return null
}

export const REASON_TEXT: Record<ArchiveReason, string> = {
  hand: 'von Hand archiviert',
  done: 'fertig',
  dropped: 'abgebrochen',
  idle: 'lange nichts passiert',
}

/** The choices of each rule, in the words the dialog shows. */
export const DONE_CHOICES: { value: number | null; label: string }[] = [
  { value: null, label: 'Nie' },
  { value: 0, label: 'Sofort' },
  { value: 7, label: 'Nach 1 Woche' },
  { value: 30, label: 'Nach 30 Tagen' },
  { value: 90, label: 'Nach 3 Monaten' },
]
export const IDLE_CHOICES: { value: number | null; label: string }[] = [
  { value: null, label: 'Nie' },
  { value: 30, label: '30 Tage' },
  { value: 90, label: '3 Monate' },
  { value: 180, label: '6 Monate' },
  { value: 365, label: '1 Jahr' },
]
