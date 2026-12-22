/**
 * Where „Lesen“ was left (1.3.3: „wenn man Lesen verlässt und wieder reingeht, genau an der Stelle sein, wo man
 * aufgehört hat“): the series that was open, whether the reader was, and how far the page was scrolled — in the
 * library and on the series' page, each its own. The page in a chapter is the stand of that chapter already.
 *
 * Kept for the session in the module and on this device in `localStorage` (under the PIN: a series id names it),
 * never through Drive — another device was somewhere else.
 */

export interface LesenPlace {
  /** The series whose page was open. */
  openId: string | null
  /** The series whose chapter was open in the reader. */
  reading: string | null
  /** How far the library was scrolled. */
  libraryScroll: number
  /** How far the series' page was scrolled. */
  seriesScroll: number
}

import { onVaultOpen } from './vault'

export const PLACE_KEY = 'sondra:lesestelle'
const EMPTY: LesenPlace = { openId: null, reading: null, libraryScroll: 0, seriesScroll: 0 }

function read(): LesenPlace {
  try {
    const raw = JSON.parse(localStorage.getItem(PLACE_KEY) ?? 'null') as Partial<LesenPlace> | null
    if (!raw || typeof raw !== 'object') return { ...EMPTY }
    const id = (value: unknown) => (typeof value === 'string' && value.length > 0 && value.length < 2000 ? value : null)
    const px = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.min(value, 5_000_000) : 0)
    return { openId: id(raw.openId), reading: id(raw.reading), libraryScroll: px(raw.libraryScroll), seriesScroll: px(raw.seriesScroll) }
  } catch {
    return { ...EMPTY }
  }
}

let place: LesenPlace | null = null
let timer = 0
onVaultOpen(() => (place = null))

export function lesenPlace(): LesenPlace {
  place ??= read()
  return place
}

/** Changes the place; written at once when `now`, else a moment later (a scroll reports many times a second). */
export function keepLesenPlace(change: Partial<LesenPlace>, now = false): void {
  place = { ...lesenPlace(), ...change }
  window.clearTimeout(timer)
  const write = () => {
    try {
      localStorage.setItem(PLACE_KEY, JSON.stringify(place))
    } catch {
      /* a full storage keeps the place for this session only */
    }
  }
  if (now) write()
  else timer = window.setTimeout(write, 400)
}

/** The chapter of a series that was read last (its stand is the newest): where the reader opens again. */
export function lastReadIndex(chapters: { title: string }[], at: (chapterTitle: string) => number): number {
  let best = -1
  let bestAt = 0
  chapters.forEach((chapter, index) => {
    const when = at(chapter.title)
    if (when > bestAt) {
      bestAt = when
      best = index
    }
  })
  return Math.max(0, best)
}
