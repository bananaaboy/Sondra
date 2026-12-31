/**
 * What the line between two devices shows (1.3.10, `lib/deviceLink.ts`): the question on the asked device, the remote
 * control on the asking one, and the line „Gemeinsam schauen“ under the picture.
 */
import { useEffect, useRef, useState } from 'react'

import {
  acceptLink,
  declineLink,
  dismissLink,
  endLink,
  fetchFilm,
  initLinks,
  openLink,
  press,
  setTrusted,
  showPad,
  shownTime,
  trusted,
  useLinks,
  type Link,
  type LinkAsk,
} from '../lib/deviceLink'
import { can, onlineDevices, useDevices, type DeviceRecord } from '../lib/devices'
import { formatDuration } from '../lib/format'
import { haptic } from '../lib/haptics'
import { DeviceGlyph } from './DeviceSend'
import { ShapeMark } from './ShapeArt'
import { Button, Dialog, Toggle } from './ui/primitives'
import { Fold } from './Fold'

/* -- On the asked device --------------------------------------------------------------------------------------------- */

export function LinkAskRow({ ask }: { ask: LinkAsk }) {
  const [always, setAlways] = useState(false)
  return (
    <div className="flex min-w-0 flex-col gap-[10px]" data-link-ask={ask.kind}>
      <p className="text-small text-ink">
        {ask.kind === 'remote' ? (
          <>„{ask.peerName}“ möchte den Player hier fernbedienen: anhalten, springen, Lautstärke, nächste Folge.</>
        ) : (
          <>
            „{ask.peerName}“ möchte gemeinsam schauen: <span className="value [overflow-wrap:anywhere]">{ask.title}</span>
          </>
        )}
      </p>
      {ask.kind === 'remote' ? <Toggle label="Dieses Gerät künftig ohne Nachfrage" checked={always} onChange={setAlways} /> : null}
      <div className="flex flex-wrap gap-[8px]">
        <Button size="sm" onClick={() => void acceptLink(ask.id, { always })}>
          {ask.kind === 'remote' ? 'Zulassen' : 'Mitschauen'}
        </Button>
        <Button size="sm" variant="quiet" onClick={() => declineLink(ask.id)}>
          Ablehnen
        </Button>
      </div>
    </div>
  )
}

/** Lines that need a word: one being set up, one that ended by itself, and the remote put away for a moment. */
export function LinkRow({ link }: { link: Link }) {
  if (link.state === 'ended')
    return (
      <div className="flex min-w-0 items-start justify-between gap-[12px]" data-link-ended>
        <p role="alert" className="m-0 text-small text-ink">
          ! {link.problem}
        </p>
        <span className="flex shrink-0 gap-[8px]">
          <Button size="sm" variant="quiet" onClick={() => dismissLink(link.id)}>
            Schliessen
          </Button>
        </span>
      </div>
    )
  return (
    <div className="flex min-w-0 items-center justify-between gap-[12px]">
      <p className="m-0 min-w-0 text-small text-ink">
        {link.state === 'asking'
          ? `„${link.peerName}“ wird gefragt — dort bestätigen …`
          : link.state === 'connecting'
            ? `Verbindet mit „${link.peerName}“ …`
            : link.steers
              ? `Fernbedienung für „${link.peerName}“`
              : `„${link.peerName}“ bedient den Player hier.`}
      </p>
      <span className="flex shrink-0 gap-[8px]">
        {link.steers && link.state === 'open' ? (
          <Button size="sm" onClick={() => showPad(link.id)}>
            Zeigen
          </Button>
        ) : null}
        <Button size="sm" variant="quiet" onClick={() => endLink(link.id)}>
          {link.state === 'open' ? 'Beenden' : 'Abbrechen'}
        </Button>
      </span>
    </div>
  )
}

/** Which links the floating card speaks of; the remote itself and the line in the player speak for the others. */
export function useLinkRows(): { asks: LinkAsk[]; rows: Link[] } {
  const { asks, links, pad } = useLinks()
  useEffect(() => initLinks(), [])
  return {
    asks,
    rows: links.filter((link) => (link.kind === 'remote' ? link.steers && link.id !== pad : link.state === 'ended' || (!link.steers && link.state !== 'open'))),
  }
}

/* -- The remote control -------------------------------------------------------------------------------------------------- */

function Glyph({ d, size = 26 }: { d: string; size?: number }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} fill="currentColor" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
      <path d={d} />
    </svg>
  )
}
const PLAY = 'M8 5.5v13l10.5-6.5z'
const PAUSE = 'M7.5 5.5h2.4v13H7.5zM14.1 5.5h2.4v13h-2.4z'
const NEXT = 'M6 6v12l8.5-6zM17.4 6v12'
const PREV = 'M18 6v12l-8.5-6zM6.6 6v12'

