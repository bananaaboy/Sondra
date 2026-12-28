/** Einstellungen → Google Drive. */
import { useState } from 'react'
import { connectDrive, disconnectDrive, driveLinked, openDriveDialog, setDriveSetting, useDrive } from '../../lib/googleDrive'
import { Button, Toggle } from '../ui/primitives'
import { Group } from './pieces'
import { CoverStoreLine } from '../CoverStoreLine'

export function DrivePart({ onLeave }: { onLeave: () => void }) {
  const drive = useDrive()
  const linked = driveLinked(drive)
  const [busy, setBusy] = useState(false)
  const account = drive.account ?? (drive.settings.email ? { name: drive.settings.name, email: drive.settings.email } : null)

  if (!drive.ready) return <p className="m-0 text-small text-prose">Sondra fragt nach, ob Google Drive eingerichtet ist …</p>
  if (!drive.configured) return <p className="m-0 text-small text-prose">Google Drive ist in dieser Fassung von Sondra nicht eingerichtet.</p>

  return (
    <>
      <Group>
        <p className="m-0 text-small text-prose" data-drive-state={linked ? 'linked' : drive.signingIn ? 'signing-in' : 'off'}>
          {drive.signingIn
            ? 'Die Anmeldung bei Google ist offen. Danach geht es hier von selbst weiter.'
            : linked
              ? `Verbunden${account?.email ? ` als ${account.email}` : ''}. Sondra sieht dort nur, was es selbst ablegt.`
              : 'Nicht verbunden. Mit Drive gleichen „Serien“, „Lesen“, die Galerie und — wenn Sie wollen — die Sperre alle Geräte desselben Google-Kontos ab.'}
        </p>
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
      </Group>
      {linked ? (
        <Group title="Was abgeglichen wird">
          <Toggle label="Heruntergeladenes in Drive speichern" checked={drive.settings.autoDownloads} onChange={(next) => setDriveSetting({ autoDownloads: next })} />
          <Toggle label="Serien über Drive abgleichen" checked={drive.settings.merkliste} onChange={(next) => setDriveSetting({ merkliste: next })} />
          <Toggle label="„Lesen“ über Drive abgleichen" checked={drive.settings.lesen} onChange={(next) => setDriveSetting({ lesen: next })} />
          <Toggle label="Cover in Drive ablegen" checked={drive.settings.cover} onChange={(next) => setDriveSetting({ cover: next })} />
          <CoverStoreLine className="pl-[40px]" />
          <Toggle label="Kalender über Drive abgleichen" checked={drive.settings.kalender} onChange={(next) => setDriveSetting({ kalender: next })} />
          <Toggle label="„Weiter bei“ über Drive abgleichen" checked={drive.settings.weiter} onChange={(next) => setDriveSetting({ weiter: next })} />
          <Toggle label="Wrapped-Tagebuch über Drive abgleichen" checked={drive.settings.tagebuch} onChange={(next) => setDriveSetting({ tagebuch: next })} />
        </Group>
      ) : null}
      <p role="note" className="m-0 rounded-nav bg-panel-cool px-[12px] py-[10px] text-small leading-[1.55] text-ink ring-1 ring-inset ring-rule">Was Sie in Drive speichern, verlässt dieses Gerät und liegt bei Google.</p>
    </>
  )
}
