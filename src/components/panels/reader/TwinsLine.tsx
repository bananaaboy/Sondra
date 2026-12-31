/** The offer to clean doubles away (1.3.18), where titles are listed; the window itself is fetched when it is opened (`Twins.tsx`). */

import { useMemo } from 'react'

import { useShelf } from '../../../lib/lesenShelf'
import { useLesenShown } from '../../../lib/profiles'
import { useBooks } from '../../../lib/quellenLibrary'
import { countTwins } from '../../../lib/twinCleanup'
import { Button } from '../../ui/primitives'

/** How many titles stand twice among what is kept and what the library shows; counted again when either changes. */
export function useTwinCount(): { sure: number; maybe: number } {
  const books = useBooks((state) => state.books)
  const shelf = useShelf((state) => state.shelf)
  const shown = useLesenShown()
  return useMemo(() => countTwins(books, shelf, shown), [books, shelf, shown])
}

/** The line that offers it, where titles are listed. Not there when nothing is double. */
export function TwinsLine({ onOpen }: { onOpen: () => void }) {
  const { sure } = useTwinCount()
  if (sure === 0) return null
  return (
    <p role="status" className="m-0 flex max-w-none flex-wrap items-center justify-between gap-x-[16px] gap-y-[8px] rounded-card bg-panel-soft px-[16px] py-[12px] text-small text-prose" data-twins-line>
      <span>
        <b className="font-semibold text-ink">{sure === 1 ? 'Ein Titel steht doppelt da.' : `${sure} Titel stehen doppelt da.`}</b> Sondra zeigt, was bleibt und was geht — Gelesenes und Sterne gehen nicht verloren.
      </span>
      <Button size="sm" variant="quiet" onClick={onOpen} data-twins-open>
        Aufräumen …
      </Button>
    </p>
  )
}