function Key({ label, onClick, disabled, children, big = false }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; big?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => {
        haptic('tap')
        onClick()
      }}
      className={`press grid w-full min-w-0 place-items-center rounded-card font-semibold disabled:opacity-40 ${big ? 'aspect-square max-w-[96px] bg-ink text-on-ink' : 'aspect-square max-w-[64px] bg-panel-mid text-ink hover:bg-panel-strong'}`}
    >
      {children}
    </button>
  )
}

/** Mounted once, beside the inbox: the phone as the laptop's remote. */
export function RemotePad() {
  const { links, pad } = useLinks()
  const link = links.find((entry) => entry.id === pad) ?? null
  return (
    <Dialog open={link !== null} onClose={() => showPad(null)} title={link ? `Fernbedienung: ${link.peerName}` : 'Fernbedienung'} size="md">
      {link ? <Pad link={link} /> : null}
    </Dialog>
  )
}

function Pad({ link }: { link: Link }) {
  const [, setNow] = useState(0)
  const [dragging, setDragging] = useState<number | null>(null)
  const [list, setList] = useState(false)
  const shows = link.shows ?? null
  useEffect(() => {
    if (!shows?.playing) return
    const timer = window.setInterval(() => setNow((n) => n + 1), 500)
    return () => window.clearInterval(timer)
  }, [shows?.playing])
  if (link.state === 'ended')
    return (
      <div className="flex flex-col items-start gap-[14px]">
        <p role="alert" className="m-0 text-body text-ink">
          ! {link.problem ?? 'Beendet.'}
        </p>
        <Button onClick={() => void openLink(link.peer, 'remote')}>Erneut verbinden</Button>
      </div>
    )
  if (link.state !== 'open' || link.shows === undefined)
    return (
      <div className="flex flex-col items-start gap-[14px]" role="status">
        <p className="m-0 text-body text-ink">{link.state === 'asking' ? `Bestätigen Sie auf „${link.peerName}“ mit „Zulassen“.` : 'Verbindet …'}</p>
        <p className="m-0 text-small text-prose">Beide Geräte müssen offen und im selben WLAN sein.</p>
        <Button variant="quiet" onClick={() => endLink(link.id)}>
          Abbrechen
        </Button>
      </div>
    )
  const time = dragging ?? shownTime(link)
  const at = shows ? shows.list.findIndex((entry) => entry.id === shows.id) : -1
  return (
    <div className="flex flex-col gap-[22px]" data-remote-pad>
      {shows ? (
        <>
          <div className="flex min-w-0 items-center gap-[14px]">
            <ShapeMark shape={shows.playing ? 'cookie9' : 'squircle'} className="size-[44px] text-ink">
              <Glyph d={shows.playing ? PAUSE : PLAY} size={20} />
            </ShapeMark>
            <p className="value m-0 min-w-0 text-body text-ink [overflow-wrap:anywhere]" data-remote-title>
              {shows.title}
            </p>
          </div>
          <div className="flex flex-col gap-[6px]">
            <input
              type="range"
              aria-label="Stelle"
              aria-valuetext={formatDuration(time)}
              min={0}
              max={Math.max(1, shows.duration)}
              step={1}
              value={Math.min(time, shows.duration || time)}
              disabled={shows.duration === 0}
              onChange={(event) => setDragging(Number(event.target.value))}
              onPointerUp={(event) => (press(link.id, { do: 'seek', value: Number(event.currentTarget.value) }), setDragging(null))}
              onKeyUp={(event) => (press(link.id, { do: 'seek', value: Number(event.currentTarget.value) }), setDragging(null))}
            />
            <p className="value m-0 flex justify-between text-small text-prose">
              <span data-remote-time>{formatDuration(time)}</span>
              <span>{formatDuration(shows.duration)}</span>
            </p>
          </div>
          <div className="grid grid-cols-[1fr_1fr_1.5fr_1fr_1fr] place-items-center gap-[8px]">
            <Key label="Vorheriger Titel" disabled={at <= 0} onClick={() => press(link.id, { do: 'prev' })}>
              <Glyph d={PREV} />
            </Key>
            <Key label="Zehn Sekunden zurück" onClick={() => press(link.id, { do: 'skip', value: -10 })}>
              −10
            </Key>
            <Key big label={shows.playing ? 'Anhalten' : 'Abspielen'} onClick={() => press(link.id, { do: 'toggle' })}>
              <Glyph d={shows.playing ? PAUSE : PLAY} size={40} />
            </Key>
            <Key label="Zehn Sekunden vor" onClick={() => press(link.id, { do: 'skip', value: 10 })}>
              +10
            </Key>
            <Key label="Nächster Titel" disabled={at < 0 || at >= shows.list.length - 1} onClick={() => press(link.id, { do: 'next' })}>
              <Glyph d={NEXT} />
            </Key>
          </div>
          <div className="flex items-center gap-[12px]">
            <Button size="sm" variant="quiet" aria-pressed={shows.muted} onClick={() => press(link.id, { do: 'mute' })}>
              {shows.muted ? 'Ton an' : 'Stumm'}
            </Button>
            <input
              type="range"
              className="min-w-0 flex-1"
              aria-label="Lautstärke"
              min={0}
              max={1}
              step={0.05}
              value={shows.muted ? 0 : shows.volume}
              onChange={(event) => press(link.id, { do: 'volume', value: Number(event.target.value) })}
            />
            <span className="value w-[44px] text-right text-small text-ink">{shows.muted ? 'aus' : `${Math.round(shows.volume * 100)} %`}</span>
          </div>
          {link.note ? (
            <p role="status" className="m-0 text-small text-ink">
              ! {link.note}
            </p>
          ) : null}
          {shows.list.length > 1 ? (
            <div className="flex flex-col gap-[8px] border-t border-line pt-[14px]">
              <button type="button" aria-expanded={list} onClick={() => setList((value) => !value)} className="press flex items-center justify-between text-left text-small font-semibold text-ink">
                Liste <span className="value font-normal text-prose">{at >= 0 ? `${at + 1} von ${shows.list.length}` : shows.list.length}</span>
              </button>
              <Fold open={list}>
                <ol className="m-0 flex max-h-[32dvh] list-none flex-col overflow-y-auto p-0">
                  {shows.list.map((entry) => (
                    <li key={entry.id} className="max-w-none">
                      <button
                        type="button"
                        aria-current={entry.id === shows.id}
                        onClick={() => (haptic('tap'), press(link.id, { do: 'open', id: entry.id }))}
                        className={`press value w-full truncate rounded-nav px-[10px] py-[9px] text-left text-small text-ink ${entry.id === shows.id ? 'bg-panel-mid' : 'hover:bg-panel-soft'}`}
                      >
                        {entry.title}
                      </button>
                    </li>
                  ))}
                </ol>
              </Fold>
            </div>
          ) : null}
        </>
      ) : (
        <p className="m-0 text-body text-ink" data-remote-empty>
          Auf „{link.peerName}“ ist nichts im Player. Öffnen Sie dort einen Film — er erscheint hier.
        </p>
      )}
      <Button variant="quiet" className="self-start" onClick={() => endLink(link.id)}>
        Fernbedienung beenden
      </Button>
    </div>
  )
}

