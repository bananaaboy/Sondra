/**
 * Before anything of Sondra loads, when a PIN is set (`lib/vault.ts`): the PIN, and nothing else. The rest of the
 * page — every module that reads the Merkliste or „Lesen“ — is only fetched once the data key is open (`main.tsx`).
 */
import { useEffect, useRef, useState } from 'react'
import { forgetAll, unlock, vaultSettings, waitBeforeTry } from '../lib/vault'
import { Button } from './ui/primitives'

export function LockScreen({ onOpen }: { onOpen: () => void }) {
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [wait, setWait] = useState(() => waitBeforeTry())
  const [forgetting, setForgetting] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const digits = vaultSettings()?.digits === true

  useEffect(() => {
    if (wait <= 0) return undefined
    const timer = window.setInterval(() => setWait(waitBeforeTry()), 1000)
    return () => window.clearInterval(timer)
  }, [wait])
  useEffect(() => field.current?.focus(), [busy])

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!pin || busy || wait > 0) return
    setBusy(true)
    setProblem(null)
    const ok = await unlock(pin)
    if (ok) return onOpen()
    setBusy(false)
    setPin('')
    const next = waitBeforeTry()
    setWait(next)
    setProblem(next > 0 ? 'Falscher PIN. Nach mehreren Fehlversuchen wartet Sondra, bevor es wieder fragt.' : 'Falscher PIN.')
  }

  const seconds = Math.ceil(wait / 1000)
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-[20px] py-[40px] text-ink" data-sperre>
      <div className="flex w-full max-w-[380px] flex-col gap-[20px]">
        <div className="flex flex-col gap-[6px]">
          <p className="m-0 font-wordmark text-[40px] leading-none">Sondra</p>
          <h1 className="m-0 text-heading-sm">Gesperrt</h1>
          <p className="m-0 text-body text-prose">Merkliste, „Lesen“ und was dazugehört liegen verschlüsselt auf diesem Gerät. Mit Ihrem PIN werden sie geöffnet.</p>
        </div>
        {forgetting ? (
          <div className="flex flex-col gap-[12px] rounded-card bg-panel-soft p-[16px]">
            <p className="m-0 text-body font-semibold">PIN vergessen?</p>
            <p className="m-0 text-small text-prose">
              Ohne den PIN lässt sich nichts davon öffnen — auch nicht von Sondra. Sie können nur löschen, was er geschützt hat: Merkliste, „Lesen“, Kalender und die Stellen im Player auf diesem Gerät. Was in Google Drive liegt, kommt nach der nächsten Anmeldung dort zurück.
            </p>
            <div className="flex flex-wrap gap-[8px]">
              <Button
                onClick={() => {
                  setBusy(true)
                  void forgetAll().then(onOpen)
                }}
                disabled={busy}
              >
                Löschen und ohne PIN weiter
              </Button>
              <Button variant="quiet" onClick={() => setForgetting(false)}>
                Abbrechen
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-[12px]">
            <label className="flex flex-col gap-[6px]">
              <span className="text-small text-prose">PIN</span>
              <input
                ref={field}
                type="password"
                inputMode={digits ? 'numeric' : 'text'}
                autoComplete="current-password"
                aria-label="PIN"
                value={pin}
                disabled={busy}
                onChange={(event) => setPin(event.target.value)}
                className="value w-full rounded-nav border-0 bg-raised px-[14px] py-[12px] text-subheading tracking-[0.3em] text-ink outline-none ring-1 ring-inset ring-rule focus:ring-ink"
              />
            </label>
            {problem ? (
              <p role="alert" className="m-0 text-small font-semibold text-ink">
                {problem}
              </p>
            ) : null}
            {wait > 0 ? <p className="m-0 text-small text-prose">Nächster Versuch in {seconds} s.</p> : null}
            <Button type="submit" disabled={!pin || busy || wait > 0}>
              {busy ? 'Wird geöffnet …' : 'Entsperren'}
            </Button>
            <button type="button" onClick={() => setForgetting(true)} className="press self-start text-small text-prose underline underline-offset-[3px] hover:text-ink">
              PIN vergessen?
            </button>
          </form>
        )}
      </div>
    </main>
  )
}
