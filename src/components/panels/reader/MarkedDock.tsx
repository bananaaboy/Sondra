/**
 * What marking chapters by hand did, said where one stands (1.3.15): „bis hier“
 * changes chapters that are scrolled away, and until now nothing told whether
 * it had. A small bar at the foot of the list, with „Rückgängig“.
 */

import { useEffect, useState } from 'react'

import { isFinished, markChapters, partsOf, readStands, standKey, type Marked, type Series } from '../../../lib/manga'
import { reportMarked } from '../../../lib/comick'
import { haptic } from '../../../lib/haptics'

/** Long enough to read it and reach for the button. */
const SHOWN = 9000

interface Said {
  text: string
  undo: (() => void) | null
  /** One chapter ticked with others before it unread: they can go along. */
  before?: Series['chapters']
}

export interface MarkDone {
  said: Said | null
  /** Marks chapters, says how many it were, and tells Comick. `upTo`: „bis hier“, which also says when there was nothing left to do. */
  mark(chapters: Series['chapters'], read: boolean, upTo?: boolean): void
  undo(): void
}

/** Marking for one series: `onStands` is told after every change, so the page reads the places again. */
export function useMarking(series: Pick<Series, 'title' | 'chapters'>, onStands: () => void): MarkDone {
  const [said, setSaid] = useState<Said | null>(null)
  useEffect(() => {
    if (!said) return
    const timer = window.setTimeout(() => setSaid(null), SHOWN)
    return () => window.clearTimeout(timer)
  }, [said])
  return {
    said,
    mark(chapters, read, upTo = false) {
      const done: Marked = markChapters(series, chapters, read)
      haptic('tick')
      onStands()
      if (read) reportMarked(series)
      // One chapter shows on its own row; a run is mostly out of sight.
      if (done.count > 1 || (upTo && done.count === 1)) {
        return setSaid({ text: `${done.count === 1 ? 'Ein' : done.count} ${partsOf(series, done.count)} als ${read ? 'gelesen' : 'ungelesen'} markiert.`, undo: done.undo })
      }
      if (upTo) return setSaid({ text: 'Bis hier war schon alles gelesen.', undo: null })
      const stands = readStands()
      const before = read && done.count === 1 ? series.chapters.slice(0, series.chapters.indexOf(chapters[0])) : []
      setSaid(before.some((chapter) => !isFinished(stands[standKey(series.title, chapter.title)])) ? { text: 'Als gelesen markiert.', undo: done.undo, before } : null)
    },
    undo() {
      said?.undo?.()
      setSaid(null)
      onStands()
    },
  }
}

const ACTION = 'press shrink-0 rounded-nav py-[4px] font-semibold text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink'

export function MarkedDock({ marking }: { marking: MarkDone }) {
  const { said } = marking
  return (
    <div role="status" className={said ? 'pointer-events-none sticky bottom-[12px] z-20 flex justify-center' : 'contents'} data-marked>
      {said ? (
        <div className="dock pointer-events-auto flex max-w-full items-center gap-[14px] rounded-card bg-raised px-[16px] py-[10px] text-small text-ink shadow-[var(--shadow-lift)] ring-1 ring-inset ring-rule">
          <span>{said.text}</span>
          {said.before ? (
            <button type="button" onClick={() => marking.mark(said.before ?? [], true, true)} className={ACTION}>
              Auch alles davor
            </button>
          ) : null}
          {said.undo ? (
            <button type="button" onClick={marking.undo} className={ACTION}>
              Rückgängig
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
