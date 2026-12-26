/** Einstellungen → Über Sondra: the version, Wrapped’s journal, the full backup. */
import { useEffect, useRef, useState } from 'react'
import { IN_ANDROID_APP, IN_DESKTOP_APP } from '../../lib/desktop'
import { saveBytes } from '../../lib/download'
import { applyFullBackup, createFullBackup, inspectFullBackup, MIN_BACKUP_PASSWORD_LENGTH, type FullBackupApplyResult, type FullBackupPayload, type FullBackupSummary } from '../../lib/fullBackup'
import { haptic } from '../../lib/haptics'
import type { ThemeChoice } from '../../lib/theme'
import { checkPin, waitBeforeTry } from '../../lib/vault'
import { previewYear, wrappedWindow } from '../../lib/wrapped'
import { openWrapped } from '../wrapped/WrappedHost'
import { clearJournal, journalCounts, journalSince, setWrappedLogOn, useWrappedLog } from '../../lib/wrappedLog'
import { APP_VERSION } from '../../lib/version'
import { openGetAppDialog } from '../GetApp'
import { openWhatsNew } from '../WhatsNew'
import { Button, TextInput, Toggle } from '../ui/primitives'
import { useVault } from '../../lib/useVault'
import { Locked } from '../VaultGate'
import { SecretEntry } from '../SecretEntry'
import { Group } from './pieces'

const SINCE = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'long', year: 'numeric' })

/** The switch for what Wrapped notes as it happens, and what it holds this year. */
function WrappedJournal() {
  const { hidden } = useVault()
  const { on } = useWrappedLog()
  useWrappedLog((state) => state.version)
  const [asking, setAsking] = useState(false)
  const year = previewYear()
  const counts = journalCounts(year)
  const since = journalSince()
  const parts = [
    counts.ep ? `${counts.ep} ${counts.ep === 1 ? 'Folge' : 'Folgen'}` : '',
    counts.ch ? `${counts.ch} Kapitel` : '',
    counts.dl ? `${counts.dl} ${counts.dl === 1 ? 'Download' : 'Downloads'}` : '',
    counts.pic ? `${counts.pic} ${counts.pic === 1 ? 'Bild' : 'Bilder'}` : '',
  ].filter(Boolean)
  return (
    <div className="flex flex-col gap-[8px]" data-wrapped-journal>
      <Toggle
        label="Für Sondra Wrapped mitschreiben"
        checked={on}
        onChange={(next) => {
          setWrappedLogOn(next)
          haptic(next ? 'toggle-on' : 'toggle-off')
        }}
        hint="Jede Folge, die Sie abhaken, jedes Kapitel bis zur letzten Seite, jeder fertige Download und jedes Bild aus dem Leser wird gleich mit Datum festgehalten — auch wenn die Liste es später vergisst. Ganze Staffeln, die in einem Zug nachgetragen werden, zählen nicht. Liegt mit unter der Sperre; mit Google Drive auf allen Geräten dasselbe, sodass Laptop und Handy ein Jahr ergeben."
      />
      <p className="m-0 text-small text-prose" data-wrapped-journal-count>
        {hidden ? 'Was festgehalten ist, sehen Sie nach dem Entsperren.' : parts.length ? `${year} festgehalten: ${parts.join(', ')}` : `${year} ist noch nichts festgehalten.`}
        {since && !hidden ? ` · seit ${SINCE.format(since)}` : ''}
      </p>
      {parts.length && !hidden ? (
        asking ? (
          <span className="flex flex-wrap items-center gap-[8px]">
            <Button
              size="sm"
              onClick={() => {
                clearJournal()
                setAsking(false)
              }}
            >
              Festgehaltenes löschen
            </Button>
            <Button size="sm" variant="quiet" onClick={() => setAsking(false)}>
              Behalten
            </Button>
          </span>
        ) : (
          <span>
            <Button size="sm" variant="quiet" onClick={() => setAsking(true)}>
              Festgehaltenes löschen …
            </Button>
          </span>
        )
      ) : null}
    </div>
  )
}

