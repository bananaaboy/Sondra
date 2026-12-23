/**
 * The media player: watching and listening, nothing else.
 *
 * Everything else in Sondra reads a file into memory, because everything else
 * changes it. Playing does not need that. An object URL on the picked File
 * lets the browser read from disk as it plays, the way a desktop player does,
 * so a two-hour film costs no more memory than a song — and a file dropped on
 * the player is not taken into the session for the same reason.
 *
 * What the browser cannot decode is handed to `lib/playable.ts`, the same
 * stand-in the video editor makes, only larger: here the picture is the point.
 */

import type { EpisodeHint } from './episodeMatch'
import { AUDIO_PATTERN, MEDIA_ACCEPT, VIDEO_PATTERN } from './mediaFormats'
import { decodeText, readTimedText, toVttText, type TextLine } from './timedText'

export type PlayerKind = 'video' | 'audio'

/** Subtitles or lyrics: as WebVTT for the browser, and as lines for what Sondra draws itself (`lib/timedText.ts`). */
export interface PlayerText {
  label: string
  url: string
  lines: TextLine[]
}

export interface PlayerItem {
  id: string
  name: string
  size: number
  kind: PlayerKind
  /** The picked File, or a session file. Read where it lies. */
  source: Blob
  /** Subtitles for this item, already WebVTT, as object URLs. */
  subtitles: PlayerText[]
  /** Set when the item came from the session rather than from disk. */
  assetId?: string
  /** Direct URL if available (e.g. streaming) */
  directUrl?: string
  /** In Google Drive: streamed from there, `source` stays empty. */
  remote?: RemoteMedia
  /** Merkliste episode hint for direct streams. */
  hint?: EpisodeHint
  /** Whether the direct stream is an HLS playlist or stream token. */
  isHls?: boolean
  streamToken?: string
  /** Pre-extracted resolution streams (e.g. from service/downloader) */
  streamVariants?: { height: number; url: string; label?: string }[]
}

/** `.lrc`: lyrics with times. */
const SUBTITLE_EXTENSIONS = /\.(srt|vtt|lrc)$/i

export function playerKind(file: { name: string; type: string }): PlayerKind | null {
  if (file.type.startsWith('video/') || VIDEO_PATTERN.test(file.name)) return 'video'
  if (file.type.startsWith('audio/') || AUDIO_PATTERN.test(file.name)) return 'audio'
  return null
}

export const isSubtitleFile = (file: { name: string }) => SUBTITLE_EXTENSIONS.test(file.name)

export const PLAYER_ACCEPT = `${MEDIA_ACCEPT},.srt,.vtt,.lrc`

/** The name without its extension, lower case — how a film finds its subtitles. */
export const stemOf = (name: string) => name.replace(/\.[^.]+$/, '').toLowerCase()

/** SubRip to WebVTT: a header, and dots instead of commas in the times. */
export function srtToVtt(text: string): string {
  const body = text
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/(?:(\d{1,2}):(\d{2}):(\d{2})),(\d{3})/g, (_m, h, m, s, ms) => `${String(h).padStart(2, '0')}:${m}:${s}.${ms}`)
  return body.trimStart().startsWith('WEBVTT') ? body : `WEBVTT\n\n${body.trim()}\n`
}

