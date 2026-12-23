/**
 * A line between two of one's devices that stays open (1.3.10): the remote control — the phone steers the player of
 * the laptop — and „Gemeinsam schauen“, two players held to one timeline (`watchTogether.ts`).
 *
 * Set up as a transfer is (`devices.ts`): an offer signed and put into the post in Drive, asked for on the other
 * device, answered, then a WebRTC channel straight between the two, encrypted. What goes over it is what the player
 * shows (title, place, the list) and what is pressed — never through a server of Sondra's. There is no way around
 * through Drive: a key press that arrives four seconds later steers nothing. Without a direct way it says so.
 *
 * The other device asks before it lets itself be steered. „Künftig ohne Nachfrage“ is remembered there per device; an
 * id cannot be faked (`deviceIdentity.ts`). While „Geräte“ is locked nothing is answered by itself and open lines end.
 */
import { create } from 'zustand'

import { currentIceServers } from './deviceServers'
import { randomId } from './deviceIdentity'
import { acceptTransfer, can, gathered, holdMulticast, lookSoon, onPost, post, readPostFast, sendToDevice, useDevices, PLAY_TRANSFER_MAX } from './devices'
import { sendToPlayer } from './player'
import { onPlayerChange, playerPort, readCommand, readFilm, readSnapshot, type FilmId, type PlayerCommand, type PlayerSnapshot } from './playerPort'
import { areaClosed, onVaultState } from './vault'
import { useSession } from '../state/store'
import { Together, readTogether, type TogetherStand } from './watchTogether'

export type LinkKind = 'remote' | 'together'
export interface LinkAsk {
  id: string
  kind: LinkKind
  from: string
  peerName: string
  /** The film for „Gemeinsam schauen“, as the other device names it. */
  title: string | null
  at: number
}
export interface Link {
  id: string
  kind: LinkKind
  /** For the remote: does this device steer, or is it steered? */
  steers: boolean
  peer: string
  peerName: string
  state: 'asking' | 'connecting' | 'open' | 'ended'
  /** Why it ended, in a sentence; null when someone ended it. */
  problem: string | null
  /** What the steered player shows; null: nothing in it. Undefined until the first word came. */
  shows?: PlayerSnapshot | null
  /** When `shows` came, on this device's clock: the time goes on from there. */
  showsAt?: number
  /** A line from the other side („dort lässt der Browser …“). */
  note?: string | null
  /** „Gemeinsam schauen“: the film, and whether both have it. */
  film?: FilmId | null
  haveHere?: boolean
  haveThere?: boolean
  fetching?: boolean
  stand?: TogetherStand
  drift?: number
}

export const useLinks = create<{ asks: LinkAsk[]; links: Link[]; pad: string | null }>(() => ({ asks: [], links: [], pad: null }))
const set = useLinks.setState
const get = () => useLinks.getState()
const linkOf = (id: string) => get().links.find((link) => link.id === id)
const patch = (id: string, change: Partial<Link>) => set((state) => ({ links: state.links.map((link) => (link.id === id ? { ...link, ...change } : link)) }))

/** Shows or puts away the remote control of a link. */
export const showPad = (id: string | null) => set({ pad: id })

/* -- Devices that may steer without being asked for each time ---------------------------------------------------- */

const TRUST_KEY = 'sondra:geraete:fernbedienung'
export function trusted(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(TRUST_KEY) ?? '[]') as unknown
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}
export function setTrusted(id: string, on: boolean): void {
  const rest = trusted().filter((entry) => entry !== id)
  try {
    localStorage.setItem(TRUST_KEY, JSON.stringify(on ? [...rest, id].slice(-20) : rest))
  } catch {
    // Asked again next time.
  }
}

/* -- The line ---------------------------------------------------------------------------------------------------------- */

/** How long the other device has to answer, and the two to find each other. */
const ANSWER_WITHIN = 90_000
const CONNECT_WITHIN = 30_000
const NO_WAY = 'Kein direkter Weg: Beide Geräte müssen im selben WLAN sein (oder über einen eigenen Server, unter „Geräte“).'

interface Line {
  pc: RTCPeerConnection
  channel: RTCDataChannel | null
  answered?: (sdp: string | null) => void
  end: (() => void)[]
  heard: (message: Record<string, unknown>) => void
}
const lines = new Map<string, Line>()
const offers = new Map<string, { sdp: string; film: FilmId | null }>()

