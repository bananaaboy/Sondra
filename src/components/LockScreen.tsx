/**
 * Before anything of Sondra loads, when a PIN is set (`lib/vault.ts`): the PIN, and nothing else. The rest of the
 * page — every module that reads the Merkliste or „Lesen“ — is only fetched once the data key is open (`main.tsx`).
 *
 * 1.2.22 („so wie bei Anytype PIN lock“): a quiet screen in the middle — the mark, „PIN eingeben“, a row of dots and a
 * round number pad that opens at the last digit; a password keeps its field. Where a finger can open (`bio`), the
 * app asks for it as the screen comes up; a browser only on the key (a passkey wants a click). The edges the phone
 * keeps (`--edge-*`) stay clear.
 *
 * 1.3.0 („auf Desktop nicht wie auf dem Handy … Formen wie Squircles … animiert“): at a desk the screen is split —
 * on the left a picture of shapes that turn into one another with every digit (`LockArt`), the mark and one sentence
 * on what is locked; on the right the slots of `PinPad`. On a phone the same, stacked, with the picture small. The
 * right PIN spins the shapes open and lifts the screen away before Sondra loads behind it.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { forgetAll, unlock, unlockWithFingerprint, vaultSettings, waitBeforeTry, type FingerprintProblem } from '../lib/vault'
import { haptic } from '../lib/haptics'
import { FingerprintIcon, PinPad, usePinDesk } from './PinPad'
import { ART_STEPS, shapePath } from '../lib/shapes'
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
  const [opening, setOpening] = useState(false)
  const desk = usePinDesk()
  const field = useRef<HTMLInputElement>(null)

  // The right PIN: the shapes spin open, the screen lifts away, then Sondra (at once without motion).
  const open = useCallback(() => {
    haptic('success')
    setOpening(true)
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    window.setTimeout(onOpen, still ? 0 : 650)
  }, [onOpen])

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
    if (ok) return open()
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
    if (result.ok) return open()
    if (result.problem !== 'cancelled') haptic('error')
    if (result.problem === 'invalidated') setBio(null)
    if (result.problem !== 'cancelled') setProblem(PROBLEM[result.problem] ?? PROBLEM.failed!)
  }, [fingerBusy, open])

  // In the app the finger is asked for as the screen comes up, as a phone's own lock does.
  const askedOnce = useRef(false)
  useEffect(() => {
    if (askedOnce.current || bio !== 'android' || wait > 0) return
    askedOnce.current = true
    void tryFinger()
  }, [bio, wait, tryFinger])

  const seconds = Math.ceil(wait / 1000)
  const heading = forgetting ? 'PIN vergessen?' : digits ? 'PIN eingeben' : 'Passwort eingeben'
  return (
    <main
      className={`grid min-h-dvh place-items-center bg-canvas pb-[max(32px,var(--edge-bottom))] pl-[max(20px,var(--edge-left))] pr-[max(20px,var(--edge-right))] pt-[max(32px,var(--edge-top))] text-ink ${opening ? 'lock-away' : ''}`}
      data-sperre
    >
      <div className={desk ? 'grid w-full max-w-[920px] grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-[clamp(32px,6vw,96px)]' : 'flex w-full max-w-[360px] flex-col items-center gap-[28px] text-center'}>
        {desk ? (
          <div className="rise flex flex-col gap-[44px]">
            <LockArt step={pin.length} opening={opening} wrong={wrong && !pin} size={260} />
            <div className="flex flex-col gap-[10px]">
              <p className="m-0 font-wordmark text-[44px] leading-none">Sondra</p>
              <p className="m-0 max-w-[30ch] text-body text-prose">Merkliste, „Lesen“ und Kalender liegen verschlüsselt auf diesem Gerät. Erst der PIN öffnet sie.</p>
            </div>
          </div>
        ) : null}

        <div className={desk ? 'flex flex-col items-center gap-[28px] text-center' : 'contents'}>
          <div className="rise flex flex-col items-center gap-[10px]">
            {desk ? null : (
              <>
                <LockArt step={pin.length} opening={opening} wrong={wrong && !pin} size={72} />
                <p className="m-0 font-wordmark text-[34px] leading-none">Sondra</p>
              </>
            )}
            <h1 className="m-0 text-subheading font-semibold">{heading}</h1>
            {desk && digits && !forgetting ? <p className="m-0 text-small text-prose">Tippen Sie einfach los.</p> : null}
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
            opening={opening}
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
      </div>
    </main>
  )
}

/**
 * The lock's picture: three shapes on top of one another that step along `ART_STEPS` with every digit — each its own
 * step and its own turn, so they never line up — with the lock in the middle. Wrong: they pull into gems for a moment;
 * right: they spin open.
 */
function LockArt({ step, opening, wrong, size }: { step: number; opening: boolean; wrong: boolean; size: number }) {
  const layers = [
    { scale: 1, offset: 0, turn: 18, tint: 'bg-panel-soft' },
    { scale: 0.74, offset: 3, turn: -27, tint: 'bg-panel-mid' },
    { scale: 0.46, offset: 6, turn: 41, tint: 'bg-ink' },
  ]
  return (
    <span aria-hidden className="relative grid place-items-center" style={{ width: size, height: size }}>
      {layers.map((layer, index) => {
        const shape = wrong ? 'gem' : ART_STEPS[(step + layer.offset) % ART_STEPS.length]
        const turn = opening ? layer.turn * step + 180 * (index % 2 ? -1 : 1) : layer.turn * step
        return (
          <span
            key={index}
            className={`shape-morph absolute ${layer.tint}`}
            style={
              {
                width: size * layer.scale,
                height: size * layer.scale,
                clipPath: shapePath(shape),
                transform: `rotate(${turn}deg) scale(${opening ? 1.12 : 1})`,
              } as CSSProperties
            }
          />
        )
      })}
      <svg
        viewBox="0 0 24 24"
        width={Math.max(14, Math.round(size * 0.13))}
        height={Math.max(14, Math.round(size * 0.13))}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="relative text-on-ink"
      >
        <rect x="5" y="10.5" width="14" height="10" rx="3" />
        <path d={opening ? 'M8.5 10.5V7a3.5 3.5 0 0 1 7 0' : 'M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5'} />
      </svg>
    </span>
  )
}
