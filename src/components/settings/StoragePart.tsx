/** Einstellungen → Speicher (1.3.10): what lies on this device, how much, and what can go. */
import { useCallback, useEffect, useState } from 'react'

import { formatBytes } from '../../lib/format'
import { haptic } from '../../lib/haptics'
import { cleanUp, measureStorage, type Measured, type StoreId, type StoreUse } from '../../lib/storageUse'
import type { ShapeName } from '../../lib/shapes'
import type { DeviceKeyKind } from '../../lib/deviceKey'
import { IN_DESKTOP_APP } from '../../lib/desktop'
import { deviceKeyKind } from '../../lib/vault'
import { useSession, type PanelId } from '../../state/store'
import { ShapeMark } from '../ShapeArt'
import { Button } from '../ui/primitives'
import { Group } from './pieces'

interface Words {
  title: string
  line: string
  shape: ShapeName
  tint: string
  go?: PanelId
  /** The button, and what is said before it is done. */
  clear?: { label: string; ask: string }
}

const WORDS: Record<StoreId, Words> = {
  kapitel: { title: 'Kapitel aus „Quellen“', line: 'Geladene Kapitel auf dem Handy', shape: 'burst', tint: 'bg-ink', go: 'reader', clear: { label: 'Entfernen, was in Drive liegt', ask: 'Diese Kapitel bleiben in Drive und lassen sich von dort lesen.' } },
  galerie: { title: 'Galerie', line: 'Bilder und ihre Vorschauen', shape: 'clover', tint: 'bg-muted', go: 'gallery', clear: { label: 'Geholte Kopien entfernen', ask: 'Nur Bilder, die auch in Drive liegen. Sie bleiben in der Galerie und kommen beim Ansehen wieder.' } },
  tresor: { title: 'Tresor', line: 'Verschlüsselte Dateien', shape: 'gem', tint: 'bg-prose', go: 'safe' },
  sitzung: { title: 'Letzte Sitzung', line: 'Die Dateien, die Sondra zum Wiederherstellen behält', shape: 'squircle', tint: 'bg-faint', clear: { label: 'Löschen', ask: 'Beim nächsten Start gibt es dann nichts wiederherzustellen. Was gerade offen ist, bleibt offen.' } },
  modelle: { title: 'Sprach- und Bildmodelle', line: 'Zum Erkennen und Vergrössern, einmal geladen', shape: 'cookie7', tint: 'bg-rule', clear: { label: 'Löschen', ask: 'Beim nächsten Gebrauch werden sie neu geladen.' } },
  cover: { title: 'Titelbilder und Kapitelnamen', line: 'Damit „Lesen“ sofort da ist', shape: 'cookie4', tint: 'bg-panel-strong', clear: { label: 'Leeren', ask: 'Das nächste Öffnen von „Lesen“ dauert länger; verloren geht nichts.' } },
  daten: { title: 'Serien, Lesestände, Einstellungen', line: 'Bleibt immer', shape: 'cookie9', tint: 'bg-ink' },
  programm: { title: 'Sondra selbst', line: 'Damit es ohne Internet geht', shape: 'circle', tint: 'bg-panel-strong' },
}

/** Who keeps the key everything here is sealed with (`lib/deviceKey.ts`), and what that is worth. */
const KEPT_BY: Record<DeviceKeyKind, string> = {
  windows: 'Den Schlüssel verwahrt Windows für Ihr Benutzerkonto: Eine Kopie dieser Daten ist auf einem anderen Rechner und in einem anderen Konto nicht zu lesen.',
  android: 'Den Schlüssel verwahrt der Schlüsselspeicher dieses Handys: Eine Kopie dieser Daten ist auf einem anderen Gerät nicht zu lesen.',
  browser: 'Den Schlüssel verwahrt dieser Browser, und keine Seite kann ihn auslesen. Wer das ganze Browserprofil kopiert, nimmt ihn allerdings mit — dagegen hilft eine Sperre mit eigenem Passwort.',
}

/** The portable app moves from computer to computer, so no Windows account can keep its key. */
const KEPT_PORTABLE = 'Den Schlüssel verwahrt die portable Fassung bei ihren Daten, damit sie auf jedem Rechner läuft. Wer den ganzen Ordner „Sondra-Daten“ kopiert, nimmt ihn mit — dagegen hilft eine Sperre mit eigenem Passwort.'

function Encryption() {
  const kind = deviceKeyKind()
  return (
    <Group title="Verschlüsselung">
      <p className="m-0 text-small leading-[1.55] text-prose" data-encryption={kind ?? 'none'}>
        {kind
          ? `Alles, was Sondra hier ablegt, ist verschlüsselt, auch ohne Sperre. ${kind === 'browser' && IN_DESKTOP_APP ? KEPT_PORTABLE : KEPT_BY[kind]}`
          : 'Dieser Browser kann keinen Schlüssel verwahren, etwa weil das Fenster privat ist. Was Sondra hier ablegt, ist deshalb lesbar; eine Sperre verschlüsselt es mit Ihrer Eingabe.'}
      </p>
      <p className="m-0 text-small leading-[1.55] text-prose">
        Lesbar bleibt, was andere Programme öffnen sollen: Downloads, Dateien in Ihren Ordnern und auf dem Handy die geladenen Kapitel. Private Dateien gehören in den Tresor.{IN_DESKTOP_APP ? '' : ' Ein Cover, dessen Anbieter das Auslesen verbietet, behält ausserdem Ihr Browser in seinem Zwischenspeicher.'}
      </p>
    </Group>
  )
}