const say = (id: string, message: object) => {
  const channel = lines.get(id)?.channel
  if (channel?.readyState !== 'open') return
  // A picture of the player is a few kilobytes; a line that is stuck gets no more of them.
  if (channel.bufferedAmount < 256 * 1024) channel.send(JSON.stringify(message))
}

function finish(id: string, problem: string | null): void {
  const line = lines.get(id)
  lines.delete(id)
  line?.end.splice(0).forEach((stop) => stop())
  line?.channel?.close()
  line?.pc.close()
  const link = linkOf(id)
  if (link && link.state !== 'ended') patch(id, { state: 'ended', problem })
  if (get().pad === id && !problem) set({ pad: null })
}

/** Ends a link from here; the other side hears it. */
export function endLink(id: string): void {
  const link = linkOf(id)
  if (!link) return
  if (link.state === 'open') say(id, { t: 'bye' })
  else if (link.state === 'asking') void post(link.peer, 'link-no', id, {}).catch(() => undefined)
  // A moment for the word to leave before the line goes.
  window.setTimeout(() => finish(id, null), link.state === 'open' ? 120 : 0)
  dismissLink(id)
}
export function dismissLink(id: string): void {
  window.setTimeout(() => set((state) => ({ links: state.links.filter((link) => link.id !== id), pad: state.pad === id ? null : state.pad })), linkOf(id)?.state === 'open' ? 160 : 0)
}

function wire(id: string, channel: RTCDataChannel): void {
  const line = lines.get(id)
  if (!line) return
  line.channel = channel
  channel.addEventListener('message', (event) => {
    if (typeof event.data !== 'string' || event.data.length > 200_000) return
    let message: unknown
    try {
      message = JSON.parse(event.data)
    } catch {
      return
    }
    if (!message || typeof message !== 'object') return
    if ((message as { t?: unknown }).t === 'bye') return finish(id, `Auf „${linkOf(id)?.peerName ?? 'dem anderen Gerät'}“ beendet.`)
    lines.get(id)?.heard(message as Record<string, unknown>)
  })
  const broke = () => lines.has(id) && finish(id, 'Die Verbindung brach ab.')
  channel.addEventListener('close', broke)
  line.pc.addEventListener('connectionstatechange', () => {
    if (line.pc.connectionState === 'failed') broke()
  })
}

function opened(channel: RTCDataChannel, pc: RTCPeerConnection): Promise<boolean> {
  holdMulticast(true)
  return new Promise<boolean>((resolve) => {
    const timer = window.setTimeout(() => done(false), CONNECT_WITHIN)
    const done = (ok: boolean) => {
      window.clearTimeout(timer)
      holdMulticast(false)
      resolve(ok)
    }
    if (channel.readyState === 'open') return done(true)
    channel.addEventListener('open', () => done(true), { once: true })
    pc.addEventListener('connectionstatechange', () => pc.connectionState === 'failed' && done(false))
  })
}

/** Asks another device: to be steered from here, or to watch the open film along. */
export async function openLink(deviceId: string, kind: LinkKind): Promise<string | null> {
  const device = useDevices.getState().devices.find((entry) => entry.id === deviceId)
  if (!device || !can(device, kind)) return null
  // One of a kind: a second remote control for the same device would be the first one, forgotten.
  for (const old of get().links) if (old.kind === kind && (old.peer === deviceId || kind === 'together')) (finish(old.id, null), dismissLink(old.id))
  const film = kind === 'together' ? (playerPort()?.film() ?? null) : null
  if (kind === 'together' && !film) return null
  const id = randomId()
  const pc = new RTCPeerConnection({ iceServers: currentIceServers() })
  const channel = pc.createDataChannel('sondra-line', { ordered: true })
  let answered: (sdp: string | null) => void = () => undefined
  const answer = new Promise<string | null>((resolve) => (answered = resolve))
  lines.set(id, { pc, channel: null, answered, end: [], heard: () => undefined })
  const shared: FilmId | null = film ? { name: film.name, size: film.size, ...(film.drive ? { drive: film.drive } : {}) } : null
  set((state) => ({
    links: [...state.links.filter((link) => link.state !== 'ended'), { id, kind, steers: kind === 'remote', peer: deviceId, peerName: device.name, state: 'asking', problem: null, film: shared, haveHere: Boolean(shared), haveThere: false }],
    pad: kind === 'remote' ? id : state.pad,
  }))
  readPostFast(true)
  try {
    await pc.setLocalDescription(await pc.createOffer())
    await gathered(pc)
    await post(deviceId, 'link-offer', id, { kind, sdp: pc.localDescription?.sdp ?? '', film: shared })
    lookSoon()
    const sdp = await Promise.race([answer, new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), ANSWER_WITHIN))])
    if (!lines.has(id)) return null
    if (sdp === undefined) return (finish(id, `„${device.name}“ hat nicht geantwortet. Ist Sondra dort offen?`), null)
    if (sdp === null) return (finish(id, `Auf „${device.name}“ abgelehnt.`), null)
    patch(id, { state: 'connecting' })
    await pc.setRemoteDescription({ type: 'answer', sdp })
    if (!(await opened(channel, pc))) return (finish(id, NO_WAY), null)
    wire(id, channel)
    start(id)
    return id
  } catch (error) {
    finish(id, error instanceof Error ? error.message : String(error))
    return null
  } finally {
    readPostFast(false)
  }
}

