/**
 * Getting something in from an address.
 *
 * This is the only screen in Sondra that talks to a server, and it says so
 * before it does anything — at the top, in the first sentence, not in a
 * footnote. Everything else in the app runs in the tab; this one step cannot,
 * because a browser is not permitted to fetch a video from a site that did not
 * invite it, and none of them invite it.
 *
 * The panel used to open on the configuration for that: which instance, which
 * key, which cookies, which of two services. All of it real and all of it
 * necessary for the hard cases — and all of it in front of somebody who only
 * wanted to paste a link. That panel is still here, complete, one click down
 * under "Mehr Wege". In front of it is the case that needs nothing at all:
 * paste, choose, download.
 */

import { countDownload } from '../../lib/wrapped'
import { PAGE_GLYPHS, ShapeArt, ShapeField, ShapeMark, TouchMark } from '../ShapeArt'
import type { ShapeName } from '../../lib/shapes'
import { useMerkView } from '../../lib/profiles'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { APP_BRIDGE, FETCH_LIGHT, IN_ANDROID_APP, IN_DESKTOP_APP } from '../../lib/desktop'
import { ANDROID_BRIDGE, type YtdlpInfo } from '../../lib/android'
import { DeviceDownload, DeviceJobs } from './DeviceDownload'
import { PAGE_LIMIT, PHONE_DOWNLOADS, PHONE_OUTDATED, downloadOnPhone, forDevice, phoneResult } from '../../lib/phoneDownload'
import { sendStreamToPlayer } from '../../lib/player'
import { sendAppNotification } from '../../lib/notifications'
import {
  getDownloadChimeEnabled,
  playCompletionChime,
  setDownloadChimeEnabled,
  updateDownloadProgressState,
} from '../../lib/backgroundDownload'
import { haptic } from '../../lib/haptics'
import { useIngestFiles } from '../../hooks/useIngest'
import { opusArgs } from '../../lib/convert'
import {
  buildUrlWithEpisode,
  deriveLinkTitle,
  extractAddresses,
  HLS_ENCRYPTED,
  hlsIsEncrypted,
  isAniworldUrl,
  isHlsPlaylistText,
  isPortalUrl,
  isSupportedUrl,
  parseLinkEpisodeInfo,
  saveBytes,
} from '../../lib/download'
import { formatBytes, formatDuration } from '../../lib/format'
import { progressShare } from '../../lib/multipart'
import { offerDownloadToDrive, saveResultToDrive, useDrive, type DriveSeriesFilingHint } from '../../lib/googleDrive'
import { episodeFolder, type FolderScheme } from '../../lib/storageLayout'
import { putBytesToWebdav, refreshWebdav, useWebdav, WEBDAV_SUPPORTED, webdavAnswerProblem, webdavReady } from '../../lib/webdav'
import { DownloadTargets, FolderSchemeField } from './DownloadTargets'
import { PowerAfterSelect, PowerCountdown } from '../PowerAfter'
import { PushSettingsLink } from '../PushSettings'
import { LanguageOrder } from './LanguageOrder'
import { getLanguageOrder, langOfKey } from '../../lib/languages'
import type { PowerAfter } from '../../lib/power'
import { getProjectToolState, setProjectToolState } from '../../lib/project'
import { decodeWithBrowser } from '../../lib/audio'
import { SPEECH_MODELS, toSpeechSamples, transcribe, toSrt } from '../../lib/transcribe'
import { tagAudioFile } from '../../lib/tagger'
import {
  HELD_BACK,
  StudioError,
  downloadStream,
  filenameFor,
  isHlsStream,
  resolveViaService,
  type StealthMode,
  type StreamProgress,
  type StudioPlaylist,
  type StudioResult,
  type StudioStream,
} from '../../lib/studio'
import { serviceConnection } from '../../lib/serviceState'
import { kindFromMime, useSession } from '../../state/store'
import { ArrowRight, Button, Card, Notice, Progress, Select, Toggle, Dialog } from '../ui/primitives'
import { ChoiceRow } from '../editor/EditorShell'
import { loadFfmpeg, runFfmpeg } from '../../lib/ffmpegClient'
import { AdvancedDownloader } from './DownloaderAdvanced'
import { openGetAppDialog } from '../GetApp'
import { createZip, uniqueEntryNames } from '../../lib/zip'
import { ZipSave } from '../ZipSave'
import { DriveSaveButton } from '../GoogleDrive'
import {
  DOWNLOADER_LOOKUP_EVENT,
  noteEpisodeLanguage,
  noteMerkAdded,
  requestOpenSeries,
  syncMerkItemCanonicalUrl,
  updateMerkItem,
  urlsMatchSeries,
  setMerkItems,
  takePendingBatchLookup,
  takePendingLookup,
  type SavedLinkItem,
} from '../../lib/merkliste'
import { AUDIO_QUALITY_OPTIONS, LANGUAGE_OPTIONS, VIDEO_QUALITY_OPTIONS, episodeKindOf } from './merklisteShared'
import { EpisodePicker } from './EpisodePicker'
import { SeriesSeasonsView, type SeasonQueueEpisode } from './SeriesSeasonsView'
import { useVault } from '../../lib/useVault'
import { Locked } from '../VaultGate'
import { addPlan, planTaken, usePlans, whenText, type DownloadPlan, type PlannedItem } from '../../lib/downloadPlan'
import { PlanDialog, PlannedDownloads, type PlanChoice } from './DownloadPlan'

export type AudioOutputFormat = 'original' | 'mp3' | 'wav' | 'm4a' | 'flac' | 'opus'

export type VideoFilePref = 'untouched' | 'best' | '1080p' | '720p' | '480p' | '360p'
export type VideoAdaptMode = 'stream_only' | 'reencode_lower'
export type AudioFilePref = 'untouched' | 'high' | 'medium' | 'low' | 'lossless'
export type DirectFilePref = 'untouched' | 'apply_media_prefs'
export type DownloadDeliveryMode =
  | 'session_only'
  | 'session_and_save'
  | 'save_only'
  | 'drive_only'
  | 'drive_and_save'
  | 'webdav_only'
  | 'drive_and_webdav'
export type AniworldLanguagePref = 'auto' | 'ger_sub' | 'ger_dub' | 'eng_sub'

export interface DownloadFilePreferences {
  videoPref: VideoFilePref
  videoAdaptMode: VideoAdaptMode
  audioPref: AudioFilePref
  directPref: DirectFilePref
  deliveryMode: DownloadDeliveryMode
  aniworldLanguage: AniworldLanguagePref
  directToDisk?: boolean
  /** How series folders are named below the target (a folder, a NAS, WebDAV). */
  folderScheme?: FolderScheme
}

const DEFAULT_DOWNLOAD_PREFS: DownloadFilePreferences = {
  videoPref: 'untouched',
  videoAdaptMode: 'stream_only',
  audioPref: 'high',
  directPref: 'untouched',
  deliveryMode: 'session_only',
  aniworldLanguage: 'auto',
  directToDisk: true,
  folderScheme: 'sondra',
}

const DOWNLOAD_PREFS_KEY = 'sondra:download_prefs'

function loadDownloadPrefs(): DownloadFilePreferences {
  try {
    const raw = localStorage.getItem(DOWNLOAD_PREFS_KEY)
    if (!raw) return DEFAULT_DOWNLOAD_PREFS
    const parsed = JSON.parse(raw) as Partial<DownloadFilePreferences>
    return { ...DEFAULT_DOWNLOAD_PREFS, ...parsed }
  } catch {
    return DEFAULT_DOWNLOAD_PREFS
  }
}

/**
 * What a chosen delivery comes to here. The Drive modes need Drive set up, the
 * WebDAV modes the Windows app and an address entered; a mode that cannot be
 * had gives way to what is left of it — and to the session, as before, when
 * nothing is.
 */
function deliveryOf(mode: DownloadDeliveryMode, drive: boolean, webdav: boolean): DownloadDeliveryMode {
  switch (mode) {
    case 'drive_only':
      return drive ? mode : 'session_only'
    case 'drive_and_save':
      return drive ? mode : 'save_only'
    case 'webdav_only':
      return webdav ? mode : 'session_only'
    case 'drive_and_webdav':
      if (drive && webdav) return mode
      return drive ? 'drive_only' : webdav ? 'webdav_only' : 'session_only'
    default:
      return mode
  }
}

/** Where the file goes: Google Drive, a folder on this computer or a NAS, a WebDAV folder, the session. */
const toDrive = (mode: DownloadDeliveryMode) => mode === 'drive_only' || mode === 'drive_and_save' || mode === 'drive_and_webdav'
const toFolder = (mode: DownloadDeliveryMode) => mode === 'save_only' || mode === 'session_and_save' || mode === 'drive_and_save'
const toWebdav = (mode: DownloadDeliveryMode) => mode === 'webdav_only' || mode === 'drive_and_webdav'
const toSession = (mode: DownloadDeliveryMode) => mode === 'session_only' || mode === 'session_and_save'

/** One line under the choice of delivery; says so when the chosen mode still waits for its set-up. */
function deliveryHint(chosen: DownloadDeliveryMode, effective: DownloadDeliveryMode): string {
  const waiting =
    chosen !== effective && toWebdav(chosen)
      ? ' Solange WebDAV nicht eingerichtet ist, landet der Download in der Sitzung.'
      : ''
  switch (chosen) {
    case 'drive_only':
      return 'Schickt die Datei nach Google Drive, in „Sondra/Heruntergeladen“, ohne sie in die Sitzung zu laden.'
    case 'drive_and_save':
      return 'Speichert die Datei im Zielordner und schickt sie nach Google Drive, ohne Sitzung.'
    case 'webdav_only':
      return `Sendet die Datei an Ihren WebDAV-Ordner, ohne Kopie hier und ohne Sitzung.${waiting}`
    case 'drive_and_webdav':
      return `Sendet die Datei an Ihren WebDAV-Ordner und nach Google Drive, ohne Sitzung.${waiting}`
    case 'save_only':
      return IN_DESKTOP_APP
        ? 'Speichert die Datei sofort im Zielordner, ohne sie in die Sitzung zu laden.'
        : 'Speichert die Datei sofort im Download-Ordner, ohne sie in die Sitzung zu laden.'
    case 'session_and_save':
      return 'Lädt die Datei gleichzeitig in Ihren Download-Ordner und in die aktuelle Sitzung.'
    default:
      return 'Legt die geladene Datei bereit für alle Werkzeuge in Sondra.'
  }
}

/** The parts of „Einstellungen“ (1.3.3: „die Einstellungen von Herunterladen sind sehr cluttered“): one at a time. */
type SettingsPart = 'ziel' | 'datei' | 'sprache' | 'danach' | 'rechner'
const SETTINGS_PARTS: { value: SettingsPart; label: string }[] = [
  { value: 'ziel', label: 'Wohin' },
  { value: 'datei', label: 'Datei' },
  { value: 'sprache', label: 'Sprache' },
  { value: 'danach', label: 'Danach' },
  { value: 'rechner', label: 'Rechner' },
]

/** Where a download can go here, each with its name and a few words; the chosen one says more. */
function deliveryOptions(driveConfigured: boolean): { value: DownloadDeliveryMode; label: string; short: string }[] {
  return [
    { value: 'session_only', label: 'In die Sitzung', short: 'Zum Weiterbearbeiten in Sondra.' },
    { value: 'session_and_save', label: 'Sitzung und Datei', short: 'Gespeichert und zugleich in der Sitzung.' },
    { value: 'save_only', label: IN_DESKTOP_APP ? 'Als Datei — Ordner oder NAS' : 'Als Datei', short: 'Ohne Sitzung, direkt gespeichert.' },
    ...(driveConfigured ? [{ value: 'drive_only' as const, label: 'In Google Drive', short: 'Nach „Sondra/Heruntergeladen“, ohne Sitzung.' }] : []),
    ...(driveConfigured && IN_DESKTOP_APP ? [{ value: 'drive_and_save' as const, label: 'Google Drive und Ordner', short: 'Beides, ohne Sitzung.' }] : []),
    ...(WEBDAV_SUPPORTED ? [{ value: 'webdav_only' as const, label: 'Nur WebDAV', short: 'NAS oder Nextcloud, ohne Sitzung.' }] : []),
    ...(WEBDAV_SUPPORTED && driveConfigured ? [{ value: 'drive_and_webdav' as const, label: 'Google Drive und WebDAV', short: 'Beides, ohne Sitzung.' }] : []),
  ]
}

function saveDownloadPrefs(prefs: DownloadFilePreferences): void {
  try {
    localStorage.setItem(DOWNLOAD_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    /* ignore storage errors */
  }
}

/** The largest file put together from picture and sound without being asked for: a phone's tab holds less. */
const JOIN_LIMIT = (FETCH_LIGHT ? 400 : 1200) * 1024 * 1024

function targetHeightForVideoPref(pref: VideoFilePref): number | null {
  if (pref === '1080p') return 1080
  if (pref === '720p') return 720
  if (pref === '480p') return 480
  if (pref === '360p') return 360
  return null
}

function streamHeight(stream: StudioStream): number | null {
  if (typeof stream.height === 'number' && stream.height > 0) return stream.height
  const match = stream.label.match(/(2160|1440|1080|720|480|360|240|144)p/i)
  return match ? Number(match[1]) : null
}

const AUDIO_FORMAT_CONFIGS: { id: AudioOutputFormat; label: string; desc: string; ext: string; mime: string }[] = [
  { id: 'original', label: 'Original', desc: 'Gar nicht anpassen (Original-Tonspur direkt laden)', ext: 'm4a', mime: 'audio/mp4' },
  { id: 'mp3', label: 'MP3', desc: '320 kbps (Standard)', ext: 'mp3', mime: 'audio/mpeg' },
  { id: 'wav', label: 'WAV', desc: 'Verlustfrei (PCM)', ext: 'wav', mime: 'audio/wav' },
  { id: 'm4a', label: 'M4A', desc: 'AAC 256k (Apple / Mobile)', ext: 'm4a', mime: 'audio/mp4' },
  { id: 'flac', label: 'FLAC', desc: 'Verlustfrei komprimiert', ext: 'flac', mime: 'audio/flac' },
  { id: 'opus', label: 'OPUS', desc: '160k (Kompakt & Klar)', ext: 'opus', mime: 'audio/ogg' },
]

function SettingsGearIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      className="size-[15px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="10" cy="10" r="2.4" />
      <path d="M8.03 4.76L8.34 2.58A7.6 7.6 0 0 1 11.66 2.58L11.97 4.76A5.6 5.6 0 0 1 13.55 5.67L15.59 4.86A7.6 7.6 0 0 1 17.25 7.73L15.53 9.09A5.6 5.6 0 0 1 15.53 10.91L17.25 12.27A7.6 7.6 0 0 1 15.59 15.14L13.55 14.33A5.6 5.6 0 0 1 11.97 15.24L11.66 17.42A7.6 7.6 0 0 1 8.34 17.42L8.03 15.24A5.6 5.6 0 0 1 6.45 14.33L4.41 15.14A7.6 7.6 0 0 1 2.75 12.27L4.47 10.91A5.6 5.6 0 0 1 4.47 9.09L2.75 7.73A7.6 7.6 0 0 1 4.41 4.86L6.45 5.67A5.6 5.6 0 0 1 8.03 4.76Z" />
    </svg>
  )
}

interface StreamGroup {
  id: string
  title: string
  badge?: string
  isAudio: boolean
  streams: StudioStream[]
}

function groupStreams(streams: StudioStream[], videoPref: VideoFilePref = 'untouched', audioPref: AudioFilePref = 'high'): StreamGroup[] {
  const groups = new Map<string, StreamGroup>()

  for (const s of streams) {
    const isAudioOnly = !s.hasVideo && s.hasAudio
    if (isAudioOnly) {
      if (!groups.has('audio')) {
        groups.set('audio', {
          id: 'audio',
          title: 'Nur Ton',
          badge: 'Audio',
          isAudio: true,
          streams: [],
        })
      }
      groups.get('audio')!.streams.push(s)
      continue
    }

    // Video streams
    const resMatch = s.label.match(/(2160p|1440p|1080p|720p|480p|360p|240p|144p)/i)
    const resKey = resMatch ? resMatch[1].toLowerCase() : s.height ? `${s.height}p` : 'video'
    let title = resKey.toUpperCase()
    let badge: string | undefined = undefined

    if (resKey === '2160p') {
      title = '2160p (4K UHD)'
      badge = '4K'
    } else if (resKey === '1440p') {
      title = '1440p (2K QHD)'
      badge = '2K'
    } else if (resKey === '1080p') {
      title = '1080p (Full HD)'
      badge = 'Full HD'
    } else if (resKey === '720p') {
      title = '720p (HD)'
      badge = 'HD'
    } else if (resKey === '480p') {
      title = '480p (Standard)'
      badge = 'SD'
    } else if (resKey === '360p') {
      title = '360p (Kompakt)'
    } else if (resKey === '240p') {
      title = '240p (Niedrig)'
    } else if (resKey === '144p') {
      title = '144p (Minimal)'
    } else if (resKey === 'video') {
      title = s.label || 'Video'
    }

    if (!groups.has(resKey)) {
      groups.set(resKey, {
        id: resKey,
        title,
        badge,
        isAudio: false,
        streams: [],
      })
    }
    groups.get(resKey)!.streams.push(s)
  }

  // Deduplicate each group:
  // - Video resolution groups: pick ONE best stream per resolution (preferring muxed video+audio and MP4 container, then highest size)
  // - Audio group: deduplicate identical bitrates and keep at most 3 distinct quality tiers (Beste, Mittel, Kompakt)
  for (const group of groups.values()) {
    if (group.isAudio) {
      if (audioPref === 'low') {
        group.streams.sort((a, b) => (a.bytes ?? Number.MAX_SAFE_INTEGER) - (b.bytes ?? Number.MAX_SAFE_INTEGER))
      } else {
        group.streams.sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0))
      }
      const seenBitrate = new Set<string>()
      const uniqueAudio: StudioStream[] = []
      for (const s of group.streams) {
        const br = s.label.match(/(\d+\s*kbit\/s)/i)?.[1]?.replace(/\s+/g, '') ?? `${s.ext}-${s.bytes ?? s.id}`
        if (seenBitrate.has(br)) continue
        seenBitrate.add(br)
        uniqueAudio.push(s)
      }
      if (uniqueAudio.length > 3) {
        const midIdx = Math.floor(uniqueAudio.length / 2)
        group.streams = [uniqueAudio[0], uniqueAudio[midIdx], uniqueAudio[uniqueAudio.length - 1]]
      } else {
        group.streams = uniqueAudio
      }
    } else {
      group.streams.sort((a, b) => {
        const audioDiff = (b.hasAudio ? 1 : 0) - (a.hasAudio ? 1 : 0)
        if (audioDiff !== 0) return audioDiff
        const mp4Diff = (b.ext.toLowerCase() === 'mp4' ? 1 : 0) - (a.ext.toLowerCase() === 'mp4' ? 1 : 0)
        if (mp4Diff !== 0) return mp4Diff
        return (b.bytes ?? 0) - (a.bytes ?? 0)
      })
      if (group.id !== 'video' && group.streams.length > 1) {
        group.streams = [group.streams[0]]
      }
    }
  }

  // Order groups descending by resolution, but place preferred resolution group first if specified
  const resOrder = ['2160p', '1440p', '1080p', '720p', '480p', '360p', '240p', '144p', 'video', 'audio']
  const prefTarget = targetHeightForVideoPref(videoPref)
  return Array.from(groups.values()).sort((a, b) => {
    if (prefTarget !== null && !a.isAudio && !b.isAudio) {
      const hA = parseInt(a.id, 10)
      const hB = parseInt(b.id, 10)
      if (!Number.isNaN(hA) && !Number.isNaN(hB)) {
        const aFits = hA <= prefTarget
        const bFits = hB <= prefTarget
        if (aFits !== bFits) return aFits ? -1 : 1
        if (aFits && bFits) return hB - hA
        return hA - hB
      }
    }
    const idxA = resOrder.indexOf(a.id)
    const idxB = resOrder.indexOf(b.id)
    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB)
  })
}

async function processDownloadedAudio(
  bytes: Uint8Array,
  inputExt: string,
  targetFormat: AudioOutputFormat,
  audioPref: AudioFilePref,
  hasVideo: boolean,
  meta: { title?: string | null; artist?: string | null; coverUrl?: string | null },
  signal?: AbortSignal,
  onStatus?: (status: string) => void,
): Promise<{ bytes: Uint8Array; ext: string; mime: string }> {
  const cleanInExt = (inputExt || 'mp4').replace(/^\./, '').toLowerCase()
  const mimeMap: Record<string, string> = {
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    m4a: 'audio/mp4',
    flac: 'audio/flac',
    opus: 'audio/ogg',
    ogg: 'audio/ogg',
    aac: 'audio/aac',
    webm: 'audio/webm',
  }

  // Untouched audio: if already audio-only, return 1:1 without FFmpeg re-encoding or altering bytes
  if (targetFormat === 'original' || audioPref === 'untouched') {
    if (!hasVideo) {
      return { bytes, ext: cleanInExt, mime: mimeMap[cleanInExt] || 'audio/mp4' }
    }
    // Source has video, extract audio stream without re-encoding if container matches, otherwise AAC
    await loadFfmpeg()
    const inName = `dl_in_${Date.now()}.${cleanInExt}`
    const copyExt = cleanInExt === 'webm' ? 'opus' : 'm4a'
    const copyOut = `dl_out_${Date.now()}.${copyExt}`
    onStatus?.('Original-Tonspur wird ohne Umrechnung herausgelöst …')
    try {
      const { files } = await runFfmpeg({
        input: { [inName]: bytes },
        output: [copyOut],
        args: ['-i', inName, '-vn', '-c:a', 'copy', copyOut],
        signal,
      })
      const copied = files[copyOut]
      if (copied && copied.byteLength > 0) {
        return { bytes: copied, ext: copyExt, mime: mimeMap[copyExt] || 'audio/mp4' }
      }
    } catch {
      /* fallback to standard extraction below */
    }
  }

  const effectiveFormat: Exclude<AudioOutputFormat, 'original'> =
    targetFormat === 'original' ? 'm4a' : targetFormat

  if (!hasVideo && cleanInExt === effectiveFormat && audioPref !== 'low' && audioPref !== 'medium') {
    const tagged = await tagAudioFile(bytes, cleanInExt, meta, signal)
    return { bytes: tagged, ext: cleanInExt, mime: mimeMap[cleanInExt] || 'audio/mp4' }
  }

  await loadFfmpeg()
  const inName = `dl_in_${Date.now()}.${cleanInExt}`
  const outExt = effectiveFormat
  const outName = `dl_out_${Date.now()}.${outExt}`

  const mp3Bitrate = audioPref === 'low' ? '128k' : audioPref === 'medium' ? '192k' : '320k'
  const aacBitrate = audioPref === 'low' ? '128k' : audioPref === 'medium' ? '192k' : '256k'
  const opusBitrate = audioPref === 'low' ? '96k' : audioPref === 'medium' ? '128k' : '160k'

  const args: string[] = ['-i', inName, '-vn']
  if (effectiveFormat === 'mp3') {
    args.push('-b:a', mp3Bitrate)
  } else if (effectiveFormat === 'm4a') {
    args.push('-c:a', 'aac', '-b:a', aacBitrate)
  } else if (effectiveFormat === 'flac') {
    args.push('-c:a', 'flac')
  } else if (effectiveFormat === 'opus') {
    args.push(...opusArgs(opusBitrate))
  } else if (effectiveFormat === 'wav') {
    // wav default PCM
  } else {
    args.push('-c:a', 'aac', '-b:a', aacBitrate)
  }
  args.push(outName)

  onStatus?.(`Tonspur wird als ${outExt.toUpperCase()} extrahiert …`)
  const { files } = await runFfmpeg({
    input: { [inName]: bytes },
    output: [outName],
    args,
    signal,
  })

  let outBytes = files[outName]
  if (!outBytes || outBytes.byteLength === 0) {
    throw new Error(`Audio-Extraktion nach ${outExt.toUpperCase()} fehlgeschlagen.`)
  }

  outBytes = await tagAudioFile(outBytes, outExt, meta, signal)

  return { bytes: outBytes, ext: outExt, mime: mimeMap[outExt] || 'audio/mp4' }
}