/* -- Full backup („Komplett-Sicherung“) ------------------------------------------------------------------------- */

const BACKUP_DATE = new Intl.DateTimeFormat('de-CH', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

function formatBackupDate(iso: string): string {
  if (!iso) return ''
  const parsed = new Date(iso)
  return Number.isNaN(parsed.getTime()) ? '' : BACKUP_DATE.format(parsed)
}

function EyeGlyph({ shown }: { shown: boolean }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden className="size-[15px] shrink-0" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5Z" />
      <circle cx="10" cy="10" r="2.2" />
      {shown ? <path d="M3.5 16.5 16.5 3.5" /> : null}
    </svg>
  )
}

function formatApplySummary(result: FullBackupApplyResult): string {
  const parts: string[] = []
  if (result.merkliste.added > 0 || result.merkliste.updated > 0) {
    const sub = [
      result.merkliste.added ? `${result.merkliste.added} neu` : '',
      result.merkliste.updated ? `${result.merkliste.updated} aktualisiert` : '',
    ].filter(Boolean)
    parts.push(`Merkliste (${sub.join(', ')})`)
  }
  if (result.lesen.standsChanged > 0 || result.lesen.seriesChanged > 0 || result.lesen.extrasChanged > 0) {
    const sub = [
      result.lesen.seriesChanged ? `${result.lesen.seriesChanged} ${result.lesen.seriesChanged === 1 ? 'Serie' : 'Serien'}` : '',
      result.lesen.standsChanged ? `${result.lesen.standsChanged} ${result.lesen.standsChanged === 1 ? 'Lesestand' : 'Lesestände'}` : '',
      result.lesen.extrasChanged ? 'weitere Daten' : '',
    ].filter(Boolean)
    parts.push(`„Lesen“ (${sub.join(', ')})`)
  }
  if (result.profiles.added > 0 || result.profiles.updated > 0) {
    const sub = [
      result.profiles.added ? `${result.profiles.added} neu` : '',
      result.profiles.updated ? `${result.profiles.updated} aktualisiert` : '',
    ].filter(Boolean)
    parts.push(`Profile (${sub.join(', ')})`)
  }
  if (result.calendar.added > 0 || result.calendar.updated > 0) {
    const sub = [
      result.calendar.added ? `${result.calendar.added} neu` : '',
      result.calendar.updated ? `${result.calendar.updated} aktualisiert` : '',
    ].filter(Boolean)
    parts.push(`Kalender (${sub.join(', ')})`)
  }
  if (result.wrapped.added > 0) {
    parts.push(`Tagebuch (${result.wrapped.added} ${result.wrapped.added === 1 ? 'Eintrag' : 'Einträge'})`)
  }
  if (result.settings.applied > 0) {
    parts.push('Einstellungen übernommen')
  }
  const storageWarning =
    !result.merkliste.saved || !result.calendar.saved
      ? ' Hinweis: Der Gerätespeicher war teilweise voll — nicht alle Daten konnten gespeichert werden.'
      : ''
  if (parts.length === 0) {
    return `Alles aus dieser Sicherung war bereits auf aktuellem Stand.${storageWarning}`
  }
  return `Zusammengeführt: ${parts.join(' · ')}.${storageWarning}`
}

type ImportPhase =
  | { kind: 'idle' }
  | { kind: 'locked'; createdAt: string; appVersion: string }
  | { kind: 'preview'; encrypted: boolean; payload: FullBackupPayload; summary: FullBackupSummary }

