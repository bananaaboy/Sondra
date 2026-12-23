/**
 * How text is set in a book (1.3.10): size, spacing, face, paper. This device's, like `readerDevice.ts` — a size that
 * suits a phone in the hand does not suit a monitor. The place in each book, finer than the counted page, is kept
 * here too, under a key of „Lesen“ (sealed with the lock); between devices the counted page travels.
 */
import { useSyncExternalStore } from 'react'

import { getLesen, setLesen } from './lesenStore'

export interface BookDevice {
  /** px */
  size: number
  /** Line height. */
  leading: number
  /** Characters a line may hold, roughly. */
  measure: number
  face: 'serif' | 'sans'
  paper: 'sondra' | 'hell' | 'dunkel'
  flow: 'pages' | 'scroll'
  /** Two pages side by side where there is room. */
  double: boolean
  justify: boolean
}

const KEY = 'sondra:leser:buch'
const DEFAULT: BookDevice = { size: 19, leading: 1.6, measure: 66, face: 'serif', paper: 'sondra', flow: 'pages', double: true, justify: false }
export const SIZE_MIN = 14
export const SIZE_MAX = 36
const listeners = new Set<() => void>()
let cached: BookDevice | null = null
const between = (value: unknown, low: number, high: number, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback)

export function readBookDevice(): BookDevice {
  if (cached) return cached
  let raw: Partial<BookDevice> = {}
  try {
    raw = (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<BookDevice> | null) ?? {}
  } catch {
    // Unreadable: as it comes.
  }
  cached = {
    size: between(raw.size, SIZE_MIN, SIZE_MAX, DEFAULT.size),
    leading: between(raw.leading, 1.2, 2.2, DEFAULT.leading),
    measure: between(raw.measure, 40, 100, DEFAULT.measure),
    face: raw.face === 'sans' ? 'sans' : 'serif',
    paper: raw.paper === 'hell' || raw.paper === 'dunkel' ? raw.paper : 'sondra',
    flow: raw.flow === 'scroll' ? 'scroll' : 'pages',
    double: raw.double !== false,
    justify: raw.justify === true,
  }
  return cached
}

export function setBookDevice(patch: Partial<BookDevice>): void {
  cached = { ...readBookDevice(), ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(cached))
  } catch {
    // Only a preference; it holds for this visit.
  }
  for (const listener of listeners) listener()
}

export const useBookDevice = (): BookDevice =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    readBookDevice,
    () => DEFAULT,
  )

/* -- The place, to the letter ---------------------------------------------------------------------------------- */

const PLACES = 'sondra:lesen:buchstelle'
const PLACES_KEPT = 300
export interface BookPlace {
  /** The counted page it lay on: another number in the stand means another device was further. */
  page: number
  section: number
  /** How far into the section, 0–1. */
  part: number
  at: number
}

function places(): Record<string, BookPlace> {
  try {
    const parsed: unknown = JSON.parse(getLesen(PLACES) ?? '{}')
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, BookPlace>) : {}
  } catch {
    return {}
  }
}
export function bookPlace(key: string): BookPlace | null {
  const place = places()[key]
  return place && Number.isInteger(place.section) && place.section >= 0 && place.part >= 0 && place.part <= 1 ? place : null
}
export function keepBookPlace(key: string, place: BookPlace): void {
  const kept = Object.entries({ ...places(), [key]: place }).sort((a, b) => b[1].at - a[1].at)
  setLesen(PLACES, JSON.stringify(Object.fromEntries(kept.slice(0, PLACES_KEPT))))
}
