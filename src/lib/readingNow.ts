/**
 * While somebody reads, the big work waits (1.3.19).
 *
 * Every page turned used to set off the whole chain: all places written anew, the database built from them a moment later,
 * a round with Drive after that. With a long list — a library taken over from Comick or Mihon — each of these holds the
 * page up for a quarter of a second on a phone, in the middle of a scroll. Nothing of it is needed while one reads: it
 * runs once the reader is closed, and at once when the page is put away or left.
 */

let readers = 0
const waiting = new Map<string, () => void>()
/** The reader is gone from the screen before the work begins. */
const AFTER_MS = 700

const shown = () => typeof document === 'undefined' || document.visibilityState !== 'hidden'
export const readingNow = (): boolean => readers > 0 && shown()

function run(): void {
  const jobs = [...waiting.values()]
  waiting.clear()
  for (const job of jobs) job()
}

let watching = false
function watch(): void {
  if (watching || typeof document === 'undefined') return
  watching = true
  // Before anyone else who writes what is due on leaving: what waits here belongs to that.
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && run(), { capture: true })
  window.addEventListener('pagehide', run, { capture: true })
}

/** A reader stands open from now on; call the answer when it goes. */
export function beginReading(): () => void {
  readers += 1
  watch()
  let gone = false
  return () => {
    if (gone) return
    gone = true
    setTimeout(() => {
      readers -= 1
      if (!readingNow()) run()
    }, AFTER_MS)
  }
}

/** Does `job` now, or once nobody reads any more — one of each name, the last one given. */
export function whenNotReading(name: string, job: () => void): void {
  if (readingNow()) waiting.set(name, job)
  else job()
}