/** Export and restore all portable Sondra data in one `.sondra` file, with optional encryption and preview. */
function FullBackupSection({ open, onThemeChange }: { open: boolean; onThemeChange: (choice: ThemeChoice) => void }) {
  const pickerRef = useRef<HTMLInputElement>(null)
  // On from the start (1.3.13): the file leaves the device, and there nothing else keeps it closed.
  const [encrypt, setEncrypt] = useState(true)
  const [exportPassword, setExportPassword] = useState('')
  const [showExportPassword, setShowExportPassword] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportNote, setExportNote] = useState<{ ok: boolean; text: string } | null>(null)

  const [importSource, setImportSource] = useState<{ name: string; bytes: Uint8Array } | null>(null)
  const [importPhase, setImportPhase] = useState<ImportPhase>({ kind: 'idle' })
  const [importPassword, setImportPassword] = useState('')
  const [showImportPassword, setShowImportPassword] = useState(false)
  const [inspecting, setInspecting] = useState(false)
  const [applying, setApplying] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [importResult, setImportResult] = useState<string | null>(null)

  // Clear in-progress passwords and staged files when the settings dialog closes.
  useEffect(() => {
    if (open) return
    setExportPassword('')
    setShowExportPassword(false)
    setExportNote(null)
    setImportSource(null)
    setImportPhase({ kind: 'idle' })
    setImportPassword('')
    setShowImportPassword(false)
    setImportError(null)
    setImportResult(null)
  }, [open])

  const passwordTooShort = encrypt && exportPassword.length < MIN_BACKUP_PASSWORD_LENGTH

  const handleExport = async () => {
    if (exporting || passwordTooShort) return
    setExporting(true)
    setExportNote(null)
    try {
      const backup = await createFullBackup(encrypt ? { password: exportPassword } : undefined)
      saveBytes(backup.bytes, backup.filename, 'application/json')
      haptic('success')
      setExportNote({
        ok: true,
        text: backup.encrypted
          ? `Sicherung „${backup.filename}“ gespeichert (verschlüsselt).`
          : `Sicherung „${backup.filename}“ gespeichert.`,
      })
      if (encrypt) setExportPassword('')
    } catch {
      haptic('error')
      setExportNote({ ok: false, text: 'Die Sicherung liess sich nicht erstellen.' })
    } finally {
      setExporting(false)
    }
  }

  const cancelImport = () => {
    setImportSource(null)
    setImportPhase({ kind: 'idle' })
    setImportPassword('')
    setShowImportPassword(false)
    setImportError(null)
  }

  const handlePickFile = async (file: File) => {
    setInspecting(true)
    setImportError(null)
    setImportResult(null)
    setImportPassword('')
    setShowImportPassword(false)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const inspected = await inspectFullBackup(bytes)
      if (!inspected.ok) {
        haptic('error')
        setImportSource(null)
        setImportPhase({ kind: 'idle' })
        setImportError(inspected.error)
        return
      }
      setImportSource({ name: file.name, bytes })
      if (inspected.needsPassword) {
        setImportPhase({ kind: 'locked', createdAt: inspected.createdAt, appVersion: inspected.appVersion })
      } else {
        setImportPhase({
          kind: 'preview',
          encrypted: inspected.encrypted,
          payload: inspected.payload,
          summary: inspected.summary,
        })
      }
    } catch {
      haptic('error')
      setImportSource(null)
      setImportPhase({ kind: 'idle' })
      setImportError('Die Datei liess sich nicht lesen.')
    } finally {
      setInspecting(false)
    }
  }

  const handleUnlock = async () => {
    if (!importSource || inspecting || !importPassword) return
    setInspecting(true)
    setImportError(null)
    try {
      const inspected = await inspectFullBackup(importSource.bytes, importPassword)
      if (!inspected.ok) {
        haptic('error')
        setImportError(inspected.error)
        return
      }
      if (inspected.needsPassword) {
        setImportError('Bitte geben Sie das Passwort oder den PIN ein.')
        return
      }
      haptic('success')
      setImportPassword('')
      setShowImportPassword(false)
      setImportPhase({
        kind: 'preview',
        encrypted: inspected.encrypted,
        payload: inspected.payload,
        summary: inspected.summary,
      })
    } catch {
      haptic('error')
      setImportError('Die Sicherung liess sich nicht entsperren.')
    } finally {
      setInspecting(false)
    }
  }

  const handleApply = () => {
    if (importPhase.kind !== 'preview' || applying) return
    setApplying(true)
    setImportError(null)
    try {
      const result = applyFullBackup(importPhase.payload)
      if (result.settings.theme) onThemeChange(result.settings.theme)
      haptic('success')
      setImportResult(formatApplySummary(result))
      setImportSource(null)
      setImportPhase({ kind: 'idle' })
    } catch {
      haptic('error')
      setImportError('Die Daten liessen sich nicht zusammenführen.')
    } finally {
      setApplying(false)
    }
  }

  return (
    <div className="flex flex-col gap-[12px]" data-full-backup>
      <p className="m-0 text-small leading-[1.55] text-prose">
        Sichert Merkliste, „Lesen“, Profile, Kalender, Einstellungen und das Wrapped-Tagebuch in einer einzigen Datei — ohne Anmeldedaten, Tokens oder PINs. Beim Einlesen wird zusammengeführt statt überschrieben: Neueres auf diesem Gerät bleibt erhalten.
      </p>

      <Toggle
        label="Mit Passwort verschlüsseln"
        checked={encrypt}
        onChange={(next) => {
          setEncrypt(next)
          setExportNote(null)
          if (!next) {
            setExportPassword('')
            setShowExportPassword(false)
          }
        }}
        hint="Empfohlen: ohne Passwort kann jeder die Datei lesen, der sie bekommt. Ein vergessenes Passwort lässt sich nicht zurückholen."
      />

      {encrypt ? (
        <div className="flex flex-col gap-[6px]">
          <div className="flex flex-wrap items-center gap-[8px]">
            <TextInput
              type={showExportPassword ? 'text' : 'password'}
              value={exportPassword}
              onChange={(event) => setExportPassword(event.target.value)}
              placeholder={`Mindestens ${MIN_BACKUP_PASSWORD_LENGTH} Zeichen`}
              aria-label="Passwort für die Sicherung"
              autoComplete="new-password"
              data-backup-export-password
              className="min-w-[180px] flex-1"
            />
            <Button
              size="sm"
              variant="quiet"
              type="button"
              aria-pressed={showExportPassword}
              aria-label={showExportPassword ? 'Passwort verbergen' : 'Passwort anzeigen'}
              onClick={() => setShowExportPassword((shown) => !shown)}
            >
              <EyeGlyph shown={showExportPassword} />
              {showExportPassword ? 'Verbergen' : 'Anzeigen'}
            </Button>
          </div>
          {exportPassword.length > 0 && passwordTooShort ? (
            <p className="m-0 text-micro text-muted">Mindestens {MIN_BACKUP_PASSWORD_LENGTH} Zeichen erforderlich.</p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-[8px]">
        <Button size="sm" data-backup-export disabled={exporting || passwordTooShort} onClick={() => void handleExport()}>
          {exporting ? 'Wird erstellt …' : 'Alles sichern'}
        </Button>
        <input
          ref={pickerRef}
          type="file"
          accept=".sondra,.json,application/json"
          className="hidden"
          aria-hidden
          tabIndex={-1}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void handlePickFile(file)
            event.target.value = ''
          }}
        />
        <Button
          size="sm"
          variant="quiet"
          data-backup-import
          disabled={exporting || inspecting || applying}
          onClick={() => pickerRef.current?.click()}
        >
          Sicherung einlesen
        </Button>
      </div>

      {exportNote ? (
        <p role={exportNote.ok ? 'status' : 'alert'} className={`m-0 text-small ${exportNote.ok ? 'text-prose' : 'font-medium text-ink'}`} data-backup-export-status>
          {exportNote.text}
        </p>
      ) : null}

      {importPhase.kind === 'locked' && importSource ? (
        <div className="part-in flex flex-col gap-[10px] rounded-card bg-panel-soft p-[14px]" data-backup-locked>
          <div className="flex flex-col gap-[2px]">
            <span className="text-small font-semibold text-ink">Verschlüsselte Sicherung</span>
            <span className="truncate text-small text-prose">
              {importSource.name}
              {formatBackupDate(importPhase.createdAt) ? ` · ${formatBackupDate(importPhase.createdAt)}` : ''}
              {importPhase.appVersion ? ` · Fassung ${importPhase.appVersion}` : ''}
            </span>
          </div>
          <form
            className="flex flex-col gap-[8px]"
            onSubmit={(event) => {
              event.preventDefault()
              void handleUnlock()
            }}
          >
            <div className="flex flex-wrap items-center gap-[8px]">
              <TextInput
                type={showImportPassword ? 'text' : 'password'}
                value={importPassword}
                onChange={(event) => {
                  setImportPassword(event.target.value)
                  if (importError) setImportError(null)
                }}
                placeholder="Passwort oder PIN eingeben"
                aria-label="Passwort oder PIN zum Entsperren"
                autoComplete="current-password"
                autoFocus
                data-backup-unlock-password
                className="min-w-[180px] flex-1"
              />
              <Button
                size="sm"
                variant="quiet"
                type="button"
                aria-pressed={showImportPassword}
                aria-label={showImportPassword ? 'Passwort verbergen' : 'Passwort anzeigen'}
                onClick={() => setShowImportPassword((shown) => !shown)}
              >
                <EyeGlyph shown={showImportPassword} />
                {showImportPassword ? 'Verbergen' : 'Anzeigen'}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-[8px]">
              <Button size="sm" type="submit" data-backup-unlock disabled={inspecting || !importPassword}>
                {inspecting ? 'Wird entsperrt …' : 'Entsperren'}
              </Button>
              <Button size="sm" variant="quiet" type="button" disabled={inspecting} onClick={cancelImport}>
                Abbrechen
              </Button>
            </div>
          </form>
          {importError ? (
            <p role="alert" className="m-0 text-small font-medium text-ink" data-backup-error>
              {importError}
            </p>
          ) : null}
        </div>
      ) : null}

      {importPhase.kind === 'preview' && importSource ? (
        <div className="part-in flex flex-col gap-[12px] rounded-card bg-panel-soft p-[14px]" data-backup-preview>
          <div className="flex flex-col gap-[2px]">
            <span className="text-small font-semibold text-ink">Vorschau: {importSource.name}</span>
            <span className="text-small text-prose">
              {[
                formatBackupDate(importPhase.summary.createdAt) ? `Erstellt am ${formatBackupDate(importPhase.summary.createdAt)}` : '',
                importPhase.summary.appVersion ? `Fassung ${importPhase.summary.appVersion}` : '',
                importPhase.encrypted ? 'verschlüsselt' : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-[20px] gap-y-[6px] border-t border-line/70 pt-[10px] text-small">
            <div className="contents">
              <dt className="text-prose">Merkliste</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.merklisteCount.toLocaleString('de-CH')}</dd>
            </div>
            <div className="contents">
              <dt className="text-prose">„Lesen“ · Serien</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.lesenSeriesCount.toLocaleString('de-CH')}</dd>
            </div>
            <div className="contents">
              <dt className="text-prose">„Lesen“ · Lesestände</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.lesenStandsCount.toLocaleString('de-CH')}</dd>
            </div>
            <div className="contents">
              <dt className="text-prose">Profile</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.profilesCount.toLocaleString('de-CH')}</dd>
            </div>
            <div className="contents">
              <dt className="text-prose">Kalender-Termine</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.calendarCount.toLocaleString('de-CH')}</dd>
            </div>
            <div className="contents">
              <dt className="text-prose">Wrapped-Tagebuch</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.journalCount.toLocaleString('de-CH')}</dd>
            </div>
            <div className="contents">
              <dt className="text-prose">Einstellungen</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.hasSettings ? 'enthalten' : 'keine'}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap items-center gap-[8px]">
            <Button size="sm" data-backup-apply disabled={applying} onClick={handleApply}>
              {applying ? 'Wird zusammengeführt …' : 'Zusammenführen'}
            </Button>
            <Button size="sm" variant="quiet" disabled={applying} onClick={cancelImport}>
              Abbrechen
            </Button>
          </div>
          {importError ? (
            <p role="alert" className="m-0 text-small font-medium text-ink" data-backup-error>
              {importError}
            </p>
          ) : null}
        </div>
      ) : null}

      {importPhase.kind === 'idle' && importError ? (
        <p role="alert" className="m-0 text-small font-medium text-ink" data-backup-error>
          {importError}
        </p>
      ) : null}

      {importResult ? (
        <p role="status" className="m-0 text-small text-prose" data-backup-result>
          {importResult}
        </p>
      ) : null}
    </div>
  )
}

