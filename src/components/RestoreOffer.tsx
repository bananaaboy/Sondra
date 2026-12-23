/**
 * „Letzte Sitzung wiederherstellen“ — above whatever tool is open, until the
 * person answers. A mark at the edge, like every other state note here, not
 * a dialog in the way: the page works while it stands there.
 */

import { useState } from 'react'
import { describeOffer, useKept } from '../hooks/useKeptSession'
import { useVault } from '../lib/useVault'
import { Locked } from './VaultGate'
import { Button, Dialog, Mark } from './ui/primitives'

export function RestoreOffer() {
  const offer = useKept((state) => state.offer)
  const keep = useKept((state) => state.keep)
  const restoring = useKept((state) => state.restoring)
  const error = useKept((state) => state.error)
  const restore = useKept((state) => state.restore)
  const discard = useKept((state) => state.discard)

  const locked = useVault().closed.has('session')
  const [asking, setAsking] = useState(false)

  if (!offer || !keep) return null
  if (locked)
    return (
      <div role="region" aria-label="Letzte Sitzung" className="rise flex flex-wrap items-center justify-between gap-[12px] border-b border-line pb-[16px]" data-session-locked>
        <p className="m-0 text-small text-prose">
          <span className="font-semibold text-ink">Letzte Sitzung: </span>gesperrt
        </p>
        <Button size="sm" variant="quiet" onClick={() => setAsking(true)}>
          Entsperren …
        </Button>
        <Dialog open={asking} onClose={() => setAsking(false)} title="Letzte Sitzung" size="md">
          {asking ? <Locked area="session" ask /> : null}
        </Dialog>
      </div>
    )

  return (
    <div role="region" aria-label="Letzte Sitzung" className="rise flex flex-wrap items-center gap-x-[16px] gap-y-[8px] border-b border-line pb-[16px]">
      <div className="flex min-w-0 flex-1 gap-[12px]">
        <Mark state={error ? 'warn' : 'measured'} />
        <p className="min-w-0 text-small leading-[1.55] text-prose">
          <span className="font-semibold text-ink">Letzte Sitzung: </span>
          <span className="value">{describeOffer(offer)}</span>
          {error ? <span className="block text-ink">Wiederherstellen ging nicht: {error}</span> : null}
        </p>
      </div>
      <div className="flex gap-[8px]">
        <Button size="sm" disabled={restoring} onClick={() => void restore()}>
          {restoring ? 'Wird geladen …' : 'Wiederherstellen'}
        </Button>
        <Button size="sm" variant="ghost" disabled={restoring} onClick={() => void discard()}>
          Verwerfen
        </Button>
      </div>
    </div>
  )
}
