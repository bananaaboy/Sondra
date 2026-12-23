/**
 * Planned downloads (1.3.10, Windows app): addresses that start loading by themselves at a chosen time — at night, when
 * nobody needs the line. Sondra has to be running then; its window may be closed (`lib/background.ts`).
 *
 * Kept is the address, its title and how it is wanted, never the found file: such addresses run out within hours, so
 * each is looked up anew when its time comes.
 */

import { create } from 'zustand'

import type { PowerAfter } from './power'
import { onVaultOpen } from './vault'

const KEY = 'sondra:download_plan'
/** Later than this, a start is not made up for by itself: the person decides. A timer in a hidden page runs once a minute. */
export const PLAN_GRACE_MS = 15 * 60_000
const MOST_PLANS = 20
const MOST_ITEMS = 500

export interface PlannedItem {
  url: string
  title: string
  groupId?: string
  groupTitle?: string
  sourceTitle?: string
}
/** How the downloads are wanted, as it was set when they were planned. */
export interface PlannedWay {
  audioOnly: boolean
  audioFormat: string
  language: string
  videoPref: string
  audioPref: string
}
export interface DownloadPlan {
  id: string
  /** When it starts. */
  at: number
  items: PlannedItem[]
  way: PlannedWay
  after: PowerAfter
  /** Keep the computer from falling asleep until then. */
  wake: boolean
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
/** What was stored, checked field by field. */
export function readPlans(raw: string | null): DownloadPlan[] {
  try {
    const list = JSON.parse(raw ?? '[]') as Partial<DownloadPlan>[]
    if (!Array.isArray(list)) return []
    return list.slice(0, MOST_PLANS).flatMap((plan) => {
      const items = (Array.isArray(plan?.items) ? plan.items : [])
        .filter((item) => /^https?:\/\//i.test(text(item?.url)))
        .slice(0, MOST_ITEMS)
        .map((item) => ({
          url: item.url,
          title: text(item.title) || item.url,
          ...(text(item.groupId) ? { groupId: item.groupId } : {}),
          ...(text(item.groupTitle) ? { groupTitle: item.groupTitle } : {}),
          ...(text(item.sourceTitle) ? { sourceTitle: item.sourceTitle } : {}),
        }))
      if (!items.length || !text(plan.id) || !Number.isFinite(plan.at)) return []
      const way = plan.way
      return [
        {
          id: plan.id as string,
          at: plan.at as number,
          items,
          way: { audioOnly: way?.audioOnly === true, audioFormat: text(way?.audioFormat) || 'mp3', language: text(way?.language) || 'auto', videoPref: text(way?.videoPref) || 'untouched', audioPref: text(way?.audioPref) || 'high' },
          after: plan.after === 'shutdown' || plan.after === 'hibernate' ? plan.after : ('none' as const),
          wake: plan.wake !== false,
        },
      ]
    })
  } catch {
    return []
  }
}

/** The next time the clock shows `HH:MM`, today or tomorrow; null for no time. By the calendar, so 02:00 stays 02:00. */
export function nextAt(time: string, now: Date = new Date()): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim())
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null
  const on = (day: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, Number(match[1]), Number(match[2])).getTime()
  return on(0) > now.getTime() ? on(0) : on(1)
}
export const clockOf = (at: number): string => new Date(at).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })
/** „heute um 02:00“, „morgen um 02:00“, „am 24. Dezember um 02:00“. */
export function whenText(at: number, now: Date = new Date()): string {
  const day = new Date(at)
  const from = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).toDateString()
  const which = day.toDateString() === from(0) ? 'heute' : day.toDateString() === from(1) ? 'morgen' : day.toDateString() === from(-1) ? 'gestern' : `am ${day.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}`
  return `${which} um ${clockOf(at)}`
}
/** „in 9 Std. 12 Min.“ */
export function untilText(at: number, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.round((at - now) / 60_000))
  if (minutes < 1) return 'gleich'
  const hours = Math.floor(minutes / 60)
  return `in ${[hours ? `${hours} Std.` : '', minutes % 60 ? `${minutes % 60} Min.` : ''].filter(Boolean).join(' ')}`
}
export const missed = (plan: DownloadPlan, now: number = Date.now()): boolean => now - plan.at > PLAN_GRACE_MS
/** The plan whose time has come, the earliest first; one that was missed waits for the person. */
export const dueNow = (plans: DownloadPlan[], now: number = Date.now()): DownloadPlan | null =>
  plans.filter((plan) => plan.at <= now && !missed(plan, now)).sort((a, b) => a.at - b.at)[0] ?? null

const stored = (): DownloadPlan[] => {
  try {
    return readPlans(localStorage.getItem(KEY))
  } catch {
    return []
  }
}
interface PlanState {
  plans: DownloadPlan[]
  /** The plan the downloader is to start now, or runs. */
  start: DownloadPlan | null
}
export const usePlans = create<PlanState>(() => ({ plans: stored(), start: null }))
onVaultOpen(() => usePlans.setState({ plans: stored() }))

const keep = (plans: DownloadPlan[]) => {
  const next = [...plans].sort((a, b) => a.at - b.at)
  usePlans.setState({ plans: next })
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Then only for this visit; the list still shows it.
  }
}
/** Plans at the very same minute, wanted the same way, are one. */
export function addPlan(plan: Omit<DownloadPlan, 'id'>): void {
  const same = usePlans.getState().plans.find((one) => one.at === plan.at && JSON.stringify(one.way) === JSON.stringify(plan.way))
  if (same) {
    const known = new Set(same.items.map((item) => item.url))
    return keep(usePlans.getState().plans.map((one) => (one === same ? { ...plan, id: same.id, items: [...same.items, ...plan.items.filter((item) => !known.has(item.url))].slice(0, MOST_ITEMS) } : one)))
  }
  keep([...usePlans.getState().plans, { ...plan, id: `plan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}` }].slice(-MOST_PLANS))
}
export const movePlan = (id: string, at: number) => keep(usePlans.getState().plans.map((plan) => (plan.id === id ? { ...plan, at } : plan)))
export const removePlan = (id: string) => keep(usePlans.getState().plans.filter((plan) => plan.id !== id))
/** Starts one now, whatever its time: it leaves the list and goes to the downloader. */
export function startPlan(plan: DownloadPlan): void {
  removePlan(plan.id)
  usePlans.setState({ start: plan })
}
export const planTaken = () => usePlans.setState({ start: null })

/** Looks at the clock; a started plan waits in `start` until the downloader is free. */
export function watchPlans(): () => void {
  const look = () => {
    const { plans, start } = usePlans.getState()
    const due = start ? null : dueNow(plans)
    if (due) startPlan(due)
  }
  look()
  const every = window.setInterval(look, 15_000)
  return () => window.clearInterval(every)
}
