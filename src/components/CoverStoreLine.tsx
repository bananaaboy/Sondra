/** How many covers lie in Drive (1.3.17): under the switch, in the Drive window and in the settings. */
import { syncCovers, useCoverStore } from '../lib/coverStore'
import { SEALED_TEXT } from '../lib/driveSeal'
import { useDrive } from '../lib/googleDrive'

export function CoverStoreLine({ className = '' }: { className?: string }) {
  const on = useDrive((state) => state.settings.cover)
  const store = useCoverStore()
  if (!on) return null
  const text = store.running
    ? `Legt Cover ab … ${store.kept} von ${store.total}`
    : store.problem
      ? store.problem === SEALED_TEXT
        ? 'Wartet auf die Sperre.'
        : store.problem
      : !store.at
        ? 'Noch nicht abgelegt — das geschieht kurz nach dem Start von selbst.'
        : store.total === 0
          ? 'Noch kein Cover mit einer Adresse auf Ihren Listen.'
          : `${store.kept} von ${store.total} Covern liegen in Drive${store.lost > 0 ? ` · ${store.lost === 1 ? 'eines gibt seine Seite' : `${store.lost} geben ihre Seiten`} nicht mehr her` : ''}`
  return (
    <p role="status" className={`m-0 flex max-w-none flex-wrap items-baseline gap-x-[14px] gap-y-[4px] text-small text-prose ${className}`} data-cover-store>
      <span>{text}</span>
      <button
        type="button"
        disabled={store.running}
        onClick={() => void syncCovers()}
        className="press rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink disabled:opacity-40"
      >
        Jetzt ablegen
      </button>
    </p>
  )
}
