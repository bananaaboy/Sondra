/**
 * „Einstellungen“ (1.2.23: „Einstellungen, wo nicht Tab sind, … Google Drive, PIN und so weiter“): one window, opened
 * from the gear in the header (and the footer, and `openSettings()` from anywhere), for what belongs to this device
 * and not to a tool — appearance and vibration, Google Drive, the PIN, how the reader sits, what plays and what
 * chimes, the session, messages to the phone, and which Sondra this is.
 *
 * Nothing here is new as a setting except vibration; the rest stood where it acts (Drive in its window, the PIN under
 * „Mehr“ in Merkliste and „Lesen“, the reader's slider in its rail, pausing in the player's gear) and still does.
 * This is the one place where all of it can be found without knowing where to look. A line and air between the parts,
 * no boxes.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { useKept } from '../hooks/useKeptSession'
import { getDownloadChimeEnabled, setDownloadChimeEnabled } from '../lib/backgroundDownload'
import { IN_ANDROID_APP, IN_DESKTOP_APP } from '../lib/desktop'
import { connectDrive, disconnectDrive, driveLinked, openDriveDialog, setDriveSetting, useDrive } from '../lib/googleDrive'
import { HAPTICS_SUPPORTED, haptic, setHapticsEnabled, useHapticsEnabled } from '../lib/haptics'
import { hasWindowEvents, setPauseOnMinimize, usePauseOnMinimize } from '../lib/pauseOnMinimize'
import { setReaderDevice, useReaderDevice, type BandPlace } from '../lib/readerDevice'
import type { ThemeChoice } from '../lib/theme'
import { APP_VERSION } from '../lib/version'
import { openGetAppDialog } from './GetApp'
import { PinSettings } from './PinDialog'
import { PushSettingsLink } from './PushSettings'
import { openWhatsNew } from './WhatsNew'
import { Button, Dialog, Toggle } from './ui/primitives'

export const OPEN_SETTINGS_EVENT = 'sondra:einstellungen'

/** Opens „Einstellungen“ from anywhere; the gear in the header holds the window. */
export function openSettings(): void {
  window.dispatchEvent(new Event(OPEN_SETTINGS_EVENT))
}