/** „Fernbedienung“ on a device's row. */
export function RemoteButton({ device, online }: { device: DeviceRecord; online: boolean }) {
  const links = useLinks((state) => state.links)
  if (!can(device, 'remote')) return null
  const open = links.find((link) => link.kind === 'remote' && link.steers && link.peer === device.id && link.state !== 'ended')
  return (
    <Button size="sm" variant="quiet" disabled={!online} title={online ? `Den Player auf „${device.name}“ von hier aus bedienen` : 'Geht, wenn Sondra dort offen ist'} onClick={() => (open ? showPad(open.id) : void openLink(device.id, 'remote'))}>
      Fernbedienung
    </Button>
  )
}

/** Devices that may steer this one without being asked for: said, and taken back here. */
export function TrustedDevices() {
  const devices = useDevices((state) => state.devices)
  const [ids, setIds] = useState(trusted)
  const links = useLinks((state) => state.links)
  useEffect(() => setIds(trusted()), [links])
  if (ids.length === 0) return null
  return (
    <div className="flex flex-col gap-[6px]" data-trusted>
      <p className="m-0 text-small text-prose">Dürfen den Player hier ohne Nachfrage bedienen:</p>
      <ul className="m-0 flex list-none flex-wrap gap-[8px] p-0">
        {ids.map((id) => (
          <li key={id} className="flex max-w-none items-center gap-[8px] rounded-pill bg-panel-soft py-[4px] pl-[12px] pr-[4px] text-small text-ink">
            {devices.find((device) => device.id === id)?.name ?? 'Ein Gerät, das nicht mehr da ist'}
            <button
              type="button"
              onClick={() => {
                setTrusted(id, false)
                setIds(trusted())
              }}
              className="press rounded-pill px-[8px] py-[2px] text-ink underline underline-offset-[3px]"
            >
              Wieder fragen
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/* -- „Gemeinsam schauen“ under the picture -------------------------------------------------------------------------------- */

export function TogetherButton({ sharable }: { sharable: boolean }) {
  const enabled = useDevices((state) => state.enabled)
  const devices = useDevices((state) => state.devices)
  const running = useLinks((state) => state.links.some((link) => link.kind === 'together' && link.state !== 'ended'))
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (event: Event) => !box.current?.contains(event.target as Node) && setOpen(false)
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  if (!enabled || running || !sharable || devices.length === 0) return null
  const there = onlineDevices(devices)
  return (
    <div ref={box} className="relative">
      <Button size="sm" variant="quiet" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        Gemeinsam schauen …
      </Button>
      {open ? (
        <div role="menu" aria-label="Mit welchem Gerät?" className="drop absolute right-0 top-[calc(100%+6px)] z-40 w-[min(320px,calc(100vw-32px))] rounded-card bg-raised p-[6px] ring-1 ring-inset ring-line elevate-lift">
          {there.length === 0 ? <p className="m-0 p-[10px] text-small text-prose">Kein anderes Gerät ist gerade offen. Öffnen Sie Sondra dort, dann steht es hier.</p> : null}
          {there.map((device) => (
            <button
              key={device.id}
              type="button"
              role="menuitem"
              disabled={!can(device, 'together')}
              onClick={() => {
                setOpen(false)
                void openLink(device.id, 'together')
              }}
              className="press flex w-full items-center gap-[10px] rounded-nav px-[10px] py-[8px] text-left text-ink hover:bg-panel-soft disabled:opacity-60"
            >
              <DeviceGlyph kind={device.kind} className="h-[18px] w-[18px]" />
              <span className="min-w-0 flex-1 truncate text-small font-semibold">{device.name}</span>
              <span className="shrink-0 text-small text-prose">{can(device, 'together') ? '● offen' : 'ältere Version'}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function TogetherLine({ onPick }: { onPick: () => void }) {
  const link = useLinks((state) => state.links.find((entry) => entry.kind === 'together' && entry.state !== 'ended'))
  if (!link) return null
  const words = (() => {
    if (link.state === 'asking') return `„${link.peerName}“ wird gefragt — dort mit „Mitschauen“ bestätigen.`
    if (link.state === 'connecting') return `Verbindet mit „${link.peerName}“ …`
    if (!link.haveHere) return link.fetching ? `Der Film kommt von „${link.peerName}“ — sobald er da ist, geht es los.` : 'Dieser Film ist hier noch nicht geöffnet:'
    if (!link.haveThere) return `Wartet, bis „${link.peerName}“ den Film offen hat.`
    if (link.stand === 'needs-click') return 'Der Browser spielt erst nach einem Klick: drücken Sie auf Abspielen, Sondra springt zur gemeinsamen Stelle.'
    if (link.stand === 'loading-here') return `Lädt — „${link.peerName}“ wartet mit.`
    if (link.stand === 'loading-there') return `„${link.peerName}“ lädt — es geht gleich weiter.`
    return 'im Takt. Anhalten, Springen und Tempo gelten für beide.'
  })()
  const even = link.state === 'open' && link.haveHere && link.haveThere && (link.stand ?? 'even') === 'even'
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-[12px] gap-y-[8px] rounded-card bg-panel-soft px-[14px] py-[10px]" data-together={link.state === 'open' ? (even ? 'even' : (link.stand ?? 'waiting')) : link.state}>
      <p className="m-0 min-w-0 max-w-none flex-1 basis-[260px] text-small text-ink">
        {link.state === 'open' ? <span className="font-semibold">Gemeinsam mit „{link.peerName}“ · </span> : null}
        {words}
        {link.state === 'open' && !link.haveHere && link.film ? <span className="value block [overflow-wrap:anywhere]">{link.film.name}</span> : null}
        {link.note ? <span className="block">! {link.note}</span> : null}
      </p>
      {link.state === 'open' && !link.haveHere && !link.fetching ? (
        <>
          <Button size="sm" onClick={() => fetchFilm(link.id)}>
            Von „{link.peerName}“ holen
          </Button>
          <Button size="sm" variant="quiet" onClick={onPick}>
            Hier auswählen …
          </Button>
        </>
      ) : null}
      <Button size="sm" variant="quiet" onClick={() => endLink(link.id)}>
        {link.state === 'open' ? 'Beenden' : 'Abbrechen'}
      </Button>
    </div>
  )
}

/** Steered from elsewhere: said where it happens, and ended there. */
export function SteeredLine() {
  const link = useLinks((state) => state.links.find((entry) => entry.kind === 'remote' && !entry.steers && entry.state === 'open'))
  if (!link) return null
  return (
    <p role="status" className="m-0 flex flex-wrap items-baseline gap-x-[10px] text-small text-prose" data-steered>
      <span>
        „{link.peerName}“ bedient diesen Player als Fernbedienung.
      </span>
      <button type="button" onClick={() => endLink(link.id)} className="press text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
        Beenden
      </button>
    </p>
  )
}