async function reencodeVideoToTargetHeight(
  bytes: Uint8Array,
  inputExt: string,
  targetHeight: number,
  signal?: AbortSignal,
  onStatus?: (status: string) => void,
): Promise<{ bytes: Uint8Array; ext: string; mime: string }> {
  const cleanInExt = (inputExt || 'mp4').replace(/^\./, '').toLowerCase()
  await loadFfmpeg()
  const inName = `dl_vin_${Date.now()}.${cleanInExt}`
  const outName = `dl_vout_${Date.now()}.mp4`
  onStatus?.(`Video wird auf ${targetHeight}p angepasst …`)
  const { files } = await runFfmpeg({
    input: { [inName]: bytes },
    output: [outName],
    args: [
      '-i',
      inName,
      '-vf',
      `scale=-2:'min(${targetHeight},ih)'`,
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      targetHeight <= 360 ? '26' : '24',
      '-c:a',
      'aac',
      '-b:a',
      targetHeight <= 360 ? '96k' : '128k',
      '-movflags',
      '+faststart',
      outName,
    ],
    signal,
  })
  const outBytes = files[outName]
  if (!outBytes || outBytes.byteLength === 0) {
    return { bytes, ext: cleanInExt, mime: 'video/mp4' }
  }
  return { bytes: outBytes, ext: 'mp4', mime: 'video/mp4' }
}

function NotLocalNotice() {
  const [open, setOpen] = useState(false)
  return (
    <div role="note" className="rounded-nav bg-panel-cool px-[12px] py-[8px] ring-1 ring-inset ring-rule">
      <div className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[4px] text-small">
        <span className="flex items-center gap-[8px] text-ink">
          <svg viewBox="0 0 16 16" className="size-[15px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M8 1.6l6.2 10.8H1.8zM8 6.2v3.1M8 11.2h.01" />
          </svg>
          <span className="font-semibold">Herunterladen läuft über einen Dienst</span>
          <span className="text-muted">· Bitte nur laden, was erlaubt ist.</span>
        </span>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="press rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
        >
          {open ? 'Weniger' : 'Hinweis'}
        </button>
      </div>
      {open ? (
        <ul className="mt-[8px] grid gap-x-[20px] gap-y-[6px] border-t border-line pt-[8px] text-small leading-[1.45] text-prose sm:grid-cols-3 [&_li]:max-w-none">
          <li>
            Die Adresse geht an einen Dienst dieser Seite. Ihre lokalen Dateien sieht er nie.
          </li>
          <li>
            Gespeichert wird dort nichts; alles Weitere passiert wieder lokal im Tab.
          </li>
          <li className="font-semibold text-ink">
            Ich hafte dafür absolut nicht. Laden Sie nur herunter, was Sie herunterladen dürfen. Kopierschutz wird nicht umgangen.
          </li>
        </ul>
      ) : null}
    </div>
  )
}

/** Whether the browser believes it has a network — offline the tools work, this one cannot. */
function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

