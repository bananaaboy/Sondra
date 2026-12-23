/**
 * The goal of a week (1.3.10): so many episodes, so many chapters, Monday to Sunday. Counted from what is there
 * anyway — the days in the Merkliste's `history`, the days of the finished chapters in „Lesen“ —, so nothing is
 * tracked for it, and an episode taken back is taken back here too. The goal itself travels with the calendar's file
 * in Drive (`calendar.ts`); the later change wins. Pure functions but for the store; `verify:sequel` tests them.
 */
import { create } from 'zustand'

export interface WeekGoal {
  episodes: number
  chapters: number
  /** When it was set; the later one wins between devices. */
  at: number
}

const KEY = 'sondra:wochenziel'
export const GOAL_MAX = 500
const whole = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(GOAL_MAX, Math.max(0, Math.round(value))) : 0)

export function cleanGoal(raw: unknown): WeekGoal | null {
  if (!raw || typeof raw !== 'object') return null
  const goal = raw as Partial<WeekGoal>
  return typeof goal.at === 'number' && Number.isFinite(goal.at) && goal.at > 0 ? { episodes: whole(goal.episodes), chapters: whole(goal.chapters), at: goal.at } : null
}

export function laterGoal(a: WeekGoal | null | undefined, b: WeekGoal | null | undefined): WeekGoal | undefined {
  if (!a || !b) return a ?? b ?? undefined
  if (a.at !== b.at) return a.at > b.at ? a : b
  return a.episodes * 1000 + a.chapters >= b.episodes * 1000 + b.chapters ? a : b
}

function read(): WeekGoal | null {
  try {
    return cleanGoal(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return null
  }
}

export const useWeekGoal = create<{ goal: WeekGoal | null }>(() => ({ goal: read() }))

export function putGoal(goal: WeekGoal | null | undefined): void {
  if (!goal) return
  const had = useWeekGoal.getState().goal
  if (had && had.at === goal.at && had.episodes === goal.episodes && had.chapters === goal.chapters) return
  try {
    localStorage.setItem(KEY, JSON.stringify(goal))
  } catch {
    // Full: it holds for this visit.
  }
  useWeekGoal.setState({ goal })
}
export const setWeekGoal = (episodes: number, chapters: number) => putGoal({ episodes: whole(episodes), chapters: whole(chapters), at: Date.now() })

/** Monday, midnight, of the week a moment lies in — `back` weeks earlier. By calendar days, so a change of the clocks does not matter. */
export function weekFrom(now: number, back = 0): number {
  const day = new Date(now)
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - ((day.getDay() + 6) % 7) - back * 7).getTime()
}

export interface Doing {
  /** One moment per episode seen and per chapter finished. */
  episodes: number[]
  chapters: number[]
}

interface Item {
  id: string
  history?: { season: number; episode: number; at: number }[]
}
interface Stand {
  page: number
  total: number
  at: number
}

/** `prefix`: the stands of a profile of its own. The latest time counts for something seen twice. */
export function doingOf(items: Item[], stands: Record<string, Stand>, prefix: string, shows: (series: string) => boolean): Doing {
  const seen = new Map<string, number>()
  for (const item of items)
    for (const entry of item.history ?? []) {
      const key = `${item.id}:${entry.season}:${entry.episode}`
      seen.set(key, Math.max(seen.get(key) ?? 0, entry.at))
    }
  const chapters: number[] = []
  for (const [raw, stand] of Object.entries(stands)) {
    // 1 is „read, on no known day“: marked by hand or taken over.
    if (!(stand.at > 1000) || !(stand.total > 0) || stand.page < stand.total - 1) continue
    if (prefix ? !raw.startsWith(prefix) : raw.startsWith('@')) continue
    const key = raw.slice(prefix.length)
    const bar = key.indexOf('|')
    if (bar > 0 && shows(key.slice(0, bar))) chapters.push(stand.at)
  }
  return { episodes: [...seen.values()], chapters }
}

export function weekCount(doing: Doing, now: number, back = 0): { episodes: number; chapters: number } {
  const from = weekFrom(now, back)
  const to = weekFrom(now, back - 1)
  const inside = (times: number[]) => times.filter((at) => at >= from && at < to).length
  return { episodes: inside(doing.episodes), chapters: inside(doing.chapters) }
}

export const reached = (goal: WeekGoal, count: { episodes: number; chapters: number }) => (goal.episodes > 0 || goal.chapters > 0) && count.episodes >= goal.episodes && count.chapters >= goal.chapters

/** Weeks in a row with the goal reached: this one counts once it is, and does not break the row before. */
export function weeksInRow(goal: WeekGoal, doing: Doing, now: number): number {
  let row = reached(goal, weekCount(doing, now)) ? 1 : 0
  for (let back = 1; back < 200 && reached(goal, weekCount(doing, now, back)); back += 1) row += 1
  return row
}

/** What a usual week was lately: the four before this one, for a goal to start from. */
export function usualWeek(doing: Doing, now: number): { episodes: number; chapters: number } {
  const weeks = [1, 2, 3, 4].map((back) => weekCount(doing, now, back))
  const mean = (key: 'episodes' | 'chapters') => Math.round(weeks.reduce((sum, week) => sum + week[key], 0) / weeks.length)
  return { episodes: mean('episodes'), chapters: mean('chapters') }
}