export function textOf(label: string, lines: TextLine[], vtt = toVttText(lines)): PlayerText {
  return { label, lines, url: URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' })) }
}

export async function readTextFile(file: File): Promise<PlayerText> {
  const text = decodeText(new Uint8Array(await file.arrayBuffer()))
  const label = file.name.replace(SUBTITLE_EXTENSIONS, '')
  const lines = readTimedText(file.name, text)
  return /\.lrc$/i.test(file.name) ? textOf(label, lines) : textOf(label, lines, srtToVtt(text))
}

/* -------------------------------------------------------------------------- */
/* Where a drop goes                                                           */
/* -------------------------------------------------------------------------- */

/**
 * While the player is open, files dropped or pasted anywhere on the window
 * are its, not the session's: taking a film into the session reads it whole
 * into memory, which is exactly what the player exists to avoid.
 */
let inbox: ((files: File[]) => void) | null = null

export function claimDrops(handler: ((files: File[]) => void) | null): void {
  inbox = handler
}

export function playerInbox(): ((files: File[]) => void) | null {
  return inbox
}

/**
 * Files for the player from elsewhere — the folder page's „Abspielen“ and
 * „Weiterschauen“. `replace` makes them the whole list (an episode and the
 * ones after it), else they join it. Kept until the player takes them, in
 * case its chunk is still on the way.
 */
/** A file in Google Drive, played from there without being copied here first — or one of the Tresor (`safe`). */
export interface RemoteMedia {
  kind: 'drive' | 'safe'
  id: string
  name: string
  size: number
  /** Its media type, as Drive names it. */
  type: string
  /** The Merkliste episode it was filed as, sure where its name is only a guess. */
  hint?: EpisodeHint
}

export const isRemote = (entry: File | RemoteMedia): entry is RemoteMedia => !(entry instanceof Blob)

type PlayerDelivery = { files: (File | RemoteMedia)[]; replace: boolean }
let delivery: PlayerDelivery | null = null
let deliver: ((delivery: PlayerDelivery) => void) | null = null

export function sendToPlayer(files: (File | RemoteMedia)[], replace = false): void {
  if (deliver) deliver({ files, replace })
  else delivery = { files, replace }
}

/** The player's side: takes what waits, and what comes later. */
export function receivePlayerFiles(handler: ((delivery: PlayerDelivery) => void) | null): void {
  deliver = handler
  if (handler && delivery) {
    const waiting = delivery
    delivery = null
    handler(waiting)
  }
}

export interface DirectStreamPayload {
  name: string
  directUrl: string
  kind?: PlayerKind
  size?: number
  isHls?: boolean
  token?: string
  hint?: EpisodeHint
  streamVariants?: { height: number; url: string; label?: string }[]
}

let pendingStream: DirectStreamPayload | null = null
let streamDeliver: ((payload: DirectStreamPayload) => void) | null = null

export function sendStreamToPlayer(payload: DirectStreamPayload): void {
  if (streamDeliver) streamDeliver(payload)
  else pendingStream = payload
}

export function receivePlayerStream(handler: ((payload: DirectStreamPayload) => void) | null): void {
  streamDeliver = handler
  if (handler && pendingStream) {
    const waiting = pendingStream
    pendingStream = null
    handler(waiting)
  }
}

/* -------------------------------------------------------------------------- */
/* Remembered on this device — conveniences, never needed                      */
/* -------------------------------------------------------------------------- */

const PLACES_KEY = 'sondra:abspielen:stellen'
const SETTINGS_KEY = 'sondra:abspielen'

const placeKey = (item: { name: string; size: number }) => `${item.name}|${item.size}`
/** A film out of the Tresor leaves no trace outside it: no place, no bookmarks. */
export const fromSafe = (item: object): boolean => (item as { remote?: RemoteMedia }).remote?.kind === 'safe'

/**
 * Where a file was left: seconds, and when that was noted (1.3.8). `s: 0` is a file finished or begun again — kept
 * as a mark for a while, so another device does not bring back the place (`driveShared.ts`,
 * `Sondra/Abspielen/Sondra-Weiter.json`: the laptop's place is the phone's). Before 1.3.8 a place was only seconds.
 */
export interface Place {
  s: number
  t: number
}

/** Places kept: the newest by when, marks of finished files among them. */
const PLACES_KEPT = 120
const placeListeners = new Set<() => void>()
/** Told when a place changes here (not when a round puts places in place). */
export function onPlacesChanged(listener: () => void): () => void {
  placeListeners.add(listener)
  return () => placeListeners.delete(listener)
}

/** A list of places, checked: old plain seconds count as noted at time 0, so any newer note wins over them. */
export function cleanPlaces(raw: unknown): Record<string, Place> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const places: [string, Place][] = []
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key.length > 600) continue
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) places.push([key, { s: Math.round(value), t: 0 }])
    else if (value && typeof value === 'object') {
      const { s, t } = value as Partial<Place>
      if (typeof s === 'number' && Number.isFinite(s) && s >= 0 && typeof t === 'number' && Number.isFinite(t)) places.push([key, { s: Math.round(s), t }])
    }
  }
  return Object.fromEntries(places.sort((a, b) => a[1].t - b[1].t).slice(-PLACES_KEPT))
}

export function readPlaces(): Record<string, Place> {
  try {
    return cleanPlaces(JSON.parse(localStorage.getItem(PLACES_KEY) ?? '{}'))
  } catch {
    return {}
  }
}

/** Puts places in place: `tell` only for a change made here, so a Drive round does not start another. */
export function writePlaces(places: Record<string, Place>, tell = false): void {
  try {
    localStorage.setItem(PLACES_KEY, JSON.stringify(cleanPlaces(places)))
  } catch {
    return /* only a convenience */
  }
  if (tell) for (const listener of placeListeners) listener()
}

