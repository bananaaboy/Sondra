/** Einstellungen → Geräte: this one and the others of the account. */
import { useEffect, useState } from 'react'
import { IN_ANDROID_APP, IN_DESKTOP_APP } from '../../lib/desktop'
import { isOnline, removeDevice, renameThisDevice, setDevicesEnabled, useDevices, type DeviceRecord } from '../../lib/devices'
import { driveLinked, useDrive } from '../../lib/googleDrive'
import { vaultSettings } from '../../lib/vault'
import { DeviceGlyph } from '../DeviceSend'
import { Button, TextInput } from '../ui/primitives'
import { Group, type PartId } from './pieces'

function seenLabel(device: DeviceRecord, now: number): string {
  if (isOnline(device, now)) return 'offen'
  const minutes = Math.max(1, Math.round((now - device.seen) / 60_000))
  if (minutes < 60) return `vor ${minutes} Min.`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `vor ${hours} Std.`
  return `vor ${Math.round(hours / 24)} Tagen`
}

/** What a device's signed record says about its PIN (1.3.1); older versions say nothing. */
function pinOf(caps: string[] | undefined): string {
  if (!caps?.some((cap) => cap.startsWith('pin'))) return 'PIN unbekannt (ältere Fassung)'
  if (caps.includes('pin-shared')) return 'PIN des Kontos'
  if (caps.includes('pin')) return 'eigener PIN'
  return 'ohne PIN'
}

export function DevicesPart({ go, onLeave }: { go: (id: PartId) => void; onLeave: () => void }) {
  const drive = useDrive()
  const devices = useDevices()
  const [naming, setNaming] = useState<string | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  const pin = vaultSettings()
  const linked = driveLinked(drive)

  const thisPin = pin ? (pin.shared ? 'PIN des Kontos — gilt auf allen Geräten, die ihn übernommen haben' : 'eigener PIN — nur auf diesem Gerät') : 'ohne PIN'

  return (
    <>
      <Group title="Dieses Gerät">
        <div className="flex items-start gap-[12px]" data-device-self>
          <span className="grid size-[40px] shrink-0 place-items-center rounded-nav bg-panel-soft text-ink">
            <DeviceGlyph kind={IN_ANDROID_APP ? 'android' : IN_DESKTOP_APP ? 'windows' : 'browser'} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
            {naming !== null ? (
              <form
                className="flex flex-wrap items-center gap-[8px]"
                onSubmit={(event) => {
                  event.preventDefault()
                  setBusy(true)
                  void renameThisDevice(naming.trim() || devices.self?.name || '')
                    .then(() => setNaming(null))
                    .finally(() => setBusy(false))
                }}
              >
                <TextInput value={naming} onChange={(event) => setNaming(event.target.value)} aria-label="Name dieses Geräts" maxLength={40} autoFocus className="max-w-[260px]" />
                <Button size="sm" type="submit" disabled={busy}>
                  Speichern
                </Button>
                <Button size="sm" variant="quiet" type="button" onClick={() => setNaming(null)}>
                  Abbrechen
                </Button>
              </form>
            ) : (
              <p className="m-0 text-body font-semibold text-ink">{devices.self?.name ?? 'Dieses Gerät'}</p>
            )}
            <p className="m-0 text-small text-prose">{devices.self?.platform ? `${devices.self.platform} · ` : ''}{thisPin}</p>
            <div className="flex flex-wrap gap-[8px] pt-[4px]">
              {devices.self && naming === null ? (
                <Button size="sm" variant="quiet" onClick={() => setNaming(devices.self?.name ?? '')}>
                  Umbenennen
                </Button>
              ) : null}
              <Button size="sm" variant="quiet" onClick={() => go('pin')}>
                {pin ? 'PIN einstellen' : 'PIN festlegen'}
              </Button>
            </div>
          </div>
        </div>
      </Group>

      <Group title="Ihre anderen Geräte">
        {!linked ? (
          <p className="m-0 text-small text-prose">Geräte desselben Google-Kontos finden sich über Google Drive. Melden Sie sich zuerst unter „Google Drive“ an.</p>
        ) : !devices.enabled ? (
          <>
            <p className="m-0 text-small text-prose">Ist dieses Gerät verbunden, sehen Sie hier Ihre anderen Geräte — wann sie zuletzt offen waren und ob sie mit PIN geschützt sind — und können ihnen Dateien schicken.</p>
            <div>
              <Button size="sm" onClick={() => void setDevicesEnabled(true)}>
                Dieses Gerät verbinden
              </Button>
            </div>
          </>
        ) : devices.status === 'joining' && devices.devices.length === 0 ? (
          <p className="m-0 text-small text-prose">Sondra sieht in Drive nach …</p>
        ) : devices.devices.length === 0 ? (
          <p className="m-0 text-small text-prose">Noch kein anderes Gerät. Öffnen Sie Sondra auf einem anderen Gerät mit demselben Google-Konto und verbinden Sie es dort.</p>
        ) : (
          <ul className="rise-list m-0 flex list-none flex-col gap-[4px] p-0" data-device-list>
            {devices.devices.map((device) => {
              const online = isOnline(device, now)
              return (
                <li key={device.id} className="flex max-w-none flex-wrap items-center gap-x-[12px] gap-y-[6px] rounded-card px-[4px] py-[8px]" data-device={device.id}>
                  <span className="relative grid size-[36px] shrink-0 place-items-center rounded-nav bg-panel-soft text-ink">
                    <DeviceGlyph kind={device.kind} className="h-[18px] w-[18px]" />
                    {online ? <span className="absolute -right-[2px] -top-[2px] size-[9px] rounded-pill bg-ink ring-2 ring-canvas" aria-hidden /> : null}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-body font-semibold text-ink">{device.name}</span>
                    <span className="text-small text-prose">
                      {device.platform} · {seenLabel(device, now)} · <span data-device-pin>{pinOf(device.caps)}</span>
                    </span>
                  </div>
                  {online ? null : asking === device.id ? (
                    <span className="flex items-center gap-[6px]">
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setBusy(true)
                          void removeDevice(device.id).finally(() => {
                            setBusy(false)
                            setAsking(null)
                          })
                        }}
                      >
                        Entfernen
                      </Button>
                      <Button size="sm" variant="quiet" onClick={() => setAsking(null)}>
                        Behalten
                      </Button>
                    </span>
                  ) : (
                    <Button size="sm" variant="quiet" onClick={() => setAsking(device.id)} aria-label={`${device.name} aus der Liste nehmen`}>
                      Aus der Liste …
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {linked && devices.enabled ? (
          <p className="m-0 text-small text-prose">
            Ein Gerät, das noch benutzt wird, trägt sich beim nächsten Öffnen wieder ein. Mit „PIN des Kontos“ gilt ein PIN, den Sie hier ändern, auf jedem dieser Geräte.
          </p>
        ) : null}
        {linked && devices.enabled ? (
          <div className="flex flex-wrap gap-[8px]">
            <Button
              size="sm"
              variant="quiet"
              onClick={() => {
                onLeave()
                location.hash = '#geraete'
              }}
            >
              Dateien senden …
            </Button>
            <Button size="sm" variant="quiet" onClick={() => void setDevicesEnabled(false)}>
              Dieses Gerät trennen
            </Button>
          </div>
        ) : null}
      </Group>
    </>
  )
}
