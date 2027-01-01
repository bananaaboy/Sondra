/**
 * When the page needs its hands free (1.3.19). Everything that only decorates — the garland, what drifts over the page —
 * asks here whether it may move: not while something scrolls, not while something lies over the whole page (the reader, a
 * film in full, a viewer), not while nobody looks. An animation that runs costs the page a pass over its styles for every
 * frame it scrolls, also on the compositor and also behind a reader that hides it; held still on its layer it costs none.
 */
import { useEffect, useSyncExternalStore } from 'react'

const listeners = new Set<() => void>()
const tell = () => listeners.forEach((listener) => listener())

let covers = 0
/** Something lies over the whole page from now on; call the answer when it goes. */
export function coverPage(): () => void {
  covers += 1
  if (covers === 1) tell()
  let gone = false
  return () => {
    if (gone) return
    gone = true
    covers -= 1
    if (covers === 0) tell()
  }
}
export const useCoversPage = (on = true): void => useEffect(() => (on ? coverPage() : undefined), [on])

/** Long enough that the steps of a wheel and the two swipes of a thumb are one scroll. */
const STILL_MS = 420
let scrolling = false
let timer = 0
function moved(): void {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    scrolling = false
    tell()
  }, STILL_MS)
  if (scrolling) return
  scrolling = true
  tell()
}

export const pageRests = (): boolean => covers > 0 || scrolling || document.hidden
let watched = false
export function onPageRest(listener: () => void): () => void {
  if (!watched) {
    watched = true
    // Capture: lists that scroll by themselves count too.
    window.addEventListener('scroll', moved, { passive: true, capture: true })
    document.addEventListener('visibilitychange', tell)
  }
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
export const usePageCovered = (): boolean => useSyncExternalStore(onPageRest, () => covers > 0)
