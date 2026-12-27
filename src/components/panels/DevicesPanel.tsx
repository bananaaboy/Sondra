/**
 * „Geräte“: this device among the others of the same Google account, and
 * files to any of them.
 *
 * The page answers three things in order: is this device linked (a switch,
 * and what that puts into Drive), which others are there and which are open
 * right now, and what is on its way. Sending is a click on a device — or
 * files dropped on it; the other side is asked and says yes.
 */

import { useEffect, useRef, useState, type DragEvent } from 'react'

import {
  adoptFormer,
  can,
  dismissFormer,
  forgetThisDevice,
  isOnline,
  refreshDevices,
  removeDevice,
  renameThisDevice,
  sendText,
  sendToDevice,
  TEXT_MAX,
  setDevicesEnabled,
  shortId,
  useDevices,
  type DeviceRecord,
} from '../../lib/devices'
import { connectDrive, driveLinked, useDrive } from '../../lib/googleDrive'
import { useSession } from '../../state/store'
import { DeviceGlyph, TransferRow } from '../DeviceSend'
import { Button, Card, Field, Notice, Reveal, SectionHead, TextInput } from '../ui/primitives'
import { serverProblem, setServers, useServers } from '../../lib/deviceServers'
import { EmptyState, ToolHead } from '../PageHead'
import { Loading } from '../ShapeArt'
import { RemoteButton, TrustedDevices } from '../DeviceLink'

function seenLabel(device: DeviceRecord, now: number): string {
  if (isOnline(device, now)) return 'offen'
  const minutes = Math.max(1, Math.round((now - device.seen) / 60_000))
  if (minutes < 60) return `zuletzt vor ${minutes} Min.`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `zuletzt vor ${hours} Std.`
  return `zuletzt vor ${Math.round(hours / 24)} Tagen`
}

/** Ticks once a minute, so „offen“ and „vor 3 Min.“ stay true while the page is open. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

/**
 * A line of text or a link to one device. It goes through Drive like every
 * message and is shown there as a card, so the form says that and nothing
 * more: no „delivered“ it could not know.
 */
function TextForm({ device, onClose }: { device: DeviceRecord; onClose: () => void }) {
  const [text, setText] = useState('')
  const [phase, setPhase] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [problem, setProblem] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => field.current?.focus(), [])
  const submit = async () => {
    setPhase('sending')
    setProblem(null)
    try {
      await sendText(device.id, text)
      setPhase('sent')
      setText('')
    } catch (error) {
      setPhase('idle')
      setProblem(error instanceof Error ? error.message : String(error))
    }
  }
  return (
    <form
      className="rise flex w-full basis-full flex-col gap-[8px]"
      onSubmit={(event) => {
        event.preventDefault()
        if (text.trim() && phase !== 'sending') void submit()
      }}
    >
      <label className="flex flex-col gap-[4px]">
        <span className="text-small text-prose">Text oder Link an „{device.name}“</span>
        <textarea
          ref={field}
          value={text}
          maxLength={TEXT_MAX}
          rows={3}
          onChange={(event) => {
            setText(event.target.value)
            if (phase === 'sent') setPhase('idle')
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClose()
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && text.trim()) {
              event.preventDefault()
              void submit()
            }
          }}
          className="w-full resize-y rounded-nav border-0 bg-raised px-[12px] py-[8px] text-small text-ink outline-none ring-1 ring-inset ring-rule placeholder:text-muted hover:ring-muted focus:ring-ink"
          placeholder="https://… oder ein paar Zeilen"
        />
      </label>
      <div className="flex flex-wrap items-center gap-[8px]">
        <Button type="submit" size="sm" disabled={!text.trim() || phase === 'sending'}>
          {phase === 'sending' ? 'Sendet …' : 'Senden'}
        </Button>
        <Button type="button" size="sm" variant="quiet" onClick={onClose}>
          Schliessen
        </Button>
        <span aria-live="polite" className="text-small text-prose">
          {phase === 'sent' ? '● Gesendet — erscheint dort, sobald Sondra offen ist.' : problem ? `! ${problem}` : ''}
        </span>
      </div>
    </form>
  )
}

