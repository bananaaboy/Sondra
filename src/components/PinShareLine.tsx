/**
 * The account's PIN, looked for and offered (1.3.1, `lib/vaultShare.ts`): when Google Drive is readable — at the start,
 * at a sign-in, every 20 minutes and on coming back to the window — Sondra looks at `Sondra/Sperre`. A shared PIN that
 * changed elsewhere is taken over quietly (it is the same key); one this device does not use yet is offered here in a
 * line, never taken by itself: typing it is the consent, in „Einstellungen“ → „PIN-Schutz“.
 */
import { useEffect } from 'react'
import { driveReadable, useDrive } from '../lib/googleDrive'
import { checkAccountPin, declineAccountPin, useVaultShare } from '../lib/vaultShare'
import { openSettings } from './Settings'

const EVERY = 20 * 60_000

export function PinShareLine() {
  const connected = useDrive((state) => state.connected)
  const offer = useVaultShare((state) => (state.state === 'offer' && !state.declined ? state.record : null))

  useEffect(() => {
    if (!connected) return
    let last = 0
    const look = () => {
      if (!driveReadable() || Date.now() - last < 60_000) return
      last = Date.now()
      void checkAccountPin()
    }
    const first = window.setTimeout(look, 4_000)
    const timer = window.setInterval(look, EVERY)
    const back = () => {
      if (document.visibilityState === 'visible') look()
    }
    document.addEventListener('visibilitychange', back)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', back)
    }
  }, [connected])

  if (!offer) return null
  return (
    <div role="status" className="shell rise flex flex-wrap items-center gap-x-[12px] gap-y-[4px] pt-[12px] text-small text-prose" data-pin-share-line>
      <span className="font-semibold text-ink">Ihr Konto hat eine Sperre für alle Geräte</span>
      <span className="min-w-0 flex-1">{offer.by ? `Festgelegt auf „${offer.by}“. ` : ''}Geben Sie sie hier einmal ein. Ohne sie gleicht dieses Gerät verschlüsselte Listen in Drive nicht ab.</span>
      <button type="button" onClick={() => openSettings('pin')} className="press text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
        Übernehmen …
      </button>
      <button type="button" onClick={declineAccountPin} className="press text-prose hover:text-ink">
        Nicht hier
      </button>
    </div>
  )
}