/** Two lists of places as one: per file the later note. */
export function mergePlaces(a: Record<string, Place>, b: Record<string, Place>): Record<string, Place> {
  const merged: Record<string, Place> = { ...a }
  for (const [key, place] of Object.entries(b)) {
    const had = merged[key]
    if (!had || place.t > had.t || (place.t === had.t && place.s > had.s)) merged[key] = place
  }
  return cleanPlaces(merged)
}

/** Where a file was left, when that is worth coming back to. */
export function rememberedPlace(item: { name: string; size: number }): number | null {
  const seconds = readPlaces()[placeKey(item)]?.s
  return typeof seconds === 'number' && seconds > 0 ? seconds : null
}

/** Remembers where a file was left; null forgets it (and says so to the other devices). */
export function rememberPlace(item: { name: string; size: number }, seconds: number | null): void {
  if (fromSafe(item)) return
  const places = readPlaces()
  const key = placeKey(item)
  const s = seconds === null ? 0 : Math.round(seconds)
  // Nothing to tell: no place and none known, or the same second again.
  if ((s === 0 && !places[key]?.s) || places[key]?.s === s) return
  delete places[key]
  places[key] = { s, t: Date.now() }
  writePlaces(places, true)
}

export type CaptionSize = 'klein' | 'mittel' | 'gross'
export type Fit = 'contain' | 'cover' | 'fill'
export type Repeat = 'aus' | 'titel' | 'liste'

export type VisualizerMode = 'bars' | 'wave' | 'radial'

export interface EqPreset {
  id: string
  name: string
  bassBoost: number
  eqLow: number
  eqMid: number
  eqHigh: number
}

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', name: 'Linear', bassBoost: 0, eqLow: 0, eqMid: 0, eqHigh: 0 },
  { id: 'bass', name: 'Bass-Boost', bassBoost: 6, eqLow: 5, eqMid: 0, eqHigh: 1 },
  { id: 'vocal', name: 'Vocal / Podcast', bassBoost: 0, eqLow: -2, eqMid: 4, eqHigh: 2 },
  { id: 'electronic', name: 'Club / Dance', bassBoost: 4, eqLow: 4, eqMid: -2, eqHigh: 4 },
  { id: 'rock', name: 'Rock / Metal', bassBoost: 2, eqLow: 4, eqMid: 2, eqHigh: 3 },
  { id: 'acoustic', name: 'Akustik / Jazz', bassBoost: 0, eqLow: 2, eqMid: 1, eqHigh: 3 },
]

/** Everything the settings menu holds. Kept on this device, never needed. */
export interface PlayerSettings {
  volume: number
  muted: boolean
  rate: number
  captionSize: CaptionSize
  captionBackground: boolean
  /** Where a second subtitle stands: under the first, or at the top of the picture. */
  captionSecond: 'unten' | 'oben'
  fit: Fit
  brightness: number
  contrast: number
  saturation: number
  mirror: boolean
  /** Gain above the element's own 100 %, through Web Audio. */
  boost: number
  /** Quiet passages up, loud ones down — for watching at night. */
  night: boolean
  bassBoost: number
  eqLow: number
  eqMid: number
  eqHigh: number
  eqBand1: number
  eqBand2: number
  eqBand3: number
  eqBand4: number
  eqBand5: number
  eqEnabled: boolean
  eqPreset: string
  karaoke: boolean
  visualizer: boolean
  visualizerMode: VisualizerMode
  autoNext: boolean
  repeat: Repeat
  skip: number
  /** A file named like an episode on the Merkliste is ticked off at 90 %. */
  merkliste: boolean
  /** „Vorspann überspringen“ and „Nächste Folge“ offered over an episode. */
  skipOpening: boolean
  /** How far „Vorspann überspringen“ jumps, for files no series on the Merkliste names. */
  opening: number
}

export const DEFAULT_SETTINGS: PlayerSettings = {
  volume: 1,
  muted: false,
  rate: 1,
  captionSize: 'mittel',
  captionBackground: true,
  captionSecond: 'unten',
  fit: 'contain',
  brightness: 1,
  contrast: 1,
  saturation: 1,
  mirror: false,
  boost: 1,
  night: false,
  bassBoost: 0,
  eqLow: 0,
  eqMid: 0,
  eqHigh: 0,
  eqBand1: 0,
  eqBand2: 0,
  eqBand3: 0,
  eqBand4: 0,
  eqBand5: 0,
  eqEnabled: true,
  eqPreset: 'Flat',
  karaoke: false,
  visualizer: true,
  visualizerMode: 'bars',
  autoNext: true,
  repeat: 'aus',
  skip: 10,
  merkliste: true,
  skipOpening: true,
  opening: 90,
}