/** „Zulassen“ on the asked device. */
export async function acceptLink(id: string, { always = false }: { always?: boolean } = {}): Promise<void> {
  const ask = get().asks.find((entry) => entry.id === id)
  const offer = offers.get(id)
  if (!ask || !offer) return
  if (always && ask.kind === 'remote') setTrusted(ask.from, true)
  set((state) => ({ asks: state.asks.filter((entry) => entry.id !== id) }))
  offers.delete(id)
  for (const old of get().links) if (old.kind === ask.kind && !old.steers) (finish(old.id, null), dismissLink(old.id))
  const pc = new RTCPeerConnection({ iceServers: currentIceServers() })
  lines.set(id, { pc, channel: null, end: [], heard: () => undefined })
  set((state) => ({
    links: [...state.links.filter((link) => link.state !== 'ended'), { id, kind: ask.kind, steers: false, peer: ask.from, peerName: ask.peerName, state: 'connecting', problem: null, film: offer.film, haveHere: false, haveThere: Boolean(offer.film) }],
  }))
  if (ask.kind === 'together') useSession.getState().setPanel('player')
  readPostFast(true)
  try {
    const arrived = new Promise<RTCDataChannel>((resolve) => pc.addEventListener('datachannel', (event) => resolve(event.channel), { once: true }))
    await pc.setRemoteDescription({ type: 'offer', sdp: offer.sdp })
    await pc.setLocalDescription(await pc.createAnswer())
    await gathered(pc)
    await post(ask.from, 'link-answer', id, { sdp: pc.localDescription?.sdp ?? '' })
    const channel = await Promise.race([arrived, new Promise<null>((resolve) => window.setTimeout(() => resolve(null), CONNECT_WITHIN + 15_000))])
    if (!lines.has(id)) return
    if (!channel || !(await opened(channel, pc))) return finish(id, NO_WAY)
    wire(id, channel)
    start(id)
  } catch (error) {
    finish(id, error instanceof Error ? error.message : String(error))
  } finally {
    readPostFast(false)
  }
}
export function declineLink(id: string): void {
  const ask = get().asks.find((entry) => entry.id === id)
  set((state) => ({ asks: state.asks.filter((entry) => entry.id !== id) }))
  offers.delete(id)
  if (ask) void post(ask.from, 'link-no', id, {}).catch(() => undefined)
}

function start(id: string): void {
  patch(id, { state: 'open' })
  const link = linkOf(id)!
  if (link.kind === 'together') watch(id)
  else if (link.steers) steer(id)
  else beSteered(id)
}

/* -- The remote control -------------------------------------------------------------------------------------------------- */

function steer(id: string): void {
  lines.get(id)!.heard = (message) => {
    if (message.t === 'shows') patch(id, { shows: message.shows === null ? null : readSnapshot(message.shows), showsAt: Date.now() })
    if (message.t === 'note') patch(id, { note: typeof message.text === 'string' ? message.text.slice(0, 200) : null })
  }
  say(id, { t: 'hello' })
}

/** A press on the remote; shown at once, the word from the other side corrects it. */
export function press(id: string, command: PlayerCommand): void {
  const link = linkOf(id)
  if (!link || link.state !== 'open') return
  say(id, { t: 'press', press: command })
  const shows = link.shows
  if (!shows) return
  const at = shownTime(link)
  const next = { ...shows, time: at }
  if (command.do === 'toggle') next.playing = !shows.playing
  if (command.do === 'seek') next.time = Math.min(command.value, shows.duration || command.value)
  if (command.do === 'skip') next.time = Math.max(0, Math.min(at + command.value, shows.duration || Infinity))
  if (command.do === 'volume') (next.volume = command.value), (next.muted = false)
  if (command.do === 'mute') next.muted = !shows.muted
  patch(id, { shows: next, showsAt: Date.now(), note: null })
}
/** Where the steered player is by now. */
export function shownTime(link: Link): number {
  const shows = link.shows
  if (!shows) return 0
  const on = shows.playing ? ((Date.now() - (link.showsAt ?? Date.now())) / 1000) * shows.rate : 0
  return Math.min(shows.time + on, shows.duration || Infinity)
}

