/**
 * A short buzz where a finger did something that counts (1.2.23: „Vibrationen … beim Lockscreen, wenn man Buttons
 * drückt, und so über die ganze App, so dass es Sinn macht“): a key of the PIN pad, a switch, a page passed on the
 * slider, a long press that selects, +1, and the end of something — opened, wrong, finished.
 *
 * In the Android app the phone does it (`haptic` over the bridge → `View.performHapticFeedback`: the system's own
 * clicks and ticks, at the strength the phone is set to, and nothing when its touch feedback is off). In a browser
 * `navigator.vibrate` where there is one — Chrome on Android; desktops and iPhones have none, and a mouse never buzzes.
 * Off with one switch in the settings (`sondra:vibration`), on by default.
 */
import { useSyncExternalStore } from 'react'
import { ANDROID_BRIDGE, sendToApp } from './android'

export type HapticKind = 'tap' | 'tick' | 'toggle-on' | 'toggle-off' | 'long' | 'success' | 'error'

const KEY = 'sondra:vibration'
/** What `navigator.vibrate` gets where the phone has no words of its own. */
const PATTERN: Record<HapticKind, number | number[]> = {
  tap: 8,
  tick: 5,
  'toggle-on': 12,
  'toggle-off': 8,
  long: 30,
  success: [14, 70, 14],
  error: [40, 60, 40],
}

/** How strong each one feels beside the others, 0 to 1 — for whoever draws what was felt. */
export const HAPTIC_STRENGTH: Record<HapticKind, number> = { tap: 0.45, tick: 0.25, 'toggle-on': 0.5, 'toggle-off': 0.35, long: 0.85, success: 0.7, error: 0.9 }

const listeners = new Set<() => void>()
let enabled: boolean | null = null

function readEnabled(): boolean {
  if (enabled === null) {
    try {
      enabled = localStorage.getItem(KEY) !== 'off'
    } catch {
      enabled = true
    }
  }
  return enabled
}

/** Whether this device can buzz at all: the app, or a browser with the Vibration API and a finger. */
export const HAPTICS_SUPPORTED: boolean =
  ANDROID_BRIDGE !== null ||
  (typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function' &&
    typeof matchMedia === 'function' &&
    matchMedia('(pointer: coarse)').matches)

export function setHapticsEnabled(on: boolean): void {
  enabled = on
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // A preference only; it holds for this visit.
  }
  for (const listener of listeners) listener()
  if (on) haptic('toggle-on')
}

export function useHapticsEnabled(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    readEnabled,
    () => true,
  )
}

let last = 0
let lastPower = 0
/**
 * One buzz. Never throws, never waits; two within 25 ms are one (a pad key and the switch it flips).
 *
 * `power` (0 to 1, 1.3.18) for what is not a fixed gesture but a knock of its own strength („Vibration ausprobieren“):
 * the app scales the phone's own click by it, an app before 1.3.18 passes over it and does the `kind`, and a browser
 * buzzes longer. Knocks come in showers — within 40 ms only a clearly harder one gets through.
 */
export function haptic(kind: HapticKind, power?: number): void {
  if (!HAPTICS_SUPPORTED || !readEnabled()) return
  const now = performance.now()
  if (now - last < 25 && kind !== 'error' && kind !== 'success') return
  if (power !== undefined && now - last < 40 && power < lastPower + 0.2) return
  last = now
  lastPower = power ?? 1
  try {
    if (ANDROID_BRIDGE) {
      sendToApp(power === undefined ? { type: 'haptic', kind } : { type: 'haptic', kind, power: Math.round(power * 100) / 100 })
      return
    }
    navigator.vibrate?.(power === undefined ? PATTERN[kind] : Math.round(6 + 32 * power))
  } catch {
    // A buzz that does not come is no fault.
  }
}

/** Ends what still buzzes: a pattern of several knocks goes on by itself otherwise. */
export function hush(): void {
  try {
    if (HAPTICS_SUPPORTED && !ANDROID_BRIDGE) navigator.vibrate?.(0)
  } catch {
    // Nothing was buzzing.
  }
}

/** A knock of its own strength, 0 to 1; the kind is the nearest one for whoever knows no strengths. */
export function knock(power: number): void {
  const strength = Math.max(0.05, Math.min(1, power))
  haptic(strength < 0.3 ? 'tick' : strength < 0.72 ? 'tap' : 'long', strength)
}

/** The buzz for a pointer event only when it was a finger: a mouse click on a desktop never buzzes anyway. */
export function hapticFor(event: { pointerType?: string } | null | undefined, kind: HapticKind): void {
  if (event && event.pointerType && event.pointerType !== 'touch' && event.pointerType !== 'pen') return
  haptic(kind)
}