/**
 * A server of one's own for devices in different networks. Folded: most people
 * have all their devices in one Wi-Fi, and Drive is there for the rest. Nothing
 * is filled in by Sondra and no server is built in.
 */
function OwnServer() {
  const saved = useServers()
  const [draft, setDraft] = useState({ stun: saved.stun, turn: saved.turn, user: saved.user, password: saved.password })
  const [state, setState] = useState<'idle' | 'saved'>('idle')
  const stunProblem = serverProblem(draft.stun, 'stun')
  const turnProblem = serverProblem(draft.turn, 'turn')
  const dirty = draft.stun !== saved.stun || draft.turn !== saved.turn || draft.user !== saved.user || draft.password !== saved.password
  const active = Boolean(saved.stun.trim() || saved.turn.trim())
  const change = (patch: Partial<typeof draft>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setState('idle')
  }
  return (
    <Reveal label={active ? 'Eigener Server für andere Netze (gesetzt)' : 'Eigener Server für andere Netze'} defaultOpen={active}>
      <form
        className="flex flex-col gap-[12px]"
        onSubmit={(event) => {
          event.preventDefault()
          if (stunProblem || turnProblem) return
          setServers({ stun: draft.stun.trim(), turn: draft.turn.trim(), user: draft.user.trim(), password: draft.password })
          setState('saved')
        }}
      >
        <Card tone="slate" className="p-[14px]">
          <p className="text-small leading-[1.55] text-prose">
            Geräte in verschiedenen Netzen finden sich nur mit Hilfe eines Servers. Sondra bringt keinen mit und trägt keinen ein: dieser Server sähe die
            Netzadresse jedes Ihrer Geräte. Wenn Sie einen eigenen oder einen vertrauten haben, tragen Sie ihn hier ein; die Dateien bleiben auch über einen
            Relay-Server (TURN) verschlüsselt. Der Server und seine Adressen reisen in der Nachricht an das andere Gerät mit.
          </p>
        </Card>
        <Field label="STUN-Server" hint={stunProblem ?? 'Sagt jedem Gerät, wie es von aussen erreichbar ist. Genügt oft schon.'}>
          <TextInput value={draft.stun} onChange={(event) => change({ stun: event.target.value })} placeholder="stun:beispiel.de:3478" aria-invalid={Boolean(stunProblem)} spellCheck={false} autoComplete="off" />
        </Field>
        <Field label="TURN-Server (Relay)" hint={turnProblem ?? 'Für Netze, in denen STUN allein nicht reicht: der Server leitet den Verkehr weiter.'}>
          <TextInput value={draft.turn} onChange={(event) => change({ turn: event.target.value })} placeholder="turn:beispiel.de:3478" aria-invalid={Boolean(turnProblem)} spellCheck={false} autoComplete="off" />
        </Field>
        {draft.turn.trim() ? (
          <>
            <Field label="Benutzername">
              <TextInput value={draft.user} onChange={(event) => change({ user: event.target.value })} spellCheck={false} autoComplete="off" />
            </Field>
            <Field label="Passwort" hint="Wird nicht gespeichert: nach dem Schliessen der Seite fragt Sondra neu.">
              <TextInput type="password" value={draft.password} onChange={(event) => change({ password: event.target.value })} autoComplete="off" />
            </Field>
          </>
        ) : null}
        <div className="flex flex-wrap items-center gap-[10px]">
          <Button type="submit" size="sm" disabled={!dirty || Boolean(stunProblem || turnProblem)}>
            Übernehmen
          </Button>
          {active || draft.stun || draft.turn ? (
            <Button
              type="button"
              size="sm"
              variant="quiet"
              onClick={() => {
                setDraft({ stun: '', turn: '', user: '', password: '' })
                setServers({ stun: '', turn: '', user: '', password: '' })
                setState('idle')
              }}
            >
              Leeren
            </Button>
          ) : null}
          <span aria-live="polite" className="text-small text-prose">
            {state === 'saved' ? '● Übernommen — gilt für die nächste Übertragung.' : ''}
          </span>
        </div>
      </form>
    </Reveal>
  )
}

