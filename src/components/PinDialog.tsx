/**
 * „PIN-Schutz“: setting, changing and taking away the PIN that seals the Merkliste, „Lesen“ and what belongs to them
 * on this device (`lib/vault.ts`). Opened from „Mehr“ in the Merkliste and in „Lesen“.
 */
import { useState } from 'react'
import { lockNow, removePin, setPin, setVaultIdle, unlock, vaultSettings } from '../lib/vault'
import { Button, Dialog, Field, TextInput, Toggle } from './ui/primitives'

const IDLE_MINUTES = 5

export function PinDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [settings, setSettings] = useState(() => vaultSettings())
  const [mode, setMode] = useState<'main' | 'change' | 'remove'>('main')
  const [current, setCurrent] = useState('')
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const [idle, setIdle] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; failed?: boolean } | null>(null)

  const reset = () => {
    setCurrent('')
    setFirst('')
    setSecond('')
    setBusy(false)
  }
  const close = () => {
    reset()
    setMode('main')
    setNote(null)
    onClose()
  }
  const fresh = () => setSettings(vaultSettings())

  const newPinProblem = first.length < 4 ? 'Mindestens vier Zeichen.' : first !== second ? 'Die beiden Eingaben sind nicht gleich.' : null

  const create = async () => {
    if (newPinProblem) return setNote({ text: newPinProblem, failed: true })
    setBusy(true)
    try {
      await setPin(first, idle ? IDLE_MINUTES : 0)
      fresh()
      setNote({ text: 'PIN festgelegt. Merkliste und „Lesen“ liegen jetzt verschlüsselt auf diesem Gerät.' })
    } catch {
      setNote({ text: 'Der PIN liess sich nicht festlegen.', failed: true })
    }
    reset()
  }
  const change = async () => {
    if (newPinProblem) return setNote({ text: newPinProblem, failed: true })
    setBusy(true)
    if (!(await unlock(current))) {
      reset()
      return setNote({ text: 'Der bisherige PIN stimmt nicht.', failed: true })
    }
    await setPin(first)
    fresh()
    reset()
    setMode('main')
    setNote({ text: 'Neuer PIN gilt ab jetzt.' })
  }
  const remove = async () => {
    setBusy(true)
    const ok = await removePin(current)
    reset()
    if (!ok) return setNote({ text: 'Der PIN stimmt nicht.', failed: true })
    fresh()
    setMode('main')
    setNote({ text: 'PIN entfernt. Die Daten liegen wieder unverschlüsselt auf diesem Gerät.' })
  }

  const pinField = (label: string, value: string, set: (v: string) => void, hint?: string) => (
    <Field label={label} hint={hint}>
      <TextInput type="password" autoComplete="new-password" value={value} onChange={(event) => set(event.target.value)} aria-label={label} disabled={busy} />
    </Field>
  )

  return (
    <Dialog open={open} onClose={close} title="PIN-Schutz" size="md">
      <div className="flex flex-col gap-[14px]" data-pin-dialog>
        <p className="m-0 text-body text-prose">
          Mit einem PIN liegen Merkliste, „Lesen“, Kalender, die Stellen im Player und was Sie heruntergeladen haben verschlüsselt auf diesem Gerät. Sondra öffnet sie erst, wenn der PIN eingegeben ist. Er bleibt auf diesem Gerät — kein Server kennt ihn.
        </p>
        {!settings ? (
          <>
            {pinField('Neuer PIN', first, setFirst, 'Ziffern oder ein Passwort, mindestens vier Zeichen. Je länger, desto sicherer.')}
            {pinField('PIN wiederholen', second, setSecond)}
            <Toggle label={`Nach ${IDLE_MINUTES} Minuten im Hintergrund wieder sperren`} checked={idle} onChange={setIdle} hint="Sonst fragt Sondra nur beim Start nach dem PIN." />
            <p className="m-0 text-small text-muted">
              Wer eine Kopie der Daten dieses Browsers hat, kann einen kurzen PIN mit Zeit durchprobieren — sechs Ziffern sind eine Million Versuche. Ein langes Passwort schützt viel besser. Vergessen heisst: was er schützt, lässt sich auf diesem Gerät nur noch löschen. Was in Google Drive oder Anytype liegt, schützt deren eigene Anmeldung, nicht dieser PIN.
            </p>
            <Button onClick={() => void create()} disabled={busy || !first}>
              {busy ? 'Wird verschlüsselt …' : 'PIN festlegen'}
            </Button>
          </>
        ) : mode === 'change' ? (
          <>
            {pinField('Bisheriger PIN', current, setCurrent)}
            {pinField('Neuer PIN', first, setFirst, 'Mindestens vier Zeichen.')}
            {pinField('Neuen PIN wiederholen', second, setSecond)}
            <div className="flex flex-wrap gap-[8px]">
              <Button onClick={() => void change()} disabled={busy || !current || !first}>
                PIN ändern
              </Button>
              <Button variant="quiet" onClick={() => (reset(), setMode('main'))}>
                Abbrechen
              </Button>
            </div>
          </>
        ) : mode === 'remove' ? (
          <>
            {pinField('PIN', current, setCurrent, 'Danach liegen die Daten wieder unverschlüsselt auf diesem Gerät.')}
            <div className="flex flex-wrap gap-[8px]">
              <Button onClick={() => void remove()} disabled={busy || !current}>
                PIN entfernen
              </Button>
              <Button variant="quiet" onClick={() => (reset(), setMode('main'))}>
                Abbrechen
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="m-0 text-body font-semibold">Ein PIN ist festgelegt.</p>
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
              <Button variant="quiet" onClick={() => (setNote(null), setMode('change'))}>
                PIN ändern
              </Button>
              <Button variant="quiet" onClick={() => (setNote(null), setMode('remove'))}>
                PIN entfernen
              </Button>
            </div>
          </>
        )}
        {note ? (
          <p role="status" className={`m-0 text-small ${note.failed ? 'font-semibold text-ink' : 'text-prose'}`}>
            {note.text}
          </p>
        ) : null}
      </div>
    </Dialog>
  )
}
