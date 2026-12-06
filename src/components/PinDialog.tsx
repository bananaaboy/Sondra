/**
 * „PIN-Schutz“: setting, changing and taking away the PIN that seals the Merkliste, „Lesen“ and what belongs to them
 * on this device (`lib/vault.ts`). Opened from „Mehr“ in the Merkliste and in „Lesen“.
 *
 * 1.2.22: a PIN is typed on the same round pad the lock shows (`PinPad`) — once, then again to confirm; a password
 * keeps its fields („Stattdessen ein Passwort“). With a PIN set, „Mit Fingerabdruck entsperren“ where the device can.
 */
import { useEffect, useState } from 'react'
import { enrollFingerprint, fingerprintOffered, forgetFingerprint, lockNow, removePin, setPin, setVaultIdle, unlock, vaultSettings, type BioRecord, type FingerprintProblem } from '../lib/vault'
import { haptic } from '../lib/haptics'
import { PinPad } from './PinPad'
import { Button, Dialog, Field, TextInput, Toggle } from './ui/primitives'

const IDLE_MINUTES = 5

type Step = 'main' | 'new' | 'repeat' | 'current-change' | 'current-remove'

const FINGER_PROBLEM: Partial<Record<FingerprintProblem, string>> = {
  cancelled: 'Abgebrochen — der Fingerabdruck ist nicht eingerichtet.',
  none: 'Auf diesem Gerät ist noch kein Fingerabdruck hinterlegt. Richten Sie zuerst einen in den Einstellungen des Geräts ein.',
  'no-prf': 'Dieser Browser kann den Fingerabdruck nicht als Schlüssel für Sondra nutzen. In der Android-App geht es.',
  unavailable: 'Hier steht kein Fingerabdruck zur Verfügung.',
  locked: 'Zu viele Versuche mit dem Finger. Versuchen Sie es später noch einmal.',
  failed: 'Der Fingerabdruck liess sich nicht einrichten.',
}

export function PinDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="PIN-Schutz" size="md">
      <PinSettings open={open} />
    </Dialog>
  )
}

