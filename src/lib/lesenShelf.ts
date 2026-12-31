/** What „Lesen“ has open now, for whoever needs it outside that page (1.3.18): the window for doubles, copying from Comick. */

import { create } from 'zustand'

import type { MangaRoot, Series } from './manga'
import { soleKey } from './titleTwins'

export interface Shelf {
  root: MangaRoot
  series: Series[]
  place: 'device' | 'drive' | 'phone' | 'mihon'
}
export const useShelf = create<{ shelf: Shelf | null; /** Counts up when chapters were deleted and the library must be read again. */ stale: number }>(() => ({ shelf: null, stale: 0 }))

/** Chapters Sondra may delete: their paths, and how many lie on the phone and in Drive. */
export interface OwnChapters {
  paths: string[]
  phone: number
  drive: number
}

/** What of an open library Sondra put there itself: „Sondra/Lesen“, in Drive or on the phone. */
export function ownIn(shelf: Shelf, series: Series): OwnChapters | null {
  const paths = series.chapters.map((chapter) => chapter.path)
  if ((shelf.place !== 'mihon' && shelf.place !== 'phone') || !paths.every((path) => path.startsWith('downloads/'))) return null
  return { paths, phone: shelf.place === 'phone' ? paths.length : 0, drive: shelf.place === 'mihon' ? paths.length : 0 }
}

/** Names of the series every device of the person sees: what „Sondra/Lesen“ holds. */
export function sharedNames(): Set<string> {
  const shelf = useShelf.getState().shelf
  return new Set((shelf?.series ?? []).filter((series) => ownIn(shelf!, series) !== null).map((series) => soleKey(series.title)))
}