function OtherDevice({ device, now }: { device: DeviceRecord; now: number }) {
  const input = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [writing, setWriting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const online = isOnline(device, now)
  const send = (files: File[]) => {
    if (files.length) void sendToDevice(device.id, files)
  }
  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    // Files dropped here are for this device, not for the session.
    event.stopPropagation()
    setOver(false)
    send([...event.dataTransfer.files])
  }
  return (
    <li
      onDragOver={(event) => {
        if (![...event.dataTransfer.types].includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={`flex max-w-none flex-col gap-[10px] rounded-card p-[14px] ring-1 ring-inset transition-colors duration-[var(--dur-fast)] sm:flex-row sm:flex-wrap sm:items-center sm:gap-[16px] ${
        over ? 'bg-panel-mid ring-ink' : 'bg-panel-soft ring-line'
      }`}
    >
      <span className="flex min-w-0 flex-1 items-center gap-[14px]">
        <span className="grid h-[40px] w-[40px] shrink-0 place-items-center rounded-nav bg-raised text-ink">
          <DeviceGlyph kind={device.kind} />
        </span>
        <span className="flex min-w-0 flex-col gap-[2px]">
          <span className="flex min-w-0 items-baseline gap-[8px]">
            <span className="truncate text-body font-semibold text-ink">{device.name}</span>
            <span className="value shrink-0 text-small text-prose" title={`Geräte-Kennung ${device.id}`}>
              {shortId(device.id)}
            </span>
          </span>
          <span className="text-small text-prose">
            {device.platform} · {online ? <span className="text-ink">● offen</span> : seenLabel(device, now)}
          </span>
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-start gap-[4px] pl-[54px] sm:items-end sm:pl-0">
        <span className="flex flex-wrap gap-[8px]">
          <Button size="sm" onClick={() => input.current?.click()}>
            Dateien senden
          </Button>
          {can(device, 'folder') ? (
            <Button size="sm" variant="quiet" onClick={() => folderInput.current?.click()}>
              Ordner senden
            </Button>
          ) : null}
          {can(device, 'text') ? (
            <Button size="sm" variant="quiet" aria-expanded={writing} onClick={() => setWriting((current) => !current)}>
              Text senden
            </Button>
          ) : null}
          <RemoteButton device={device} online={online} />
        </span>
        {can(device, 'text') ? null : (
          <span className="max-w-[34ch] text-small text-prose sm:text-right">Dort läuft eine ältere Version. Text, Links und Ordner gehen nach deren Update.</span>
        )}
        {problem ? <span role="alert" className="max-w-[40ch] text-small text-ink sm:text-right">! {problem}</span> : null}
        {online ? null : (
          <span className="flex flex-wrap items-baseline gap-x-[10px] text-small text-prose sm:justify-end">
            <span>Kommt an, wenn Sondra dort innerhalb von 15 Min. offen ist.</span>
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    `„${device.name}“ aus der Liste nehmen? Ist es noch in Gebrauch, erscheint es wieder, sobald Sondra dort offen ist.`,
                  )
                )
                  void removeDevice(device.id)
              }}
              className="press text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
            >
              Entfernen
            </button>
          </span>
        )}
      </span>
      {writing ? <TextForm device={device} onClose={() => setWriting(false)} /> : null}
      <input
        ref={folderInput}
        type="file"
        hidden
        // @ts-expect-error — not in the DOM typings, but every browser and the Android picker know it
        webkitdirectory=""
        onChange={(event) => {
          const picked = [...(event.target.files ?? [])]
          event.target.value = ''
          if (!picked.length) return
          setProblem(null)
          sendToDevice(
            device.id,
            picked,
            { paths: picked.map((file) => (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name) },
          ).catch((error: unknown) => setProblem(error instanceof Error ? error.message : String(error)))
        }}
      />
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          send([...(event.target.files ?? [])])
          event.target.value = ''
        }}
      />
    </li>
  )
}

