/**
 * Going on with the window closed (1.3.10, Windows app; desktop/background.mjs): what closing means is chosen here and
 * kept by the app, and the page tells it what runs — a number and a time, never a title.
 */

import { create } from 'zustand'

import { APP_BRIDGE } from './desktop'
import { missed, usePlans } from './downloadPlan'

export type CloseMode = 'ask' | 'keep' | 'quit'
export const CLOSE_MODES: { value: CloseMode; label: string }[] = [
  { value: 'ask', label: 'Fragen, wenn etwas lädt' },
  { value: 'keep', label: 'Weiterlaufen' },
  { value: 'quit', label: 'Beenden' },
]

/** Null where there is no such app around the page (or one before 1.3.10). */
export const useCloseMode = create<{ mode: CloseMode | null }>(() => ({ mode: null }))
const tell = async (action: 'state' | 'set' | 'work', value?: unknown) => {
  try {
    const answer = await APP_BRIDGE?.background?.(action, value)
    if (answer?.available) useCloseMode.setState({ mode: answer.mode })
  } catch {
    // An app before 1.3.10 has no such door.
  }
}
export const setCloseMode = (mode: CloseMode) => void tell('set', mode)

let running = { active: 0, percent: -1 }
let said = ''
const report = () => {
  const plans = usePlans.getState().plans.filter((plan) => !missed(plan))
  const next = plans[0]
  const work = { ...running, planned: next ? next.items.length : 0, at: next?.at ?? 0, wake: Boolean(next?.wake) }
  const now = JSON.stringify(work)
  if (now === said) return
  said = now
  void tell('work', work)
}
/** From the downloader: how many load, and how far they are (0 to 1). */
export function tellRunning(active: number, fraction: number): void {
  running = { active, percent: active > 0 ? Math.round(fraction * 100) : -1 }
  if (APP_BRIDGE?.background) report()
}

let watching = false
export function watchBackground(): void {
  if (watching || !APP_BRIDGE?.background) return
  watching = true
  void tell('state')
  usePlans.subscribe(report)
  report()
}