/** What the dialog holds, also a part of „Einstellungen“ (1.2.23). Back to its first step whenever it is put away. */
export function PinSettings({ open }: { open: boolean }) {
  const [settings, setSettings] = useState(() => vaultSettings())
  const [step, setStep] = useState<Step>('main')
  const [password, setPassword] = useState(false)
  const [current, setCurrent] = useState('')
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const [idle, setIdle] = useState(false)
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState(false)
  const [note, setNote] = useState<{ text: string; failed?: boolean } | null>(null)
  const [offered, setOffered] = useState<BioRecord['kind'] | null>(null)

  useEffect(() => {
    if (!open) {
      // Put away mid-entry: nothing typed stays, and no pad listens for keys any longer.
      setCurrent('')
      setFirst('')
      setSecond('')
      setBusy(false)
      setWrong(false)
      setStep('main')
      setPassword(false)
      setNote(null)
      return
    }
    setSettings(vaultSettings())
    void fingerprintOffered().then(setOffered)
  }, [open])

  const reset = () => {
    setCurrent('')
    setFirst('')
    setSecond('')
    setBusy(false)
    setWrong(false)
  }
  const fresh = () => setSettings(vaultSettings())
  const changing = settings !== null

  /** The new PIN, entered twice, is set (or replaces the old one). */
  const finish = async (pin: string) => {
    setBusy(true)
    try {
      await setPin(pin, idle ? IDLE_MINUTES : 0)
      fresh()
      haptic('success')
      setNote({ text: changing ? 'Neuer PIN gilt ab jetzt.' : 'PIN festgelegt. Merkliste und „Lesen“ liegen jetzt verschlüsselt auf diesem Gerät.' })
    } catch {
      setNote({ text: 'Der PIN liess sich nicht festlegen.', failed: true })
    }
    reset()
    setStep('main')
    setPassword(false)
  }

  const takeFirst = (pin: string) => {
    if (pin.length < 4) return setNote({ text: 'Mindestens vier Zeichen.', failed: true })
    setNote(null)
    setFirst(pin)
    setSecond('')
    setStep('repeat')
  }
  const takeSecond = (pin: string) => {
    if (pin !== first) {
      haptic('error')
      setWrong(true)
      setSecond('')
      return setNote({ text: 'Die beiden Eingaben sind nicht gleich. Noch einmal von vorn.', failed: true }), setFirst(''), setStep('new')
    }
    void finish(pin)
  }
  const checkCurrent = async (pin: string) => {
    setBusy(true)
    if (step === 'current-remove') {
      const ok = await removePin(pin)
      reset()
      if (!ok) return haptic('error'), setWrong(true), setNote({ text: 'Der PIN stimmt nicht.', failed: true })
      fresh()
      setStep('main')
      return setNote({ text: 'PIN entfernt. Die Daten liegen wieder unverschlüsselt auf diesem Gerät.' })
    }
    if (!(await unlock(pin))) {
      haptic('error')
      reset()
      setWrong(true)
      return setNote({ text: 'Der bisherige PIN stimmt nicht.', failed: true })
    }
    reset()
    setNote(null)
    setStep('new')
  }

  const toggleFinger = async (on: boolean) => {
    setBusy(true)
    setNote(null)
    if (on) {
      const result = await enrollFingerprint()
      haptic(result.ok ? 'success' : result.problem === 'cancelled' ? 'tick' : 'error')
      if (result.ok) setNote({ text: 'Ab jetzt öffnet auch Ihr Fingerabdruck Sondra. Der PIN gilt weiter.' })
      else setNote({ text: FINGER_PROBLEM[result.problem] ?? FINGER_PROBLEM.failed!, failed: result.problem !== 'cancelled' })
    } else {
      await forgetFingerprint()
      setNote({ text: 'Der Fingerabdruck öffnet Sondra nicht mehr — nur noch der PIN.' })
    }
    fresh()
    setBusy(false)
  }

  const digitsNow = settings?.digits === true
  /** One entry: the pad for digits, a field for a password. */
  const entry = (label: string, value: string, set: (v: string) => void, submit: (v: string) => void, length: number | null, hint?: string) =>
    password || (step.startsWith('current') && !digitsNow) ? (
      <form
        className="flex w-full flex-col gap-[10px]"
        onSubmit={(event) => {
          event.preventDefault()
          submit(value)
        }}
      >
        <Field label={label} hint={hint}>
          <TextInput type="password" autoComplete={step.startsWith('current') ? 'current-password' : 'new-password'} value={value} onChange={(event) => set(event.target.value)} aria-label={label} disabled={busy} autoFocus />
        </Field>
        <Button type="submit" disabled={busy || value.length < 4}>
          Weiter
        </Button>
      </form>
    ) : (
      <div className="flex flex-col items-center gap-[12px] py-[4px]">
        <p className="m-0 text-body font-semibold text-ink">{label}</p>
        <PinPad
          value={value}
          onChange={(next) => {
            set(next)
            if (next) setWrong(false)
          }}
          onSubmit={submit}
          length={length}
          disabled={busy}
          wrong={wrong}
          label={label}
        />
        {hint ? <p className="m-0 max-w-[300px] text-center text-small text-prose">{hint}</p> : null}
      </div>
    )

  return (
    <div className="flex flex-col gap-[16px]" data-pin-dialog>
      {step === 'main' && !settings ? (
        <>
          <p className="m-0 text-small leading-[1.55] text-prose">
            Mit einem PIN liegen Merkliste, „Lesen“, Kalender, die Stellen im Player und was Sie heruntergeladen haben verschlüsselt auf diesem Gerät. Sondra öffnet sie erst, wenn der PIN eingegeben ist. Er bleibt auf diesem Gerät — kein Server kennt ihn.
          </p>
          <Toggle label={`Nach ${IDLE_MINUTES} Minuten im Hintergrund wieder sperren`} checked={idle} onChange={setIdle} hint="Sonst fragt Sondra nur beim Start nach dem PIN." />
          <p className="m-0 text-small text-prose">
            Wer eine Kopie der Daten dieses Browsers hat, kann einen kurzen PIN mit Zeit durchprobieren — sechs Ziffern sind eine Million Versuche. Ein langes Passwort schützt viel besser. Vergessen heisst: was er schützt, lässt sich auf diesem Gerät nur noch löschen. Was in Google Drive oder Anytype liegt, schützt deren eigene Anmeldung, nicht dieser PIN.
          </p>
          <div className="flex flex-wrap gap-[8px]">
            <Button onClick={() => (setNote(null), setPassword(false), setStep('new'))}>PIN festlegen</Button>
            <Button variant="quiet" onClick={() => (setNote(null), setPassword(true), setStep('new'))}>
              Stattdessen ein Passwort
            </Button>
          </div>
        </>
      ) : step === 'new' ? (
        <>
          {entry(password ? 'Neues Passwort' : 'Neuer PIN', first, setFirst, takeFirst, null, password ? 'Mindestens vier Zeichen. Je länger, desto sicherer.' : 'Vier bis zwölf Ziffern, dann „Weiter“. Sechs oder mehr sind besser.')}
          <Button variant="quiet" onClick={() => (reset(), setStep('main'))}>
            Abbrechen
          </Button>
        </>
      ) : step === 'repeat' ? (
        <>
          {entry(password ? 'Passwort wiederholen' : 'PIN wiederholen', second, setSecond, takeSecond, password ? null : first.length)}
          <Button variant="quiet" onClick={() => (reset(), setStep('main'))}>
            Abbrechen
          </Button>
        </>
      ) : step === 'current-change' || step === 'current-remove' ? (
        <>
          {entry(
            digitsNow ? 'Bisheriger PIN' : 'Bisheriges Passwort',
            current,
            setCurrent,
            (value) => void checkCurrent(value),
            digitsNow ? settings?.length ?? null : null,
            step === 'current-remove' ? 'Danach liegen die Daten wieder unverschlüsselt auf diesem Gerät.' : undefined,
          )}
          <Button variant="quiet" onClick={() => (reset(), setStep('main'))}>
            Abbrechen
          </Button>
        </>
      ) : settings ? (
        <>
          <p className="m-0 text-body font-semibold">{settings.digits ? 'Ein PIN ist festgelegt.' : 'Ein Passwort ist festgelegt.'}</p>
          {offered || settings.bio ? (
            <Toggle
              label="Mit Fingerabdruck entsperren"
              checked={settings.bio !== null}
              disabled={busy}
              onChange={(on) => void toggleFinger(on)}
              hint={
                offered === 'android' || settings.bio === 'android'
                  ? 'Der Schlüssel zu Ihren Daten liegt dann zusätzlich im Schlüsselspeicher des Handys, den nur Ihr Finger öffnet. Kommt ein neuer Fingerabdruck dazu, gilt wieder nur der PIN.'
                  : 'Über einen Passkey dieses Geräts (Windows Hello, Touch ID). Nicht jeder Browser kann daraus einen Schlüssel machen — dann sagt Sondra es.'
              }
            />
          ) : null}
          <Toggle
            label={`Nach ${IDLE_MINUTES} Minuten im Hintergrund wieder sperren`}
            checked={settings.idle > 0}
            onChange={(on) => {
              setVaultIdle(on ? IDLE_MINUTES : 0)
              fresh()
            }}
            hint="Sonst fragt Sondra nur beim Start nach dem PIN."
          />
          <div className="flex flex-wrap gap-[8px]">
            <Button onClick={lockNow}>Jetzt sperren</Button>
            <Button variant="quiet" onClick={() => (setNote(null), setPassword(!settings.digits), setStep('current-change'))}>
              PIN ändern
            </Button>
            <Button variant="quiet" onClick={() => (setNote(null), setStep('current-remove'))}>
              PIN entfernen
            </Button>
          </div>
        </>
      ) : null}
      {note ? (
        <p role="status" className={`rise m-0 text-small ${note.failed ? 'font-semibold text-ink' : 'text-prose'}`}>
          {note.text}
        </p>
      ) : null}
    </div>
  )
}