/**
 * After a reinstall or wiped browser data this device has a new key, and its
 * old entry stands beside it, never to come back. The page asks once.
 */
function FormerHint() {
  const former = useDevices((state) => state.former)
  const now = Date.now()
  if (!former.length) return null
  return (
    <div className="rise flex flex-col gap-[10px] rounded-card bg-panel-soft p-[16px]">
      <p className="text-small leading-[1.55] text-ink">
        Neu installiert oder Daten gelöscht? Dann war dieses Gerät vielleicht schon verbunden — es kann seinen alten Eintrag übernehmen.
      </p>
      <ul className="flex flex-col gap-[8px]">
        {former.map((device) => (
          <li key={device.id} className="flex max-w-none flex-wrap items-center gap-x-[12px] gap-y-[6px]">
            <span className="min-w-0 flex-1 text-small text-prose">
              <span className="font-semibold text-ink">{device.name}</span> <span className="value">{shortId(device.id)}</span> ·{' '}
              {device.platform} · {seenLabel(device, now)}
            </span>
            <Button size="sm" onClick={() => void adoptFormer(device.id)}>
              Das war dieses Gerät
            </Button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => void dismissFormer()}
        className="press self-start text-small text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
      >
        Nein, {former.length === 1 ? 'das ist ein anderes Gerät' : 'das sind andere Geräte'}
      </button>
    </div>
  )
}

function ThisDevice() {
  const self = useDevices((state) => state.self)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [note, setNote] = useState<string | null>(null)
  if (!self) return null
  const save = async () => {
    const wanted = draft.trim()
    setEditing(false)
    if (!wanted || wanted === self.name) return
    const name = await renameThisDevice(wanted)
    setNote(name.toLocaleLowerCase('de') === wanted.toLocaleLowerCase('de') ? null : `„${wanted}“ trägt schon ein anderes Gerät — dieses heisst jetzt „${name}“.`)
  }
  return (
    <div className="flex flex-col gap-[10px]">
      <div className="flex flex-col gap-[12px] sm:flex-row sm:items-center sm:gap-[16px]">
        <span className="flex min-w-0 flex-1 items-center gap-[14px]">
          <span className="grid h-[40px] w-[40px] shrink-0 place-items-center rounded-nav bg-ink text-on-ink">
            <DeviceGlyph kind={self.kind} />
          </span>
          {editing ? (
            <form
              className="flex min-w-0 flex-1 items-center gap-[8px]"
              onSubmit={(event) => {
                event.preventDefault()
                void save()
              }}
            >
              <TextInput
                autoFocus
                aria-label="Name dieses Geräts"
                maxLength={40}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setEditing(false)
                }}
                className="max-w-[280px]"
              />
              <Button size="sm" type="submit">
                Speichern
              </Button>
            </form>
          ) : (
            <span className="flex min-w-0 flex-col gap-[2px]">
              <span className="flex min-w-0 items-baseline gap-[8px]">
                <span className="truncate text-body font-semibold text-ink">{self.name}</span>
                <span className="value shrink-0 text-small text-prose" title={`Geräte-Kennung ${self.id}`}>
                  {shortId(self.id)}
                </span>
              </span>
              <span className="text-small text-prose">{self.platform} · dieses Gerät</span>
            </span>
          )}
        </span>
        {editing ? null : (
          <span className="flex shrink-0 gap-[8px] pl-[54px] sm:pl-0">
            <Button
              size="sm"
              variant="quiet"
              onClick={() => {
                setDraft(self.name)
                setEditing(true)
              }}
            >
              Umbenennen
            </Button>
            <Button size="sm" variant="quiet" onClick={() => void setDevicesEnabled(false)}>
              Trennen
            </Button>
          </span>
        )}
      </div>
      {note ? <p className="text-small text-prose">{note}</p> : null}
      <FormerHint />
    </div>
  )
}