function beSteered(id: string): void {
  let last = 0
  let timer = 0
  const show = () => {
    last = Date.now()
    say(id, { t: 'shows', shows: playerPort()?.snapshot() ?? null })
  }
  const soon = (what: string) => {
    // Time alone every two seconds; the other side counts on by itself.
    const wait = what === 'tick' ? 2000 : 80
    window.clearTimeout(what === 'tick' ? 0 : timer)
    if (what === 'tick') {
      if (Date.now() - last > wait) show()
      return
    }
    timer = window.setTimeout(show, wait)
  }
  const line = lines.get(id)!
  line.heard = (message) => {
    if (message.t === 'hello') return show()
    if (message.t !== 'press') return
    const command = readCommand(message.press)
    const port = playerPort()
    if (!command || !port) return show()
    void port.command(command).then((ok) => {
      if (!ok) say(id, { t: 'note', text: 'Der Browser dort lässt erst nach einem Klick auf die Seite abspielen.' })
      soon('act')
    })
  }
  line.end.push(onPlayerChange(soon), () => window.clearTimeout(timer))
  show()
}

/* -- Watching together ---------------------------------------------------------------------------------------------------- */

const same = (a: FilmId | null | undefined, b: FilmId | null | undefined) => Boolean(a && b && ((a.drive && a.drive.id === b.drive?.id) || (a.name === b.name && a.size === b.size)))

function watch(id: string): void {
  const line = lines.get(id)!
  let engine: Together | null = null
  let heartbeat = 0
  /** The film both agreed on is the one open here? Then the timeline runs. */
  const settle = (lead: boolean) => {
    const link = linkOf(id)
    const port = playerPort()
    if (!link) return
    const here = same(link.film, port?.film())
    if (here !== link.haveHere) {
      patch(id, { haveHere: here, ...(here ? { fetching: false } : {}) })
      say(id, { t: 'have', ok: here })
    }
    const both = here && linkOf(id)?.haveThere
    if (both && !engine && port) {
      engine = new Together(port.engine, (message) => say(id, message), () => performance.now(), (stand, drift) => {
        const now = linkOf(id)
        if (now && (now.stand !== stand || Math.abs((now.drift ?? 0) - drift) > 0.02)) patch(id, { stand, drift })
      })
      engine.start(lead)
      heartbeat = window.setInterval(() => engine?.tick(), 250)
    } else if (!both && engine) {
      engine.stop()
      engine = null
      window.clearInterval(heartbeat)
    }
  }
  /** The person opened another film here: the other device is asked to follow. */
  const other = () => {
    const film = playerPort()?.film()
    const link = linkOf(id)
    if (!link || !film || same(link.film, film)) return settle(isHost(id))
    engine?.stop()
    engine = null
    window.clearInterval(heartbeat)
    hosts.add(id)
    const shared: FilmId = { name: film.name, size: film.size, ...(film.drive ? { drive: film.drive } : {}) }
    patch(id, { film: shared, haveHere: true, haveThere: false, fetching: false })
    say(id, { t: 'film', film: shared })
  }
  line.heard = (message) => {
    if (message.t === 'film') {
      const film = readFilm(message.film)
      if (!film) return
      engine?.stop()
      engine = null
      window.clearInterval(heartbeat)
      hosts.delete(id)
      patch(id, { film, haveHere: false, haveThere: true, fetching: false })
      find(id, film)
      return settle(false)
    }
    if (message.t === 'have') {
      patch(id, { haveThere: message.ok === true })
      return settle(isHost(id))
    }
    if (message.t === 'send') return void sendFilm(id)
    if (message.t === 'sending' && typeof message.id === 'string') return takeFilm(id, message.id)
    if (message.t === 'note') return patch(id, { note: typeof message.text === 'string' ? message.text.slice(0, 200) : null, fetching: false })
    const known = readTogether(message)
    // A first word may come before this side has set its engine up: the clocks are asked again on every tick.
    if (known) engine?.receive(known)
  }
  line.end.push(
    onPlayerChange((what) => {
      if (what === 'film') other()
      else if (what === 'act') engine?.changed()
    }),
    () => {
      window.clearInterval(heartbeat)
      engine?.stop()
      engine = null
      hosts.delete(id)
    },
  )
  const link = linkOf(id)!
  if (link.haveHere) hosts.add(id)
  else if (link.film) find(id, link.film)
  say(id, { t: 'have', ok: Boolean(link.haveHere) })
  settle(isHost(id))
}
/** The side whose film it is sets the first timeline. */
const hosts = new Set<string>()
const isHost = (id: string) => hosts.has(id)

