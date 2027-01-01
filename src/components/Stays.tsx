/**
 * A long list stays as it is while one of its entries is open (1.3.19). It used to be taken away and made again on the way
 * back: with three hundred series a phone stood still for half a second before anything moved. Now it only steps aside —
 * hidden, its effects put to rest (React's `Activity`) — and is there in the same frame when one comes back.
 *
 * Back again it first shows what it showed; what changed meanwhile (a chapter read, a star) follows right
 * after, in pieces that leave the page free. Anything that happens before that brings it up to date at once. What is no
 * longer to be seen (locked by itself, outside the profile, removed) is never shown again, not even for that moment.
 */
import { Activity, startTransition, useEffect, useRef, useState, type ReactNode } from 'react'

/** A shorter list is made anew as quickly as it is uncovered. */
const LONG = 40

/** Whether anything of `before` is missing from `now`. */
function gone(before: readonly string[], now: readonly string[]): boolean {
  const there = new Set(now)
  return before.some((id) => !there.has(id))
}

/** `ids`: what the list holds, in order. */
export function Stays({ away, ids, children }: { away: boolean; ids: readonly string[]; children: ReactNode }) {
  /** Shows the list as it was when one left it. */
  const [frozen, setFrozen] = useState(false)
  const held = useRef<{ list: ReactNode; ids: readonly string[] } | null>(null)
  const [left, setLeft] = useState(false)
  const arrived = useRef<ReactNode>(null)
  if (held.current && held.current.ids !== ids && gone(held.current.ids, ids)) held.current = { list: children, ids }
  const kept = held.current !== null && held.current.ids.length > LONG

  if (away && !frozen && kept) setFrozen(true)
  if (away && !left && kept) setLeft(true)
  if (away) arrived.current = null
  else if (frozen) {
    if (arrived.current === null) arrived.current = children
    else if (arrived.current !== children) setFrozen(false)
  }
  if (!away && !frozen) held.current = { list: children, ids }
  useEffect(() => {
    if (!away && frozen) startTransition(() => setFrozen(false))
  }, [away, frozen])

  if (away && !kept) return null
  return (
    <Activity mode={away ? 'hidden' : 'visible'}>
      {/* What stands already does not arrive a second time (`theme.css`). */}
      <div className="contents" data-stays={left ? '' : undefined}>
        {frozen && held.current ? held.current.list : children}
      </div>
    </Activity>
  )
}