export function DevicesPanel() {
  const enabled = useDevices((state) => state.enabled)
  const status = useDevices((state) => state.status)
  const problem = useDevices((state) => state.problem)
  const devices = useDevices((state) => state.devices)
  const transfers = useDevices((state) => state.transfers)
  const configured = useDrive((state) => state.configured)
  const linked = useDrive((state) => driveLinked(state))
  const signingIn = useDrive((state) => state.signingIn)
  const setPanel = useSession((state) => state.setPanel)
  const now = useNow()

  useEffect(() => {
    if (enabled) refreshDevices()
  }, [enabled])

  const open = devices.filter((device) => isOnline(device, now))
  const away = devices.filter((device) => !isOnline(device, now))

  return (
    <div className="flex flex-col gap-[28px]">
      <header className="flex flex-col gap-[14px]">
        <ToolHead
          panel="devices"
          title="Ihre Geräte"
          line="Dateien direkt an Ihr Handy oder Ihren Rechner senden — und zurück."
          facts={configured && enabled && devices.length > 0 ? [{ value: String(open.length), label: open.length === 1 ? 'Gerät offen' : 'Geräte offen' }, ...(away.length > 0 ? [{ value: String(away.length), label: 'nicht offen' }] : [])] : undefined}
        />
        <p className="max-w-[72ch] text-body leading-[1.55] text-prose">
          Gefunden werden die Geräte über
          Ihr Google-Konto; die Dateien gehen von Gerät zu Gerät, verschlüsselt und im selben WLAN, ohne das Netz zu verlassen.
        </p>
      </header>

      {!configured ? (
        <Notice tone="warn" title="Hier nicht eingerichtet">
          Geräte finden sich über Google Drive, und in dieser Fassung ist Google Drive nicht eingerichtet.
        </Notice>
      ) : !enabled ? (
        <EmptyState shapes={['clover', 'cookie9', 'cookie4']} glyph={<path d="M3.5 6.5h12v8.5h-12zM2 18h11M16 9.5h5.5v9H16zM18.2 16.3h1.1" />} title="Dieses Gerät verbinden">
          <p className="m-0 text-small leading-[1.55] text-prose">
            In Ihrem Drive liegt dann je Gerät eine kleine Datei: Name, Art und wann es zuletzt offen war. Jede ist mit einem Schlüssel
            signiert, der dieses Gerät nie verlässt — kein anderes Gerät kann sie ändern oder sich als dieses ausgeben. Machen Sie dasselbe
            auf Ihren anderen Geräten, mit demselben Google-Konto.
          </p>
          <div className="flex flex-wrap items-center gap-[10px]">
            <Button
              onClick={() => {
                // The sign-in first: its popup has to open within the click.
                if (!linked) void connectDrive()
                void setDevicesEnabled(true)
              }}
            >
              {linked ? 'Dieses Gerät verbinden' : 'Mit Google anmelden und verbinden'}
            </Button>
          </div>
        </EmptyState>
      ) : (
        <>
          <section aria-labelledby="geraete-dieses" className="flex flex-col gap-[12px]">
            <SectionHead className="max-w-none">
              <span id="geraete-dieses">Dieses Gerät</span>
            </SectionHead>
            {status === 'waiting-drive' ? (
              <div className="flex flex-wrap items-center gap-[12px]">
                <p className="text-small text-prose">Wartet auf die Anmeldung bei Google Drive.</p>
                <Button size="sm" disabled={signingIn} onClick={() => void connectDrive()}>
                  {signingIn ? 'Meldet an …' : 'Bei Google anmelden'}
                </Button>
              </div>
            ) : status === 'joining' || (status !== 'ready' && status !== 'error') ? (
              <Loading className="py-[4px]">Verbindet …</Loading>
            ) : status === 'error' ? (
              <div className="flex flex-wrap items-center gap-[12px]">
                <p className="text-small text-ink">! Drive antwortete nicht wie erwartet{problem ? `: ${problem}` : ''}.</p>
                <Button size="sm" variant="quiet" onClick={refreshDevices}>
                  Erneut
                </Button>
              </div>
            ) : (
              <ThisDevice />
            )}
          </section>

          <section aria-labelledby="geraete-andere" className="flex flex-col gap-[12px]">
            <SectionHead className="max-w-none">
              <span id="geraete-andere">Ihre anderen Geräte</span>
            </SectionHead>
            {devices.length === 0 ? (
              <p className="text-small leading-[1.55] text-prose">
                {status === 'ready'
                  ? 'Noch kein anderes. Öffnen Sie Sondra auf dem Handy oder einem anderen Rechner — Website oder App —, melden Sie sich mit demselben Google-Konto an und schalten Sie unter „Geräte“ dasselbe ein. Es erscheint dann hier.'
                  : 'Sobald dieses Gerät verbunden ist, stehen die anderen hier.'}
              </p>
            ) : (
              <>
                <ul className="rise-list flex flex-col gap-[8px]">
                  {[...open, ...away].map((device) => (
                    <OtherDevice key={device.id} device={device} now={now} />
                  ))}
                </ul>
                <p className="text-small text-prose">Dateien lassen sich auch auf ein Gerät ziehen.</p>
              </>
            )}
          </section>

          {transfers.length ? (
            <section aria-labelledby="geraete-uebertragungen" className="flex flex-col gap-[12px]">
              <SectionHead className="max-w-none">
                <span id="geraete-uebertragungen">Übertragungen</span>
              </SectionHead>
              <ul className="rise-list flex flex-col">
                {transfers.map((transfer) => (
                  <li key={transfer.id} className="max-w-none border-t border-line py-[12px] first:border-t-0 first:pt-0">
                    <TransferRow transfer={transfer} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="geraete-wie" className="flex flex-col gap-[8px]">
            <SectionHead className="max-w-none">
              <span id="geraete-wie">So geht es</span>
            </SectionHead>
            <p className="text-small leading-[1.55] text-prose">
              Das andere Gerät fragt, bevor es etwas annimmt. Auf dem Handy landen die Dateien in Downloads/Sondra; auf einem Rechner fragt
              Sondra beim ersten Mal nach einem Ordner und nimmt ihn danach wieder. Sind die Geräte nicht im selben Netz, findet sich kein
              direkter Weg — dann bietet Sondra Google Drive an, und erst auf Ihren Klick liegen die Dateien dort, bis das andere Gerät
              sie hat.
            </p>
            <p className="text-small leading-[1.55] text-prose">
              Ein Ergebnis eines Werkzeugs geht mit „An Gerät“ neben „In Drive“ direkt hinüber; Filme laufen dort im{' '}
              <button type="button" onClick={() => setPanel('player')} className="text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
                Player
              </button>
              .
            </p>
            <p className="text-small leading-[1.55] text-prose">
              „Fernbedienung“ macht dieses Gerät zur Fernbedienung für den Player des anderen: anhalten, springen, Lautstärke, nächste
              Folge. „Gemeinsam schauen“ steht im Player unter dem Bild: beide spielen denselben Film im Takt, und was einer drückt, gilt
              für beide. Beides geht nur direkt von Gerät zu Gerät, nie über Drive.
            </p>
            <TrustedDevices />
            <OwnServer />
            <div>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('Dieses Gerät ganz vergessen? Es verschwindet aus der Liste der anderen, und beim nächsten Verbinden ist es ein neues Gerät.')) {
                    void forgetThisDevice()
                  }
                }}
                className="press text-small text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
              >
                Dieses Gerät ganz vergessen
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
