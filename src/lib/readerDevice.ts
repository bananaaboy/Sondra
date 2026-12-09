/**
 * How the reader sits on this device (1.2.22) — not how a series is read, so not in `ReaderSettings` (those go with
 * each series, `setSeriesReader`) and not in the data of „Lesen“ that travels to Drive: where the page slider stands
 * and whether opening a chapter goes to full screen. Plain `localStorage`, outside `sondra:lesen:*`.
 */
import { useSyncExternalStore } from 'react'

export type BandPlace = 'bottom' | 'left' | 'right'

export interface ReaderDevice {
  /** Where the chapter's page slider stands. */
  band: BandPlace
  /** Opening a chapter goes to full screen by itself. */
  fullscreen: boolean
}

const KEY = 'sondra:leser:geraet'
const DEFAULT: ReaderDevice = { band: 'bottom', fullscreen: false }
const listeners = new Set<() => void>()
let cached: ReaderDevice | null = null

export function readReaderDevice(): ReaderDevice {
  if (cached) return cached
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ReaderDevice>
    cached = {
      band: parsed.band === 'left' || parsed.band === 'right' ? parsed.band : 'bottom',
      fullscreen: parsed.fullscreen === true,
    }
  } catch {
    cached = { ...DEFAULT }
  }
  return cached
}

export function setReaderDevice(patch: Partial<ReaderDevice>): void {
  cached = { ...readReaderDevice(), ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(cached))
  } catch {
    // Only a preference; it holds for this visit.
  }
  for (const listener of listeners) listener()
}

export function useReaderDevice(): ReaderDevice {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    readReaderDevice,
    () => DEFAULT,
  )
}

/**
 * The hand a reader is held in (1.3.1): a phone or tablet read with a finger, or a desk with a mouse — each keeps
 * its own way of reading, because a page that fits a monitor does not fit a phone held upright. Decided by the
 * pointer, not the width alone: a narrow browser window at a desk is still a desk.
 */
export type Hand = 'desk' | 'phone'
export function readerHand(): Hand {
  if (typeof window === 'undefined' || !window.matchMedia) return 'desk'
  return window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(pointer: fine)').matches ? 'phone' : 'desk'
}
