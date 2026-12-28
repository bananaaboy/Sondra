/**
 * New chapters of kept titles, looked for by themselves (5.12.2026, 1.2.17: „auto check nach neuen chapters ist
 * wichtig“). Only in the Android app — the sources run there. A minute after Sondra starts, then whenever the
 * last round is more than three hours old (looked at every half hour and on coming back to the app); titles
 * opened or checked in the last hour are left out. What is new shows as „n neu“ on the kept titles and, from
 * an app 1.2.17 on, as a notice on the phone („notify-new“); an older app answers `rejected`, and the tiles say
 * it alone. Nothing is downloaded, and nothing runs while Sondra is closed.
 */

import { COMICK_SOURCE, reloadBooks, checkBooks, useBooks, type CheckResult } from './quellenLibrary'
import { quellen, QuellenError } from './quellen'
import { lesenReady } from './sondraDb'
import { useSeriesPrefs } from './mangaSeries'
import { seals, tabsHidden } from './vault'
import { lesenShown } from './profiles'
import { seriesKey } from './manga'

const LAST_KEY = 'sondra:quellen:geprueft'
export const CHECK_EVERY = 3 * 60 * 60 * 1000
const FIRST_AFTER = 60 * 1000
const LOOK_EVERY = 30 * 60 * 1000
const SKIP_RECENT = 60 * 60 * 1000

function lastRound(): number {
  try {
    return Number(localStorage.getItem(LAST_KEY)) || 0
  } catch {
    return 0
  }
}

function rememberRound(at: number): void {
  try {
    localStorage.setItem(LAST_KEY, String(at))
  } catch {
    // Without storage it runs again on the next look; it is quiet when nothing is new.
  }
}

/** The sentence of the notice: „Solo Leveling: 2 neue Kapitel“, or the titles for several. */
export function newsText(news: CheckResult['news'], unnamed = false): { title: string; text: string } | null {
  if (news.length === 0) return null
  const total = news.reduce((sum, item) => sum + item.added, 0)
  const title = total === 1 ? 'Ein neues Kapitel' : `${total} neue Kapitel`
  // The notice stays on the lock screen: where a lock covers „Lesen“, it names no title (1.3.10).
  if (unnamed) return { title, text: 'In „Lesen“ → „Quellen“.' }
  if (news.length === 1) return { title: `${news[0].title}: ${title.replace('Ein neues', 'ein neues')}`, text: 'Gemerkt in „Lesen“ → „Quellen“.' }
  const names = news
    .slice(0, 6)
    .map((item) => `${item.title} (${item.added})`)
    .join(', ')
  return { title, text: news.length > 6 ? `${names} und ${news.length - 6} weitere` : names }
}

/** What a source can be asked about: a title copied from Comick has none yet. */
const watched = () => useBooks.getState().books.filter((book) => book.source !== COMICK_SOURCE)

let running = false

async function round(): Promise<void> {
  // Behind the lock the kept titles are not read, and no notice names one.
  if (tabsHidden()) return
  if (running || Date.now() - lastRound() < CHECK_EVERY) return
  running = true
  try {
    // The kept titles as the newest copy has them (IndexedDB may hold a newer list than localStorage).
    await lesenReady()
      .then(reloadBooks)
      .catch(() => undefined)
    if (watched().length === 0) return
    const result = await checkBooks(undefined, { olderThan: SKIP_RECENT })
    // A round where no source answered is tried again at the next look, not in three hours.
    if (result.failed > 0 && result.failed >= watched().length) return
    rememberRound(Date.now())
    const notice = newsText(
      result.news.filter((item) => lesenShown(seriesKey(item.title)) && !useSeriesPrefs.getState().map[seriesKey(item.title)]?.locked),
      seals('lists'),
    )
    if (notice) {
      await quellen.notifyNew(notice.title, notice.text).catch((error) => {
        // An app before 1.2.17 has no notice; the tiles still say „neu“.
        if (!(error instanceof QuellenError)) throw error
      })
    }
  } catch {
    // Offline or a source down: the next look tries again.
  } finally {
    running = false
  }
}

/** Started once when Sondra starts in the Android app; gives back the way to stop it. */
export function watchBooks(): () => void {
  const first = window.setTimeout(() => void round(), FIRST_AFTER)
  const every = window.setInterval(() => void round(), LOOK_EVERY)
  const back = () => {
    if (document.visibilityState === 'visible') void round()
  }
  document.addEventListener('visibilitychange', back)
  return () => {
    window.clearTimeout(first)
    window.clearInterval(every)
    document.removeEventListener('visibilitychange', back)
  }
}