/** The film on this device: in the player's list, or streamed from the same Drive. */
function find(id: string, film: FilmId): void {
  if (playerPort()?.openFilm(film)) return
  if (film.drive) sendToPlayer([{ kind: 'drive', id: film.drive.id, name: film.name, size: film.size, type: film.drive.type, ...(film.drive.hint ? { hint: film.drive.hint } : {}) }])
  else patch(id, { fetching: false })
}

/** „Vom anderen Gerät holen“: the film itself, over a transfer; it opens in the player when it is there. */
export function fetchFilm(id: string): void {
  patch(id, { fetching: true, note: null })
  say(id, { t: 'send' })
}
async function sendFilm(id: string): Promise<void> {
  const link = linkOf(id)
  const film = playerPort()?.film()
  const refuse = (text: string) => say(id, { t: 'note', text })
  if (!link || !film?.file) return refuse('Dieser Film lässt sich nicht schicken.')
  if (film.file.size > PLAY_TRANSFER_MAX) return refuse('Der Film ist grösser als 2 GB. Senden Sie ihn unter „Geräte“ und öffnen Sie ihn dann hier.')
  try {
    say(id, { t: 'sending', id: await sendToDevice(link.peer, [film.file], { play: true }) })
  } catch (error) {
    refuse(error instanceof Error ? error.message : String(error))
  }
}
/** Asked for a moment ago on this device: taken without asking again. */
function takeFilm(id: string, transfer: string): void {
  if (!linkOf(id)?.fetching) return
  const stop = useDevices.subscribe((state) => {
    if (state.transfers.some((entry) => entry.id === transfer && entry.state === 'asking' && entry.peer === linkOf(id)?.peer)) {
      stop()
      void acceptTransfer(transfer)
    }
  })
  lines.get(id)?.end.push(stop)
  lookSoon()
}

/* -- The post ---------------------------------------------------------------------------------------------------------------- */

let listening = false
export function initLinks(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  onPost('link', (type, from, peerName, id, body) => {
    if (type === 'link-answer') {
      const sdp = (body as { sdp?: unknown } | null)?.sdp
      const link = linkOf(id)
      if (typeof sdp === 'string' && link?.peer === from) lines.get(id)?.answered?.(sdp)
      return
    }
    if (type === 'link-no') {
      if (linkOf(id)?.peer === from) lines.get(id)?.answered?.(null)
      set((state) => ({ asks: state.asks.filter((ask) => ask.id !== id || ask.from !== from) }))
      return
    }
    if (type !== 'link-offer') return
    const offer = body as { kind?: unknown; sdp?: unknown; film?: unknown } | null
    if (!offer || typeof offer.sdp !== 'string' || (offer.kind !== 'remote' && offer.kind !== 'together')) return
    const film = offer.kind === 'together' ? readFilm(offer.film) : null
    offers.set(id, { sdp: offer.sdp, film })
    const ask: LinkAsk = { id, kind: offer.kind, from, peerName, title: film?.name ?? null, at: Date.now() }
    // Only the last of one device stands; an offer lapses with the time the other side waits.
    set((state) => ({ asks: [...state.asks.filter((entry) => !(entry.from === from && entry.kind === ask.kind)), ask].slice(-4) }))
    window.setTimeout(() => {
      offers.delete(id)
      set((state) => ({ asks: state.asks.filter((entry) => entry.id !== id) }))
    }, ANSWER_WITHIN)
    if (ask.kind === 'remote' && trusted().includes(from) && !areaClosed('devices')) void acceptLink(id)
  })
  // Locked: nobody steers what lies behind the lock, and no title goes out.
  onVaultState(() => {
    if (areaClosed('devices')) for (const link of get().links) if (link.state !== 'ended') endLink(link.id)
  })
}