/** A few choices of which one holds, as pills. */
function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="flex flex-col gap-[8px]">
      <span className="text-small text-prose">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-[6px]">
        {options.map((option) => {
          const on = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => {
                if (!on) haptic('tick')
                onChange(option.value)
              }}
              className={`press rounded-pill px-[14px] py-[6px] text-small transition-colors ${on ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Part({ title, children, id }: { title: string; children: ReactNode; id: string }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-[14px] border-t border-rule/70 pt-[18px] first:border-t-0 first:pt-0" data-settings-part={id}>
      <h3 id={id} className="m-0 text-body font-semibold text-ink">
        {title}
      </h3>
      {children}
    </section>
  )
}

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'light', label: 'Hell' },
  { value: 'system', label: 'Wie das System' },
  { value: 'dark', label: 'Dunkel' },
]
const BANDS: { value: BandPlace; label: string }[] = [
  { value: 'bottom', label: 'Unten' },
  { value: 'left', label: 'Links' },
  { value: 'right', label: 'Rechts' },
]

function DrivePart({ onLeave }: { onLeave: () => void }) {
  const drive = useDrive()
  const linked = driveLinked(drive)
  const [busy, setBusy] = useState(false)
  const account = drive.account ?? (drive.settings.email ? { name: drive.settings.name, email: drive.settings.email } : null)

  if (!drive.ready) return <p className="m-0 text-small text-prose">Sondra fragt nach, ob Google Drive eingerichtet ist …</p>
  if (!drive.configured) return <p className="m-0 text-small text-prose">Google Drive ist in dieser Fassung von Sondra nicht eingerichtet.</p>

  return (
    <>
      <p className="m-0 text-small text-prose" data-drive-state={linked ? 'linked' : drive.signingIn ? 'signing-in' : 'off'}>
        {drive.signingIn
          ? 'Die Anmeldung bei Google ist offen. Danach geht es hier von selbst weiter.'
          : linked
            ? `Verbunden${account?.email ? ` als ${account.email}` : ''}. Sondra sieht dort nur, was es selbst ablegt.`
            : 'Nicht verbunden. Mit Drive gleichen Merkliste und „Lesen“ alle Geräte desselben Google-Kontos ab.'}
      </p>
      {linked ? (
        <div className="flex flex-col gap-[12px]">
          <Toggle label="Heruntergeladenes in Drive speichern" checked={drive.settings.autoDownloads} onChange={(next) => setDriveSetting({ autoDownloads: next })} />
          <Toggle label="Merkliste über Drive abgleichen" checked={drive.settings.merkliste} onChange={(next) => setDriveSetting({ merkliste: next })} />
          <Toggle label="„Lesen“ über Drive abgleichen" checked={drive.settings.lesen} onChange={(next) => setDriveSetting({ lesen: next })} />
        </div>
      ) : null}
      <div className="flex flex-wrap gap-[8px]">
        {linked ? (
          <Button
            size="sm"
            variant="quiet"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void disconnectDrive().finally(() => setBusy(false))
            }}
          >
            Trennen
          </Button>
        ) : drive.signingIn ? null : (
          // Opened in the click itself: a browser lets a sign-in window through only from there.
          <Button size="sm" onClick={() => void connectDrive()}>
            Bei Google anmelden
          </Button>
        )}
        <Button
          size="sm"
          variant="quiet"
          onClick={() => {
            onLeave()
            openDriveDialog()
          }}
        >
          Ordner, Projekte und Übertragungen …
        </Button>
      </div>
      <p role="note" className="m-0 rounded-nav bg-panel-cool px-[12px] py-[10px] text-small leading-[1.55] text-ink ring-1 ring-inset ring-rule">Was Sie in Drive speichern, verlässt dieses Gerät und liegt bei Google.</p>
    </>
  )
}

export function SettingsDialog({ open, onClose, themeChoice, onThemeChange }: { open: boolean; onClose: () => void; themeChoice: ThemeChoice; onThemeChange: (choice: ThemeChoice) => void }) {
  const vibration = useHapticsEnabled()
  const reader = useReaderDevice()
  const pause = usePauseOnMinimize((state) => state.on)
  const keep = useKept((state) => state.keep)
  const setKeep = useKept((state) => state.setKeep)
  const [chime, setChime] = useState(getDownloadChimeEnabled)
  useEffect(() => {
    if (open) setChime(getDownloadChimeEnabled())
  }, [open])

  return (
    <Dialog open={open} onClose={onClose} title="Einstellungen" size="md">
      <div className="flex flex-col gap-[22px] pb-[max(0px,var(--edge-bottom))]" data-settings>
        <Part title="Darstellung und Gefühl" id="einstellungen-darstellung">
          <Choice label="Erscheinungsbild" value={themeChoice} options={THEMES} onChange={onThemeChange} />
          {HAPTICS_SUPPORTED ? (
            <Toggle
              label="Vibration"
              checked={vibration}
              onChange={setHapticsEnabled}
              hint={
                IN_ANDROID_APP
                  ? 'Ein kurzes Antippen beim PIN, bei Schaltern, beim Ziehen der Seiten, bei +1 und wenn etwas fertig ist. Ist die Berührungsrückmeldung des Handys aus, bleibt es still.'
                  : 'Ein kurzes Antippen beim PIN, bei Schaltern, beim Ziehen der Seiten, bei +1 und wenn etwas fertig ist.'
              }
            />
          ) : (
            <p className="m-0 text-small text-prose">Vibration gibt es auf einem Handy — in der Android-App und in Chrome auf Android. Dieses Gerät kann nicht vibrieren.</p>
          )}
        </Part>

        <Part title="Google Drive" id="einstellungen-drive">
          <DrivePart onLeave={onClose} />
        </Part>

        <Part title="PIN-Schutz" id="einstellungen-pin">
          <PinSettings open={open} />
        </Part>

        <Part title="Lesen auf diesem Gerät" id="einstellungen-lesen">
          <Choice label="Seitenleiste im Leser" value={reader.band} options={BANDS} onChange={(band) => setReaderDevice({ band })} />
          <Toggle label="Vollbild beim Öffnen eines Kapitels" checked={reader.fullscreen} onChange={(fullscreen) => setReaderDevice({ fullscreen })} hint="Gilt für alle Serien auf diesem Gerät. Der Browser kann es ablehnen; dann bleibt es beim Fenster." />
        </Part>

        <Part title="Abspielen und Herunterladen" id="einstellungen-abspielen">
          <Toggle
            label="Beim Minimieren pausieren"
            checked={pause}
            onChange={setPauseOnMinimize}
            hint={
              hasWindowEvents()
                ? 'Alles, was in Sondra spielt — Player, Ton, Vorschauen — hält an, wenn das Fenster minimiert wird.'
                : 'Alles, was in Sondra spielt, hält an, wenn die Seite verlassen wird — auch beim Wechsel zu einem anderen Tab.'
            }
          />
          <Toggle
            label="Klang, wenn ein Download fertig ist"
            checked={chime}
            onChange={(next) => {
              setDownloadChimeEnabled(next)
              setChime(next)
            }}
          />
          <Toggle
            label="Sitzung auf diesem Gerät behalten"
            checked={keep}
            onChange={(next) => void setKeep(next)}
            hint={keep ? 'Nach dem Schliessen oder einem Update bietet Sondra die Dateien wieder an.' : 'Schliessen löscht alles. Für fremde oder geteilte Rechner.'}
          />
          <PushSettingsLink />
        </Part>

        <Part title="Über Sondra" id="einstellungen-ueber">
          <p className="m-0 text-small text-prose">
            Sondra <span className="font-mono text-ink">{APP_VERSION}</span>
            {IN_ANDROID_APP ? ' · Android-App' : IN_DESKTOP_APP ? ' · Windows-App' : ' · im Browser'}
          </p>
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
          </div>
        </Part>
      </div>
    </Dialog>
  )
}

/** The gear in the header; it holds the window, so the footer and others open it by event. */
export function SettingsButton({ themeChoice, onThemeChange }: { themeChoice: ThemeChoice; onThemeChange: (choice: ThemeChoice) => void }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onOpen = () => setOpen(true)
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen)
  }, [])
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Einstellungen"
        aria-label="Einstellungen"
        aria-haspopup="dialog"
        data-settings-button
        className="press flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-nav text-ink hover:bg-panel-soft sm:h-[32px] sm:w-[32px]"
      >
        <svg viewBox="0 0 24 24" className="h-[17px] w-[17px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1.1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.56 1.03z" />
        </svg>
      </button>
      <SettingsDialog open={open} onClose={() => setOpen(false)} themeChoice={themeChoice} onThemeChange={onThemeChange} />
    </>
  )
}
