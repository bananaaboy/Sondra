/**
 * How the reader sits on this device (1.2.22) — not how a series is read, so not in `ReaderSettings` (those go with
 * each series, `setSeriesReader`) and not in the data of „Lesen“ that travels to Drive: where the page slider stands
 * and whether opening a chapter goes to full screen; since 1.3.5 also whether the screen stays on, how dark and warm the
 * pages are drawn, a gap in the strip and the speed of scrolling by itself. Plain `localStorage`, outside `sondra:lesen:*`.
 */
import { useSyncExternalStore } from 'react'

export type BandPlace = 'bottom' | 'left' | 'right'

export interface ReaderDevice {
  /** Where the chapter's page slider stands. */
  band: BandPlace
  /** Opening a chapter goes to full screen by itself. */
  fullscreen: boolean
  /** The screen stays on while the reader is open (1.3.5; a phone dimmed mid-chapter). */
  awake: boolean
  /** How much darker the pages are drawn, 0–0.7 (1.3.5: reading in bed). */
  dim: number
  /** A warm tint over the pages, against the blue of a screen at night. */
  warm: boolean
  /** A gap between the pages of the strip (some read Manhwa as one road, some want to see where a page ends). */
  gap: boolean
  /** Automatically trim uniform white or black scan margins around pages (1.3.6). */
  trimMargins?: boolean
  /** The speed of scrolling by itself, 1–5. */
  autoSpeed: number
}

const KEY = 'sondra:leser:geraet'
const DEFAULT: ReaderDevice = { band: 'bottom', fullscreen: false, awake: true, dim: 0, warm: false, gap: false, trimMargins: false, autoSpeed: 2 }
/** Pixels a second for each speed of scrolling by itself — measured against a phone held at reading distance. */
export const AUTO_SPEEDS = [0, 28, 48, 80, 130, 210] as const
const listeners = new Set<() => void>()
let cached: ReaderDevice | null = null

export function readReaderDevice(): ReaderDevice {
  if (cached) return cached
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ReaderDevice>
    const dim = typeof parsed.dim === 'number' && Number.isFinite(parsed.dim) ? Math.min(0.7, Math.max(0, parsed.dim)) : 0
    const speed = typeof parsed.autoSpeed === 'number' ? Math.round(parsed.autoSpeed) : 2
    cached = {
      band: parsed.band === 'left' || parsed.band === 'right' ? parsed.band : 'bottom',
      fullscreen: parsed.fullscreen === true,
      awake: parsed.awake !== false,
      dim,
      warm: parsed.warm === true,
      gap: parsed.gap === true,
      trimMargins: parsed.trimMargins === true,
      autoSpeed: speed >= 1 && speed <= 5 ? speed : 2,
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
