/**
 * This device's key can no longer be opened (`lib/deviceKey.ts`, 1.3.13): what Sondra kept here is sealed and stays
 * so. Nothing was written over it, so a second try loses nothing — the phone's key store or Windows may only have
 * stumbled. If it is gone for good, one way is left: start anew on this device. What lies in Google Drive or in a
 * backup file comes back from there.
 */
import { useState } from 'react'
import { deviceKeyKind, startAnew } from '../lib/vault'
import { LockArt } from './LockScreen'
import { Button } from './ui/primitives'

const WHY = {
  windows: 'Windows öffnet den Schlüssel dazu nicht. Das geschieht, wenn der Datenordner von einem anderen Computer oder Windows-Konto stammt oder das Passwort des Kontos zurückgesetzt wurde.',
  android: 'Android gibt den Schlüssel dazu gerade nicht heraus. Oft hilft es, das Handy neu zu starten.',
  browser: 'Der Browser hat den Schlüssel dazu nicht mehr. Das geschieht, wenn ein Teil der Websitedaten gelöscht wurde.',
}

export function LostKey() {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const kind = deviceKeyKind() ?? 'browser'
  return (
    <main
      data-geraeteschluessel="verloren"
      className="grid min-h-dvh place-items-center bg-canvas pb-[max(32px,var(--edge-bottom))] pl-[max(20px,var(--edge-left))] pr-[max(20px,var(--edge-right))] pt-[max(32px,var(--edge-top))] text-ink"
    >
      <div className="rise flex w-full max-w-[520px] flex-col gap-[24px]">
        <LockArt step={0} opening={false} wrong={false} size={72} />
        <div className="flex flex-col gap-[10px]">
          <p className="m-0 font-wordmark text-[34px] leading-none">Sondra</p>
          <h1 className="m-0 text-subheading font-semibold">Sondra kann seine Daten hier nicht öffnen</h1>
          <p className="m-0 text-body text-prose">Alles, was Sondra auf diesem Gerät ablegt, ist verschlüsselt. {WHY[kind]} Gelöscht ist nichts.</p>
        </div>
        {asking ? (
          <div role="group" aria-label="Neu anfangen" className="flex flex-col gap-[14px]">
            <p className="m-0 text-body text-prose">
              Gelöscht wird, was Sondra auf diesem Gerät gespeichert hat: Merkliste, „Lesen“, Kalender, Galerie, Einstellungen, Anmeldungen und die letzte Sitzung. Ihre eigenen Dateien bleiben. Was in Google Drive
              oder in einer Sicherung liegt, holen Sie danach von dort zurück.
            </p>
            <div className="flex flex-wrap gap-[8px]">
              <Button
                disabled={busy}
                onClick={() => {
                  setBusy(true)
                  void startAnew().finally(() => window.location.reload())
                }}
              >
                Löschen und neu anfangen
              </Button>
              <Button variant="quiet" disabled={busy} onClick={() => setAsking(false)}>
                Abbrechen
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-[8px]">
            <Button onClick={() => window.location.reload()}>Erneut versuchen</Button>
            <Button variant="quiet" onClick={() => setAsking(true)}>
              Hier neu anfangen …
            </Button>
          </div>
        )}
      </div>
    </main>
  )
}
