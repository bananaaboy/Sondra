/**
 * Before anything of Sondra loads, when a PIN is set (`lib/vault.ts`): the PIN, and nothing else. The rest of the
 * page — every module that reads the Merkliste or „Lesen“ — is only fetched once the data key is open (`main.tsx`).
 *
 * 1.2.22 („so wie bei Anytype PIN lock“): a quiet screen in the middle — the mark, „PIN eingeben“, a row of dots and a
 * round number pad that opens at the last digit; a password keeps its field. Where a finger can open (`bio`), the
 * app asks for it as the screen comes up; a browser only on the key (a passkey wants a click). The edges the phone
 * keeps (`--edge-*`) stay clear.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { forgetAll, unlock, unlockWithFingerprint, vaultSettings, waitBeforeTry, type FingerprintProblem } from '../lib/vault'
import { haptic } from '../lib/haptics'
import { FingerprintIcon, PinPad } from './PinPad'
import { Button } from './ui/primitives'

const PROBLEM: Partial<Record<FingerprintProblem, string>> = {
  invalidated: 'Auf dem Handy wurde ein Fingerabdruck geändert. Geben Sie den PIN ein und richten Sie den Fingerabdruck danach neu ein.',
  locked: 'Zu viele Versuche mit dem Finger. Geben Sie den PIN ein.',
  none: 'Auf diesem Gerät ist kein Fingerabdruck eingerichtet.',
  unavailable: 'Der Fingerabdruck steht hier nicht zur Verfügung. Geben Sie den PIN ein.',
  'no-prf': 'Dieser Browser kann den Fingerabdruck nicht als Schlüssel nutzen. Geben Sie den PIN ein.',
  failed: 'Der Fingerabdruck hat nicht geöffnet. Geben Sie den PIN ein.',
}

export function LockScreen({ onOpen }: { onOpen: () => void }) {
  const settings = vaultSettings()
  const digits = settings?.digits === true
  const length = settings?.length ?? null
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [wait, setWait] = useState(() => waitBeforeTry())
  const [forgetting, setForgetting] = useState(false)
  const [bio, setBio] = useState(settings?.bio ?? null)
  const [fingerBusy, setFingerBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (wait <= 0) return undefined
    const timer = window.setInterval(() => setWait(waitBeforeTry()), 1000)
    return () => window.clearInterval(timer)
  }, [wait])
  useEffect(() => {
    if (!digits) field.current?.focus()
  }, [busy, digits])

  const tryPin = async (value: string) => {
    if (!value || busy || wait > 0) return
    setBusy(true)
    setProblem(null)
    const ok = await unlock(value)
    if (ok) return haptic('success'), onOpen()
    haptic('error')
    setBusy(false)
    setPin('')
    setWrong(true)
    const next = waitBeforeTry()
    setWait(next)
    setProblem(next > 0 ? 'Falscher PIN. Nach mehreren Fehlversuchen wartet Sondra, bevor es wieder fragt.' : 'Falscher PIN.')
  }

  const tryFinger = useCallback(async () => {
    if (fingerBusy) return
    setFingerBusy(true)
    setProblem(null)
    const result = await unlockWithFingerprint()
    setFingerBusy(false)
    if (result.ok) return haptic('success'), onOpen()
    if (result.problem !== 'cancelled') haptic('error')
    if (result.problem === 'invalidated') setBio(null)
    if (result.problem !== 'cancelled') setProblem(PROBLEM[result.problem] ?? PROBLEM.failed!)
  }, [fingerBusy, onOpen])

  // In the app the finger is asked for as the screen comes up, as a phone's own lock does.
  const askedOnce = useRef(false)
  useEffect(() => {
    if (askedOnce.current || bio !== 'android' || wait > 0) return
    askedOnce.current = true
    void tryFinger()
  }, [bio, wait, tryFinger])

  const seconds = Math.ceil(wait / 1000)
  return (
    <main
      className="grid min-h-dvh place-items-center bg-canvas pb-[max(32px,var(--edge-bottom))] pl-[max(20px,var(--edge-left))] pr-[max(20px,var(--edge-right))] pt-[max(32px,var(--edge-top))] text-ink"
      data-sperre
    >
      <div className="flex w-full max-w-[360px] flex-col items-center gap-[28px] text-center">
        <div className="rise flex flex-col items-center gap-[10px]">
          <span aria-hidden className="grid size-[56px] place-items-center rounded-pill bg-panel-soft">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <rect x="5" y="10.5" width="14" height="10" rx="3" />
              <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
            </svg>
          </span>
          <p className="m-0 font-wordmark text-[34px] leading-none">Sondra</p>
          <h1 className="m-0 text-subheading font-semibold">{forgetting ? 'PIN vergessen?' : digits ? 'PIN eingeben' : 'Passwort eingeben'}</h1>
        </div>

        {forgetting ? (
          <div className="rise flex flex-col gap-[14px] text-left">
            <p className="m-0 text-body text-prose">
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
        ) : digits ? (
          <PinPad
            value={pin}
            onChange={(next) => {
              setPin(next)
              if (next) setWrong(false)
            }}
            onSubmit={(value) => void tryPin(value)}
            length={length}
            min={4}
            disabled={busy || wait > 0}
            wrong={wrong}
            fingerprint={bio ? { onPress: () => void tryFinger(), busy: fingerBusy } : null}
            label="PIN"
          />
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void tryPin(pin)
            }}
            className="flex w-full flex-col gap-[12px]"
          >
            <input
              ref={field}
              type="password"
              autoComplete="current-password"
              aria-label="PIN"
              placeholder="Passwort"
              value={pin}
              disabled={busy}
              onChange={(event) => (setPin(event.target.value), setWrong(false))}
              className="value w-full rounded-nav border-0 bg-raised px-[16px] py-[14px] text-center text-subheading text-ink outline-none ring-1 ring-inset ring-rule focus:ring-2 focus:ring-ink"
            />
            <Button type="submit" disabled={!pin || busy || wait > 0}>
              {busy ? 'Wird geöffnet …' : 'Entsperren'}
            </Button>
            {bio ? (
              <Button variant="quiet" onClick={() => void tryFinger()} disabled={fingerBusy}>
                <FingerprintIcon size={18} />
                Mit Fingerabdruck
              </Button>
            ) : null}
          </form>
        )}

        {!forgetting ? (
          <div className="flex min-h-[44px] flex-col items-center gap-[6px]">
            {problem ? (
              <p role="alert" className="rise m-0 text-small font-semibold text-ink">
                {problem}
              </p>
            ) : busy ? (
              <p className="m-0 text-small text-prose">Wird geöffnet …</p>
            ) : null}
            {wait > 0 ? <p className="m-0 text-small text-prose">Nächster Versuch in {seconds} s.</p> : null}
          </div>
        ) : null}

        {!forgetting ? (
          <button type="button" onClick={() => setForgetting(true)} className="press text-small text-prose underline underline-offset-[3px] hover:text-ink">
            PIN vergessen?
          </button>
        ) : null}
      </div>
    </main>
  )
}
