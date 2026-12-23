/**
 * The player as others may use it: the remote control and „Gemeinsam schauen“ (1.3.10, `deviceLink.ts`). The player
 * panel puts itself in here while it exists; it tells when something about it changed. Nothing here knows devices.
 */
import type { TogetherPlayer } from './watchTogether'
import type { RemoteMedia } from './player'

export interface PlayerSnapshot {
  /** Locked, or out of the Tresor: something plays, and its name is nobody's business. */
  secret?: boolean
  id: string | null
  title: string
  kind: 'video' | 'audio'
  playing: boolean
  time: number
  duration: number
  volume: number
  muted: boolean
  rate: number
  /** The list, in order (names as shown). */
  list: { id: string; title: string }[]
}

export type PlayerCommand =
  | { do: 'toggle' | 'play' | 'pause' | 'next' | 'prev' | 'mute' }
  | { do: 'seek' | 'skip' | 'volume'; value: number }
  | { do: 'open'; id: string }

/** The film as another device can recognise it. */
export interface FilmId {
  name: string
  size: number
  drive?: Pick<RemoteMedia, 'id' | 'name' | 'size' | 'type' | 'hint'>
}

export interface PlayerPort {
  /** Null while nothing is in the player. */
  snapshot(): PlayerSnapshot | null
  /** False: the browser did not let it play before a click. */
  command(command: PlayerCommand): Promise<boolean>
  /** The film open now, null when it is not to be shared (the Tresor, a stream) or there is none. */
  film(): (FilmId & { file: File | null }) | null
  /** Opens the film if this player's list has it. */
  openFilm(film: FilmId): boolean
  /** The open film for the common timeline. */
  engine: TogetherPlayer
}

let port: PlayerPort | null = null
const listeners = new Set<(what: PlayerChange) => void>()
/** `film`: another one is open; `act`: play, pause, jump, speed; `list`; `tick`: time went on. */
export type PlayerChange = 'film' | 'act' | 'list' | 'tick'

export const playerPort = (): PlayerPort | null => port
export function setPlayerPort(next: PlayerPort | null): void {
  port = next
  playerChanged('film')
}
export const playerChanged = (what: PlayerChange): void => {
  for (const listener of [...listeners]) listener(what)
}
export function onPlayerChange(listener: (what: PlayerChange) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const COMMANDS = ['toggle', 'play', 'pause', 'next', 'prev', 'mute', 'seek', 'skip', 'volume', 'open']
/** A command as it came over the line, or null. */
export function readCommand(raw: unknown): PlayerCommand | null {
  const m = raw as { do?: unknown; value?: unknown; id?: unknown } | null
  if (!m || typeof m !== 'object' || typeof m.do !== 'string' || !COMMANDS.includes(m.do)) return null
  if (m.do === 'open') return typeof m.id === 'string' ? { do: 'open', id: m.id.slice(0, 80) } : null
  if (m.do === 'seek' || m.do === 'skip' || m.do === 'volume') {
    if (typeof m.value !== 'number' || !Number.isFinite(m.value)) return null
    return { do: m.do, value: m.do === 'volume' ? Math.min(1, Math.max(0, m.value)) : m.do === 'seek' ? Math.max(0, m.value) : m.value }
  }
  return { do: m.do as 'toggle' }
}

const text = (value: unknown, most: number) => (typeof value === 'string' ? value.slice(0, most) : '')
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0)
/** What the other device says its player shows, checked field by field. */
export function readSnapshot(raw: unknown): PlayerSnapshot | null {
  const m = raw as Record<string, unknown> | null
  if (!m || typeof m !== 'object') return null
  return {
    ...(m.secret === true ? { secret: true } : {}),
    id: typeof m.id === 'string' ? m.id.slice(0, 80) : null,
    title: text(m.title, 300),
    kind: m.kind === 'audio' ? 'audio' : 'video',
    playing: m.playing === true,
    time: count(m.time),
    duration: count(m.duration),
    volume: Math.min(1, count(m.volume)),
    muted: m.muted === true,
    rate: Math.min(4, count(m.rate) || 1),
    list: (Array.isArray(m.list) ? m.list : []).slice(0, 200).map((entry: { id?: unknown; title?: unknown }) => ({ id: text(entry?.id, 80), title: text(entry?.title, 300) })),
  }
}
export function readFilm(raw: unknown): FilmId | null {
  const m = raw as { name?: unknown; size?: unknown; drive?: { id?: unknown; type?: unknown; hint?: unknown } } | null
  if (!m || typeof m.name !== 'string' || !m.name) return null
  const film: FilmId = { name: m.name.slice(0, 300), size: count(m.size) }
  if (m.drive && typeof m.drive.id === 'string' && /^[\w-]{4,100}$/.test(m.drive.id)) film.drive = { id: m.drive.id, name: film.name, size: film.size, type: text(m.drive.type, 100) }
  return film
}
