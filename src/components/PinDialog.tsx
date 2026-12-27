/**
 * „PIN-Schutz“: setting, changing and taking away the PIN that seals the Merkliste, „Lesen“ and what belongs to them
 * on this device (`lib/vault.ts`). Opened from „Mehr“ in the Merkliste and in „Lesen“.
 *
 * 1.2.22: a PIN is typed on the same round pad the lock shows (`PinPad`) — once, then again to confirm; a password
 * keeps its fields. With a PIN set, „Mit Fingerabdruck entsperren“ where the device can.
 *
 * 1.3.9: a pattern as well („mehr Optionen: per Muster, PIN, Passwort, Face Scan, Fingerabdruck“), chosen as the lock
 * is set up and whenever it is changed; and what is locked — „Merkliste“ and „Lesen“, or all of Sondra.
 */
import { useEffect, useState } from 'react'
import { bioName, enrollFingerprint, fingerprintOffered, forgetFingerprint, lockMethod, lockAtOnce, removePin, setPin, setVaultAreas, setVaultFlip, setVaultIdle, setVaultScope, DEFAULT_AREAS, LEAST, VAULT_AREAS, unlock, vaultSettings, type BioRecord, type FingerprintProblem, type VaultArea, type VaultMethod, type VaultScope } from '../lib/vault'
import { LOCK_WORDS } from '../lib/lockWords'
import { AREA_WORDS } from '../lib/vaultAreas'
import { flipOffered, LOCK_SHORTCUT, requestFlip } from '../lib/lockNow'
import { haptic } from '../lib/haptics'
import { connectDrive, driveLinked, useDrive } from '../lib/googleDrive'
import { useDriveShut } from '../lib/driveSeal'
import { refreshDevices, useDevices } from '../lib/devices'
import { adoptAccountPin, afterPinChanged, afterPinRemoved, checkAccountPin, declineAccountPin, keepLocal, pinShared, shareEverywhere, startAnewInDrive, useVaultShare } from '../lib/vaultShare'
import { LockScreen } from './LockScreen'
import { PatternPad } from './PatternPad'
import { PinPad } from './PinPad'
import { useVault } from '../lib/useVault'
import { Button, Dialog, Field, Notice, TextInput, Toggle } from './ui/primitives'

const IDLE_MINUTES = 5

type Step = 'main' | 'new' | 'repeat' | 'current-change' | 'current-remove' | 'adopt'

const bioProblem = (problem: FingerprintProblem, name: string): string =>
  ({
    cancelled: `Abgebrochen — ${name} ist nicht eingerichtet.`,
    none: `Auf diesem Gerät ist noch nichts hinterlegt. Richten Sie ${name} zuerst in den Einstellungen des Geräts ein.`,
    'no-prf': `Dieser Browser kann ${name} nicht als Schlüssel für Sondra nutzen. In der Android-App geht es.`,
    unavailable: `${name} steht hier nicht zur Verfügung.`,
    locked: 'Zu viele Versuche. Versuchen Sie es später noch einmal.',
    invalidated: `${name} liess sich nicht einrichten.`,
    failed: `${name} liess sich nicht einrichten.`,
  })[problem]

const Upper = (text: string) => text[0].toUpperCase() + text.slice(1)

const METHODS: VaultMethod[] = ['pin', 'pattern', 'password']
const METHOD_HINT: Record<VaultMethod, string> = {
  pin: 'Sechs bis zwölf Ziffern, dann „Weiter“. Keine Daten aus Ihrem Leben: Die probiert jemand zuerst.',
  password: `Mindestens ${LEAST.password} Zeichen. Je länger, desto sicherer — mehrere Wörter merken sich leicht.`,
  pattern: 'Mindestens sechs Punkte, je mehr, desto besser.',
}
const TOO_SHORT: Record<VaultMethod, string> = {
  pin: `Mindestens ${LEAST.pin} Ziffern.`,
  password: `Mindestens ${LEAST.password} Zeichen.`,
  pattern: `Mindestens ${LEAST.pattern} Punkte.`,
}