/** `peek`: an early look at Wrapped was asked for and waits for the PIN. */
export function AboutPart({ open, peek, onPeek, onPeekOff, onClose, onDonate, donation, onThemeChange }: { open: boolean; peek: boolean; onPeek: () => void; onPeekOff: () => void; onClose: () => void; onDonate: () => void; donation: boolean; onThemeChange: (choice: ThemeChoice) => void }) {
  const { hidden } = useVault()
  return (
    <>
      <Group>
        {peek ? <PeekPin onOpen={onPeek} onCancel={onPeekOff} /> : null}
        <p className="m-0 text-small text-prose">
          Sondra <span className="font-mono text-ink">{APP_VERSION}</span>
          {IN_ANDROID_APP ? ' · Android-App' : IN_DESKTOP_APP ? ' · Windows-App' : ' · im Browser'}
        </p>
        {wrappedWindow().open ? null : (
          <p className="m-0 text-small text-prose" data-wrapped-later>
            Sondra Wrapped, Ihr Jahr in Zahlen, ist ab dem 1. Januar verfügbar.
          </p>
        )}
        <WrappedJournal />
        <div className="flex flex-wrap gap-[8px]">
          <Button
            size="sm"
            variant="quiet"
            onClick={() => {
              onClose()
              openWhatsNew()
            }}
          >
            Was ist neu
          </Button>
          {wrappedWindow().open ? (
            <Button
              size="sm"
              variant="quiet"
              data-wrapped-open
              onClick={() => {
                onClose()
                openWrapped(wrappedWindow().year)
              }}
            >
              Sondra Wrapped {wrappedWindow().year}
            </Button>
          ) : null}
          {IN_DESKTOP_APP || IN_ANDROID_APP ? null : (
            <Button
              size="sm"
              variant="quiet"
              onClick={() => {
                onClose()
                openGetAppDialog()
              }}
            >
              Sondra als App
            </Button>
          )}
          {donation ? (
            <Button size="sm" variant="quiet" data-donate-open onClick={onDonate}>
              Sondra unterstützen
            </Button>
          ) : null}
        </div>
      </Group>
      <Group title="Komplett-Sicherung">
        {hidden ? <Locked what="Die Sicherung" /> : <FullBackupSection open={open} onThemeChange={onThemeChange} />}
      </Group>
    </>
  )
}

/** The PIN once more before an early look; nothing else opens with it. */
function PeekPin({ onOpen, onCancel }: { onOpen: () => void; onCancel: () => void }) {
  const [wrong, setWrong] = useState(false)
  const [busy, setBusy] = useState(false)
  const submit = async (pin: string) => {
    if (busy || !pin) return
    if (waitBeforeTry() > 0) {
      setWrong(true)
      return
    }
    setBusy(true)
    const ok = await checkPin(pin)
    setBusy(false)
    if (ok) {
      haptic('success')
      onOpen()
      return
    }
    haptic('error')
    setWrong(true)
  }
  return (
    <div className="flex flex-col items-center gap-[12px] rounded-card bg-panel-soft p-[16px]" data-peek-pin>
      <SecretEntry busy={busy} wrong={wrong} onChange={() => setWrong(false)} onSubmit={(secret) => void submit(secret)} />
      <Button size="sm" variant="quiet" onClick={onCancel}>
        Abbrechen
      </Button>
    </div>
  )
}