function Row({ use, share, onCleaned, onLeave }: { use: StoreUse; share: number; onCleaned: () => void; onLeave: () => void }) {
  const words = WORDS[use.id]
  const [step, setStep] = useState<'idle' | 'ask' | 'busy' | 'failed'>('idle')
  const setPanel = useSession((state) => state.setPanel)
  const can = words.clear && (use.freeable === undefined ? use.bytes > 0 : use.freeable > 0)
  const clean = async () => {
    setStep('busy')
    try {
      await cleanUp(use.id)
      haptic('success')
      setStep('idle')
      onCleaned()
    } catch {
      setStep('failed')
    }
  }
  return (
    <li className="flex max-w-none flex-col gap-[8px] border-b border-line py-[12px] last:border-0" data-storage={use.id} data-bytes={use.bytes}>
      <div className="flex items-start gap-[12px]">
        <ShapeMark shape={words.shape} tint={words.tint} className="mt-[3px] size-[14px]" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-small font-semibold text-ink">{words.title}</span>
          <span className="text-small text-prose">
            {words.line}
            {use.count ? ` · ${use.count === 1 ? 'eine Datei' : `${use.count} Dateien`}` : ''}
          </span>
        </span>
        <span className="value shrink-0 text-small text-ink">{formatBytes(use.bytes)}</span>
      </div>
      <span aria-hidden className="h-[3px] overflow-hidden rounded-pill bg-panel-mid">
        <span className={`block h-full origin-left rounded-pill ${words.tint}`} style={{ transform: `scaleX(${share})` }} />
      </span>
      {step === 'ask' && words.clear ? (
        <div className="flex flex-col gap-[8px]" role="alert">
          <p className="m-0 text-small text-ink">{words.clear.ask}</p>
          <span className="flex flex-wrap gap-[8px]">
            <Button size="sm" onClick={() => void clean()}>
              {words.clear.label}
            </Button>
            <Button size="sm" variant="quiet" onClick={() => setStep('idle')}>
              Abbrechen
            </Button>
          </span>
        </div>
      ) : can || words.go || step === 'failed' ? (
        <span className="flex flex-wrap items-center gap-[8px]">
          {can && words.clear ? (
            <Button size="sm" variant="quiet" disabled={step === 'busy'} onClick={() => setStep('ask')}>
              {step === 'busy' ? 'Räumt auf …' : use.freeable ? `${words.clear.label} (${formatBytes(use.freeable)}) …` : `${words.clear.label} …`}
            </Button>
          ) : null}
          {words.go && use.bytes > 0 ? (
            <Button
              size="sm"
              variant="quiet"
              onClick={() => {
                onLeave()
                setPanel(words.go!)
              }}
            >
              Ansehen
            </Button>
          ) : null}
          {step === 'failed' ? <span className="text-small text-ink">! Das hat nicht geklappt.</span> : null}
        </span>
      ) : null}
    </li>
  )
}

export function StoragePart({ onLeave }: { onLeave: () => void }) {
  const [measured, setMeasured] = useState<Measured | null>(null)
  const [failed, setFailed] = useState(false)
  const measure = useCallback(() => {
    setFailed(false)
    measureStorage().then(setMeasured, () => setFailed(true))
  }, [])
  useEffect(measure, [measure])
  if (failed)
    return (
      <Group>
        <p role="alert" className="m-0 text-small text-ink">
          ! Der Speicher liess sich nicht ausmessen. In einem privaten Fenster gibt der Browser ihn nicht her.
        </p>
        <Button size="sm" variant="quiet" className="self-start" onClick={measure}>
          Erneut versuchen
        </Button>
      </Group>
    )
  if (!measured)
    return (
      <p role="status" className="m-0 text-small text-prose">
        Wird ausgemessen …
      </p>
    )
  const shown = measured.uses.filter((use) => use.bytes > 0).sort((a, b) => b.bytes - a.bytes)
  const sum = shown.reduce((total, use) => total + use.bytes, 0)
  return (
    <>
      <Group>
        <p className="m-0 flex items-baseline gap-[10px] text-ink">
          <span className="value text-[28px] leading-none" data-storage-sum>
            {formatBytes(sum)}
          </span>
          <span className="text-small text-prose">auf diesem Gerät</span>
        </p>
        <span aria-hidden className="flex h-[10px] gap-[2px] overflow-hidden rounded-pill bg-panel-mid">
          {shown.map((use) => (
            <span key={use.id} className={WORDS[use.id].tint} style={{ width: `${Math.max(1, (use.bytes / Math.max(1, sum)) * 100)}%` }} />
          ))}
        </span>
        {measured.quota ? (
          <p className="m-0 text-small text-prose">
            Der Browser gibt Sondra hier bis zu <span className="value text-ink">{formatBytes(measured.quota)}</span>.
            {measured.persisted === false ? ' Wird der Platz auf dem Gerät knapp, darf er davon etwas löschen — was Ihnen wichtig ist, gehört auch in Drive.' : ''}
          </p>
        ) : null}
      </Group>
      <Group>
        <ul className="m-0 flex list-none flex-col p-0">
          {shown.map((use) => (
            <Row key={use.id} use={use} share={use.bytes / Math.max(1, shown[0].bytes)} onCleaned={measure} onLeave={onLeave} />
          ))}
        </ul>
        <p className="m-0 text-small text-prose">Filme in einem Ordner und Dateien in Ihren Downloads gehören nicht dazu: die liegen nicht in Sondra.</p>
      </Group>
      <Encryption />
    </>
  )
}