export const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3]
export const SKIPS = [5, 10, 15, 30]
export const BOOSTS = [1, 1.5, 2, 3]
/** Opening lengths to choose from, in seconds: most anime openings run 1:25 to 1:30. */
export const OPENINGS = [60, 80, 85, 90, 100, 120, 150]
/** Sleep timer lengths, in minutes. */
export const SLEEPS = [15, 30, 60]

/** Shorter than this is a clip, not an episode: no opening, no next episode offered. */
const EPISODE_MIN = 240
/** An opening comes within the first minutes, after a cold open at most. */
const OPENING_WINDOW = 360

/**
 * Whether „Vorspann überspringen“ is on offer: in the first six minutes of
 * an episode (a third of a short one), while the jump still lands before
 * the last minute.
 */
export function openingOffered(time: number, duration: number, opening: number): boolean {
  if (!(duration >= EPISODE_MIN) || !(time >= 0)) return false
  return time < Math.min(OPENING_WINDOW, duration / 3) && time + opening < duration - 60
}

/** Whether „Nächste Folge“ is on offer: in the credits — the last 2:30, an eighth of a short episode. */
export function nextOffered(time: number, duration: number): boolean {
  if (!(duration >= EPISODE_MIN)) return false
  const left = duration - time
  return left > 0.5 && left <= Math.min(150, duration / 8)
}

/** A sleep timer: a moment on the clock, or the end of the title that plays. */
export type SleepTimer = { until: number; minutes: number } | { atEnd: true }

/** The volume a running-out sleep timer leaves: all of it, then down over the last ten seconds. */
export function sleepFade(leftMs: number): number {
  return Math.max(0, Math.min(1, leftMs / 10_000))
}