function AppNotice({ where }: { where: 'Rechner' | 'Telefon' }) {
  const [open, setOpen] = useState(false)
  return (
    <div role="note" className="rounded-nav bg-panel-soft px-[12px] py-[8px] ring-1 ring-inset ring-rule">
      <div className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[4px] text-small">
        <span className="text-prose">
          <strong className="font-semibold text-ink">Direkt über {where === 'Telefon' ? 'dieses Telefon' : 'diesen Rechner'} (yt-dlp)</strong> · Bitte nur laden, was Sie herunterladen dürfen.
        </span>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="press rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
        >
          {open ? 'Weniger' : 'Hinweis'}
        </button>
      </div>
      {open ? (
        <p className="mt-[6px] border-t border-line pt-[6px] text-small leading-[1.45] text-prose">
          Sondra fragt die Seite direkt auf {where === 'Telefon' ? 'diesem Telefon' : 'diesem Rechner'} an, ohne fremden Server dazwischen
          {where === 'Telefon' ? ' — AniWorld und seine Hoster gehen weiter über Sondras eigenen Dienst' : ''}. Ich hafte dafür absolut nicht;
          Kopierschutz wird nicht umgangen.
        </p>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------- */

interface OriginSeriesRef {
  id: string
  title: string
  season?: number
  episode?: number | null
}

interface BatchItem {
  /** Stable for the life of the entry, whatever happens to the rows around it. */
  id: string
  url: string
  titleHint?: string
  status: 'pending' | 'resolving' | 'ready' | 'downloading' | 'done' | 'error'
  result?: StudioResult
  selectedStreamId?: string
  error?: string
  progress?: StreamProgress | null
  taken?: { name: string; bytes: Uint8Array; mime: string }
  /** Where a file went that never lay in the page: a folder on this device, WebDAV, Drive. */
  savedTo?: string
  groupId?: string
  groupTitle?: string
  /** The title the list itself gave this entry (a feed's episode title). */
  sourceTitle?: string
  /** The plan (`lib/downloadPlan.ts`) that brought this entry; its run loads these and leaves the others alone. */
  plan?: string
  /** Originating Merkliste series so finished episodes auto-file into its folder. */
  originSeries?: OriginSeriesRef
}

interface NetworkAdapter {
  id: string
  name: string
  address: string | null
}

interface DownloadHistoryItem {
  id: string
  url: string
  title: string
  author: string
  format: string
  bytes?: number
  timestamp: number
}

const HISTORY_KEY = 'sondra:download_history'

function loadDownloadHistory(): DownloadHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveDownloadHistory(items: DownloadHistoryItem[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 20)))
  } catch {
    /* ignore storage errors */
  }
}

// The Merkliste's entries live in their own store (`lib/merkliste.ts`), shared
// with the Merkliste tab; the types are re-exported for older imports.
export type { SavedLinkItem, SavedLinkStatus } from '../../lib/merkliste'

function BookmarkIcon({ filled }: { filled?: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className="size-[15px] shrink-0"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M5 3.5h10a1 1 0 0 1 1 1v12l-6-3.6L4 16.5v-12a1 1 0 0 1 1-1Z" />
    </svg>
  )
}

/** One way in, as a tile: what it is, when it applies, and the one action. */
function WayTile({
  title,
  hint,
  action,
  onClick,
  pressed,
  shapes,
  icon,
}: {
  /** At rest and under the pointer. */
  shapes: [ShapeName, ShapeName]
  icon: ReactNode
  title: string
  hint: string
  action: string
  onClick: () => void
  pressed?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={`press group hover-still flex flex-col items-start gap-[4px] rounded-card px-[18px] py-[16px] text-left transition-colors duration-[var(--dur-fast)] ${
        pressed ? 'bg-panel-strong' : 'bg-panel-mid hover:bg-panel-strong'
      }`}
    >
      <TouchMark rest={shapes[0]} shape={shapes[1]} size={48} tint="bg-canvas" className="mb-[6px]">
        <svg viewBox="0 0 16 16" className="size-[20px]" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          {icon}
        </svg>
      </TouchMark>
      <span className="text-body font-semibold text-ink">{title}</span>
      <span className="text-small leading-[1.5] text-prose">{hint}</span>
      <span className="mt-auto inline-flex items-center gap-[6px] pt-[4px] text-small font-semibold text-ink">
        {action}
        <ArrowRight className="transition-transform duration-[var(--dur-fast)] group-hover:translate-x-[2px]" />
      </span>
    </button>
  )
}

/** „12 MB von 80 MB“, or „34 %“ where only the share is known (a download in the Android app). */
function progressLabel(progress: StreamProgress): string {
  if (progress.fraction !== undefined) return progress.fraction > 0 ? `${Math.round(progress.fraction * 100)} %` : 'Lädt …'
  return `${formatBytes(progress.loaded)}${progress.total ? ` von ${formatBytes(progress.total)}` : ''}`
}

function FlowIcon({ shape, ink = false, children }: { shape: ShapeName; ink?: boolean; children: ReactNode }) {
  return (
    <ShapeMark shape={shape} tint={ink ? 'bg-ink' : 'bg-panel-strong'} className={`size-[44px] ${ink ? 'text-on-ink' : 'text-ink'}`}>
      <svg viewBox="0 0 16 16" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    </ShapeMark>
  )
}

/**
 * Where a download goes, drawn as the way it takes: the address, what
 * resolves it, and where the file lands (2.12.2026). The middle step is on
 * `panel-cool` exactly when it does not run on this device — the one thing
 * that tint says. „Ändern" opens the settings at the choice of delivery.
 */
const FLOW_SHAPES: ShapeName[] = ['cookie9', 'clover', 'flower']
function DeliveryFlow({ mode, waiting, onChange }: { mode: DownloadDeliveryMode; waiting: boolean; onChange: () => void }) {
  const local = IN_DESKTOP_APP || PHONE_DOWNLOADS
  const via = IN_DESKTOP_APP
    ? { title: 'yt-dlp in dieser App', line: 'Auf diesem Rechner, ohne fremden Server' }
    : PHONE_DOWNLOADS
      ? { title: 'yt-dlp in der App', line: 'Auf diesem Telefon; AniWorld über den Dienst dieser Seite' }
      : { title: 'Ein Dienst dieser Seite', line: 'Löst die Adresse auf. Ihre Dateien sieht er nie' }
  const targets: { title: string; line: string }[] = []
  if (toSession(mode)) targets.push({ title: 'Ihre Sitzung', line: PHONE_DOWNLOADS ? 'kleine Dateien; Filme liegen in Downloads/Sondra' : 'bereit für alle Werkzeuge' })
  if (toFolder(mode)) targets.push({ title: IN_DESKTOP_APP ? 'Zielordner oder NAS' : 'Download-Ordner', line: ANDROID_BRIDGE ? 'als Datei in Downloads/Sondra' : 'als Datei gespeichert' })
  if (toDrive(mode)) targets.push({ title: 'Google Drive', line: 'in „Sondra/Heruntergeladen“' })
  if (toWebdav(mode)) targets.push({ title: 'WebDAV-Ordner', line: 'auf Ihrem NAS oder in Nextcloud' })
  const steps = [
    {
      key: 'address',
      title: 'Ihre Adresse',
      line: 'Eingefügt, gezogen oder aus einer Liste',
      icon: (
        <>
          <path d="M6.7 9.3a2.8 2.8 0 0 0 4 0l2-2a2.8 2.8 0 0 0-4-4l-.7.7" />
          <path d="M9.3 6.7a2.8 2.8 0 0 0-4 0l-2 2a2.8 2.8 0 0 0 4 4l.7-.7" />
        </>
      ),
      cool: false,
    },
    {
      key: 'via',
      title: via.title,
      line: via.line,
      icon: local ? (
        <>
          <rect x="2.5" y="3" width="11" height="7.5" rx="1.2" />
          <path d="M5.5 13h5M8 10.5V13" />
        </>
      ) : (
        <>
          <rect x="3" y="2.5" width="10" height="4.5" rx="1" />
          <rect x="3" y="9" width="10" height="4.5" rx="1" />
          <path d="M5.5 4.75h.01M5.5 11.25h.01" />
        </>
      ),
      cool: !local,
    },
    {
      key: 'target',
      title: targets.map((target) => target.title).join(' + '),
      line: targets.map((target) => target.line).join(' · '),
      icon: <path d="M8 2.5v7M5 6.8 8 9.8l3-3M3 10.5v1.5a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 13 12v-1.5" />,
      cool: false,
    },
  ]
  return (
    <section aria-labelledby="download-flow" className="mt-[20px] flex flex-col gap-[10px] border-t border-line pt-[16px]">
      <div className="flex items-center justify-between gap-[12px]">
        <h3 id="download-flow" className="text-small font-semibold text-ink">
          Wohin die Datei geht
        </h3>
        <button
          type="button"
          onClick={onChange}
          className="press rounded-nav text-small font-medium text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
        >
          Ändern
        </button>
      </div>
      {/* One row on a wide screen, the way the file travels from left to
          right; stacked on a phone. */}
      <ol className="m-0 grid max-w-none list-none grid-cols-[minmax(0,1fr)] gap-[6px] p-0 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)] md:items-stretch">
        {steps.map((step, index) => (
          <Fragment key={step.key}>
            {index > 0 ? (
              <li aria-hidden className="hidden max-w-none items-center text-muted md:flex">
                <ArrowRight />
              </li>
            ) : null}
            <li
              className={`flex max-w-none items-center gap-[12px] rounded-card px-[12px] py-[10px] ${step.cool ? 'bg-panel-cool ring-1 ring-inset ring-rule' : 'bg-raised ring-1 ring-inset ring-line'}`}
            >
              <FlowIcon shape={FLOW_SHAPES[index % 3]} ink={step.key === 'target'}>{step.icon}</FlowIcon>
              <span className="flex min-w-0 flex-col">
                <span className="text-small font-semibold text-ink">{step.title}</span>
                <span className="text-small leading-[1.4] text-prose">{step.line}</span>
              </span>
            </li>
          </Fragment>
        ))}
      </ol>
      {waiting ? (
        <p className="text-small leading-[1.45] text-prose">Die gewählte Ablage wartet noch auf ihre Einrichtung; bis dahin gilt, was hier steht.</p>
      ) : null}
    </section>
  )
}

/** Opens the setup dialog, which lives in the advanced downloader. */
const openSetup = () => window.dispatchEvent(new CustomEvent('sondra:open-setup-dialog'))

// What the address field answers to, for the line under it: the first few by
// name, the rest a click away. It was twenty chips under the field on every
// visit.
const SERVICES = [
  'YouTube',
  'Spotify',
  'Apple Podcasts',
  'Mediatheken (ARD, ZDF, Arte, SRF, ORF, 3sat)',
  'TikTok',
  'Instagram',
  'AniWorld / SerienStream',
  'Threads',
  'Twitch',
  'SoundCloud',
  'Bandcamp',
  'Vimeo',
  'Reddit',
  'Snapchat',
  'Patreon',
  'Rumble',
  'Kick',
  'Archive.org',
  'Podcast-RSS',
  'direkte Dateiadressen',
]
const SERVICES_NAMED = 4
/** Versions shown before „weitere Fassungen": the best of each resolution fit. */
const STREAMS_SHOWN = 6

/**
 * Why an address gave nothing, and what helps where one is. Until 1.3.12 every address without a stream was headed
 * „YouTube-Download im Webbrowser blockiert“, an episode on AniWorld too.
 */
function ResolveFault({ error, url, onGetApp }: { error: { code: string; message: string }; url: string; onGetApp: () => void }) {
  const youtube = /(?:^|\.)(?:youtube\.com|youtu\.be)$/i.test(hostOf(url)) || error.code.startsWith('youtube')
  // The app and the bridge ask from the person's own connection; only where that can make a difference.
  const elsewhere = !IN_DESKTOP_APP && error.code !== 'ytdlp' && (youtube || isPortalUrl(url) || HELD_BACK.has(error.code))
  return (
    <Notice tone="error" title={youtube && elsewhere ? 'YouTube lässt diese Webseite nicht durch' : 'Hat nicht geklappt'}>
      <p className="leading-[1.5]">{error.message}</p>
      {elsewhere ? (
        <>
          {youtube ? (
            <p className="mt-[6px] text-small leading-[1.5] text-prose">
              YouTube verlangt eine Anmeldung und lässt Abrufe von Webseiten und fremden Servern nicht durch. Von Ihrem eigenen Rechner aus geht es:
            </p>
          ) : null}
          <div className="mt-[10px] flex flex-wrap gap-[8px]">
            <Button size="sm" onClick={onGetApp}>
              Windows-App herunterladen
            </Button>
            {IN_ANDROID_APP ? null : (
              <Button size="sm" variant="quiet" onClick={() => window.dispatchEvent(new CustomEvent('sondra:open-setup-dialog'))}>
                Brücke einrichten
              </Button>
            )}
          </div>
        </>
      ) : null}
    </Notice>
  )
}

const hostOf = (address: string) => {
  try {
    return new URL(address.trim()).hostname
  } catch {
    return ''
  }
}

export function DownloaderPanel({ hidden = false }: { hidden?: boolean } = {}) {
  const addAsset = useSession((state) => state.addAsset)
  const setPanel = useSession((state) => state.setPanel)
  const log = useSession((state) => state.log)
  const [waysOpen, setWaysOpen] = useState(false)

  const [history, setHistory] = useState<DownloadHistoryItem[]>(loadDownloadHistory)
  // Behind the lock (1.3.10) the kept list cannot be read or written: what finished meanwhile waits here and joins it on opening.
  const [historyAsking, setHistoryAsking] = useState(false)
  const historyShut = useVault().closed.has('downloads')
  useEffect(() => {
    if (historyShut) return
    setHistory((now) => {
      const merged = [...now, ...loadDownloadHistory()].filter((item, at, all) => all.findIndex((other) => other.url === item.url) === at)
      const next = merged.sort((a, b) => b.timestamp - a.timestamp).slice(0, 20)
      if (now.length > 0) saveDownloadHistory(next)
      return next
    })
  }, [historyShut])

  /**
   * Remembers which version of an episode of a series on the Merkliste just
   * came — so a better one that appears later can be offered. Only for what is
   * known for sure: a series of the list, an address that names one episode, a
   * version AniWorld reported.
   */
  const noteLanguage = (sourceUrl: string, found: { currentLangKey?: number }) => {
    const code = langOfKey(found.currentLangKey)
    const info = parseLinkEpisodeInfo(sourceUrl)
    const matched = matchingSavedLink(sourceUrl)
    if (code && matched && info.isEpisodicUrl && info.episode !== null) noteEpisodeLanguage(matched.id, info.season, info.episode, code, getLanguageOrder())
  }

  // „Danach“: what happens when the downloads are done. Never kept — set for this run.
  const [powerAfter, setPowerAfter] = useState<PowerAfter>('none')
  const [powerCountdown, setPowerCountdown] = useState<{ action: Exclude<PowerAfter, 'none'>; done: number; failed: number } | null>(null)
  /** The plan whose run „Danach“ waits for, if a plan asked for it. */
  const [powerPlan, setPowerPlan] = useState<string | null>(null)
  /** Downloads finished since the choice was made, counted where each one is recorded. */
  const finishedRun = useRef(0)

  const recordDownload = useCallback(
    (targetUrl: string, title: string, author: string, format: string, byteSize?: number) => {
      finishedRun.current += 1
      countDownload(byteSize ?? 0)
      setHistory((prev) => {
        const filtered = prev.filter((item) => item.url !== targetUrl)
        const newItem: DownloadHistoryItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          url: targetUrl,
          title: title || 'Download',
          author: author || '',
          format,
          bytes: byteSize,
          timestamp: Date.now(),
        }
        const updated = [newItem, ...filtered].slice(0, 20)
        saveDownloadHistory(updated)
        return updated
      })
    },
    [],
  )

  const [url, setUrl] = useState('')
  const [stealthMode, setStealthMode] = useState<StealthMode>('off')
  const stealthModeRef = useRef<StealthMode>(stealthMode)
  stealthModeRef.current = stealthMode

  const { ingest: ingestFile } = useIngestFiles()
  const [isDragOver, setIsDragOver] = useState(false)
  const [showServices, setShowServices] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsPart, setSettingsPart] = useState<SettingsPart>('ziel')
  const [showAllStreams, setShowAllStreams] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleFiles = async (files: FileList | File[]) => {
    const list = Array.from(files)
    if (list.length === 0) return
    const textFiles = list.filter((f) => f.type.startsWith('text/') || /\.(txt|m3u|m3u8|csv|json)$/i.test(f.name))
    const mediaFiles = list.filter((f) => !textFiles.includes(f))

    if (textFiles.length > 0) {
      const urls: string[] = []
      for (const tf of textFiles) {
        try {
          const content = await tf.text()
          // The segments of one stream are not a list of things to load.
          if (isHlsPlaylistText(content)) {
            log('holen', `${tf.name} ist eine HLS-Playlist, keine Liste von Links — bitte ihre Adresse einfügen`, 'warn')
            continue
          }
          urls.push(...extractAddresses(content))
        } catch {}
      }
      if (urls.length > 0) {
        const unique = Array.from(new Set(urls))
        // The field is one line; joined with line breaks the addresses ran
        // into one another on screen.
        setUrl(unique.join(', '))
        log('holen', `${unique.length} ${unique.length === 1 ? 'Adresse' : 'Adressen'} aus ${textFiles[0].name} übernommen`)
        void look(unique.join('\n'))
      } else if (!textFiles.every((tf) => /\.m3u8$/i.test(tf.name))) {
        setError({ code: 'url', message: `In ${textFiles[0].name} steht keine Adresse, die mit https:// beginnt.` })
      }
    }

    if (mediaFiles.length > 0) {
      log('holen', `${mediaFiles.length} ${mediaFiles.length === 1 ? 'Datei' : 'Dateien'} per Drag & Drop übernommen`)
      await ingestFile(mediaFiles, 'per Drag & Drop hinzugefügt')
    }
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)

    // A link dragged from another tab, or several: `text/uri-list` holds one
    // per line, with comment lines in between.
    const text = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')
    const dropped = text ? extractAddresses(text) : []
    if (dropped.length > 0) {
      setUrl(dropped.join(', '))
      void look(dropped.join('\n'))
      return
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleFiles(e.dataTransfer.files)
    }
  }

  const [adapters, setAdapters] = useState<NetworkAdapter[]>([])
  const [selectedAdapter, setSelectedAdapter] = useState<string>('default')
  const [adapterLoading, setAdapterLoading] = useState(false)

  const fetchAdapters = async () => {
    if (!IN_DESKTOP_APP) return
    setAdapterLoading(true)
    try {
      const conn = serviceConnection()
      const candidates: string[] = []
      if (conn.endpoint) candidates.push(`${conn.endpoint.replace(/\/$/, '')}/adapters`)
      candidates.push('/api/adapters', 'http://127.0.0.1:9000/adapters', 'http://localhost:9000/adapters')

      for (const targetUrl of candidates) {
        try {
          const res = await fetch(targetUrl, { signal: AbortSignal.timeout(2000) })
          if (res.ok) {
            const data = (await res.json()) as { adapters?: NetworkAdapter[]; selected?: string }
            if (Array.isArray(data.adapters) && data.adapters.length > 0) {
              setAdapters(data.adapters)
              if (data.selected) setSelectedAdapter(data.selected)
              break
            }
          }
        } catch {
          // try next candidate
        }
      }
    } finally {
      setAdapterLoading(false)
    }
  }

  useEffect(() => {
    if (IN_DESKTOP_APP) {
      void fetchAdapters()
    }
  }, [])

  const changeAdapter = async (val: string) => {
    if (!IN_DESKTOP_APP) return
    setSelectedAdapter(val)
    const conn = serviceConnection()
    const candidates: string[] = []
    if (conn.endpoint) candidates.push(`${conn.endpoint.replace(/\/$/, '')}/adapters`)
    candidates.push('/api/adapters', 'http://127.0.0.1:9000/adapters', 'http://localhost:9000/adapters')

    let succeeded = false
    for (const targetUrl of candidates) {
      try {
        const res = await fetch(targetUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ bindAddress: val === 'default' ? null : val }),
          signal: AbortSignal.timeout(2000),
        })
        if (res.ok) {
          succeeded = true
          break
        }
      } catch {
        // try next candidate
      }
    }
    if (succeeded) {
      log(
        'netzwerk',
        val === 'default' ? 'Netzwerk: Automatisch (Windows-Standard)' : `Netzwerk gebunden an: ${val}`,
      )
      const failedIds = (batchEntriesRef.current ?? []).filter((e) => e.status === 'error').map((e) => e.id)
      if (failedIds.length > 0) {
        const controller = new AbortController()
        batchAbortRef.current = controller
        void resolveAll(failedIds, controller.signal)
      } else if (error && url.trim() && !looking) {
        void look(url)
      }
    } else {
      log('netzwerk', 'Adapter konnte nicht umgestellt werden (Dienst nicht erreichbar)', 'error')
    }
  }

  const [looking, setLooking] = useState(false)
  /** The app's first lookup unpacks Python and yt-dlp; said once it takes noticeably long. */
  const [lookingLong, setLookingLong] = useState(false)
  const [result, setResult] = useState<StudioResult | null>(null)
  /** Expandable series view (every season + Filme tab) when a series/season address was pasted. */
  const [seriesView, setSeriesView] = useState<StudioPlaylist | null>(null)
  /** Originating Merkliste series remembered when the user clicks „Folgen laden“ / „Folge n laden“. */
  const activeOriginSeriesRef = useRef<OriginSeriesRef | null>(null)
  /** In the Android app: what yt-dlp on the phone found behind the address. */
  const [device, setDevice] = useState<{ url: string; info: YtdlpInfo } | null>(null)
  const [batchEntries, setBatchEntries] = useState<BatchItem[] | null>(null)
  /** A playlist's or season's own title, as the archive's suggested name. */
  const [batchTitle, setBatchTitle] = useState<string | null>(null)
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
  const batchEntriesRef = useRef<BatchItem[] | null>(null)
  batchEntriesRef.current = batchEntries

  const [concurrency, setConcurrency] = useState<number>(3)
  const [batchBusy, setBatchBusy] = useState(false)
  const [error, setError] = useState<{ code: string; message: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [downloadingStreamId, setDownloadingStreamId] = useState<string | null>(null)
  const [progress, setProgress] = useState<StreamProgress | null>(null)
  /** What the last „Laden“ put into the session, so it can still be saved. */
  const [taken, setTaken] = useState<{ name: string; bytes: Uint8Array; mime: string } | null>(null)
  /** The last file that went straight to its place, without passing through the page. */
  const [savedAt, setSavedAt] = useState<{ name: string; where: string } | null>(null)
  const [clipboardUrl, setClipboardUrl] = useState<string | null>(null)
  const dismissedClipboardRef = useRef<Set<string>>(new Set())
  const [chimeEnabled, setChimeEnabledState] = useState(getDownloadChimeEnabled)
  const [autoPlayAfterDownload, setAutoPlayAfterDownload] = useState(false)
  const setChime = (enabled: boolean) => {
    setChimeEnabledState(enabled)
    setDownloadChimeEnabled(enabled)
  }

  useEffect(() => {
    const checkClipboard = async () => {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) return
      try {
        // One address in what was copied, of a kind this can load — a portal
        // or a media file. Only portals counted before, and only when the
        // clipboard held nothing but the bare address.
        const found = extractAddresses(await navigator.clipboard.readText())
        const text = found.length === 1 ? found[0] : ''
        if (text && isSupportedUrl(text) && !extractAddresses(url).includes(text) && !dismissedClipboardRef.current.has(text)) {
          setClipboardUrl(text)
        }
      } catch {}
    }

    void checkClipboard()
    window.addEventListener('focus', checkClipboard)
    return () => window.removeEventListener('focus', checkClipboard)
  }, [url])
  const abortRef = useRef<AbortController | null>(null)
  const batchAbortRef = useRef<AbortController | null>(null)
  const resolvingMapRef = useRef<Map<string, Promise<StudioResult | null>>>(new Map())
  const itemAbortControllers = useRef<Map<string, AbortController>>(new Map())
  const online = useOnline()

  useEffect(() => () => {
    abortRef.current?.abort()
    batchAbortRef.current?.abort()
    itemAbortControllers.current.forEach((c) => c.abort())
    itemAbortControllers.current.clear()
  }, [])

  // Synchronize background downloading state (WakeLock, dynamic tab title, taskbar progress)
  useEffect(() => {
    if (busy !== null) {
      const frac = progressShare(progress) ?? 0.25
      updateDownloadProgressState({
        activeCount: 1,
        totalCount: 1,
        fraction: frac,
        currentName: result?.title ?? 'Download',
      })
      return
    }

    if (batchBusy && batchEntries && batchEntries.length > 0) {
      const total = batchEntries.length
      const done = batchEntries.filter((e) => e.status === 'done').length
      const active = batchEntries.filter((e) => e.status === 'downloading')
      let activeFrac = 0
      if (active.length > 0) {
        const sumFrac = active.reduce((acc, curr) => {
          return acc + (progressShare(curr.progress) ?? (curr.progress?.loaded ? 0.3 : 0))
        }, 0)
        activeFrac = sumFrac / total
      }
      const overallFrac = Math.min(1, done / total + activeFrac)
      const currentTitle =
        active[0]?.result?.title ||
        active[0]?.titleHint ||
        active[0]?.sourceTitle ||
        active[0]?.groupTitle ||
        batchTitle ||
        'Stapel-Download'
      updateDownloadProgressState({
        activeCount: active.length || 1,
        totalCount: total,
        fraction: overallFrac,
        currentName: currentTitle,
      })
      return
    }

    updateDownloadProgressState({
      activeCount: 0,
      totalCount: 0,
      fraction: 0,
    })
  }, [busy, progress, batchBusy, batchEntries, result?.title, batchTitle])

  // Prevent accidental tab/window close while active downloads are running
  useEffect(() => {
    const isDownloading = busy !== null || batchBusy || (batchEntries ?? []).some((e) => e.status === 'downloading')
    if (!isDownloading) return

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [busy, batchBusy, batchEntries])


  const [autoTranscribe, setAutoTranscribe] = useState(false)
  const autoTranscribeRef = useRef(false)
  autoTranscribeRef.current = autoTranscribe

  const [filterAudioOnly, setFilterAudioOnly] = useState(false)
  const filterAudioOnlyRef = useRef(false)
  filterAudioOnlyRef.current = filterAudioOnly

  const [targetAudioFormat, setTargetAudioFormat] = useState<AudioOutputFormat>('mp3')
  const targetAudioFormatRef = useRef<AudioOutputFormat>('mp3')
  targetAudioFormatRef.current = targetAudioFormat

  const driveConfigured = useDrive((state) => state.configured)
  const [filePrefs, setFilePrefs] = useState<DownloadFilePreferences>(loadDownloadPrefs)
  const filePrefsRef = useRef<DownloadFilePreferences>(filePrefs)
  filePrefsRef.current = filePrefs
  const webdavConfigured = useWebdav((state) => Boolean(state.status?.configured))
  useEffect(() => {
    if (WEBDAV_SUPPORTED) void refreshWebdav()
  }, [])
  const deliveryMode = deliveryOf(filePrefs.deliveryMode, driveConfigured, WEBDAV_SUPPORTED && webdavConfigured)
  /** What the select shows: the mode chosen, even while it still waits for its set-up. */
  const chosenMode =
    (toDrive(filePrefs.deliveryMode) && !driveConfigured) || (toWebdav(filePrefs.deliveryMode) && !WEBDAV_SUPPORTED)
      ? deliveryMode
      : filePrefs.deliveryMode

  const updateFilePrefs = useCallback((patch: Partial<DownloadFilePreferences>) => {
    setFilePrefs((prev) => {
      const next = { ...prev, ...patch }
      filePrefsRef.current = next
      saveDownloadPrefs(next)
      return next
    })
  }, [])

  const savedLinks = useMerkView()
  const setSavedLinks = setMerkItems
  const [linkSeason, setLinkSeason] = useState<number>(1)
  const [linkEpisode, setLinkEpisode] = useState<number | null>(1)

  // Sync linkSeason / linkEpisode when URL is pasted or typed and contains episodic markers
  useEffect(() => {
    const trimmed = url.trim()
    if (!trimmed) return
    const info = parseLinkEpisodeInfo(trimmed)
    if (info.isEpisodicUrl) {
      setLinkSeason(info.season)
      setLinkEpisode(info.episode)
    }
  }, [url])

  // Persist and restore with .sondra project files
  useEffect(() => {
    const onProjectLoaded = () => {
      // The Merkliste restores itself from the project (lib/merkliste.ts).
      const state = getProjectToolState<{
        filePrefs?: Partial<DownloadFilePreferences>
        url?: string
        linkSeason?: number
        linkEpisode?: number | null
        filterAudioOnly?: boolean
        targetAudioFormat?: AudioOutputFormat
        autoTranscribe?: boolean
      }>('downloader')
      if (!state) return
      if (state.filePrefs) updateFilePrefs(state.filePrefs)
      if (typeof state.url === 'string') setUrl(state.url)
      if (typeof state.linkSeason === 'number') setLinkSeason(state.linkSeason)
      if (state.linkEpisode === null || typeof state.linkEpisode === 'number') setLinkEpisode(state.linkEpisode)
      if (typeof state.filterAudioOnly === 'boolean') setFilterAudioOnly(state.filterAudioOnly)
      if (state.targetAudioFormat) setTargetAudioFormat(state.targetAudioFormat)
      if (typeof state.autoTranscribe === 'boolean') setAutoTranscribe(state.autoTranscribe)
    }
    window.addEventListener('sondra:project-loaded', onProjectLoaded)
    return () => window.removeEventListener('sondra:project-loaded', onProjectLoaded)
  }, [updateFilePrefs])

  useEffect(() => {
    setProjectToolState('downloader', {
      filePrefs,
      url,
      linkSeason,
      linkEpisode,
      filterAudioOnly,
      targetAudioFormat,
      autoTranscribe,
    })
  }, [filePrefs, url, linkSeason, linkEpisode, filterAudioOnly, targetAudioFormat, autoTranscribe])

  const matchingSavedLink = useCallback(
    (candidateUrl: string): SavedLinkItem | undefined => {
      const trimmed = candidateUrl.trim()
      if (!trimmed) return undefined
      const info = parseLinkEpisodeInfo(trimmed)
      return savedLinks.find((item) => {
        if (item.url.trim() === trimmed) return true
        if (urlsMatchSeries(item.url, trimmed)) return true
        if (info.seriesSlug) {
          const itemInfo = parseLinkEpisodeInfo(item.url)
          if (itemInfo.seriesSlug && itemInfo.seriesSlug.toLowerCase() === info.seriesSlug.toLowerCase()) {
            return true
          }
        }
        return false
      })
    },
    [savedLinks],
  )

  const updateSavedLink = useCallback((id: string, patch: Partial<SavedLinkItem>) => {
    // Through `updateMerkItem`: a profile with progress of its own takes the season and episode (lib/profiles.ts).
    updateMerkItem(id, (item) => {
      const nextSeason = patch.season !== undefined ? patch.season : item.season
      const nextEpisode = patch.episode !== undefined ? patch.episode : item.episode
      const baseUrl = patch.url !== undefined ? patch.url : item.url
      const nextUrl =
        patch.season !== undefined || patch.episode !== undefined
          ? buildUrlWithEpisode(baseUrl, nextSeason, nextEpisode)
          : baseUrl
      return { ...patch, season: nextSeason, episode: nextEpisode, url: nextUrl }
    })
  }, [])

  const saveOrUpdateLink = useCallback(
    (customUrl?: string, customTitle?: string) => {
      const rawTarget = (customUrl ?? seriesView?.canonicalUrl ?? url).trim()
      if (!rawTarget) return
      const normalizedUrl = /^https?:\/\//i.test(rawTarget) ? rawTarget : `https://${rawTarget}`
      const isCurrentActive = !customUrl || customUrl.trim() === url.trim() || customUrl.trim() === (seriesView?.canonicalUrl ?? '').trim()
      const epInfo = parseLinkEpisodeInfo(normalizedUrl)
      const seasonToSave = isCurrentActive ? linkSeason : epInfo.season
      const episodeToSave = isCurrentActive ? linkEpisode : epInfo.episode
      const finalUrl = buildUrlWithEpisode(normalizedUrl, seasonToSave, episodeToSave)
      const seriesMeta = isCurrentActive ? seriesView : null
      const derivedTitle =
        customTitle?.trim() ||
        (seriesMeta?.author ? seriesMeta.author : null) ||
        (isCurrentActive && (result?.title || batchTitle) ? (result?.title || batchTitle)! : deriveLinkTitle(finalUrl))

      setSavedLinks((prev) => {
        const existing = prev.find((item) => {
          if (item.url.trim() === finalUrl || item.url.trim() === normalizedUrl) return true
          if (urlsMatchSeries(item.url, normalizedUrl)) return true
          if (epInfo.seriesSlug) {
            const itemInfo = parseLinkEpisodeInfo(item.url)
            if (itemInfo.seriesSlug && itemInfo.seriesSlug.toLowerCase() === epInfo.seriesSlug.toLowerCase()) {
              return true
            }
          }
          return false
        })

        if (existing) {
          const updated = prev.map((item) =>
            item.id === existing.id
              ? {
                  ...item,
                  url: finalUrl,
                  title: customTitle?.trim() || item.title || derivedTitle,
                  ...(seriesMeta?.coverUrl && !item.cover ? { cover: seriesMeta.coverUrl } : {}),
                  ...(seriesMeta?.description && !item.notes ? { notes: seriesMeta.description } : {}),
                  ...(seriesMeta?.genres?.length && !item.tags?.length ? { tags: seriesMeta.genres.slice(0, 12) } : {}),
                  language: filePrefsRef.current.aniworldLanguage,
                  season: seasonToSave,
                  episode: episodeToSave,
                  mode: (filterAudioOnlyRef.current ? 'audio' : 'video') as 'video' | 'audio',
                  audioFormat: targetAudioFormatRef.current,
                  videoPref: filePrefsRef.current.videoPref,
                  audioPref: filePrefsRef.current.audioPref,
                  autoTranscribe: autoTranscribeRef.current,
                  updatedAt: Date.now(),
                }
              : item,
          )
          log('holen', `Serie aktualisiert: ${existing.title} (S${seasonToSave}${episodeToSave ? ` E${episodeToSave}` : ' Alle'})`)
          return updated
        }

        const richSeasons = seriesMeta?.seasons?.length
          ? seriesMeta.seasons.map((s) => ({
              number: s.number,
              episodes: s.loaded ? s.items.length : s.count,
              watched: [] as number[],
            }))
          : undefined

        const newItem: SavedLinkItem = {
          id: `saved-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          url: seriesMeta?.canonicalUrl || finalUrl,
          title: derivedTitle,
          status: seriesMeta?.isOngoing ? 'ongoing' : 'watching',
          ...(seriesMeta?.coverUrl ? { cover: seriesMeta.coverUrl } : {}),
          ...(seriesMeta?.description ? { notes: seriesMeta.description } : {}),
          ...(seriesMeta?.genres?.length ? { tags: seriesMeta.genres.slice(0, 12) } : {}),
          ...(richSeasons ? { seasons: richSeasons } : {}),
          language: filePrefsRef.current.aniworldLanguage,
          season: seasonToSave,
          episode: episodeToSave,
          mode: filterAudioOnlyRef.current ? 'audio' : 'video',
          audioFormat: targetAudioFormatRef.current,
          videoPref: filePrefsRef.current.videoPref,
          audioPref: filePrefsRef.current.audioPref,
          autoTranscribe: autoTranscribeRef.current,
          updatedAt: Date.now(),
        }
        const updated = [newItem, ...prev]
        log('holen', `Zu den Serien hinzugefügt: ${newItem.title}`)
        window.setTimeout(() => noteMerkAdded([newItem.id]), 0)
        return updated
      })
    },
    [url, linkSeason, linkEpisode, result?.title, batchTitle, seriesView, log],
  )

  const triggerAutoTranscribe = useCallback(
    async (assetName: string, assetBytes: Uint8Array) => {
      log('holen', `Starte automatische Untertitel-Generierung für ${assetName}…`)
      try {
        const copy = new Uint8Array(assetBytes.byteLength)
        copy.set(assetBytes)
        const audioData = await decodeWithBrowser(copy.buffer as ArrayBuffer)
        if (!audioData) return
        const samples = await toSpeechSamples(audioData)
        const segments = await transcribe(samples, {
          model: SPEECH_MODELS[0].id,
          language: 'auto',
        })
        if (segments && segments.length > 0) {
          const srtText = toSrt(segments)
          const stem = assetName.replace(/\.[^.]+$/, '')
          const srtBytes = new TextEncoder().encode(srtText)
          addAsset({
            name: `${stem}.srt`,
            bytes: srtBytes,
            mime: 'application/x-subrip',
            sizeBytes: srtBytes.byteLength,
            kind: 'unknown',
            audio: null,
            durationSeconds: null,
            origin: 'derived',
          })
          log('holen', `Untertitel generiert: ${stem}.srt in die Sitzung gelegt (${segments.length} Abschnitte)`)
        }
      } catch (err) {
        log(
          'holen',
          `Untertitel-Generierung übersprungen: ${err instanceof Error ? err.message : String(err)}`,
          'warn',
        )
      }
    },
    [addAsset, log],
  )

  // Every entry of a list has an id of its own. Addressed by position, a
  // playlist that unfolded into its titles shifted every row after it: a
  // result landed on whichever row now stood there, and the entries pushed
  // down were never looked up at all.
  const nextBatchId = useRef(0)
  const newBatchItem = (fields: Omit<BatchItem, 'id'>): BatchItem => {
    nextBatchId.current += 1
    return { ...fields, id: `eintrag-${nextBatchId.current}` }
  }

  /**
   * Changes the list at once, not on the next render. Read back right after
   * an await, the list from the last render still said „wird gesucht", and
   * „Laden" on an entry that had not been looked up yet only looked it up.
   */
  const updateBatch = (change: (list: BatchItem[]) => BatchItem[]) => {
    const current = batchEntriesRef.current
    if (!current) return
    const next = change(current)
    batchEntriesRef.current = next
    setBatchEntries(next)
  }
  const replaceBatch = (list: BatchItem[] | null) => {
    batchEntriesRef.current = list
    setBatchEntries(list)
  }
  const patchEntry = (id: string, patch: Partial<BatchItem>) =>
    updateBatch((list) => list.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)))
  const entryById = (id: string) => batchEntriesRef.current?.find((entry) => entry.id === id)

  /** The stream an entry starts with: respects the per-file-type quality and adaptation preferences. */
  const defaultStream = (res: StudioResult) => {
    const prefs = filePrefsRef.current
    const audioStreams = res.streams.filter((s) => !s.hasVideo && s.hasAudio)
    const complete = res.streams.filter((s) => s.hasVideo && s.hasAudio)
    // Picture and sound that are joined here lie in memory both: what is too much for that is not taken unasked.
    const joinable = complete.filter((s) => !s.sound || (s.bytes ?? 0) <= JOIN_LIMIT)
    const videoWithAudio = joinable.length > 0 ? joinable : complete
    const lowestVideoWithAudio = [...videoWithAudio].sort((a, b) => (streamHeight(a) ?? 9999) - (streamHeight(b) ?? 9999))[0]

    if (filterAudioOnlyRef.current) {
      if (prefs.audioPref === 'low') {
        const smallestAudio = [...audioStreams].sort((a, b) => (a.bytes ?? 999999999) - (b.bytes ?? 999999999))[0]
        return smallestAudio || lowestVideoWithAudio || res.streams[0]
      }
      const bestAudio = [...audioStreams].sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0))[0]
      return bestAudio || lowestVideoWithAudio || res.streams[0]
    }

    const targetHeight = targetHeightForVideoPref(prefs.videoPref)
    if (!targetHeight) {
      return videoWithAudio[0] || res.streams[0]
    }

    const candidates = videoWithAudio.length > 0 ? videoWithAudio : res.streams.filter((s) => s.hasVideo)
    const matchingOrBelow = [...candidates]
      .filter((s) => (streamHeight(s) ?? 0) > 0 && (streamHeight(s) ?? 0) <= targetHeight)
      .sort((a, b) => (streamHeight(b) ?? 0) - (streamHeight(a) ?? 0))
    if (matchingOrBelow.length > 0) return matchingOrBelow[0]
    const lowest = [...candidates].sort((a, b) => (streamHeight(a) ?? 9999) - (streamHeight(b) ?? 9999))[0]
    return lowest || videoWithAudio[0] || res.streams[0]
  }

  useEffect(() => {
    updateBatch((list) =>
      list.map((entry) => {
        if (entry.status !== 'ready' || !entry.result) return entry
        const best = defaultStream(entry.result)
        return best ? { ...entry, selectedStreamId: best.id } : entry
      }),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterAudioOnly, filePrefs.videoPref, filePrefs.audioPref])

  /** Looks entries up a few at a time, as many at once as „gleichzeitig" says. */
  const resolveAll = (ids: string[], signal?: AbortSignal) => {
    let cursor = 0
    const workers = Array.from({ length: Math.min(concurrency, ids.length) }, async () => {
      while (cursor < ids.length && !signal?.aborted) {
        const id = ids[cursor++]
        await resolveBatchItem(id, signal)
      }
    })
    return Promise.all(workers)
  }

  const look = async (overrideUrl?: string, overrideLang?: AniworldLanguagePref) => {
    const targetSource = overrideUrl ?? url
    const activeLang = overrideLang ?? filePrefsRef.current.aniworldLanguage
    let targets = extractAddresses(targetSource)
    // „youtube.com/watch?v=…" without its scheme is still meant as an address.
    const bare = targetSource.trim()
    if (targets.length === 0 && /^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/?#]\S*)?$/i.test(bare)) {
      targets = [`https://${bare}`]
    }
    if (targets.length === 0) {
      if (bare) {
        setError({ code: 'url', message: 'Im Feld steht keine Adresse. Eine Adresse beginnt mit https://.' })
      }
      return
    }

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLooking(true)
    setError(null)
    setResult(null)
    setSeriesView(null)
    setDevice(null)
    setShowAllStreams(false)
    replaceBatch(null)
    setBatchTitle(null)
    setTaken(null)
    setSavedAt(null)

    let timedOut = false
    const timeoutTimer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, 30000)

    if (targets.length === 1) {
      try {
        // In the Android app, as in the Windows app: yt-dlp on the device.
        // Its first start unpacks Python and may update yt-dlp, which takes
        // longer than the 30 seconds a website lookup gets.
        if (forDevice(targets[0]) && ANDROID_BRIDGE) {
          clearTimeout(timeoutTimer)
          const slow = setTimeout(() => setLookingLong(true), 6000)
          const info = await ANDROID_BRIDGE.ytdlpInfo(targets[0]).finally(() => {
            clearTimeout(slow)
            setLookingLong(false)
          })
          if (controller.signal.aborted) return
          if (info && info.ok && info.entries) {
            if (!info.entries.length) {
              setError({ code: 'empty', message: `„${info.title || 'Die Liste'}“ enthält keine Titel, die sich laden liessen.` })
              return
            }
            const gId = targets[0]
            replaceBatch(
              info.entries.map((entry) =>
                newBatchItem({ url: entry.url, titleHint: entry.title, sourceTitle: entry.title || undefined, status: 'pending', groupId: gId, groupTitle: info.title || 'Playlist' }),
              ),
            )
            setBatchTitle(info.title || null)
            if (info.entries.length > 3) setCollapsedGroups({ [gId]: true })
            log('holen', `Playlist erkannt: ${info.title} (${info.entries.length} Titel)`)
            return
          }
          if (info && info.ok) {
            setDevice({ url: targets[0], info })
            log('holen', `${info.title} — yt-dlp auf dem Telefon`)
            return
          }
          if (info && !info.ok) {
            setError({ code: 'ytdlp', message: `yt-dlp auf dem Telefon: ${info.error}` })
            return
          }
          // An app from before yt-dlp: the website's way, below.
        }
        const found = await resolveViaService(targets[0], controller.signal, {
          language: activeLang,
          languagePriority: getLanguageOrder(),
        })
        if (found.isPlaylist) {
          if (found.canonicalUrl) {
            const repaired = syncMerkItemCanonicalUrl(
              activeOriginSeriesRef.current?.id || targets[0],
              found.canonicalUrl,
            )
            if (repaired) log('holen', `Veraltete Adresse einer Serie automatisch aktualisiert: ${found.canonicalUrl}`)
          }
          // Series/season page with expandable seasons & Filme tabs (AniWorld, SerienStream):
          // show clean accordion instead of firing upfront hoster probes for every episode.
          if (found.seasons && found.seasons.length > 0) {
            setSeriesView(found)
            log(
              'holen',
              `Serie erkannt: ${found.author || found.title} (${found.seasons.length} ${found.seasons.length === 1 ? 'Staffel' : 'Bereiche'})`,
            )
            return
          }
          log('holen', `Staffel / Playlist erkannt: ${found.title} (${found.items.length} Titel)`)
          if (found.items.length === 0) {
            setError({ code: 'empty', message: `„${found.title || 'Die Liste'}“ enthält keine Titel, die sich laden liessen.` })
            return
          }
          const gId = targets[0]
          const gTitle = found.title || 'Playlist'
          const playlistItems = found.items.map((item) =>
            newBatchItem({
              url: item.url,
              titleHint: item.title,
              sourceTitle: item.title || undefined,
              status: 'pending',
              groupId: gId,
              groupTitle: gTitle,
            }),
          )
          replaceBatch(playlistItems)
          setBatchTitle(found.title || null)
          if (playlistItems.length > 3) {
            setCollapsedGroups({ [gId]: true })
          }
          // Every entry is looked up in the background, a few at a time.
          void resolveAll(
            playlistItems.map((item) => item.id),
            controller.signal,
          )
          return
        }
        const liveCanonical = found.canonicalSeriesUrl || found.canonicalUrl
        if (liveCanonical) {
          const repaired = syncMerkItemCanonicalUrl(
            activeOriginSeriesRef.current?.id || targets[0],
            liveCanonical,
          )
          if (repaired) log('holen', `Veraltete Adresse einer Serie automatisch aktualisiert: ${liveCanonical}`)
        }
        if (!found.streams || found.streams.length === 0) {
          setError({
            code: 'no_streams',
            message: 'Unter dieser Adresse wurden keine abspielbaren Datenströme gefunden.',
          })
          return
        }
        setResult(found)
        log('holen', `${found.title} — ${found.streams.length} Spur(en) verfügbar`)
      } catch (cause) {
        if (timedOut) {
          setError({
            code: 'timeout',
            message: 'Zeitüberschreitung: Die Adresse antwortete nicht innerhalb von 30 Sekunden.',
          })
          return
        }
        if (cause instanceof DOMException && cause.name === 'AbortError') return
        const studio = cause instanceof StudioError ? cause : null
        setError({
          code: studio?.code ?? 'unknown',
          message: studio?.message ?? (cause instanceof Error ? cause.message : String(cause)),
        })
        log('holen', studio?.message ?? String(cause), 'error')
      } finally {
        clearTimeout(timeoutTimer)
        setLooking(false)
      }
      return
    }

    // Several addresses: one entry each, looked up in the background.
    const initial = targets.map((u, i) => {
      let host = u
      try {
        host = new URL(u).hostname.replace(/^www\./, '')
      } catch {}
      return newBatchItem({
        url: u,
        titleHint: `Link ${i + 1} (${host})`,
        status: 'pending',
        groupId: u,
        groupTitle: `Link ${i + 1} (${host})`,
      })
    })
    replaceBatch(initial)
    setLooking(false)
    void resolveAll(
      initial.map((item) => item.id),
      controller.signal,
    )
  }

  /** Queues selected episodes or a whole season from `SeriesSeasonsView` and starts downloading. */
  const queueSeriesEpisodes = (episodes: SeasonQueueEpisode[], autoStart: boolean) => {
    if (episodes.length === 0) return
    const seriesName =
      seriesView?.author ||
      seriesView?.title.replace(/\s*-\s*(?:Staffel\s+\d+|Filme)$/i, '').trim() ||
      'Serie'
    const matched = matchingSavedLink(seriesView?.canonicalUrl || episodes[0].url)
    const originBase = matched
      ? { id: matched.id, title: matched.title }
      : activeOriginSeriesRef.current
        ? { id: activeOriginSeriesRef.current.id, title: activeOriginSeriesRef.current.title }
        : { id: '', title: seriesName }

    const gId = seriesView?.canonicalUrl || `series-${Date.now()}`
    const items = episodes.map((ep) =>
      newBatchItem({
        url: ep.url,
        titleHint: ep.title,
        sourceTitle: ep.title,
        status: 'pending',
        groupId: gId,
        groupTitle: seriesName,
        originSeries: {
          id: originBase.id,
          title: originBase.title,
          season: ep.seasonNumber,
          episode: ep.episodeNumber ?? null,
        },
      }),
    )

    setResult(null)
    setError(null)
    setBatchTitle(seriesName)
    replaceBatch(items)
    batchAbortRef.current?.abort()
    const controller = new AbortController()
    batchAbortRef.current = controller
    if (autoStart) {
      void downloadAllBatch()
    } else {
      void resolveAll(
        items.map((item) => item.id),
        controller.signal,
      )
    }
  }

  /** Resolves one episode from `SeriesSeasonsView` and starts instant playback in the Player. */
  const playSeriesEpisode = async (episode: SeasonQueueEpisode) => {
    setError(null)
    setLooking(true)
    try {
      const res = await resolveViaService(episode.url, undefined, {
        language: filePrefsRef.current.aniworldLanguage,
        languagePriority: getLanguageOrder(),
      })
      if (res.isPlaylist || !res.streams.length) {
        setError({ code: 'no_streams', message: 'Für diese Folge konnte kein abspielbarer Stream aufgelöst werden.' })
        return
      }
      if (res.canonicalSeriesUrl || res.canonicalUrl) {
        syncMerkItemCanonicalUrl(episode.url, res.canonicalSeriesUrl || res.canonicalUrl!)
      }
      const best = defaultStream(res) ?? res.streams[0]
      if (!best) return
      setUrl(episode.url)
      setLinkSeason(episode.seasonNumber)
      setLinkEpisode(episode.episodeNumber ?? null)
      streamNow(best, res, false)
    } catch (cause) {
      setError({
        code: cause instanceof StudioError ? cause.code : 'unknown',
        message: cause instanceof Error ? cause.message : String(cause),
      })
    } finally {
      setLooking(false)
    }
  }

  const applyLinkSeasonEpisode = (nextSeason: number, nextEpisode: number | null, autoResolve = false) => {
    const cleanSeason = Math.max(0, Math.floor(Number.isFinite(nextSeason) ? nextSeason : 1))
    const cleanEpisode = nextEpisode !== null && Number.isFinite(nextEpisode) && nextEpisode >= 1 ? Math.floor(nextEpisode) : null
    setLinkSeason(cleanSeason)
    setLinkEpisode(cleanEpisode)
    const currentTrimmed = url.trim()
    if (!currentTrimmed) return
    const nextUrl = buildUrlWithEpisode(currentTrimmed, cleanSeason, cleanEpisode)
    if (nextUrl !== currentTrimmed) {
      setUrl(nextUrl)
    }
    const matched = matchingSavedLink(currentTrimmed)
    if (matched) {
      updateSavedLink(matched.id, { season: cleanSeason, episode: cleanEpisode, url: nextUrl })
    }
    if (autoResolve || result || batchEntries) {
      void look(nextUrl)
    }
  }

  const openSavedLink = (item: SavedLinkItem, autoLookup = true) => {
    const targetUrl = buildUrlWithEpisode(item.url, item.season, item.episode)
    activeOriginSeriesRef.current = {
      id: item.id,
      title: item.title,
      season: item.season,
      episode: item.episode,
    }
    setUrl(targetUrl)
    setLinkSeason(item.season)
    setLinkEpisode(item.episode)
    setFilterAudioOnly(item.mode === 'audio')
    filterAudioOnlyRef.current = item.mode === 'audio'
    setTargetAudioFormat(item.audioFormat)
    targetAudioFormatRef.current = item.audioFormat
    setAutoTranscribe(item.autoTranscribe)
    autoTranscribeRef.current = item.autoTranscribe
    updateFilePrefs({
      aniworldLanguage: item.language,
      videoPref: item.videoPref,
      audioPref: item.audioPref,
    })
    if (autoLookup && targetUrl.trim()) {
      void look(targetUrl, item.language)
    }
  }

  // „Weiter" oder „Nächste Folgen laden" in der Merkliste übergibt Einträge hierher.
  useEffect(() => {
    const consumePending = () => {
      const pendingBatch = takePendingBatchLookup()
      if (pendingBatch && pendingBatch.length > 0) {
        const first = pendingBatch[0]
        if (first.seriesId || first.seriesTitle) {
          activeOriginSeriesRef.current = {
            id: first.seriesId ?? '',
            title: first.seriesTitle ?? first.title,
            season: first.season,
            episode: first.episode,
          }
        }
        if (first.mode) {
          setFilterAudioOnly(first.mode === 'audio')
          filterAudioOnlyRef.current = first.mode === 'audio'
        }
        if (first.audioFormat) {
          setTargetAudioFormat(first.audioFormat)
          targetAudioFormatRef.current = first.audioFormat
        }
        if (typeof first.autoTranscribe === 'boolean') {
          setAutoTranscribe(first.autoTranscribe)
          autoTranscribeRef.current = first.autoTranscribe
        }
        updateFilePrefs({
          ...(first.language ? { aniworldLanguage: first.language } : {}),
          ...(first.videoPref ? { videoPref: first.videoPref } : {}),
          ...(first.audioPref ? { audioPref: first.audioPref } : {}),
        })

        const initial: BatchItem[] = pendingBatch.map((b) => ({
          id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          url: b.url,
          titleHint: b.title,
          status: 'pending',
          ...(b.seriesTitle ? { groupTitle: b.seriesTitle } : {}),
          ...(b.seriesId || b.seriesTitle
            ? {
                originSeries: {
                  id: b.seriesId ?? '',
                  title: b.seriesTitle ?? b.title,
                  season: b.season,
                  episode: b.episode,
                },
              }
            : {}),
        }))
        setUrl(pendingBatch.map((b) => b.url).join(', '))
        setResult(null)
        setSeriesView(null)
        setError(null)
        replaceBatch(initial)
        setLooking(false)
        batchAbortRef.current?.abort()
        const controller = new AbortController()
        batchAbortRef.current = controller
        void resolveAll(
          initial.map((item) => item.id),
          controller.signal,
        )
        return
      }

      const pending = takePendingLookup()
      if (pending) openSavedLink(pending, Boolean(pending.url.trim()))
    }

    consumePending()
    window.addEventListener(DOWNLOADER_LOOKUP_EVENT, consumePending)
    return () => window.removeEventListener(DOWNLOADER_LOOKUP_EVENT, consumePending)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * Looks one entry up. Resolves to its result, or to null when it failed or
   * unfolded into a list of its own — whose entries then take its place and
   * are looked up in turn.
   */
  const resolveBatchItem = async (id: string, signal?: AbortSignal): Promise<StudioResult | null> => {
    const inFlight = resolvingMapRef.current.get(id)
    if (inFlight) return inFlight

    const entry = entryById(id)
    if (!entry) return null
    if (entry.result && (entry.status === 'ready' || entry.status === 'done')) return entry.result

    const task = (async (): Promise<StudioResult | null> => {
      patchEntry(id, { status: 'resolving', error: undefined })
      const timeoutController = new AbortController()
      let timedOut = false
      const timeoutTimer = setTimeout(() => {
        timedOut = true
        timeoutController.abort()
      }, 30000)

      const onSignalAbort = () => timeoutController.abort()
      signal?.addEventListener('abort', onSignalAbort)

      try {
        // On the phone every portal goes through its own yt-dlp, a list like a single address.
        if (forDevice(entry.url) && ANDROID_BRIDGE) {
          clearTimeout(timeoutTimer)
          const info = await ANDROID_BRIDGE.ytdlpInfo(entry.url)
          if (timeoutController.signal.aborted) {
            patchEntry(id, { status: 'pending' })
            return null
          }
          if (!info?.ok) throw new Error(`yt-dlp auf dem Telefon: ${info?.error ?? 'keine Antwort'}`)
          if (info.entries) throw new Error('Das ist eine Playlist. Fügen Sie sie einzeln ein, dann erscheinen ihre Titel.')
          const found = phoneResult(entry.url, info)
          patchEntry(id, { status: 'ready', result: found, selectedStreamId: defaultStream(found)?.id ?? found.streams[0]?.id })
          return found
        }
        const res = await resolveViaService(entry.url, timeoutController.signal, {
          language: filePrefsRef.current.aniworldLanguage,
          languagePriority: getLanguageOrder(),
        })
        if (res.isPlaylist) {
          if (res.canonicalUrl) {
            syncMerkItemCanonicalUrl(entry.originSeries?.id || entry.url, res.canonicalUrl)
          }
          const gId = entry.groupId || entry.url
          const gTitle = res.title || entry.groupTitle || 'Playlist'
          if (!res.items?.length) {
            // It used to stay at „wird gesucht" for good.
            patchEntry(id, { status: 'error', error: `„${gTitle}“ enthält keine Titel, die sich laden liessen.` })
            return null
          }
          log('holen', `Playlist / Staffel aufgelöst: ${res.title} (${res.items.length} Titel)`)
          const expanded = res.items.map((item) =>
            newBatchItem({
              url: item.url,
              titleHint: item.title,
              sourceTitle: item.title || undefined,
              status: 'pending',
              groupId: gId,
              groupTitle: gTitle,
              ...(entry.originSeries
                ? {
                    originSeries: {
                      ...entry.originSeries,
                      ...(typeof item.seasonNumber === 'number' ? { season: item.seasonNumber } : {}),
                      ...(typeof item.episodeNumber === 'number' ? { episode: item.episodeNumber } : {}),
                    },
                  }
                : {}),
              ...(entry.plan ? { plan: entry.plan } : {}),
            }),
          )
          updateBatch((list) => list.flatMap((item) => (item.id === id ? expanded : [item])))
          if (expanded.length > 3) {
            setCollapsedGroups((prev) => ({ ...prev, [gId]: true }))
          }
          void resolveAll(
            expanded.map((item) => item.id),
            signal,
          )
          return null
        }
        const liveCanonical = res.canonicalSeriesUrl || res.canonicalUrl
        if (liveCanonical) {
          syncMerkItemCanonicalUrl(entry.originSeries?.id || entry.url, liveCanonical)
        }
        // A feed names its episodes; the file behind each is often called
        // „default.mp3_…". Looked up as a plain file, the name in the list and
        // on disk was that one.
        const named = res.source === 'direct' && entry.sourceTitle ? { ...res, title: entry.sourceTitle } : res
        const bestStream = defaultStream(named)
        if (!named.streams || named.streams.length === 0) {
          patchEntry(id, {
            status: 'error',
            error: 'Keine abspielbaren Mediendaten für diese Adresse gefunden.',
          })
          return null
        }
        patchEntry(id, { status: 'ready', result: named, selectedStreamId: bestStream?.id ?? named.streams[0]?.id })
        log('holen', `${named.title} — bereit`)
        return named
      } catch (cause) {
        if (timedOut) {
          patchEntry(id, {
            status: 'error',
            error: 'Zeitüberschreitung beim Suchen der Mediendaten. Bitte erneut versuchen.',
          })
          return null
        }
        if (cause instanceof DOMException && cause.name === 'AbortError') {
          // Cancelled, not failed: it can be asked again.
          patchEntry(id, { status: 'pending' })
          return null
        }
        const msg = cause instanceof StudioError ? cause.message : cause instanceof Error ? cause.message : String(cause)
        patchEntry(id, { status: 'error', error: msg })
        return null
      } finally {
        clearTimeout(timeoutTimer)
        signal?.removeEventListener('abort', onSignalAbort)
        resolvingMapRef.current.delete(id)
      }
    })()

    resolvingMapRef.current.set(id, task)
    return task
  }

  /**
   * What a downloaded stream becomes in the session: converted to the chosen
   * sound format or tagged, named, and — for a stream put together from
   * segments — typed as the MP4 it now is rather than as its playlist.
   */
  const finishDownload = async (
    bytes: Uint8Array,
    stream: StudioStream,
    res: StudioResult,
    signal: AbortSignal,
    onStatus?: (status: string) => void,
  ) => {
    const prefs = filePrefsRef.current
    const assembled = isHlsStream(stream)
    const meta = { title: res.title, artist: res.author, coverUrl: res.thumbnail }
    let finalBytes = bytes
    let finalExt = assembled ? 'mp4' : stream.ext
    let finalMime = assembled ? 'video/mp4' : stream.mime
    let finalKind = assembled ? ('video' as const) : kindFromMime(stream.mime, stream.label)

    // When a direct file link is set to "Gar nicht anpassen" (untouched) and not forced into audio extraction, keep 1:1.
    const isDirectUntouched = res.source === 'direct' && prefs.directPref === 'untouched' && !filterAudioOnlyRef.current

    if (!isDirectUntouched) {
      if (filterAudioOnlyRef.current) {
        if (prefs.audioPref === 'untouched' && !assembled && !stream.hasVideo) {
          finalKind = 'audio'
        } else {
          const targetLabel =
            targetAudioFormatRef.current === 'original'
              ? 'Original-Tonspur'
              : targetAudioFormatRef.current.toUpperCase()
          onStatus?.(`Wandle in ${targetLabel} um …`)
          const audioRes = await processDownloadedAudio(
            bytes,
            finalExt,
            targetAudioFormatRef.current,
            prefs.audioPref,
            assembled || stream.hasVideo,
            meta,
            signal,
            onStatus,
          )
          finalBytes = audioRes.bytes
          finalExt = audioRes.ext
          finalMime = audioRes.mime
          finalKind = 'audio'
        }
      } else if (!stream.hasVideo && stream.hasAudio && !assembled) {
        if (prefs.audioPref !== 'untouched') {
          if (prefs.audioPref === 'low' || prefs.audioPref === 'medium') {
            const audioRes = await processDownloadedAudio(
              bytes,
              finalExt,
              targetAudioFormatRef.current === 'original' ? 'mp3' : targetAudioFormatRef.current,
              prefs.audioPref,
              false,
              meta,
              signal,
              onStatus,
            )
            finalBytes = audioRes.bytes
            finalExt = audioRes.ext
            finalMime = audioRes.mime
            finalKind = 'audio'
          } else {
            finalBytes = await tagAudioFile(bytes, stream.ext, meta, signal)
          }
        }
      } else if ((stream.hasVideo || assembled) && prefs.videoPref !== 'untouched' && prefs.videoPref !== 'best') {
        const targetHeight = targetHeightForVideoPref(prefs.videoPref) ?? 0
        const currentHeight = streamHeight(stream) ?? 0
        if (
          prefs.videoAdaptMode === 'reencode_lower' &&
          targetHeight > 0 &&
          (currentHeight === 0 || currentHeight > targetHeight)
        ) {
          const videoRes = await reencodeVideoToTargetHeight(finalBytes, finalExt, targetHeight, signal, onStatus)
          finalBytes = videoRes.bytes
          finalExt = videoRes.ext
          finalMime = videoRes.mime
          finalKind = 'video'
        }
      }
    }

    let name = filenameFor(res, assembled ? { ...stream, ext: finalExt } : { ...stream, ext: finalExt }, {
      mode: stealthModeRef.current,
    })
    if (filterAudioOnlyRef.current || finalExt !== stream.ext) {
      name = name.replace(/\.[a-zA-Z0-9]+$/, '') + `.${finalExt}`
    }
    return { bytes: finalBytes, ext: finalExt, mime: finalMime, kind: finalKind, name }
  }

  const [desktopDownloadDir, setDesktopDownloadDir] = useState<string>('')
  useEffect(() => {
    if (!IN_DESKTOP_APP || !APP_BRIDGE?.getDownloadDir) return
    void APP_BRIDGE.getDownloadDir().then((dir) => {
      if (dir) setDesktopDownloadDir(dir)
    })
  }, [])

  const pickDesktopDownloadDir = async () => {
    if (!APP_BRIDGE?.pickDownloadDir) return
    const picked = await APP_BRIDGE.pickDownloadDir()
    if (picked) setDesktopDownloadDir(picked)
  }

  /** The delivery in force right now, read from the refs so a long run sees a change. */
  const currentDelivery = () => deliveryOf(filePrefsRef.current.deliveryMode, useDrive.getState().configured, webdavReady())

  /**
   * Resolves both the folder path (Desktop/NAS/WebDAV/Android) and the Google
   * Drive series filing hint (`Sondra/Serien/<Serie>/<Staffel n | Filme>` +
   * `appProperties`) so episodes loaded from Merkliste or a series page are
   * filed automatically without manual sorting.
   */
  const filingFor = (
    sourceUrl: string,
    fallbackTitle?: string | null,
    fallbackSeason?: number,
    explicitOrigin?: OriginSeriesRef | null,
  ): { folder: string; seriesHint?: DriveSeriesFilingHint } => {
    const info = parseLinkEpisodeInfo(sourceUrl)
    const matched =
      (explicitOrigin?.id ? savedLinks.find((item) => item.id === explicitOrigin.id) : undefined) ??
      matchingSavedLink(sourceUrl)
    const seriesTitle = matched?.title || explicitOrigin?.title || fallbackTitle || null
    const season =
      (info.isEpisodicUrl ? info.season : undefined) ??
      explicitOrigin?.season ??
      fallbackSeason
    const episode = info.episode ?? explicitOrigin?.episode ?? null
    const folder = episodeFolder(seriesTitle, season, filePrefsRef.current.folderScheme ?? 'sondra')
    const seriesHint: DriveSeriesFilingHint | undefined =
      seriesTitle && typeof season === 'number'
        ? {
            seriesId: matched?.id || explicitOrigin?.id || '',
            title: seriesTitle,
            season,
            episode,
          }
        : undefined
    return { folder, seriesHint }
  }

  interface DirectSaved {
    /** Where the copy on this computer (or NAS) lies; null when the file went to WebDAV only. */
    savedPath: string | null
    bytesWritten: number
    name: string
    ext: string
    mime: string
    /** The file as this app's server offers it to the page — for the step on to Drive. */
    offeredUrl: string | null
    webdavPath: string | null
    delivery: DownloadDeliveryMode
  }

  /** Where a download on the phone says how far it is. */
  interface PhoneTell {
    onPercent: (percent: number) => void
    /** The row it belongs to shows it; otherwise it stands under „Auf dem Telefon“. */
    quiet: boolean
  }

  /**
   * What the app on the phone fetches itself (1.3.16): everything yt-dlp found, every stream in pieces, and every film
   * that is large or does not say how large it is. Held whole in the page's memory, such a file ended the page.
   */
  const goesThroughPhone = (stream: StudioStream): boolean => {
    if (!PHONE_DOWNLOADS) return false
    if (stream.phone) return true
    if (stream.job || stream.sound || (!stream.directUrl && !stream.token)) return false
    return isHlsStream(stream) || (stream.bytes === null ? stream.hasVideo : stream.bytes > PAGE_LIMIT)
  }

  const saveOnPhone = async (
    stream: StudioStream,
    res: StudioResult,
    signal: AbortSignal,
    folder: string | undefined,
    tell: PhoneTell | undefined,
  ): Promise<DirectSaved> => {
    const delivery = currentDelivery()
    const address = stream.phone?.url ?? (stream.token ? new URL(`/api/stream?t=${encodeURIComponent(stream.token)}`, location.href).href : stream.directUrl!)
    // yt-dlp would fetch the key of an encrypted stream; Sondra does not, on the phone as little as here.
    if (!stream.phone && isHlsStream(stream) && (await hlsIsEncrypted(address, signal))) throw new StudioError('encrypted', HLS_ENCRYPTED)
    const audio = filterAudioOnlyRef.current || (!stream.hasVideo && stream.hasAudio)
    const wanted = targetAudioFormatRef.current
    const audioFormat = filterAudioOnlyRef.current && wanted !== 'original' ? wanted : 'm4a'
    const name = filenameFor(res, { ...stream, ext: audio ? audioFormat : 'mp4' }, { mode: stealthModeRef.current })
    // „Nur Drive“ leaves nothing on the phone. Everything else lies in Downloads: a film is too much for the session.
    const keep = !toDrive(delivery) || toFolder(delivery)
    const done = await downloadOnPhone(
      {
        url: address,
        mode: audio ? 'audio' : 'video',
        height: stream.phone?.height ?? 0,
        audioFormat,
        title: res.title,
        label: audio ? `Ton · ${audioFormat.toUpperCase()}` : `Video${stream.height ? ` · ${stream.height}p` : ''}`,
        name,
        subFolder: folder,
        keep,
        offer: toDrive(delivery) || toSession(delivery),
        quiet: tell?.quiet,
      },
      { signal, onProgress: tell?.onPercent },
    )
    const saved: DirectSaved = {
      savedPath: done.savedPath ?? null,
      bytesWritten: done.bytes ?? 0,
      name: done.name ?? name,
      ext: audio ? audioFormat : 'mp4',
      mime: audio ? (audioFormat === 'm4a' ? 'audio/mp4' : audioFormat === 'mp3' ? 'audio/mpeg' : `audio/${audioFormat}`) : 'video/mp4',
      offeredUrl: done.offeredUrl ?? null,
      webdavPath: null,
      delivery,
    }
    // Small enough, it goes into the session as well, as chosen; the copy in Downloads stays.
    if (toSession(delivery) && saved.offeredUrl && saved.bytesWritten > 0 && saved.bytesWritten <= PAGE_LIMIT) {
      const bytes = await fetch(saved.offeredUrl, { signal }).then(async (answer) => (answer.ok ? new Uint8Array(await answer.arrayBuffer()) : null), () => null)
      if (bytes) {
        addAsset({ name: saved.name, bytes, mime: saved.mime, sizeBytes: bytes.byteLength, kind: audio ? 'audio' : 'video', audio: null, durationSeconds: res.durationSeconds, origin: 'download' })
      }
    }
    return saved
  }

  /**
   * Zero-RAM Direct-to-Disk download in the Desktop App: streams the remote file
   * directly to disk via Node `fs.createWriteStream` (`/api/direct-save`) without
   * allocating a full `Uint8Array` in the browser heap. The same pass sends the
   * file on to a WebDAV folder when that is the target; a Drive target takes the
   * file from the server afterwards (`sendDirectToDrive`).
   */
  const tryDirectSaveToDisk = async (
    stream: StudioStream,
    res: StudioResult,
    signal: AbortSignal,
    folder?: string,
    tell?: PhoneTell,
  ): Promise<DirectSaved | null> => {
    if (goesThroughPhone(stream)) return saveOnPhone(stream, res, signal, folder, tell)
    const isAndroid = Boolean(ANDROID_BRIDGE?.downloadDirect)
    if (!IN_DESKTOP_APP && !isAndroid) return null
    if (filePrefsRef.current.directToDisk === false) return null
    const delivery = currentDelivery()
    // The session needs the bytes, and Drive alone is sent from them.
    if (!(delivery === 'save_only' || delivery === 'drive_and_save' || toWebdav(delivery))) return null
    // The Android app writes the file itself; it can send it on to neither Drive nor WebDAV.
    if (isAndroid && delivery !== 'save_only') return null
    if (filterAudioOnlyRef.current) return null
    if (filePrefsRef.current.videoPref !== 'untouched' && filePrefsRef.current.videoAdaptMode === 'reencode_lower') {
      return null
    }
    // Picture and sound that lie apart are joined in the page first.
    if (isHlsStream(stream) || stream.sound || (!stream.directUrl && !stream.token)) return null

    const targetName = filenameFor(res, stream, { mode: stealthModeRef.current })

    // On Android: Native Direct-to-Disk background download via Downloader.java (0 MB RAM)
    if (isAndroid && ANDROID_BRIDGE?.downloadDirect && stream.directUrl) {
      try {
        const result = await ANDROID_BRIDGE.downloadDirect({
          url: stream.directUrl,
          filename: targetName,
          mime: stream.mime,
          subFolder: folder,
        })
        if (!result?.ok || !result.savedPath) return null
        return {
          savedPath: result.savedPath,
          bytesWritten: result.bytesWritten ?? stream.bytes ?? 0,
          name: targetName,
          ext: stream.ext,
          mime: stream.mime,
          offeredUrl: null,
          webdavPath: null,
          delivery,
        }
      } catch {
        return null
      }
    }

    if (!IN_DESKTOP_APP) return null
    const response = await fetch('/api/direct-save', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        directUrl: stream.directUrl,
        token: stream.token,
        targetDir: desktopDownloadDir || undefined,
        subFolder: folder,
        filename: targetName,
        webdav: toWebdav(delivery),
        // A WebDAV-only target leaves no copy here; the file lies in a temporary folder just long enough to be sent on.
        keepLocal: !toWebdav(delivery),
        offer: toDrive(delivery),
      }),
      signal,
    })
    const payload = (await response.json().catch(() => null)) as {
      ok?: boolean
      savedPath?: string | null
      bytesWritten?: number
      offeredUrl?: string | null
      webdavPath?: string | null
      error?: string
      code?: string
      detail?: string
    } | null
    if (!response.ok) {
      // WebDAV said no: the person gets the reason, not a second download into memory.
      if (payload?.error === 'webdav' || payload?.error === 'webdav-not-configured') {
        throw new Error(`${webdavAnswerProblem(payload)}${payload.savedPath ? ` Die Datei liegt in ${payload.savedPath}.` : ''}`)
      }
      return null
    }
    if (!payload?.ok || (!payload.savedPath && !payload.webdavPath)) return null
    return {
      savedPath: payload.savedPath ?? null,
      bytesWritten: payload.bytesWritten ?? stream.bytes ?? 0,
      name: targetName,
      ext: stream.ext,
      mime: stream.mime,
      offeredUrl: payload.offeredUrl ?? null,
      webdavPath: payload.webdavPath ?? null,
      delivery,
    }
  }

  /** Where a direct save went, as a few words for the log. */
  const whereDirect = (saved: DirectSaved) =>
    [saved.savedPath, saved.webdavPath ? `WebDAV ${saved.webdavPath}` : null, toDrive(saved.delivery) ? 'Google Drive' : null]
      .filter(Boolean)
      .join(' · ')

  /** The step on to Drive for a file the app's server has just written: fetched from there, sent from the page. */
  const sendDirectToDrive = async (saved: DirectSaved, signal: AbortSignal, seriesHint?: DriveSeriesFilingHint) => {
    if (!toDrive(saved.delivery) || !saved.offeredUrl) return
    try {
      const blob = await (await fetch(saved.offeredUrl, { signal })).blob()
      saveResultToDrive(
        { name: saved.name, bytes: blob, mime: saved.mime, folder: 'downloads', seriesHint },
        { interactive: false },
      )
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') throw cause
      log('holen', `${saved.name}: Weg zu Google Drive nicht möglich (${cause instanceof Error ? cause.message : String(cause)})`, 'error')
    }
  }

  /**
   * A finished download in memory to where it was meant to go: Drive, the
   * WebDAV folder, a file, the session. Returns the sentence for what did not
   * work — the file is then in the session instead, so the work is not lost.
   */
  const deliverBytes = async (
    done: { name: string; bytes: Uint8Array; mime: string; kind: ReturnType<typeof kindFromMime> },
    delivery: DownloadDeliveryMode,
    folder: string,
    signal: AbortSignal,
    durationSeconds: StudioResult['durationSeconds'],
    seriesHint?: DriveSeriesFilingHint,
  ): Promise<string | null> => {
    let problem: string | null = null
    if (toDrive(delivery)) {
      saveResultToDrive(
        { name: done.name, bytes: done.bytes, mime: done.mime, folder: 'downloads', seriesHint },
        { interactive: false },
      )
    }
    if (toWebdav(delivery)) {
      try {
        await putBytesToWebdav({ name: done.name, bytes: done.bytes, mime: done.mime, folder, signal })
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'AbortError') throw cause
        problem = cause instanceof Error ? cause.message : String(cause)
      }
    }
    if (toFolder(delivery)) saveBytes(done.bytes, done.name, done.mime)
    if (toSession(delivery) || problem) {
      addAsset({
        name: done.name,
        bytes: done.bytes,
        mime: done.mime,
        sizeBytes: done.bytes.byteLength,
        kind: done.kind,
        audio: null,
        durationSeconds,
        origin: 'download',
      })
    }
    return problem
  }

  /**
   * „Sofort abspielen“ (Direct-Stream): hands the resolved stream directly to the
   * Player tab for instant playback without waiting for a full file download.
   */
  const streamNow = (stream: StudioStream, res: StudioResult, saveInBackground = false, batchId?: string) => {
    const streamUrl = stream.directUrl || (stream.token ? `/api/stream?t=${encodeURIComponent(stream.token)}` : '')
    if (!streamUrl) return
    const targetAddr = batchId ? (entryById(batchId)?.url ?? url) : url
    const matched = matchingSavedLink(targetAddr)
    sendStreamToPlayer({
      name: res.title || 'Direkt-Stream',
      directUrl: streamUrl,
      kind: stream.hasVideo ? 'video' : 'audio',
      size: stream.bytes ?? 0,
      isHls: isHlsStream(stream),
      token: stream.token || undefined,
      hint: matched
        ? { series: matched.id, season: parseLinkEpisodeInfo(targetAddr)?.season ?? linkSeason, episode: parseLinkEpisodeInfo(targetAddr)?.episode ?? linkEpisode ?? 1 }
        : undefined,
    })
    if (saveInBackground) {
      if (batchId) void takeBatchItem(batchId)
      else void take(stream)
    }
    setPanel('player')
  }

  const take = async (stream: StudioStream) => {
    if (!result) return
    const controller = new AbortController()
    abortRef.current = controller
    setDownloadingStreamId(stream.id)
    setBusy(stream.label)
    setError(null)
    setTaken(null)
    setSavedAt(null)
    setProgress({ loaded: 0, total: stream.bytes })
    try {
      const { folder, seriesHint } = filingFor(url, null, linkSeason, activeOriginSeriesRef.current)
      const directDisk = await tryDirectSaveToDisk(stream, result, controller.signal, folder, {
        onPercent: (percent) => setProgress(percent > 0 ? { loaded: 0, total: stream.bytes, fraction: percent / 100 } : null),
        quiet: true,
      })
      if (directDisk) {
        log(
          'holen',
          `${directDisk.name} direkt gespeichert (0 MB RAM · ${formatBytes(directDisk.bytesWritten)}): ${whereDirect(directDisk)}${folder ? ` · automatisch eingeordnet in ${folder}` : ''}`,
        )
        setSavedAt({ name: directDisk.name, where: whereDirect(directDisk) })
        await sendDirectToDrive(directDisk, controller.signal, seriesHint)
        recordDownload(url, result.title, result.author ?? '', directDisk.ext, directDisk.bytesWritten)
        noteLanguage(url, result)
        playCompletionChime()
        haptic('success')
        sendAppNotification({
          title: 'Download abgeschlossen',
          body: `${directDisk.name} (${formatBytes(directDisk.bytesWritten)}) wurde gespeichert.`,
          kind: 'general',
          push: 'downloads',
          onClick: () => setPanel('player'),
        })
        if (autoPlayAfterDownload) setPanel('player')
        return
      }

      const bytes = await downloadStream(stream, {
        signal: controller.signal,
        onProgress: setProgress,
      })
      const done = await finishDownload(bytes, stream, result, controller.signal, (status) => setBusy(status))
      const delivery = currentDelivery()
      if (toWebdav(delivery)) setBusy('Sendet an WebDAV …')
      const problem = await deliverBytes(done, delivery, folder, controller.signal, result.durationSeconds, seriesHint)
      log(
        'holen',
        `${done.name} geladen (${formatBytes(done.bytes.byteLength)})${seriesHint ? ` · automatisch eingeordnet in ${seriesHint.title} (${seriesHint.season === 0 ? 'Filme' : `Staffel ${seriesHint.season}`})` : ''}`,
      )
      if (problem) {
        log('holen', problem, 'error')
        setError({ code: 'webdav', message: `${problem} Die Datei liegt stattdessen in der Sitzung.` })
      }
      if (!toDrive(delivery)) offerDownloadToDrive({ ...done, seriesHint })
      setTaken({ name: done.name, bytes: done.bytes, mime: done.mime })
      recordDownload(url, result.title, result.author ?? '', done.ext, done.bytes.byteLength)
      noteLanguage(url, result)
      playCompletionChime()
      haptic('success')
      sendAppNotification({
        title: 'Download abgeschlossen',
        body: `${done.name} (${formatBytes(done.bytes.byteLength)}) wurde geladen.`,
        kind: 'general',
        push: 'downloads',
        onClick: () => setPanel('player'),
      })
      if (autoPlayAfterDownload) setPanel('player')
      if (autoTranscribeRef.current) {
        void triggerAutoTranscribe(done.name, done.bytes)
      }
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return
      const studio = cause instanceof StudioError ? cause : null
      setError({
        code: studio?.code ?? 'unknown',
        message: studio?.message ?? (cause instanceof Error ? cause.message : String(cause)),
      })
      log('holen', studio?.message ?? String(cause), 'error')
    } finally {
      setBusy(null)
      setDownloadingStreamId(null)
      setProgress(null)
      abortRef.current = null
    }
  }

  const streamBatchItem = async (id: string) => {
    let entry = entryById(id)
    if (!entry || entry.status === 'downloading' || entry.status === 'resolving') return
    let res = entry.status === 'ready' ? (entry.result ?? null) : null
    if (!res) {
      res = await resolveBatchItem(id)
      entry = entryById(id)
      if (!res || !entry) return
    }
    const stream = res.streams?.find((s) => s.id === entry!.selectedStreamId) || res.streams?.[0]
    if (!stream) {
      patchEntry(id, { status: 'error', error: 'Kein abspielbarer Medienstream gefunden.' })
      return
    }
    streamNow(stream, res, false, id)
  }

  const takeBatchItem = async (id: string, externalSignal?: AbortSignal) => {
    let entry = entryById(id)
    // A second click while it runs must not start it twice.
    if (!entry || entry.status === 'downloading') return

    let res = entry.status === 'ready' ? (entry.result ?? null) : null
    if (!res) {
      res = await resolveBatchItem(id, externalSignal)
      entry = entryById(id)
      if (!res || !entry) {
        if (entry && entry.status !== 'error') {
          patchEntry(id, { status: 'error', error: 'Konnte Mediendaten nicht auflösen.' })
        }
        return
      }
    }

    const stream = res.streams?.find((s) => s.id === entry!.selectedStreamId) || res.streams?.[0]
    if (!stream) {
      patchEntry(id, {
        status: 'error',
        error: 'Kein abspielbarer Medienstream für diese Adresse gefunden.',
      })
      return
    }

    const controller = externalSignal ? null : new AbortController()
    if (controller) {
      itemAbortControllers.current.set(id, controller)
      abortRef.current = controller
    }
    const signal = externalSignal || controller!.signal

    patchEntry(id, { status: 'downloading', error: undefined, progress: { loaded: 0, total: stream.bytes } })

    try {
      const { folder, seriesHint } = filingFor(
        entry.url,
        entry.groupTitle,
        entry.originSeries?.season,
        entry.originSeries ?? activeOriginSeriesRef.current,
      )
      const directDisk = await tryDirectSaveToDisk(stream, res, signal, folder, {
        onPercent: (percent) => patchEntry(id, { progress: { loaded: 0, total: stream.bytes, fraction: percent / 100 } }),
        quiet: true,
      })
      if (directDisk) {
        log(
          'holen',
          `${directDisk.name} direkt gespeichert (0 MB RAM · ${formatBytes(directDisk.bytesWritten)}): ${whereDirect(directDisk)}${folder ? ` · automatisch eingeordnet in ${folder}` : ''}`,
        )
        await sendDirectToDrive(directDisk, signal, seriesHint)
        patchEntry(id, { status: 'done', progress: null, savedTo: whereDirect(directDisk) })
        recordDownload(entry.url, res.title, res.author ?? '', directDisk.ext, directDisk.bytesWritten)
        noteLanguage(entry.url, res)
        return
      }

      const bytes = await downloadStream(stream, {
        signal,
        onProgress: (p) => patchEntry(id, { progress: p }),
      })
      if (filterAudioOnlyRef.current) {
        patchEntry(id, { progress: { loaded: bytes.byteLength, total: bytes.byteLength } })
      }
      const done = await finishDownload(bytes, stream, res, signal)
      const delivery = currentDelivery()
      const problem = await deliverBytes(done, delivery, folder, signal, res.durationSeconds, seriesHint)
      log(
        'holen',
        `${done.name} geladen (${formatBytes(done.bytes.byteLength)})${seriesHint ? ` · automatisch eingeordnet in ${seriesHint.title} (${seriesHint.season === 0 ? 'Filme' : `Staffel ${seriesHint.season}`})` : ''}`,
      )
      if (!toDrive(delivery)) offerDownloadToDrive({ ...done, seriesHint })
      if (autoTranscribeRef.current) {
        void triggerAutoTranscribe(done.name, done.bytes)
      }
      if (problem) {
        log('holen', problem, 'error')
        patchEntry(id, {
          status: 'error',
          error: `${problem} Die Datei liegt stattdessen in der Sitzung.`,
          progress: null,
          taken: { name: done.name, bytes: done.bytes, mime: done.mime },
        })
      } else {
        patchEntry(id, { status: 'done', progress: null, taken: { name: done.name, bytes: done.bytes, mime: done.mime } })
      }
      recordDownload(entry.url, res.title, res.author ?? '', done.ext, done.bytes.byteLength)
      noteLanguage(entry.url, res)
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') {
        // Cancelled: back to where it was, ready to load again.
        patchEntry(id, { status: 'ready', progress: null })
        return
      }
      const msg = cause instanceof StudioError ? cause.message : cause instanceof Error ? cause.message : String(cause)
      patchEntry(id, { status: 'error', error: msg, progress: null })
      log('holen', `Fehler beim Laden von ${res.title ?? entry.url}: ${msg}`, 'error')
    } finally {
      if (controller) {
        itemAbortControllers.current.delete(id)
      }
    }
  }

  /** Loads the list, or only what a plan brought into it. */
  const downloadAllBatch = async (plan?: string) => {
    if (!batchEntriesRef.current) return
    const controller = new AbortController()
    batchAbortRef.current = controller
    setBatchBusy(true)
    try {
      // The queue is read as it goes, not fixed at the start: an entry that
      // turns out to be a playlist hands its titles to the same run instead of
      // leaving them for another click.
      const claimed = new Set<string>()
      const nextEntry = () =>
        batchEntriesRef.current?.find(
          (entry) => !claimed.has(entry.id) && entry.status !== 'done' && entry.status !== 'downloading' && (!plan || entry.plan === plan),
        )
      const maxParallel = Math.max(1, Math.min(5, concurrency))
      const workers = Array.from({ length: maxParallel }, async () => {
        for (;;) {
          if (controller.signal.aborted) break
          const entry = nextEntry()
          if (!entry) break
          claimed.add(entry.id)
          await takeBatchItem(entry.id, controller.signal)
        }
      })
      await Promise.all(workers)
      if (!controller.signal.aborted && batchEntriesRef.current) {
        const doneCount = batchEntriesRef.current.filter((e) => e.status === 'done' && (!plan || e.plan === plan)).length
        if (plan && doneCount === 0) {
          sendAppNotification({
            title: 'Der geplante Download ging nicht',
            body: 'Was der Grund war, steht in Sondra unter „Herunterladen“.',
            kind: 'batch',
            push: 'downloads',
            onClick: () => setPanel('downloader'),
          })
        }
        if (doneCount > 0) {
          playCompletionChime()
          haptic('success')
          sendAppNotification({
            title: 'Batch-Download abgeschlossen',
            body: `${doneCount} ${doneCount === 1 ? 'Folge wurde' : 'Folgen wurden'} erfolgreich heruntergeladen.`,
            kind: 'batch',
            push: 'downloads',
            onClick: () => setPanel('downloader'),
          })
        }
      }
    } finally {
      setBatchBusy(false)
      batchAbortRef.current = null
    }
  }

  /* -- For later (1.3.10, Windows app) ---------------------------------------------------------------------- */
  const [planning, setPlanning] = useState<'list' | 'one' | null>(null)
  const plannable: PlannedItem[] =
    planning === 'one'
      ? result
        ? [{ url: extractAddresses(url)[0] ?? url.trim(), title: result.title }]
        : []
      : (batchEntries ?? [])
          .filter((entry) => entry.status !== 'done' && entry.status !== 'downloading')
          .map(({ url: address, result: found, titleHint, groupId, groupTitle, sourceTitle }) => ({
            url: address,
            title: found?.title || sourceTitle || titleHint || address,
            groupId,
            groupTitle,
            sourceTitle,
          }))
  const planIt = ({ at, after, wake }: PlanChoice) => {
    const prefs = filePrefsRef.current
    addPlan({
      at,
      after,
      wake,
      items: plannable,
      way: { audioOnly: filterAudioOnlyRef.current, audioFormat: targetAudioFormatRef.current, language: prefs.aniworldLanguage, videoPref: prefs.videoPref, audioPref: prefs.audioPref },
    })
    log('holen', `${plannable.length} ${plannable.length === 1 ? 'Download' : 'Downloads'} geplant: ${whenText(at)}`)
    if (planning === 'one') {
      setResult(null)
      setUrl('')
    } else {
      const rest = (batchEntriesRef.current ?? []).filter((entry) => entry.status === 'done' || entry.status === 'downloading')
      replaceBatch(rest.length > 0 ? rest : null)
    }
    setPlanning(null)
  }
  /** A plan's time has come: its entries join the list, load the way they were planned, and the settings go back. */
  const runPlan = async (plan: DownloadPlan) => {
    const before = { audioOnly: filterAudioOnlyRef.current, format: targetAudioFormatRef.current, prefs: filePrefsRef.current }
    const use = (audioOnly: boolean, format: AudioOutputFormat, prefs: DownloadFilePreferences) => {
      setFilterAudioOnly((filterAudioOnlyRef.current = audioOnly))
      setTargetAudioFormat((targetAudioFormatRef.current = format))
      setFilePrefs((filePrefsRef.current = prefs))
    }
    const way = plan.way as { audioOnly: boolean; audioFormat: AudioOutputFormat; language: AniworldLanguagePref; videoPref: VideoFilePref; audioPref: AudioFilePref }
    use(way.audioOnly, way.audioFormat, { ...before.prefs, aniworldLanguage: way.language, videoPref: way.videoPref, audioPref: way.audioPref })
    log('holen', `Geplanter Download beginnt: ${plan.items.length} ${plan.items.length === 1 ? 'Eintrag' : 'Einträge'}`)
    const entries = plan.items.map(({ url: address, title, groupId, groupTitle, sourceTitle }) => newBatchItem({ url: address, titleHint: title, status: 'pending', groupId, groupTitle, sourceTitle, plan: plan.id }))
    setResult(null)
    setError(null)
    replaceBatch([...(batchEntriesRef.current ?? []), ...entries])
    finishedRun.current = 0
    setPowerPlan(plan.after === 'none' ? null : plan.id)
    setPowerAfter(plan.after)
    try {
      await downloadAllBatch(plan.id)
    } finally {
      use(before.audioOnly, before.format, before.prefs)
    }
  }
  // Once the downloader is free: a download of one's own is never cut short for a planned one.
  const startingPlan = usePlans((state) => state.start)
  useEffect(() => {
    if (!startingPlan || busy || batchBusy || looking) return
    planTaken()
    void runPlan(startingPlan)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startingPlan, busy, batchBusy, looking])

  // The run is over when nothing is loading or waiting: then the countdown starts —
  // only with at least one download done, and never after a cancelled run (its
  // entries go back to waiting).
  useEffect(() => {
    if (powerAfter === 'none' || powerCountdown || finishedRun.current === 0) return
    // After a planned run the computer waits for that run alone, not for what else stands in the list.
    const run = batchEntries?.filter((e) => !powerPlan || e.plan === powerPlan) ?? []
    const open = run.some((e) => e.status === 'pending' || e.status === 'ready' || e.status === 'downloading' || e.status === 'resolving')
    if (busy || batchBusy || open) return
    setPowerCountdown({
      action: powerAfter,
      done: finishedRun.current,
      failed: run.filter((e) => e.status === 'error').length,
    })
  }, [powerAfter, powerCountdown, powerPlan, busy, batchBusy, batchEntries])

  const stopPower = () => {
    setPowerCountdown(null)
    setPowerAfter('none')
    setPowerPlan(null)
    finishedRun.current = 0
  }

  const videoPrefLabel =
    filePrefs.videoPref === 'untouched'
      ? 'Video unverändert'
      : filePrefs.videoPref === 'best'
        ? 'Video beste Quali'
        : `Video ${filePrefs.videoPref}`

  const audioPrefLabel =
    filePrefs.audioPref === 'untouched'
      ? 'Ton unverändert'
      : filePrefs.audioPref === 'low'
        ? 'Ton tiefere Quali'
        : filePrefs.audioPref === 'medium'
          ? 'Ton Standard'
          : filePrefs.audioPref === 'lossless'
            ? 'Ton verlustfrei'
            : 'Ton hohe Quali'

  const isAniworldTarget =
    isAniworldUrl(url) ||
    result?.source === 'aniworld' ||
    Boolean(batchEntries?.some((e) => isAniworldUrl(e.url)))

  const aniworldLangSummary =
    filePrefs.aniworldLanguage === 'ger_sub'
      ? 'AniWorld: Ger-Sub (OmU)'
      : filePrefs.aniworldLanguage === 'ger_dub'
        ? 'AniWorld: Ger-Dub'
        : filePrefs.aniworldLanguage === 'eng_sub'
          ? 'AniWorld: Eng-Sub'
          : 'AniWorld: Sprache Auto'

  const episodeKind = episodeKindOf(url)

  // The folded settings, said: what is in force without opening them.
  const settingsSummary = [
    videoPrefLabel,
    audioPrefLabel,
    filePrefs.directPref === 'untouched' ? 'Direktdateien 1:1' : 'Direktdateien anpassen',
    ...(isAniworldTarget ? [aniworldLangSummary] : []),
    `Dateiname ${
      stealthMode === 'off'
        ? 'wie das Original'
        : stealthMode === 'standard'
          ? 'neutral'
          : stealthMode === 'full_security'
            ? 'nur aus Zeichen'
            : 'wie eine Office-Datei'
    }`,
    autoTranscribe ? 'mit Untertiteln' : 'ohne Untertitel',
    ...(IN_DESKTOP_APP
      ? [selectedAdapter === 'default' ? 'Netzwerk automatisch' : `Netzwerk ${adapters.find((a) => a.id === selectedAdapter)?.name ?? selectedAdapter}`]
      : []),
  ].join(' · ')

  // Planned with the lock closed, the list could not be kept: its key is sealed until it opens.
  const canPlan = Boolean(APP_BRIDGE?.background) && !historyShut

  const isAnyDownloading = busy !== null || batchBusy || (batchEntries ?? []).some((e) => e.status === 'downloading')

  const miniBar =
    hidden && isAnyDownloading ? (
      <aside
        role="region"
        aria-label="Laufender Download"
        className="dock fixed inset-x-[12px] bottom-[calc(12px+var(--edge-bottom))] z-50 flex items-center gap-[12px] rounded-card bg-stage p-[10px] text-stage-ink ring-1 ring-inset ring-stage-line elevate-lift sm:bottom-[12px] sm:left-[24px] sm:right-auto sm:w-[420px]"
      >
        <div className="grid h-[40px] w-[40px] shrink-0 place-items-center rounded-pill bg-stage-ink text-stage animate-pulse">
          <svg viewBox="0 0 20 20" className="size-[20px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M10 3v10M6 9l4 4 4-4M4 17h12" />
          </svg>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
          <div className="flex items-center justify-between gap-[8px]">
            <p className="truncate text-small font-semibold">
              {batchBusy && batchEntries
                ? `${batchEntries.filter((e) => e.status === 'done').length} von ${batchEntries.length} geladen`
                : result?.title || 'Download läuft …'}
            </p>
            <span className="value shrink-0 text-micro text-stage-muted font-mono">
              {batchBusy && batchEntries
                ? `${Math.round(((batchEntries.filter((e) => e.status === 'done').length + (batchEntries.filter((e) => e.status === 'downloading').length > 0 ? 0.5 : 0)) / batchEntries.length) * 100)}%`
                : progressShare(progress) !== null
                  ? `${Math.round(progressShare(progress)! * 100)}%`
                  : progress?.loaded
                    ? formatBytes(progress.loaded)
                    : '…'}
            </span>
          </div>

          <div className="h-[3px] w-full overflow-hidden rounded-pill bg-stage-line">
            <div
              className="h-full bg-stage-accent transition-[width] duration-[var(--dur-fast)]"
              style={{
                width:
                  batchBusy && batchEntries
                    ? `${Math.min(100, Math.round(((batchEntries.filter((e) => e.status === 'done').length + (batchEntries.filter((e) => e.status === 'downloading').length > 0 ? 0.5 : 0)) / batchEntries.length) * 100))}%`
                    : progressShare(progress) !== null
                      ? `${Math.round(progressShare(progress)! * 100)}%`
                      : '30%',
              }}
            />
          </div>

          <p className="value text-micro leading-none text-stage-muted truncate">
            {batchBusy && batchEntries
              ? (() => {
                  const dl = batchEntries.find((e) => e.status === 'downloading')
                  return dl?.result?.title || dl?.titleHint || dl?.sourceTitle || dl?.groupTitle || batchTitle || 'Stapel im Hintergrund'
                })()
              : (busy || (progress?.loaded ? `${formatBytes(progress.loaded)} geladen` : 'Lädt im Hintergrund …'))}
          </p>
        </div>

        <div className="flex items-center gap-[6px] shrink-0">
          <button
            type="button"
            onClick={() => {
              if (batchBusy) {
                batchAbortRef.current?.abort()
                itemAbortControllers.current.forEach((c) => c.abort())
                itemAbortControllers.current.clear()
                setBatchBusy(false)
              } else {
                abortRef.current?.abort()
                setBusy(null)
              }
            }}
            aria-label="Download abbrechen"
            title="Abbrechen"
            className="press grid h-[32px] w-[32px] place-items-center rounded-pill text-stage-muted hover:text-stage-ink hover:bg-stage-soft"
          >
            <svg viewBox="0 0 20 20" className="size-[16px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M5 5l10 10M15 5L5 15" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => setPanel('downloader')}
            className="press rounded-nav px-[12px] py-[8px] text-small font-medium text-stage-ink ring-1 ring-inset ring-stage-line hover:bg-stage-soft"
          >
            Öffnen
          </button>
        </div>
      </aside>
    ) : null

  return (
    <>
      <PowerCountdown
        action={powerCountdown?.action ?? null}
        done={powerCountdown?.done ?? 0}
        failed={powerCountdown?.failed ?? 0}
        onCancel={stopPower}
        onFinished={stopPower}
      />
      {miniBar}
      {/* One column (3.12.2026: „nicht 2 Kacheln und Split“): the address
          block with the way the file takes at its foot, then what it found,
          then what was loaded last and the other ways in — one after the
          other, each as wide as the page. */}
      <div className={hidden ? 'hidden' : 'flex min-w-0 flex-col gap-[20px]'}>
      <section aria-labelledby="download-title" className="relative isolate overflow-hidden rounded-card bg-panel-soft p-[16px] sm:p-[26px]">
        <ShapeField shapes={['cookie7', 'clover', 'burst', 'gem']} />
        <div className="mb-[16px] flex flex-wrap items-center justify-between gap-[12px]">
          <div className="flex min-w-0 items-center gap-[16px]">
            <ShapeArt shapes={['cookie7', 'clover', 'circle']} glyph={PAGE_GLYPHS.herunterladen} onTint className="size-[68px] sm:size-[92px]" />
            <div className="flex min-w-0 flex-col gap-[4px]">
              <h2 id="download-title" className="display-md">Ein Video oder Lied von einer Adresse</h2>
              <p className="text-small text-prose">Link einfügen, nachsehen, Fassung wählen — die Datei landet, wo Sie es eingestellt haben.</p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant={settingsOpen ? 'primary' : 'quiet'}
            aria-expanded={settingsOpen}
            aria-controls="download-settings"
            title={settingsSummary}
            onClick={() => setSettingsOpen((open) => !open)}
          >
            <SettingsGearIcon />
            Einstellungen
          </Button>
        </div>

        {IN_DESKTOP_APP ? <AppNotice where="Rechner" /> : PHONE_DOWNLOADS ? <AppNotice where="Telefon" /> : <NotLocalNotice />}

        {PHONE_OUTDATED ? (
          <div className="mt-[16px]" data-phone-outdated>
            <Notice tone="warn" title="Diese Fassung der App lädt noch nicht selbst herunter">
              Bis Sondra 1.3.15 beendete sich die App beim Herunterladen von YouTube und anderen Portalen. Aktualisieren Sie Sondra (oben rechts); bis dahin geht
              Herunterladen hier über den Dienst dieser Seite.
            </Notice>
          </div>
        ) : null}

        {!online ? (
          <div className="mt-[16px]">
            <Notice tone="warn" title="Keine Internetverbindung">
              Herunterladen braucht das Netz. Alle anderen Werkzeuge rechnen auf diesem Gerät und gehen weiter.
            </Notice>
          </div>
        ) : null}

        <form
          className="mt-[16px] flex flex-col gap-[8px]"
          onSubmit={(event) => {
            event.preventDefault()
            void look()
          }}
        >
          {/* The address, as a field that looks like one: its name above,
              a white well with a visible edge, a link sign where the text
              starts, the caret on hover. It was a transparent line inside a
              dashed drop zone with a pill and an emoji in its corner, and
              read as anything but a place to type. A text file of links can
              still be dropped anywhere on it. */}
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setIsDragOver(true)
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            className={`-mx-[8px] flex flex-col gap-[6px] rounded-card px-[8px] pb-[8px] pt-[4px] transition-colors ${
              isDragOver ? 'bg-panel-soft ring-2 ring-inset ring-ink' : ''
            }`}
          >
            <label htmlFor="download-address" className="text-small text-prose">
              {isDragOver ? 'Loslassen, um die Links aus der Datei zu übernehmen' : 'Adresse'}
            </label>
            <div className="flex flex-col gap-[8px] sm:flex-row">
              <div className="relative min-w-0 flex-1">
                <div
                  className={`relative flex h-[52px] w-full items-center rounded-nav border-2 border-dashed bg-raised transition-colors ${
                    isDragOver ? 'border-ink bg-panel-soft' : 'border-rule hover:border-muted focus-within:border-ink'
                  }`}
                >
                  {/* Only where the field has room for it and is still empty: on a
                      phone it lay over the placeholder, and over any address
                      typed in; the sentence under the field says the same. */}
                  {url ? null : (
                    <span className="pointer-events-none absolute right-[12px] top-[4px] hidden text-[11px] font-medium text-muted md:block">
                      .txt / .m3u mit Links hier ablegbar
                    </span>
                  )}
                  <svg
                    aria-hidden
                    viewBox="0 0 24 24"
                    className="pointer-events-none absolute left-[14px] top-1/2 size-[18px] -translate-y-1/2 text-muted"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4l-1.1 1.1" />
                    <path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.1-1.1" />
                  </svg>
                  <input
                    id="download-address"
                    value={url}
                    onChange={(event) => {
                      setUrl(event.target.value)
                      setError(null)
                      setResult(null)
                      setSeriesView(null)
                      activeOriginSeriesRef.current = null
                      replaceBatch(null)
                      setProgress(null)
                    }}
                    placeholder="Link hier einfügen"
                    type="text"
                    inputMode="url"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="Adresse zum Herunterladen"
                    aria-describedby="download-address-hint"
                    className="value h-full w-full cursor-text rounded-nav border-0 bg-transparent pl-[42px] pr-[12px] md:pr-[210px] pt-[8px] text-body text-prose outline-none placeholder:font-sans placeholder:text-muted"
                  />
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-[8px]">
                <Button type="submit" disabled={looking || url.trim().length === 0} className="h-[52px] flex-1 shrink-0 py-0 sm:flex-initial">
                  {looking ? 'Wird gesucht …' : 'Nachsehen'}
                </Button>
                <Button
                  type="button"
                  variant="quiet"
                  disabled={url.trim().length === 0}
                  onClick={() => saveOrUpdateLink()}
                  title={
                    matchingSavedLink(url)
                      ? 'Steht unter „Serien“ — ein Klick übernimmt den jetzigen Stand und die Einstellungen'
                      : 'Zu „Serien“ hinzufügen, mit Staffel, Folge und Einstellungen'
                  }
                  className="h-[52px] shrink-0 py-0"
                >
                  <BookmarkIcon filled={Boolean(matchingSavedLink(url))} />
                  {matchingSavedLink(url) ? 'Gemerkt' : 'Merken'}
                </Button>
              </div>
            </div>

            {/* A link found in the clipboard, offered as a sentence under the
                field it would fill — not as a second bordered bar above it,
                which looked like another input. */}
            {clipboardUrl && clipboardUrl !== url.trim() ? (
              <div role="status" className="rise flex flex-wrap items-center gap-x-[16px] gap-y-[2px] pt-[2px] text-small">
                <span className="flex min-w-0 max-w-full items-center gap-[8px] text-prose">
                  <span aria-hidden className="size-[7px] shrink-0 rounded-pill bg-ink" />
                  <span className="shrink-0">In der Zwischenablage</span>
                  <span className="value min-w-0 truncate text-ink" title={clipboardUrl}>
                    {clipboardUrl.replace(/^https?:\/\/(www\.)?/, '')}
                  </span>
                </span>
                <span className="flex items-center gap-[16px] pl-[15px] sm:pl-0">
                  <button
                    type="button"
                    onClick={() => {
                      setUrl(clipboardUrl)
                      setClipboardUrl(null)
                      void look(clipboardUrl)
                    }}
                    className="press rounded-nav font-semibold text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
                  >
                    Einfügen und nachsehen
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      dismissedClipboardRef.current.add(clipboardUrl)
                      setClipboardUrl(null)
                    }}
                    className="press rounded-nav text-muted hover:text-ink"
                  >
                    Nicht jetzt
                  </button>
                </span>
              </div>
            ) : null}

            {lookingLong ? (
              <p className="rise max-w-none text-small text-prose" role="status">
                Beim ersten Mal richtet die App yt-dlp ein und holt die neueste Fassung. Das dauert bis zu einer Minute, danach geht es schnell.
              </p>
            ) : null}

            {matchingSavedLink(url) ? (
              <p className="flex flex-wrap items-center gap-x-[12px] text-small text-prose">
                <span className="flex items-center gap-[8px]">
                  <BookmarkIcon filled />
                  Steht unter „Serien“
                </span>
                <button
                  type="button"
                  onClick={() => setPanel('merkliste')}
                  className="press rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
                >
                  Ansehen
                </button>
              </p>
            ) : null}

            <div id="download-address-hint" className="flex flex-col gap-[2px] text-small leading-[1.5] text-muted [&_p]:max-w-none">
              {/* One line, not two: what it takes, then how to give it more
                  than one. */}
              <p>
                YouTube, Spotify, Apple Podcasts, Mediatheken und {SERVICES.length - SERVICES_NAMED} weitere (
                <button
                  type="button"
                  aria-expanded={showServices}
                  onClick={() => setShowServices((open) => !open)}
                  className="press rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
                >
                  {showServices ? 'weniger' : 'alle zeigen'}
                </button>
                ). Mehrere Adressen mit Komma trennen, oder eine Textdatei mit Links (.txt, .m3u) aufs Feld ziehen
                bzw.{' '}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="press rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
                >
                  auswählen
                </button>
                .
              </p>
              {showServices ? <p className="text-prose">{SERVICES.join(' · ')}</p> : null}
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.m3u,.m3u8,.csv,.json"
                multiple
                hidden
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                onChange={(e) => {
                  if (e.target.files) void handleFiles(e.target.files)
                  e.target.value = ''
                }}
              />
            </div>
          </div>

          {isPortalUrl(url) && !IN_DESKTOP_APP && !ANDROID_BRIDGE ? (
            <p className="text-small leading-[1.5] text-prose">
              Portalinhalte lassen sich aus dem Browser allein oft nicht oder nur in kleiner Auflösung laden; voll geht es mit der App
              oder einer Brücke auf diesem Rechner.{' '}
              <button
                type="button"
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('sondra:open-setup-dialog'))
                }}
                className="press rounded-nav text-ink underline underline-offset-2"
              >
                So richten Sie es ein
              </button>
            </p>
          ) : null}

          {/* What to load, in one row: picture or sound, the format, the
              quality, and whether to transcribe. The quality used to sit in a
              tinted box with the series controls and again in the settings,
              and the transcription switch was a chip called „Lokale KI". */}
          <div className="mt-[4px] flex flex-col gap-[10px] border-t border-line pt-[12px]">
            <div className="flex flex-wrap items-center gap-x-[20px] gap-y-[10px]">
              <div className="flex flex-wrap items-center gap-[10px]">
                <span className="text-small text-prose">Was laden</span>
                <ChoiceRow
                  value={filterAudioOnly ? 'audio' : 'video'}
                  options={[
                    { value: 'video', label: 'Video mit Ton' },
                    { value: 'audio', label: 'Nur Ton' },
                  ]}
                  onChange={(value) => setFilterAudioOnly(value === 'audio')}
                />
                {filterAudioOnly ? (
                  <ChoiceRow
                    value={targetAudioFormat}
                    options={AUDIO_FORMAT_CONFIGS.map((format) => ({ value: format.id, label: format.label, title: format.desc }))}
                    onChange={setTargetAudioFormat}
                  />
                ) : null}
              </div>
              <label className="flex items-center gap-[10px] text-small text-prose">
                Qualität
                {filterAudioOnly ? (
                  <Select
                    value={filePrefs.audioPref}
                    onChange={(e) => {
                      const nextPref = e.target.value as AudioFilePref
                      updateFilePrefs({ audioPref: nextPref })
                      if (nextPref === 'untouched') setTargetAudioFormat('original')
                      else if (nextPref === 'lossless' && targetAudioFormat !== 'wav' && targetAudioFormat !== 'flac') setTargetAudioFormat('flac')
                      const matched = matchingSavedLink(url)
                      if (matched) updateSavedLink(matched.id, { audioPref: nextPref })
                    }}
                    className="w-auto! py-[6px]"
                  >
                    {AUDIO_QUALITY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Select
                    value={filePrefs.videoPref}
                    onChange={(e) => {
                      const nextPref = e.target.value as VideoFilePref
                      updateFilePrefs({ videoPref: nextPref })
                      const matched = matchingSavedLink(url)
                      if (matched) updateSavedLink(matched.id, { videoPref: nextPref })
                    }}
                    className="w-auto! py-[6px]"
                  >
                    {VIDEO_QUALITY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                )}
              </label>
              <div className="w-max">
                <Toggle
                  label="Untertitel erstellen"
                  checked={autoTranscribe}
                  onChange={(next) => {
                    setAutoTranscribe(next)
                    log('holen', next ? 'Untertitel werden nach dem Laden auf diesem Gerät erstellt' : 'Keine Untertitel nach dem Laden')
                  }}
                />
              </div>
            </div>
            {filterAudioOnly ? (
              <span className="text-small leading-[1.45] text-muted">
                {AUDIO_FORMAT_CONFIGS.find((format) => format.id === targetAudioFormat)?.desc}.{' '}
                {filePrefs.audioPref === 'untouched' || targetAudioFormat === 'original'
                  ? 'Die Datei wird nach Möglichkeit direkt und unverändert übernommen.'
                  : 'Die Tonspur wird herausgelöst und in der gewählten Qualität gespeichert.'}
              </span>
            ) : null}

            {/* Season and episode only where the address has them, as one
                control (`EpisodePicker`), with the language beside it. */}
            {episodeKind ? (
              <div className="flex flex-wrap items-center gap-x-[20px] gap-y-[10px] border-t border-line pt-[10px]">
                <span className="text-small text-prose">{episodeKind === 'list' ? 'Stelle' : 'Folge'}</span>
                <EpisodePicker
                  kind={episodeKind}
                  season={linkSeason}
                  episode={linkEpisode}
                  merk={matchingSavedLink(url)}
                  onChange={(season, episode, lookUp) => applyLinkSeasonEpisode(season, episode, lookUp && Boolean(url.trim()))}
                />
                {episodeKind === 'series' ? (
                  <label className="flex items-center gap-[10px] text-small text-prose">
                    Sprachfassung
                    <Select
                      value={filePrefs.aniworldLanguage}
                      onChange={(event) => {
                        const value = event.target.value as AniworldLanguagePref
                        updateFilePrefs({ aniworldLanguage: value })
                        const matched = matchingSavedLink(url)
                        if (matched) updateSavedLink(matched.id, { language: value })
                        if (result || batchEntries) void look(undefined, value)
                      }}
                      className="w-auto! py-[6px]"
                    >
                      {LANGUAGE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value} title={option.title}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  </label>
                ) : null}
              </div>
            ) : null}

            {/* The rest, behind „Einstellungen" at the top: set once, rarely
                changed. Fields with a line, like every form here — it was a
                framed white box that repeated the quality, the language and
                the transcription switch from above. */}
            <div id="download-settings" hidden={!settingsOpen} className="rise mt-[16px] flex flex-col gap-[18px] rounded-card bg-canvas p-[16px] sm:p-[22px]" data-download-settings>
              <div className="flex flex-wrap items-center justify-between gap-x-[16px] gap-y-[10px]">
                <div role="tablist" aria-label="Einstellungen zum Herunterladen" className="flex flex-wrap gap-[6px]">
                  {SETTINGS_PARTS.filter((part) => part.value !== 'rechner' || IN_DESKTOP_APP).map((part) => (
                    <button
                      key={part.value}
                      type="button"
                      role="tab"
                      aria-selected={settingsPart === part.value}
                      onClick={() => setSettingsPart(part.value)}
                      className={`press rounded-pill px-[12px] py-[5px] text-small transition-colors ${settingsPart === part.value ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`}
                    >
                      {part.label}
                    </button>
                  ))}
                </div>
                <Button type="button" size="sm" variant="quiet" onClick={() => setSettingsOpen(false)}>
                  Fertig
                </Button>
              </div>

              {settingsPart === 'ziel' ? (
                <div role="tabpanel" className="part-in flex flex-col gap-[16px]">
                  <div className="flex flex-col gap-[6px]">
                    <span className="text-body font-semibold text-ink">Wohin die Datei geht</span>
                    <div role="radiogroup" aria-label="Verhalten beim Herunterladen" id="delivery-mode-select" className="flex flex-col">
                      {deliveryOptions(driveConfigured).map((choice) => {
                        const on = chosenMode === choice.value
                        return (
                          <button
                            key={choice.value}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            onClick={() => updateFilePrefs({ deliveryMode: choice.value })}
                            className={`press flex items-start gap-[12px] rounded-card px-[10px] py-[9px] text-left transition-colors ${on ? 'bg-panel-soft' : 'hover:bg-panel-soft/60'}`}
                          >
                            <span aria-hidden className={`mt-[4px] grid size-[16px] shrink-0 place-items-center rounded-pill ring-2 ring-inset ${on ? 'ring-ink' : 'ring-rule'}`}>
                              {on ? <span className="size-[8px] rounded-pill bg-ink" /> : null}
                            </span>
                            <span className="flex min-w-0 flex-col gap-[1px]">
                              <span className={`text-body text-ink ${on ? 'font-semibold' : ''}`}>{choice.label}</span>
                              <span className="text-small text-prose">{on ? deliveryHint(chosenMode, deliveryMode) : choice.short}</span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                    {!WEBDAV_SUPPORTED ? <span className="px-[10px] text-small text-prose">WebDAV (NAS, Nextcloud) gibt es in der Windows-App.</span> : null}
                  </div>
                  <FolderSchemeField mode={chosenMode} scheme={filePrefs.folderScheme ?? 'sondra'} onScheme={(folderScheme) => updateFilePrefs({ folderScheme })} />
                  <DownloadTargets mode={chosenMode} folder={desktopDownloadDir} onFolder={setDesktopDownloadDir} onPickFolder={() => void pickDesktopDownloadDir()} />
                </div>
              ) : null}

              {settingsPart === 'datei' ? (
                <div role="tabpanel" className="part-in grid grid-cols-[minmax(0,1fr)] gap-x-[32px] gap-y-[16px] sm:grid-cols-2">
                  <div className="flex flex-col gap-[8px]">
                    <span className="text-body font-semibold text-ink">Dateiname</span>
                    <ChoiceRow
                      value={stealthMode}
                      options={[
                        { value: 'off', label: 'Originaltitel' },
                        { value: 'standard', label: 'Neutral' },
                        { value: 'full_security', label: 'Nur Zeichen' },
                        { value: 'teams_office', label: 'Wie Office' },
                      ]}
                      onChange={(mode) => setStealthMode(mode as StealthMode)}
                    />
                    <span className="text-small text-prose">
                      Zum Beispiel{' '}
                      <span className="value">
                        {stealthMode === 'off' ? 'Titel des Videos.mp4' : stealthMode === 'standard' ? 'media_7a8b9c.mp4' : stealthMode === 'full_security' ? '7a8b9c0d1e2f.mp4' : 'Teams_Meeting_Aufzeichnung_2026-10-12_A8F2.mp4'}
                      </span>
                    </span>
                  </div>
                  <div className="flex flex-col gap-[8px]">
                    <span className="text-body font-semibold text-ink">Direkte Datei-Links</span>
                    <ChoiceRow
                      value={filePrefs.directPref}
                      options={[
                        { value: 'untouched', label: '1:1 laden' },
                        { value: 'apply_media_prefs', label: 'Wie Videos anpassen' },
                      ]}
                      onChange={(pref) => updateFilePrefs({ directPref: pref as DirectFilePref })}
                    />
                    <span className="text-small text-prose">
                      {filePrefs.directPref === 'untouched' ? 'Eine .mp3, .mp4 oder .wav kommt so, wie sie ist.' : 'Auch direkte Links folgen Ihren Vorgaben für Bild und Ton.'}
                    </span>
                  </div>
                  {filePrefs.videoPref !== 'untouched' && filePrefs.videoPref !== 'best' ? (
                    <div className="flex flex-col gap-[8px] sm:col-span-2">
                      <span className="text-body font-semibold text-ink">Wenn es das Video nur grösser gibt</span>
                      <ChoiceRow
                        value={filePrefs.videoAdaptMode}
                        options={[
                          { value: 'stream_only', label: 'Nächstbeste Spur, nichts neu rechnen' },
                          { value: 'reencode_lower', label: `Auf ${filePrefs.videoPref} verkleinern` },
                        ]}
                        onChange={(mode) => updateFilePrefs({ videoAdaptMode: mode as VideoAdaptMode })}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}

              {settingsPart === 'sprache' ? (
                <div role="tabpanel" className="part-in">
                  <LanguageOrder />
                </div>
              ) : null}

              {settingsPart === 'danach' ? (
                <div role="tabpanel" className="part-in flex flex-col gap-[12px]">
                  <Toggle label="Klang, wenn es fertig ist" hint="Ein leiser Zweiklang, wenn ein Download oder ein ganzer Stapel fertig ist." checked={chimeEnabled} onChange={setChime} />
                  <Toggle label="Gleich im Player abspielen" hint="Nach dem Download wechselt Sondra in den Player und startet die Datei." checked={autoPlayAfterDownload} onChange={setAutoPlayAfterDownload} />
                  <PushSettingsLink className="border-t border-line pt-[12px]" />
                </div>
              ) : null}

              {settingsPart === 'rechner' && IN_DESKTOP_APP ? (
                <div role="tabpanel" className="part-in flex flex-col gap-[14px]">
                  <Toggle
                    label="Direkt auf die Festplatte"
                    hint="Grosse Downloads gehen ohne Umweg über den Speicher der Seite in den Zielordner."
                    checked={filePrefs.directToDisk ?? true}
                    onChange={(next) => updateFilePrefs({ directToDisk: next })}
                  />
                  <div className="flex flex-col gap-[8px] border-t border-line pt-[12px]">
                    <label htmlFor="adapter-select" className="text-body font-semibold text-ink">
                      Netzwerk
                    </label>
                    <div className="flex flex-wrap items-center gap-[12px]">
                      <Select id="adapter-select" value={selectedAdapter} disabled={adapterLoading || adapters.length === 0} onChange={(e) => void changeAdapter(e.target.value)} className="w-auto! min-w-[260px]">
                        {adapters.length === 0 ? (
                          <option value="default">Automatisch (Windows-Standard)</option>
                        ) : (
                          adapters.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))
                        )}
                      </Select>
                      <button type="button" onClick={() => void fetchAdapters()} disabled={adapterLoading} className="press rounded-nav text-small text-ink underline underline-offset-2 disabled:opacity-40">
                        {adapterLoading ? 'Sucht …' : 'Neu suchen'}
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </form>

        <DeliveryFlow
          mode={deliveryMode}
          waiting={filePrefs.deliveryMode !== deliveryMode}
          onChange={() => {
            setSettingsOpen(true)
            setSettingsPart('ziel')
            window.requestAnimationFrame(() => document.getElementById('delivery-mode-select')?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
          }}
        />
      </section>

      {error ? (
        <ResolveFault error={error} url={url} onGetApp={openGetAppDialog} />
      ) : null}

      {device ? (
        <DeviceDownload
          url={device.url}
          info={device.info}
          preferAudio={filterAudioOnly}
          maxHeight={/^(\d+)p$/.test(filePrefs.videoPref) ? Number(filePrefs.videoPref.slice(0, -1)) : 0}
        />
      ) : null}
      {ANDROID_BRIDGE ? <DeviceJobs /> : null}

      {seriesView ? (
        <SeriesSeasonsView
          playlist={seriesView}
          language={filePrefs.aniworldLanguage}
          savedItem={matchingSavedLink(seriesView.canonicalUrl || url)}
          onQueueEpisodes={queueSeriesEpisodes}
          onPlayEpisode={(ep) => void playSeriesEpisode(ep)}
          onSaveToMerkliste={() => saveOrUpdateLink(seriesView.canonicalUrl || url, seriesView.author || undefined)}
          onOpenMerkliste={() => {
            const matched = matchingSavedLink(seriesView.canonicalUrl || url)
            if (matched) requestOpenSeries(matched.id)
            setPanel('merkliste')
          }}
          onClose={() => setSeriesView(null)}
        />
      ) : null}

      {result ? (
        <Card tone="keylime" className="rise">
          <div className="flex flex-col gap-[16px] sm:flex-row">
            {result.thumbnail ? (
              <img
                src={result.thumbnail}
                alt=""
                className="h-[86px] w-[152px] shrink-0 rounded-nav object-cover ring-1 ring-line"
              />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="truncate text-subheading text-ink">
                {stealthMode !== 'off'
                  ? `[Verschleiert: ${filenameFor(result, result.streams[0], { mode: stealthMode })}]`
                  : result.title}
              </p>
              {stealthMode === 'off' ? (
                <p className="value mt-[2px] text-small text-muted">
                  {[result.author, result.durationSeconds ? formatDuration(result.durationSeconds) : null]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              ) : (
                <p className="mt-[2px] text-small text-muted">
                  Anonymisierter Dateiname: {filenameFor(result, result.streams[0], { mode: stealthMode })}
                </p>
              )}
              <p className="mt-[6px] text-small text-muted">
                {result.source === 'service'
                  ? serviceConnection().info?.version.includes('in Sondra')
                    ? 'Über yt-dlp auf diesem Rechner'
                    : 'Über den Dienst, den Sie verbunden haben'
                  : result.source === 'provider'
                    ? 'Über den hinterlegten Anbieter'
                    : result.source === 'youtube'
                    ? 'YouTube direkt'
                    : result.source === 'aniworld'
                    ? 'AniWorld / SerienStream direkt'
                    : 'Direkte Datei-Adresse'}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-start gap-[8px]">
              {/* „Merken" stands once, next to the field; here only the step
                  on, and only where there is a next one. It showed „Nächste
                  Folge" under a single video too. */}
              {episodeKind && linkEpisode !== null ? (
                <Button
                  type="button"
                  size="sm"
                  variant="quiet"
                  onClick={() => applyLinkSeasonEpisode(linkSeason, linkEpisode + 1, true)}
                >
                  {episodeKind === 'list' ? `Weiter mit Nr. ${linkEpisode + 1}` : linkSeason === 0 ? `Weiter mit Film ${linkEpisode + 1}` : `Weiter mit Folge ${linkEpisode + 1}`}
                  <ArrowRight />
                </Button>
              ) : null}
            </div>
          </div>

          <div className="mt-[14px] flex flex-col">
            {(() => {
              const hasPureAudio = result.streams.some((s) => !s.hasVideo && s.hasAudio)
              const hasVideoStreams = result.streams.some((s) => s.hasVideo)
              const displayedStreams = filterAudioOnly
                ? hasPureAudio
                  ? result.streams.filter((s) => !s.hasVideo && s.hasAudio)
                  : result.streams
                : hasVideoStreams
                  ? result.streams.filter((s) => s.hasVideo)
                  : result.streams

              const groups = groupStreams(displayedStreams, filePrefs.videoPref, filePrefs.audioPref)
              const rows = groups.flatMap((group, groupIndex) =>
                group.streams.map((stream, streamIndex) => {
                  const audioTierLabel =
                    group.isAudio && group.streams.length > 1
                      ? streamIndex === 0
                        ? filePrefs.audioPref === 'low'
                          ? 'Kompakt'
                          : 'Beste Qualität'
                        : streamIndex === group.streams.length - 1
                          ? filePrefs.audioPref === 'low'
                            ? 'Beste Qualität'
                            : 'Kompakt'
                          : 'Mittlere Qualität'
                      : null
                  return {
                    group,
                    stream,
                    best: groupIndex === 0 && streamIndex === 0 && (groups.length > 1 || group.streams.length > 1),
                    audioTierLabel,
                  }
                }),
              )
              const visible = showAllStreams ? rows : rows.slice(0, STREAMS_SHOWN)
              return (
                <>
                  <ul className="flex flex-col divide-y divide-line border-y border-line">
                    {visible.map(({ group, stream, best, audioTierLabel }) => {
                      const bitrate = stream.label.match(/(\d+\s*kbit\/s)/i)?.[1] ?? null
                      const detail = [
                        filterAudioOnly
                          ? targetAudioFormat === 'original' || filePrefs.audioPref === 'untouched'
                            ? stream.ext.toUpperCase()
                            : targetAudioFormat.toUpperCase()
                          : stream.ext.toUpperCase(),
                        bitrate,
                        stream.bytes ? formatBytes(stream.bytes) : null,
                        filterAudioOnly && !group.isAudio ? 'Ton aus dem Video' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                      return (
                        <li key={stream.id} className="flex max-w-none flex-col sm:flex-row sm:items-center justify-between gap-[10px] py-[10px] border-t border-line/40 first:border-t-0">
                          <div className="min-w-0">
                            <p className="truncate text-body text-ink">
                              {group.isAudio ? (audioTierLabel ? `Ton · ${audioTierLabel}` : 'Ton') : group.title}
                              {best && !group.isAudio ? (
                                <span className="text-small text-muted">{' · empfohlen'}</span>
                              ) : null}
                            </p>
                            <p className="value truncate text-small text-muted">{detail}</p>
                          </div>
                          <div className="flex w-full sm:w-auto shrink-0 flex-wrap items-center justify-end gap-[8px] pt-[2px] sm:pt-0">
                            {(stream.directUrl || stream.token) && !stream.sound ? (
                              <Button
                                size="sm"
                                variant="quiet"
                                disabled={busy !== null}
                                onClick={() => streamNow(stream, result, false)}
                                title="Stream sofort im Tab Abspielen starten, ohne vorher die ganze Datei herunterzuladen"
                              >
                                Sofort abspielen
                              </Button>
                            ) : null}
                            {(stream.directUrl || stream.token) && !stream.sound ? (
                              <Button
                                size="sm"
                                variant="quiet"
                                disabled={busy !== null}
                                onClick={() => streamNow(stream, result, true)}
                                title="Sofort im Player starten und gleichzeitig im Hintergrund herunterladen"
                              >
                                Abspielen & laden
                              </Button>
                            ) : null}
                            <Button
                              size="sm"
                              disabled={busy !== null}
                              onClick={() => void take(stream)}
                              className="shrink-0"
                            >
                              {downloadingStreamId === stream.id
                                ? busy && busy !== stream.label
                                  ? busy
                                  : 'Lädt …'
                                : busy !== null
                                  ? 'Warten …'
                                  : filterAudioOnly
                                    ? targetAudioFormat === 'original' || filePrefs.audioPref === 'untouched'
                                      ? 'Original laden'
                                      : `${targetAudioFormat.toUpperCase()} laden`
                                    : 'Laden'}
                            </Button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                  {rows.length > STREAMS_SHOWN ? (
                    <button
                      type="button"
                      aria-expanded={showAllStreams}
                      onClick={() => setShowAllStreams((open) => !open)}
                      className="press flex items-center gap-[8px] self-start rounded-nav py-[10px] text-small text-ink"
                    >
                      <span aria-hidden className="value">
                        {showAllStreams ? '−' : '+'}
                      </span>
                      {showAllStreams ? 'Weniger Fassungen' : `${rows.length - STREAMS_SHOWN} weitere Fassungen`}
                    </button>
                  ) : null}
                </>
              )
            })()}
          </div>

          {result && !batchEntries ? (
            <div className="mt-[12px] flex flex-wrap items-center justify-end gap-[8px]">
              {canPlan ? (
                <Button size="sm" variant="quiet" disabled={busy !== null} onClick={() => setPlanning('one')}>
                  Später laden …
                </Button>
              ) : null}
              <PowerAfterSelect value={powerAfter} onChange={(next) => { setPowerAfter(next); setPowerPlan(null); finishedRun.current = 0 }} />
            </div>
          ) : null}

          {taken && !busy ? (
            <div className="rise mt-[16px] flex flex-wrap items-center gap-[12px] border-t border-line pt-[12px]" role="status">
              <span aria-hidden className="h-[8px] w-[8px] shrink-0 rounded-pill bg-ink" />
              <p className="min-w-0 flex-1 text-small text-ink">
                <span className="value">{taken.name}</span>{' '}
                {deliveryMode === 'drive_only'
                  ? 'geht nach Google Drive, in „Sondra/Heruntergeladen“.'
                  : deliveryMode === 'drive_and_save'
                    ? 'wurde gespeichert und geht nach Google Drive.'
                    : deliveryMode === 'webdav_only'
                      ? 'wurde an Ihren WebDAV-Ordner gesendet.'
                      : deliveryMode === 'drive_and_webdav'
                        ? 'wurde an WebDAV gesendet und geht nach Google Drive.'
                        : deliveryMode === 'save_only'
                          ? 'wurde direkt als Datei heruntergeladen.'
                          : deliveryMode === 'session_and_save'
                            ? 'wurde gespeichert und ist in der Sitzung bereit.'
                            : 'ist in der Sitzung — '}
                {deliveryMode === 'session_only' ? (
                  <span className="text-muted">oben im Dateimenü, bereit für jedes Werkzeug.</span>
                ) : null}
              </p>
              <Button size="sm" variant="quiet" onClick={() => saveBytes(taken.bytes, taken.name, taken.mime)}>
                {toFolder(deliveryMode) ? 'Nochmals speichern' : 'Auch speichern'}
              </Button>
              {!toDrive(deliveryMode) ? (
                <DriveSaveButton name={taken.name} bytes={taken.bytes} mime={taken.mime} folder="downloads" />
              ) : null}
            </div>
          ) : null}

          {savedAt && !busy ? (
            <p className="rise mt-[16px] flex max-w-none items-start gap-[12px] border-t border-line pt-[12px] text-small text-ink" role="status" data-saved-at>
              <span aria-hidden className="mt-[6px] h-[8px] w-[8px] shrink-0 rounded-pill bg-ink" />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <span className="value">{savedAt.name}</span> — gespeichert: <span className="value">{savedAt.where}</span>
              </span>
            </p>
          ) : null}

          {busy ? (
            <div className="mt-[16px] flex flex-col gap-[8px]">
              <Progress
                value={progressShare(progress)}
                label={
                  busy !== null && busy !== result.streams.find((s) => s.id === downloadingStreamId)?.label
                    ? busy
                    : progress?.fraction !== undefined
                      ? progressLabel(progress)
                      : progress
                      ? [
                          `${formatBytes(progress.loaded)}${progress.total ? ` von ${formatBytes(progress.total)}` : ''}`,
                          progress.bytesPerSecond && progress.bytesPerSecond > 1024
                            ? `${formatBytes(Math.round(progress.bytesPerSecond))}/s`
                            : null,
                          progress.connections && progress.connections > 1
                            ? `${progress.connections} Verbindungen`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : 'Lädt …'
                }
              />
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="press self-start rounded-nav text-small text-ink underline underline-offset-2"
              >
                Abbrechen
              </button>
            </div>
          ) : null}
        </Card>
      ) : null}

      {APP_BRIDGE?.background ? (
        <>
          <PlannedDownloads shut={historyShut} />
          <PlanDialog open={planning !== null} count={plannable.length} inSession={deliveryMode === 'session_only'} onClose={() => setPlanning(null)} onPlan={planIt} />
        </>
      ) : null}

      {batchEntries ? (
        <Card tone="keylime" className="rise">
          <div className="flex flex-wrap items-center justify-between gap-[12px] border-b border-line pb-[12px]">
            <div>
              <h3 className="flex items-center gap-[10px] text-subheading text-ink">
                <ShapeMark shape="cookie7" tint={batchBusy ? "bg-ink" : "bg-panel-mid"} />
                {batchEntries.length === 1 ? '1 Eintrag' : `${batchEntries.length} Einträge`}
              </h3>
              <p className="mt-[2px] text-small text-muted">
                {batchEntries.filter((e) => e.status === 'done').length} von {batchEntries.length} geladen
                {batchEntries.filter((e) => e.status === 'error').length > 0
                  ? ` · ${batchEntries.filter((e) => e.status === 'error').length} fehlgeschlagen`
                  : ''}
                {batchBusy
                  ? ` · ${batchEntries.filter((e) => e.status === 'downloading' || e.status === 'resolving').length} aktiv, ${
                      batchEntries.filter((e) => e.status === 'pending' || e.status === 'ready').length
                    } wartend`
                  : ''}
                {stealthMode !== 'off'
                  ? ` · Dateinamen ${
                      stealthMode === 'standard' ? 'neutral' : stealthMode === 'full_security' ? 'nur aus Zeichen' : 'wie Office-Dateien'
                    }`
                  : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-[8px]">
              <Select
                aria-label="Wie viele gleichzeitig laden"
                value={concurrency}
                disabled={batchBusy}
                onChange={(e) => setConcurrency(Number(e.target.value))}
                className="w-auto! py-[6px]"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} gleichzeitig
                  </option>
                ))}
              </Select>
              <PowerAfterSelect value={powerAfter} onChange={(next) => { setPowerAfter(next); setPowerPlan(null); finishedRun.current = 0 }} />
              {canPlan && !batchBusy && batchEntries.some((e) => e.status !== 'done' && e.status !== 'downloading') ? (
                <Button size="sm" variant="quiet" onClick={() => setPlanning('list')}>
                  Später laden …
                </Button>
              ) : null}
              {batchBusy ? (
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() => {
                    batchAbortRef.current?.abort()
                    abortRef.current?.abort()
                    itemAbortControllers.current.forEach((c) => c.abort())
                    itemAbortControllers.current.clear()
                    setBatchBusy(false)
                  }}
                >
                  Abbrechen
                </Button>
              ) : null}
              <Button
                size="sm"
                disabled={
                  batchBusy ||
                  !batchEntries.some((e) => e.status !== 'done' && e.status !== 'downloading')
                }
                onClick={() => void downloadAllBatch()}
              >
                {batchBusy ? 'Laden läuft …' : 'Alle herunterladen'}
              </Button>
            </div>
          </div>

          {/* Everything already loaded, as one archive under a name of one's
              own — instead of a save prompt per file. */}
          {batchEntries.filter((entry) => entry.taken).length > 1 ? (
            <div className="border-b border-line py-[12px]">
              <ZipSave
                suggestion={batchTitle ?? `downloads-${new Date().toISOString().slice(0, 10)}`}
                label={`${batchEntries.filter((entry) => entry.taken).length} geladene als ZIP speichern`}
                variant="quiet"
                onSave={({ file }) => {
                  const files = uniqueEntryNames(
                    batchEntries.flatMap((entry) => (entry.taken ? [{ name: entry.taken.name, data: entry.taken.bytes }] : [])),
                  )
                  saveBytes(createZip(files), file, 'application/zip')
                  log('holen', `${files.length} Dateien als ${file} gespeichert`)
                }}
              />
            </div>
          ) : null}

          {(() => {
            const groupMap = new Map<
              string,
              { id: string; title: string; items: { entry: BatchItem }[] }
            >()
            batchEntries.forEach((entry) => {
              const gId = entry.groupId || 'default'
              const gTitle =
                entry.groupTitle ||
                (entry.titleHint && !entry.titleHint.startsWith('http')
                  ? entry.titleHint
                  : batchTitle || 'Downloads')
              if (!groupMap.has(gId)) {
                groupMap.set(gId, { id: gId, title: gTitle, items: [] })
              }
              groupMap.get(gId)!.items.push({ entry })
            })

            const groups = Array.from(groupMap.values())
            // A single address is its own group of one; only a real list (a
            // playlist, a season, a file of links) gets a heading. Folding
            // hides what is past the third entry, so the switch for all
            // lists appears only when more than one list has something to fold.
            const lists = groups.filter((group) => group.items.length > 1)
            const foldable = groups.filter((group) => group.items.length > 3).length > 1
            const setAll = (collapsed: boolean) =>
              setCollapsedGroups(Object.fromEntries(groups.map((group) => [group.id, collapsed])))

            return (
              <>
                {lists.length > 1 ? (
                  <div className="flex flex-wrap items-baseline justify-between gap-x-[16px] gap-y-[4px] py-[10px] text-small">
                    <span className="text-muted">Aus {lists.length} Listen</span>
                    {foldable ? (
                      <span className="flex items-center gap-[16px]">
                        <button
                          type="button"
                          onClick={() => setAll(false)}
                          className="press rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
                        >
                          Alle ausklappen
                        </button>
                        <button type="button" onClick={() => setAll(true)} className="press rounded-nav text-muted hover:text-ink">
                          Alle einklappen
                        </button>
                      </span>
                    ) : null}
                  </div>
                ) : null}

                <div className="flex flex-col">
                  {groups.map((group) => {
                    const isCollapsed = collapsedGroups[group.id] ?? group.items.length > 3
                    const doneCount = group.items.filter((i) => i.entry.status === 'done').length
                    const errorCount = group.items.filter((i) => i.entry.status === 'error').length
                    const activeCount = group.items.filter(
                      (i) => i.entry.status === 'downloading' || i.entry.status === 'resolving',
                    ).length
                    const visibleItems = isCollapsed ? group.items.slice(0, 3) : group.items
                    const hidden = group.items.length - visibleItems.length

                    return (
                      <section
                        key={group.id}
                        className={`border-t border-line first:border-t-0 ${group.items.length > 1 ? 'mt-[12px] pt-[12px] first:mt-0' : ''}`}
                      >
                        {/* One list per source: its name, how far it is, and
                            the fold — set like every other heading here. */}
                        {group.items.length > 1 && (groups.length > 1 || group.title !== 'Downloads') ? (
                          <div className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[2px]">
                            <h4 className="min-w-0 truncate text-body font-semibold text-ink">{group.title}</h4>
                            {groups.length > 1 ? (
                              <span className="value shrink-0 text-small text-muted">
                                {doneCount} von {group.items.length} geladen
                                {activeCount > 0 ? ` · ${activeCount} laufen` : ''}
                                {errorCount > 0 ? ` · ${errorCount} mit Fehler` : ''}
                              </span>
                            ) : null}
                          </div>
                        ) : null}

                        {/* Items List */}
                        <ol className="flex flex-col divide-y divide-line">
                          {visibleItems.map(({ entry }) => {
                            const stream =
                              entry.result?.streams.find((s) => s.id === entry.selectedStreamId) ||
                              entry.result?.streams[0]

                            return (
                              <li
                                key={entry.id}
                                className="flex max-w-none flex-col gap-[8px] py-[12px]"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-[8px]">
                                  <div className="min-w-0 flex-1">
                                    {entry.result ? (
                                      <p className="truncate text-body font-medium text-ink">
                                        {stealthMode !== 'off'
                                          ? filenameFor(entry.result, stream || entry.result.streams[0], {
                                              mode: stealthMode,
                                            })
                                          : entry.result.title}
                                      </p>
                                    ) : (
                                      <p className="truncate text-body font-medium text-ink">
                                        {entry.titleHint || entry.url}
                                      </p>
                                    )}
                                    {entry.result && stealthMode === 'off' ? (
                                      <p className="value text-small text-muted">
                                        {[
                                          entry.result.author,
                                          entry.result.durationSeconds
                                            ? formatDuration(entry.result.durationSeconds)
                                            : null,
                                        ]
                                          .filter(Boolean)
                                          .join(' · ')}
                                      </p>
                                    ) : null}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-[8px]">
                                    {entry.status === 'pending' ? (
                                      <>
                                        <span className="value text-small text-muted">Bereit</span><Button size="sm" variant="quiet" disabled={batchBusy} onClick={() => void streamBatchItem(entry.id)} title="Stream sofort ohne vorherigen Download im Player abspielen">Sofort abspielen</Button>
                                        <Button
                                          size="sm"
                                          disabled={batchBusy}
                                          onClick={() => void takeBatchItem(entry.id)}
                                        >
                                          Laden
                                        </Button>
                                      </>
                                    ) : null}

                                    {entry.status === 'resolving' ? (
                                      <div className="flex items-center gap-[8px]">
                                        <span className="value text-small text-muted">Wird gesucht …</span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            resolvingMapRef.current.delete(entry.id)
                                            patchEntry(entry.id, { status: 'pending' })
                                          }}
                                          className="press rounded-nav text-small text-ink underline underline-offset-2"
                                        >
                                          Abbrechen
                                        </button>
                                      </div>
                                    ) : null}

                                    {entry.status === 'ready' && entry.result ? (
                                      <>
                                        {(() => {
                                          const dedupedBatchStreams = groupStreams(
                                            entry.result.streams,
                                            filePrefs.videoPref,
                                            filePrefs.audioPref,
                                          ).flatMap((g) => g.streams.map((s) => ({ group: g, stream: s })))
                                          if (dedupedBatchStreams.length > 1) {
                                            return (
                                              <Select
                                                aria-label="Fassung"
                                                value={entry.selectedStreamId}
                                                disabled={batchBusy}
                                                onChange={(e) => {
                                                  const val = e.target.value
                                                  patchEntry(entry.id, { selectedStreamId: val })
                                                }}
                                                className="w-auto! max-w-[280px] py-[6px]"
                                              >
                                                {dedupedBatchStreams.map(({ group: g, stream: s }) => (
                                                  <option key={s.id} value={s.id}>
                                                    {g.isAudio ? s.label : g.title} ({s.ext.toUpperCase()}
                                                    {s.bytes ? ` · ${formatBytes(s.bytes)}` : ''})
                                                  </option>
                                                ))}
                                              </Select>
                                            )
                                          }
                                          return stream ? (
                                            <span className="value text-small text-muted">
                                              {stream.ext.toUpperCase()}
                                              {stream.bytes ? ` · ${formatBytes(stream.bytes)}` : ''}
                                            </span>
                                          ) : null
                                        })()}

                                        {stream && !stream.sound && (stream.directUrl || stream.token) ? (
                                          <Button
                                            size="sm"
                                            variant="quiet"
                                            disabled={batchBusy}
                                            onClick={() => streamNow(stream, entry.result!, false, entry.id)}
                                            title="Stream sofort ohne vorherigen Download im Player abspielen"
                                          >
                                            Sofort abspielen
                                          </Button>
                                        ) : null}

                                        <Button
                                          size="sm"
                                          disabled={batchBusy}
                                          onClick={() => void takeBatchItem(entry.id)}
                                        >
                                          Laden
                                        </Button>
                                      </>
                                    ) : null}

                                    {entry.status === 'downloading' ? (
                                      <div className="flex items-center gap-[8px]">
                                        <span className="value text-small text-muted">
                                          {entry.progress ? progressLabel(entry.progress) : 'Wird geladen …'}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const c = itemAbortControllers.current.get(entry.id)
                                            c?.abort()
                                            patchEntry(entry.id, { status: 'ready', progress: null })
                                          }}
                                          className="press rounded-nav text-small text-ink underline underline-offset-2"
                                        >
                                          Abbrechen
                                        </button>
                                      </div>
                                    ) : null}

                                    {entry.status === 'done' && entry.taken ? (
                                      <div className="flex flex-wrap items-center gap-[8px]">
                                        <span className="value text-small font-medium text-ink">
                                          {toDrive(deliveryMode)
                                            ? 'Nach Google Drive'
                                            : toWebdav(deliveryMode)
                                              ? 'An WebDAV gesendet'
                                              : deliveryMode === 'save_only'
                                                ? 'Gespeichert'
                                                : 'In der Sitzung'}
                                        </span>
                                        <Button
                                          size="sm"
                                          variant="quiet"
                                          onClick={() =>
                                            saveBytes(entry.taken!.bytes, entry.taken!.name, entry.taken!.mime)
                                          }
                                        >
                                          Speichern
                                        </Button>
                                        {!toDrive(deliveryMode) ? (
                                          <DriveSaveButton
                                            name={entry.taken.name}
                                            bytes={entry.taken.bytes}
                                            mime={entry.taken.mime}
                                            folder="downloads"
                                          />
                                        ) : null}
                                      </div>
                                    ) : null}

                                    {entry.status === 'error' ? (
                                      <Button
                                        size="sm"
                                        variant="quiet"
                                        disabled={batchBusy}
                                        onClick={() => void takeBatchItem(entry.id)}
                                      >
                                        Erneut versuchen
                                      </Button>
                                    ) : null}
                                  </div>
                                </div>

                                {entry.status === 'done' && entry.savedTo ? (
                                  <p className="value max-w-none text-small text-prose [overflow-wrap:anywhere]">● {entry.savedTo}</p>
                                ) : null}

                                {entry.status === 'error' ? (
                                  <p className="flex gap-[8px] text-small leading-[1.5] text-prose">
                                    <span className="font-semibold text-ink" aria-hidden>
                                      !
                                    </span>
                                    {entry.error}
                                  </p>
                                ) : null}

                                {entry.status === 'downloading' && entry.progress ? (
                                  <Progress
                                    value={progressShare(entry.progress)}
                                    label={progressLabel(entry.progress)}
                                  />
                                ) : null}
                              </li>
                            )
                          })}
                        </ol>

                        {group.items.length > 3 ? (
                          <div className="border-t border-line">
                            <button
                              type="button"
                              aria-expanded={!isCollapsed}
                              onClick={() => setCollapsedGroups((prev) => ({ ...prev, [group.id]: !isCollapsed }))}
                              className="press flex items-center gap-[8px] rounded-nav py-[10px] text-left text-small text-ink"
                            >
                              <span aria-hidden className="value">
                                {isCollapsed ? '+' : '−'}
                              </span>
                              {isCollapsed ? `${hidden} weitere zeigen` : 'Auf drei einklappen'}
                            </button>
                          </div>
                        ) : null}
                      </section>
                    )
                  })}
                </div>
              </>
            )
          })()}
        </Card>
      ) : null}

        {/* Always mounted: the service connection and the setup dialog live in
            here, and the tiles beside and the error notice reach them. */}
        <div hidden={!waysOpen}>
          <AdvancedDownloader url={url} />
        </div>

      {/* Download-Verlauf (Historie) */}
      {historyShut ? (
        <div className="flex flex-wrap items-center justify-between gap-[12px] border-b border-line pb-[10px]" data-history-locked>
          <h3 className="flex items-center gap-[10px] text-subheading text-ink">
            <ShapeMark shape="squircle" />
            Zuletzt geladen <span className="text-small font-normal text-prose">gesperrt</span>
          </h3>
          <Button size="sm" variant="quiet" onClick={() => setHistoryAsking(true)}>
            Entsperren …
          </Button>
          <Dialog open={historyAsking} onClose={() => setHistoryAsking(false)} title="Zuletzt geladen" size="md">
            {historyAsking ? <Locked area="downloads" ask /> : null}
          </Dialog>
        </div>
      ) : history.length > 0 ? (
        <section aria-labelledby="download-history" className="flex flex-col">
          <div className="flex flex-wrap items-end justify-between gap-[8px] border-b border-line pb-[10px]">
            <div>
              <h3 id="download-history" className="flex items-center gap-[10px] text-subheading text-ink">
                <ShapeMark shape="squircle" />
                Zuletzt geladen
              </h3>
              <p className="mt-[2px] text-small text-prose">Die letzten {history.length} Adressen, nur auf diesem Gerät.</p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setHistory([])
                try {
                  localStorage.removeItem('sondra:download_history')
                } catch {
                  /* ignore */
                }
              }}
            >
              Verlauf leeren
            </Button>
          </div>
          <div className="flex flex-col divide-y divide-line">
            {history.slice(0, 5).map((item) => (
              <div key={item.id} className="flex flex-col gap-[8px] py-[10px] md:flex-row md:items-center md:gap-[16px]">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-small text-ink" title={item.title}>
                    {item.title}
                  </p>
                  <p className="value truncate text-small text-prose">
                    {[
                      item.author,
                      item.format.toUpperCase(),
                      item.bytes ? formatBytes(item.bytes) : null,
                      new Date(item.timestamp).toLocaleString('de-CH', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-[6px]">
                  <Button
                    size="sm"
                    variant="quiet"
                    onClick={() => {
                      setUrl(item.url)
                      void look(item.url)
                    }}
                  >
                    Wieder nachsehen
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => saveOrUpdateLink(item.url, item.title)}
                    title="Zu „Serien“ hinzufügen"
                  >
                    <BookmarkIcon filled={Boolean(matchingSavedLink(item.url))} />
                    Merken
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      void navigator.clipboard.writeText(item.url)
                    }}
                  >
                    Adresse kopieren
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="download-ways" className="flex flex-col gap-[10px]">
        <h3 id="download-ways" className="flex items-center gap-[10px] text-subheading text-ink">
          <ShapeMark shape="clover" />
          Weitere Wege
        </h3>
        <div className={`grid gap-[8px] ${PHONE_DOWNLOADS ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
          <WayTile
            title="Datei oder Stream"
            shapes={['cookie5', 'burst']}
            icon={<path d="M4 2.5h5l3 3v8H4zM9 2.5v3h3M8 7.5v4M6.3 9.9 8 11.6l1.7-1.7" />}
            hint="Eine Adresse, die direkt auf eine Datei oder eine HLS-Playlist (.m3u8) zeigt. Lädt im Browser, ohne Dienst."
            action={waysOpen ? 'Schliessen' : 'Öffnen'}
            pressed={waysOpen}
            onClick={() => setWaysOpen((open) => !open)}
          />
          {/* The app on the phone does this by itself: nothing to set up, so nothing to offer. */}
          {PHONE_DOWNLOADS ? null : (
            <WayTile
              title="YouTube in voller Auflösung"
              shapes={['clover', 'cookie9']}
              icon={<path d="M2.5 3.5h11v8h-11zM7 5.8v3.4l2.8-1.7zM5.5 13.5h5" />}
              hint={
                IN_DESKTOP_APP
                  ? 'Läuft in dieser App über ihren eigenen Dienst — nichts einzurichten.'
                  : 'Mit der Windows-App oder einer lokalen Brücke: yt-dlp oder cobalt, mit oder ohne Node.js.'
              }
              action="Einrichten"
              onClick={openSetup}
            />
          )}
          <WayTile
            title="Eigener Dienst"
            shapes={['gem', 'flower']}
            icon={<path d="M3 2.5h10V7H3zM3 9h10v4.5H3zM5.4 4.75h.01M5.4 11.25h.01" />}
            hint="Einen Server, einen Docker-Container oder eine Instanz verbinden, deren Adresse Sie haben."
            action="Verbinden"
            onClick={openSetup}
          />
        </div>
        {IN_DESKTOP_APP || PHONE_DOWNLOADS ? null : (
          <p className="text-small leading-[1.5] text-prose">
            YouTube und geschützte Portale sperren Abrufe von Webseiten; voll gehen sie mit der{' '}
            <button type="button" onClick={openGetAppDialog} className="press font-medium text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
              Windows-App
            </button>{' '}
            oder einer Brücke auf Ihrem Rechner.
          </p>
        )}
      </section>
    </div>
    </>
  )
}