/** One of a few, as pills: how the lock opens, what it covers. */
function Pills<T extends string>({ label, value, options, disabled, onPick, ...data }: { label: string; value: T; options: readonly (readonly [T, string])[]; disabled?: boolean; onPick: (value: T) => void; 'data-vault-scope'?: string; 'data-vault-method'?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-[6px]" {...data}>
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          disabled={disabled}
          onClick={() => value !== id && onPick(id)}
          className={`rounded-pill px-[14px] py-[7px] text-small font-semibold transition-colors duration-200 disabled:opacity-50 ${value === id ? 'bg-ink text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

export function PinDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Sperre" size="md">
      <PinSettings open={open} />
    </Dialog>
  )
}

/** What the dialog holds, also a part of „Einstellungen“ (1.2.23). Back to its first step whenever it is put away. */
export function PinSettings({ open }: { open: boolean }) {
  const [settings, setSettings] = useState(() => vaultSettings())
  const [step, setStep] = useState<Step>('main')
  const [method, setMethod] = useState<VaultMethod>('pin')
  /** What a lock that is being set up will cover. */
  const [cover, setCover] = useState<VaultScope>('tabs')
  const [parts, setParts] = useState<readonly VaultArea[]>(DEFAULT_AREAS)
  const { locked: hidden } = useVault()
  const [current, setCurrent] = useState('')
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const [idle, setIdle] = useState(false)
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState(false)
  const [note, setNote] = useState<{ text: string; failed?: boolean } | null>(null)
  const [offered, setOffered] = useState<BioRecord['kind'] | null>(null)
  /** The account's secret is lost: asked once more before its lists in Drive go. */
  const [forgotten, setForgotten] = useState(false)
  const share = useVaultShare()
  const driveOn = useDrive((state) => state.connected)
  const driveIsLinked = useDrive((state) => driveLinked(state))
  /** Lists in Drive this device could not open. */
  const shut = useDriveShut((state) => state.shut.length > 0)

  useEffect(() => {
    if (!open) {
      // Put away mid-entry: nothing typed stays, and no pad listens for keys any longer.
      setCurrent('')
      setFirst('')
      setSecond('')
      setBusy(false)
      setWrong(false)
      setStep('main')
      setMethod('pin')
      setNote(null)
      setForgotten(false)
      return
    }
    setSettings(vaultSettings())
    void fingerprintOffered().then(setOffered)
    // Again once signed in: somebody who came here for the account's lock may have to do that first.
    void checkAccountPin().then(() => setSettings(vaultSettings()))
  }, [open, hidden, driveOn])

  const reset = () => {
    setCurrent('')
    setFirst('')
    setSecond('')
    setBusy(false)
    setWrong(false)
  }
  const fresh = () => {
    setSettings(vaultSettings())
    // The device's signed record says whether it has a PIN (1.3.1): written again with the next round.
    if (useDevices.getState().enabled) refreshDevices()
  }
  const changing = settings !== null
  const words = LOCK_WORDS[method]
  const own = LOCK_WORDS[settings?.method ?? 'pin']
  const account = LOCK_WORDS[share.record?.lock ? lockMethod(share.record.lock) : 'pin']

  /** The new PIN, entered twice, is set (or replaces the old one). */
  const finish = async (pin: string) => {
    setBusy(true)
    try {
      await setPin(pin, idle ? IDLE_MINUTES : 0, { method, scope: cover, areas: parts })
      if (changing) void afterPinChanged()
      fresh()
      haptic('success')
      setNote({ text: changing ? `${words.fresh} gilt ab jetzt.` : `${words.name} festgelegt. ${cover === 'all' ? 'Sondra öffnet ab jetzt erst damit.' : 'Was Sie gewählt haben, fragt ab jetzt danach.'}` })
    } catch {
      setNote({ text: `${words.name} liess sich nicht festlegen.`, failed: true })
    }
    reset()
    setStep('main')
  }

  const takeFirst = (pin: string) => {
    if (pin.length < LEAST[method]) return setNote({ text: TOO_SHORT[method], failed: true })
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
    if (step === 'adopt') {
      let ok = false
      try {
        ok = await adoptAccountPin(pin)
      } catch (error) {
        reset()
        setStep('main')
        return setNote({ text: error instanceof Error ? error.message : 'Die Sperre des Kontos liess sich nicht übernehmen.', failed: true })
      }
      reset()
      if (!ok) return haptic('error'), setWrong(true), setNote({ text: `Das ist nicht ${account.the} des Kontos.`, failed: true })
      haptic('success')
      fresh()
      setStep('main')
      return setNote({ text: `${Upper(account.the)} des Kontos gilt jetzt auch auf diesem Gerät. Eine Änderung irgendwo gilt dann überall.` })
    }
    if (step === 'current-remove') {
      const wasShared = pinShared()
      const ok = await removePin(pin)
      reset()
      if (!ok) return haptic('error'), setWrong(true), setNote({ text: own.wrong, failed: true })
      void afterPinRemoved(wasShared)
      fresh()
      setStep('main')
      return setNote({ text: wasShared ? `${own.name} entfernt — auf allen Geräten, sobald sie Drive das nächste Mal lesen.` : `${own.name} entfernt. Sondra öffnet wieder ohne Frage; die Daten bleiben mit dem Schlüssel dieses Geräts verschlüsselt.` })
    }
    if (!(await unlock(pin))) {
      haptic('error')
      reset()
      setWrong(true)
      return setNote({ text: own.wrong, failed: true })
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
      if (result.ok) setNote({ text: `Ab jetzt öffnet auch: ${bio.name}. ${Upper(own.the)} gilt weiter.` })
      else setNote({ text: bioProblem(result.problem, bio.name), failed: result.problem !== 'cancelled' })
    } else {
      await forgetFingerprint()
      setNote({ text: `${bio.name} öffnet Sondra nicht mehr — nur noch ${own.the}.` })
    }
    fresh()
    setBusy(false)
  }

  /** Another choice of parts: what changes sides is sealed or laid open now, pictures included — that can take a moment. */
  const changeCover = async (change: () => Promise<boolean>) => {
    setBusy(true)
    setNote(null)
    const slow = window.setTimeout(() => setNote({ text: 'Wird umgeschrieben …' }), 400)
    const ok = await change().catch(() => false)
    window.clearTimeout(slow)
    setNote(ok ? null : { text: 'Das liess sich nicht ändern.', failed: true })
    fresh()
    setBusy(false)
  }

  const scope = async (everywhere: boolean) => {
    if (everywhere === Boolean(settings?.shared)) return
    setBusy(true)
    setNote(null)
    try {
      if (everywhere) await shareEverywhere()
      else await keepLocal()
      haptic(everywhere ? 'toggle-on' : 'toggle-off')
      setNote({
        text: everywhere
          ? `${Upper(own.the)} gilt jetzt auf allen Ihren Geräten. Ein anderes Gerät fragt einmal danach, sobald es Drive liest.`
          : `${Upper(own.the)} gilt nur noch auf diesem Gerät. Die anderen behalten, was sie haben.`,
      })
    } catch (error) {
      setNote({ text: error instanceof Error ? error.message : 'Das ging nicht.', failed: true })
    }
    fresh()
    setBusy(false)
  }
  const anew = async () => {
    setBusy(true)
    setNote(null)
    try {
      const gone = await startAnewInDrive()
      setNote({ text: gone ? 'In Drive beginnen Ihre Listen neu, mit dem, was dieses Gerät hat.' : pinShared() ? 'In Drive liegt nichts mehr, das sich nicht öffnen lässt.' : 'Die Sperre gilt nicht mehr für das Konto.' })
    } catch (error) {
      setNote({ text: error instanceof Error ? error.message : 'Das ging nicht.', failed: true })
    }
    setForgotten(false)
    fresh()
    setBusy(false)
  }
  /** Nobody can open the lists in Drive any more: said what goes, asked once more. */
  const startOver = (
    <div className="rise flex flex-col gap-[8px] border-t border-rule/60 pt-[10px]">
      <p className="m-0 text-small leading-[1.55] text-prose">
        {settings?.shared ? 'Dann gehen' : 'Dann gilt die Sperre nicht mehr für das Konto, und'} die verschlüsselten Listen{settings?.shared ? '' : ' gehen'} in den Papierkorb von Drive, für 30 Tage. Ein Gerät, das die Sperre noch hat, legt seine Listen danach wieder dort ab. Hat keines sie mehr, bleibt nur, was hier steht.
      </p>
      <div className="flex flex-wrap gap-[8px]">
        <Button variant="quiet" disabled={busy} onClick={() => void anew()}>
          In Drive neu beginnen
        </Button>
        <Button variant="quiet" disabled={busy} onClick={() => setForgotten(false)}>
          Abbrechen
        </Button>
      </div>
    </div>
  )
  const offer =
    share.state === 'offer' && share.record?.lock && step === 'main' ? (
      <div className="rise flex flex-col gap-[10px] rounded-card bg-panel-soft px-[16px] py-[14px]" data-pin-offer>
        <p className="m-0 text-body font-semibold text-ink">Ihr Konto hat eine Sperre für alle Geräte</p>
        <p className="m-0 text-small leading-[1.55] text-prose">
          Festgelegt{share.record.by ? ` auf „${share.record.by}“` : ''}. Geben Sie {account.it} hier einmal ein, dann entsperren Sie auch dieses Gerät damit
          {settings ? ' — statt mit dem, was es jetzt hat' : ''}. {shut ? 'Ihre Listen in Drive sind damit verschlüsselt; danach gleicht auch dieses Gerät sie wieder ab.' : 'Ohne sie gleicht dieses Gerät verschlüsselte Listen in Drive nicht ab.'}
        </p>
        <div className="flex flex-wrap gap-[8px]">
          <Button onClick={() => (setNote(null), setStep('adopt'))}>{account.name} übernehmen</Button>
          {share.declined ? null : (
            <Button variant="quiet" onClick={declineAccountPin}>
              Nicht auf diesem Gerät
            </Button>
          )}
        </div>
        {forgotten ? (
          startOver
        ) : (
          <button type="button" onClick={() => setForgotten(true)} className="press self-start text-small text-prose underline decoration-rule underline-offset-[3px] hover:text-ink">
            {account.name} vergessen?
          </button>
        )}
      </div>
    ) : step === 'main' && shut ? (
      // Sent here by „Sperre eingeben …“, and there is nothing to take over: never an empty page.
      <div className="rise flex flex-col gap-[10px] rounded-card bg-panel-soft px-[16px] py-[14px]" data-pin-shut>
        <p className="m-0 text-body font-semibold text-ink">Ihre Listen in Drive sind verschlüsselt</p>
        {!driveOn ? (
          <>
            <p className="m-0 text-small leading-[1.55] text-prose">Die Sperre dazu liegt in Drive. Melden Sie sich dort an, dann können Sie sie hier eingeben.</p>
            {driveIsLinked ? (
              <Button className="self-start" onClick={() => void connectDrive()}>
                Drive anmelden
              </Button>
            ) : null}
          </>
        ) : share.checking || share.at === null ? (
          <p role="status" className="m-0 text-small text-prose">
            Sucht in Drive nach der Sperre Ihres Kontos …
          </p>
        ) : share.problem ? (
          <>
            <p role="alert" className="m-0 text-small leading-[1.55] text-prose">
              Die Sperre Ihres Kontos liess sich in Drive nicht lesen: {share.problem}
            </p>
            <Button variant="quiet" className="self-start" onClick={() => void checkAccountPin().then(fresh)}>
              Noch einmal versuchen
            </Button>
          </>
        ) : (
          <>
            <p className="m-0 text-small leading-[1.55] text-prose">
              {settings?.shared ? 'Verschlüsselt sind sie noch mit einer früheren Sperre' : 'Die Sperre dazu gilt nicht mehr für Ihr Konto'}. Öffnen Sie Sondra auf dem Gerät, auf dem sie zuletzt galt, und entsperren Sie es dort: Es legt die Listen von selbst neu ab, und dieses Gerät gleicht wieder ab.
            </p>
            {forgotten ? (
              startOver
            ) : (
              <button type="button" onClick={() => setForgotten(true)} className="press self-start text-small text-prose underline decoration-rule underline-offset-[3px] hover:text-ink">
                Dieses Gerät gibt es nicht mehr?
              </button>
            )}
          </>
        )}
      </div>
    ) : null
  const scopePills = (
    <div className="flex flex-col gap-[8px]" data-pin-scope>
      <p className="m-0 text-small font-semibold text-ink">Wo die Sperre gilt</p>
      <div role="radiogroup" aria-label="Wo die Sperre gilt" className="flex flex-wrap gap-[6px]">
        {([
          [false, 'Nur auf diesem Gerät'],
          [true, 'Auf allen Geräten'],
        ] as const).map(([everywhere, label]) => {
          const on = Boolean(settings?.shared) === everywhere
          return (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={busy || (everywhere && !driveOn && !on)}
              onClick={() => void scope(everywhere)}
              className={`rounded-pill px-[14px] py-[7px] text-small font-semibold transition-colors duration-200 disabled:opacity-50 ${on ? 'bg-ink text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`}
            >
              {label}
            </button>
          )
        })}
      </div>
      {settings?.shared ? (
        <p role="note" className="m-0 rounded-nav bg-panel-cool px-[12px] py-[10px] text-small leading-[1.55] text-ink ring-1 ring-inset ring-rule">
          Auch Ihre Listen in Drive sind damit verschlüsselt: Serien, Lesestände, Kalender, Profile. Ohne diese Eingabe kann sie niemand mehr lesen, auch Sie nicht. Der Schlüssel liegt verschlüsselt daneben (Sondra/Sperre). Wer Ihr Drive lesen kann, kann Eingaben durchprobieren — ein langes Passwort schützt am besten.
        </p>
      ) : (
        <p className="m-0 text-small text-prose">
          {driveOn ? 'Auf allen Geräten: überall dieselbe Eingabe, eine Änderung kommt von selbst auf jedes Gerät. Auch Ihre Listen in Drive sind dann verschlüsselt.' : 'Für alle Geräte muss Google Drive verbunden sein.'}
        </p>
      )}
    </div>
  )

  const bio = bioName()
  const wayIn = step.startsWith('current') ? (settings?.method ?? 'pin') : step === 'adopt' && share.record?.lock ? lockMethod(share.record.lock) : method
  /** What is set already may be shorter than what is asked for today. */
  const least = step === 'new' ? LEAST[wayIn] : 4
  /** One entry: the pad for digits, a field for a password. */
  const entry = (label: string, value: string, set: (v: string) => void, submit: (v: string) => void, length: number | null, hint?: string) =>
    wayIn === 'password' ? (
      <form
        className="flex w-full flex-col gap-[10px]"
        onSubmit={(event) => {
          event.preventDefault()
          submit(value)
        }}
      >
        <Field label={label} hint={hint}>
          <TextInput type="password" autoComplete={step.startsWith('current') || step === 'adopt' ? 'current-password' : 'new-password'} value={value} onChange={(event) => set(event.target.value)} aria-label={label} disabled={busy} autoFocus />
        </Field>
        <Button type="submit" disabled={busy || value.length < least}>
          Weiter
        </Button>
      </form>
    ) : wayIn === 'pattern' ? (
      <div className="flex w-full flex-col items-center gap-[10px] py-[4px]">
        <p className="m-0 text-body font-semibold text-ink">{label}</p>
        <PatternPad
          key={step}
          value={value}
          onChange={(next) => {
            set(next)
            if (next) setWrong(false)
          }}
          onSubmit={submit}
          disabled={busy}
          wrong={wrong}
          label={label}
          min={least}
        />
        {hint ? <p className="m-0 max-w-[300px] text-center text-small text-prose">{hint}</p> : null}
      </div>
    ) : (
      <div className="flex w-full flex-col items-center gap-[12px] py-[4px]">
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
          min={least}
        />
        {hint ? <p className="m-0 max-w-[300px] text-center text-small text-prose">{hint}</p> : null}
      </div>
    )

  const coverPart = (value: VaultScope, areas: readonly VaultArea[], pick: (value: VaultScope) => void, pickAreas: (areas: VaultArea[]) => void) => (
    <div className="flex flex-col gap-[8px]">
      <p className="m-0 text-small font-semibold text-ink">Was gesperrt ist</p>
      <Pills
        label="Was gesperrt ist"
        value={value}
        options={[['tabs', 'Einzelne Bereiche'], ['all', 'Alles']]}
        disabled={busy}
        onPick={(next) => (haptic(next === 'all' ? 'toggle-on' : 'toggle-off'), pick(next))}
        data-vault-scope=""
      />
      <p className="m-0 text-small text-prose">
        {value === 'all' ? 'Sondra fragt beim Start, bevor irgendetwas zu sehen ist.' : 'Sondra startet wie immer; was hier an ist, fragt, wenn Sie es öffnen.'}
      </p>
      {value === 'tabs' ? (
        <div className="flex flex-col divide-y divide-line" data-vault-areas>
          {VAULT_AREAS.map((area) => (
            <div key={area} className="py-[8px]" data-vault-area={area}>
              <Toggle
                label={AREA_WORDS[area].label}
                hint={AREA_WORDS[area].hint}
                checked={areas.includes(area)}
                disabled={busy}
                onChange={(on) => pickAreas(VAULT_AREAS.filter((entry) => (entry === area ? on : areas.includes(entry))))}
              />
            </div>
          ))}
        </div>
      ) : null}
      <p className="m-0 text-small text-prose">Eine einzelne Serie oder einen Ordner der Galerie sperren Sie dort über „Mehr“ — das fragt dann noch einmal extra.</p>
    </div>
  )

  // Behind the lock nothing here may be changed: first the lock, in its place.
  if (hidden && settings)
    return (
      <div className="flex flex-col gap-[16px]" data-pin-dialog>
        {open ? <LockScreen inline ask={false} what="Die Sperre" /> : null}
      </div>
    )

  return (
    <div className="flex flex-col gap-[16px]" data-pin-dialog>
      {offer}
      {step === 'adopt' && share.record?.lock ? (
        <>
          {entry(
            `${account.name} des Kontos`,
            current,
            setCurrent,
            (value) => void checkCurrent(value),
            share.record.lock.digits ? share.record.lock.length ?? null : null,
            `Danach öffnet ${account.the} des Kontos Sondra auch auf diesem Gerät.`,
          )}
          <Button variant="quiet" onClick={() => (reset(), setStep('main'))}>
            Abbrechen
          </Button>
        </>
      ) : step === 'main' && !settings ? (
        <>
          <p className="m-0 text-small leading-[1.55] text-prose">
            Was Sondra auf diesem Gerät ablegt, ist immer verschlüsselt — ohne Sperre mit einem Schlüssel, den das Gerät selbst hat. Mit Muster, PIN oder Passwort öffnet sich, was Sie hier wählen, erst nach Ihrer Eingabe, und der Schlüssel dazu entsteht daraus. Dazu kommt der Tresor: ein Ordner für beliebige Dateien. Was Sie wählen, bleibt auf diesem Gerät — kein Server kennt es.{offered ? ` Danach lässt sich auch ${bio.name} einrichten.` : ''}
          </p>
          {coverPart(cover, parts, setCover, setParts)}
          <Toggle label={`Nach ${IDLE_MINUTES} Minuten im Hintergrund wieder sperren`} checked={idle} onChange={setIdle} hint="Sonst fragt Sondra nur nach einem Neustart." />
          <p className="m-0 text-small text-prose">
            Wer eine Kopie der Daten dieses Browsers hat, kann ein Muster (höchstens rund 390 000) oder einen kurzen PIN (sechs Ziffern: eine Million) mit Zeit durchprobieren. Ein langes Passwort schützt viel besser. Vergessen heisst: Was gesperrt ist, lässt sich auf diesem Gerät nur noch löschen. Was in Google Drive oder Anytype liegt, schützt deren eigene Anmeldung, nicht diese Sperre.
          </p>
          <div className="flex flex-wrap gap-[8px]">
            <Button onClick={() => (setNote(null), setMethod('pin'), setStep('new'))}>PIN festlegen</Button>
            <Button variant="quiet" onClick={() => (setNote(null), setMethod('pattern'), setStep('new'))}>
              Muster festlegen
            </Button>
            <Button variant="quiet" onClick={() => (setNote(null), setMethod('password'), setStep('new'))}>
              Passwort festlegen
            </Button>
          </div>
        </>
      ) : step === 'new' ? (
        <>
          <Pills label="Womit entsperren" value={method} options={METHODS.map((id) => [id, LOCK_WORDS[id].name] as const)} disabled={busy} onPick={(next) => (reset(), setNote(null), setMethod(next))} data-vault-method="" />
          {entry(words.fresh, first, setFirst, takeFirst, null, METHOD_HINT[method])}
          <Button variant="quiet" onClick={() => (reset(), setStep('main'))}>
            Abbrechen
          </Button>
        </>
      ) : step === 'repeat' ? (
        <>
          {entry(words.again, second, setSecond, takeSecond, method === 'pin' ? first.length : null)}
          <Button variant="quiet" onClick={() => (reset(), setStep('main'))}>
            Abbrechen
          </Button>
        </>
      ) : step === 'current-change' || step === 'current-remove' ? (
        <>
          {entry(
            own.old,
            current,
            setCurrent,
            (value) => void checkCurrent(value),
            settings?.length ?? null,
            step === 'current-remove' ? 'Danach fragt Sondra nichts mehr, und auch der Tresor ist ohne Eingabe offen. Verschlüsselt bleibt alles, nur mit dem Schlüssel dieses Geräts.' : undefined,
          )}
          <Button variant="quiet" onClick={() => (reset(), setStep('main'))}>
            Abbrechen
          </Button>
        </>
      ) : settings ? (
        <>
          <p className="m-0 text-body font-semibold">Ein {own.name} ist festgelegt.</p>
          {settings.weak ? (
            <Notice tone="warn" title={`Ihr ${own.name} ist kurz`}>
              <p className="m-0" data-pin-weak>
                Ein Programm probiert ihn schnell durch. Heute verlangt Sondra mindestens {LEAST[settings.method]} {settings.method === 'pattern' ? 'Punkte' : 'Ziffern'} — über „{own.name} ändern“ legen Sie einen längeren fest, Ihre Daten bleiben dabei, wie sie sind.
              </p>
            </Notice>
          ) : null}
          {coverPart(
            settings.scope,
            settings.areas,
            (next) => void changeCover(() => setVaultScope(next)),
            (next) => void changeCover(() => setVaultAreas(next)),
          )}
          {offered || settings.bio ? (
            <Toggle
              label={`${bio.with} entsperren`}
              checked={settings.bio !== null}
              disabled={busy}
              onChange={(on) => void toggleFinger(on)}
              hint={
                offered === 'android' || settings.bio === 'android'
                  ? `Der Schlüssel zu Ihren Daten liegt dann zusätzlich im Schlüsselspeicher des Handys, den nur Sie öffnen. Kommt dort ein neuer Finger oder ein neues Gesicht dazu, gilt wieder nur ${own.the}.`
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
            hint="Sonst fragt Sondra nur nach einem Neustart."
          />
          {flipOffered() ? (
            <Toggle
              label="Sperren, wenn das Handy umgedreht wird"
              checked={settings.flip}
              disabled={busy}
              onChange={(on) => {
                void (on ? requestFlip() : Promise.resolve(true)).then((ok) => {
                  setVaultFlip(on && ok)
                  if (!ok) setNote({ text: 'Ohne die Bewegungssensoren geht das nicht — der Browser hat sie nicht freigegeben.', failed: true })
                  fresh()
                })
              }}
              hint="Auf den Bildschirm gelegt, sperrt Sondra sofort und hält an, was läuft. Nur solange Sondra offen ist."
            />
          ) : null}
          {scopePills}
          <div className="flex flex-wrap gap-[8px]">
            <Button onClick={() => void lockAtOnce()} title={LOCK_SHORTCUT}>
              Jetzt sperren
            </Button>
            <Button variant="quiet" onClick={() => (setNote(null), setMethod(settings.method), setStep('current-change'))}>
              {own.name} ändern
            </Button>
            <Button variant="quiet" onClick={() => (setNote(null), setStep('current-remove'))}>
              {own.name} entfernen
            </Button>
          </div>
          <p className="m-0 text-small text-prose">
            Sofort sperren: das Schloss oben in der Kopfzeile oder <span className="value text-ink">{LOCK_SHORTCUT}</span>.
          </p>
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