/** „1:30“ for 90 seconds. */
export function minutesSeconds(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`
}

const oneOf = <T,>(value: unknown, options: readonly T[], fallback: T): T => (options.includes(value as T) ? (value as T) : fallback)
const within = (value: unknown, low: number, high: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback

export function rememberedSettings(): PlayerSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null')
    if (!saved || typeof saved !== 'object') return DEFAULT_SETTINGS
    const d = DEFAULT_SETTINGS
    return {
      volume: within(saved.volume, 0, 1, d.volume),
      muted: saved.muted === true,
      rate: oneOf(saved.rate, RATES, d.rate),
      captionSize: oneOf(saved.captionSize, ['klein', 'mittel', 'gross'] as const, d.captionSize),
      captionBackground: saved.captionBackground !== false,
      captionSecond: oneOf(saved.captionSecond, ['unten', 'oben'] as const, d.captionSecond),
      fit: oneOf(saved.fit, ['contain', 'cover', 'fill'] as const, d.fit),
      brightness: within(saved.brightness, 0.5, 1.5, d.brightness),
      contrast: within(saved.contrast, 0.5, 1.5, d.contrast),
      saturation: within(saved.saturation, 0, 2, d.saturation),
      mirror: saved.mirror === true,
      boost: oneOf(saved.boost, BOOSTS, d.boost),
      night: saved.night === true,
      bassBoost: within(saved.bassBoost, 0, 12, d.bassBoost),
      eqLow: within(saved.eqLow, -12, 12, d.eqLow),
      eqMid: within(saved.eqMid, -12, 12, d.eqMid),
      eqHigh: within(saved.eqHigh, -12, 12, d.eqHigh),
      eqBand1: within(saved.eqBand1 ?? saved.eqLow, -12, 12, d.eqBand1),
      eqBand2: within(saved.eqBand2, -12, 12, d.eqBand2),
      eqBand3: within(saved.eqBand3 ?? saved.eqMid, -12, 12, d.eqBand3),
      eqBand4: within(saved.eqBand4, -12, 12, d.eqBand4),
      eqBand5: within(saved.eqBand5 ?? saved.eqHigh, -12, 12, d.eqBand5),
      eqEnabled: saved.eqEnabled !== false,
      eqPreset: typeof saved.eqPreset === 'string' ? saved.eqPreset : d.eqPreset,
      karaoke: saved.karaoke === true,
      visualizer: saved.visualizer !== false,
      visualizerMode: oneOf(saved.visualizerMode, ['bars', 'wave', 'radial'] as const, d.visualizerMode),
      autoNext: saved.autoNext !== false,
      repeat: oneOf(saved.repeat, ['aus', 'titel', 'liste'] as const, d.repeat),
      skip: oneOf(saved.skip, SKIPS, d.skip),
      merkliste: saved.merkliste !== false,
      skipOpening: saved.skipOpening !== false,
      opening: oneOf(saved.opening, OPENINGS, d.opening),
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function rememberSettings(settings: PlayerSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    /* only a preference */
  }
}

/* -------------------------------------------------------------------------- */
/* Bookmarks                                                                  */
/* -------------------------------------------------------------------------- */

/** A place in a file worth finding again, with a name of one's own. */
export interface PlayerMark {
  id: string
  /** Seconds into the file. */
  at: number
  /** Empty until named; shown as „Lesezeichen n“ until then. */
  label: string
}

const MARKS_KEY = 'sondra:abspielen:marken'
/** Two marks closer than this are one place. */
const MARK_GAP = 1

function readAllMarks(): Record<string, PlayerMark[]> {
  try {
    const saved = JSON.parse(localStorage.getItem(MARKS_KEY) ?? '{}')
    return saved && typeof saved === 'object' ? saved : {}
  } catch {
    return {}
  }
}

/** Marks as they are kept: valid ones only, in order of time. */
export function cleanMarks(raw: unknown): PlayerMark[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((mark): mark is PlayerMark => Boolean(mark) && typeof mark.at === 'number' && Number.isFinite(mark.at) && mark.at >= 0)
    .map((mark) => ({ id: String(mark.id || `m${Math.round(mark.at * 1000)}`), at: mark.at, label: typeof mark.label === 'string' ? mark.label.slice(0, 120) : '' }))
    .sort((a, b) => a.at - b.at)
}

/** The bookmarks of a file, by its name and size like „Weiter bei“. */
export function marksFor(item: { name: string; size: number }): PlayerMark[] {
  return cleanMarks(readAllMarks()[placeKey(item)])
}

/** Keeps a file's bookmarks; an empty list forgets the file. The newest hundred files stay. */
export function saveMarks(item: { name: string; size: number }, marks: PlayerMark[]): void {
  if (fromSafe(item)) return
  try {
    const all = readAllMarks()
    delete all[placeKey(item)]
    if (marks.length > 0) all[placeKey(item)] = cleanMarks(marks)
    localStorage.setItem(MARKS_KEY, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-100))))
  } catch {
    /* only a convenience */
  }
}

/** A mark at `at`, unless one is already there; the list stays in order. */
export function withMark(marks: PlayerMark[], at: number): { marks: PlayerMark[]; added: PlayerMark | null } {
  const rounded = Math.max(0, Math.round(at * 10) / 10)
  if (marks.some((mark) => Math.abs(mark.at - rounded) < MARK_GAP)) return { marks, added: null }
  const added: PlayerMark = { id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: rounded, label: '' }
  return { marks: cleanMarks([...marks, added]), added }
}

/** The mark before or after `time` — a step back lands on the previous one, not the one just passed by a second. */
export function neighbourMark(marks: PlayerMark[], time: number, direction: 1 | -1): PlayerMark | null {
  if (direction > 0) return marks.find((mark) => mark.at > time + 0.5) ?? null
  return [...marks].reverse().find((mark) => mark.at < time - 2) ?? null
}

export const markName = (marks: PlayerMark[], mark: PlayerMark) => mark.label.trim() || `Lesezeichen ${marks.indexOf(mark) + 1}`

/**
 * The marks as chapters, the way YouTube reads them from a description:
 * one line each, the first at 0:00 — a beginning is added when no mark is
 * there.
 */
export function chaptersText(marks: PlayerMark[]): string {
  const sorted = cleanMarks(marks)
  const lines = sorted.map((mark, index) => `${clock(mark.at)} ${mark.label.trim() || `Kapitel ${index + 1}`}`)
  if (sorted.length === 0 || sorted[0].at >= 1) lines.unshift('0:00 Anfang')
  else lines[0] = `0:00 ${sorted[0].label.trim() || 'Kapitel 1'}`
  return lines.join('\n')
}

/** Heights a film can be watched at below its own. */
export const QUALITY_STEPS = [2160, 1440, 1080, 720, 480, 360]

export const rateLabel = (rate: number) => (rate === 1 ? 'Normal' : `${String(rate).replace('.', ',')}×`)

/** h:mm:ss or m:ss — a film's clock, not the editor's centiseconds. */
export function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}
