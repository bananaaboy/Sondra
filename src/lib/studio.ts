/**
 * The one part of Sondra that is not local.
 *
 * Everything else here happens in the tab: files are read with the File API,
 * decoded by the browser, and processed by FFmpeg compiled to WebAssembly.
 * Nothing is uploaded, ever. Fetching a video from an address is the one thing
 * a browser is not allowed to do — a foreign server does not send the CORS
 * header that would permit it, and YouTube in particular does not send
 * anything at all — so that single step goes through a small service that
 * belongs to this site.
 *
 * What the service sees: the address you paste, and the fact that bytes were
 * fetched. What it keeps: nothing. What it never receives: any file of yours.
 *
 * The panel says all of this in plain German before anything is sent, because
 * a tool that claims to be local and quietly makes a network call is worse
 * than one that never claimed it.
 *
 * ## Three routes, in order
 *
 * A configured provider first — it reaches full resolution and the portals
 * nothing here has an extractor for. Then YouTube asked directly, which on a
 * server yields only the progressive stream (picture and sound together, as a
 * rule 360p). Then any address that already points straight at a media file.
 * The answer names which one it was, because "360p" and "1080p" are not a
 * detail and neither is which company saw the address.
 *
 * ## Why in chunks
 *
 * The service runs as a serverless function with a time limit of a minute or
 * so. A long video would never finish inside one call, so it is fetched a few
 * megabytes at a time, each chunk a separate short request with its own Range
 * header, and reassembled here. That also makes progress exact and cancelling
 * instant.
 */

import { fetchHlsStream, fetchMedia } from './download'
import { loadFfmpeg, runFfmpeg } from './ffmpegClient'
import { sanitizeFilename, withExtension } from './format'
import {
  DEFAULT_SERVICE,
  findLocalInstance,
  localJobArgs,
  localJobExtension,
  resolveMedia,
  type LocalJob,
  type ServiceItem,
  type ServiceSettings,
} from './service'
import { isHlsStream, withSound } from './streamSound'
import { serviceConnection, setServiceConnection } from './serviceState'

export { isHlsStream }

export interface StudioStream {
  id: string
  label: string
  hasVideo: boolean
  hasAudio: boolean
  width: number | null
  height: number | null
  ext: string
  mime: string
  /** Total size when the source declares it, otherwise null. */
  bytes: number | null
  /** Signed, short-lived permission for the proxy to fetch this one address. */
  token: string
  /**
   * An address the browser may fetch itself, when one answered directly.
   *
   * A connected service hands back a tunnel of its own with the CORS header
   * that allows it, so that one needs no proxy and no token. Exactly one of
   * the two is ever set.
   */
  directUrl?: string | null
  /**
   * Parts that still have to be put together here.
   *
   * A service that keeps picture and sound apart — which is everything above
   * 360p on YouTube — hands over the pieces and expects the client to combine
   * them. FFmpeg is already in this tab, so that happens here and the service
   * never sees the finished file.
   */
  job?: LocalJob | null
  /**
   * The address is an HLS playlist, not a file: its segments are fetched and
   * put together here. Older answers say so only through the MIME type.
   */
  isHls?: boolean
  /** The sound for a picture that comes without: fetched after it and joined here (`withSound`). */
  sound?: StudioStream
  /** The picture alone, as it was before `sound` came to it. */
  picture?: StudioStream
}

export interface StudioResult {
  /** Which of the routes answered — the panel says so out loud. */
  source?: 'provider' | 'youtube' | 'direct' | 'service' | 'aniworld'
  kind: 'youtube' | 'direct' | 'provider'
  title: string
  author: string | null
  durationSeconds: number | null
  thumbnail: string | null
  streams: StudioStream[]
  isPlaylist?: false
  availableLanguages?: { key: number; code: string; label: string }[]
  currentLanguage?: string
  /** AniWorld's key for the version that came: 1 German dub, 2 English sub, 3 German sub. */
  currentLangKey?: number
}

export interface StudioPlaylistItem {
  title: string
  url: string
  episodeNumber?: number
  seasonNumber?: number
}

export interface StudioPlaylist {
  isPlaylist: true
  kind: 'playlist'
  title: string
  author: string | null
  items: StudioPlaylistItem[]
}

export type StudioResolveResult = StudioResult | StudioPlaylist

export class StudioError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'StudioError'
    this.code = code
  }
}

/** Four megabytes: big enough that the per-request overhead disappears, small
 *  enough that a chunk always finishes well inside the function's time limit. */
const CHUNK = 4 * 1024 * 1024

/**
 * Puts a `local-processing` job together and hands back the finished bytes.
 *
 * Lifted out of the options section so the one address field can finish such a
 * job too. Before this it could not, and that was the whole of the complaint:
 * with a bridge connected, „Nachsehen" asked it, got parts back instead of a
 * file, quietly fell through to this site's own endpoint and answered 360p —
 * or nothing. The better answer was one button further down, and nothing on
 * screen said so.
 */
export async function finishLocalJob(
  job: LocalJob,
  options: {
    onProgress?: (progress: StreamProgress) => void
    onNote?: (note: string) => void
    signal?: AbortSignal
  } = {},
): Promise<{ bytes: Uint8Array; name: string; mime: string }> {
  const { onProgress, onNote, signal } = options
  const inputs: Record<string, Uint8Array> = {}
  const names: string[] = []
  // The core comes down while the parts do, not after them: its 30 MB were
  // otherwise a wait of their own at the very end.
  void loadFfmpeg().catch(() => undefined)

  // The parts count into one figure: reported each from zero, the bar ran
  // full for the picture and then started over for the sound. A total is
  // only claimed for the last part, when nothing unknown comes after it.
  let before = 0
  let sound: Uint8Array | null = null
  for (const [index, tunnel] of job.tunnels.entries()) {
    onNote?.(`Teil ${index + 1} von ${job.tunnels.length} wird geholt`)
    const last = index === job.tunnels.length - 1
    const report = (loaded: number, total: number | null) =>
      onProgress?.({ loaded: before + loaded, total: last && total !== null ? before + total : null })
    let bytes: Uint8Array
    if (job.isHls) {
      // Usually a playlist whose segments follow; from the yt-dlp bridge, the
      // assembled media itself. `fetchHlsStream` tells the two apart — and
      // brings the sound along where the stream keeps it in a track of its own.
      // Taken for the picture alone, such a video came without sound (to 1.3.8).
      const stream = await fetchHlsStream(tunnel, (loaded) => report(loaded, null), signal)
      bytes = stream.video
      if (stream.audio && job.type === 'audio') bytes = stream.audio
      else if (stream.audio && job.tunnels.length === 1 && job.type !== 'mute' && job.type !== 'gif') sound = stream.audio
    } else {
      bytes = (await fetchMedia(tunnel, (p) => report(p.receivedBytes, p.totalBytes), signal)).bytes
    }
    before += bytes.byteLength
    const name = `part${index}`
    inputs[name] = bytes
    names.push(name)
  }
  if (sound) {
    inputs.sound = sound
    names.push('sound')
  }

  onNote?.('Wird lokal zusammengefügt')
  await loadFfmpeg()

  const extension = localJobExtension(job)
  const outputName = `out.${extension}`
  const { files } = await runFfmpeg({
    input: inputs,
    output: [outputName],
    args: localJobArgs(job, names, outputName),
    signal,
    // The parts were fetched for this merge only.
    consumeInput: true,
  })
  const bytes = files[outputName]

  // FFmpeg writes a container header before it knows the streams are unusable,
  // so a failed merge leaves a file of a few bytes behind. Offering that for
  // saving is worse than saying plainly that nothing came through.
  if (!bytes || bytes.byteLength < 1024) {
    throw new StudioError(
      'merge',
      `Das Zusammenfügen ergab nur ${bytes?.byteLength ?? 0} Bytes — die Teile vom Dienst waren ` +
        'unbrauchbar. Meist hilft eine andere Qualität oder ein erneuter Versuch in ein paar Minuten.',
    )
  }

  return {
    bytes,
    name: sanitizeFilename(withExtension(job.filename, extension)),
    mime: job.mimeType,
  }
}

/** What a file's extension says it is, for answers that only name the file. */
const MIME_BY_EXTENSION: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  opus: 'audio/ogg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  wav: 'audio/wav',
  flac: 'audio/flac',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
}

/** A service answer, in the shape the panel already knows how to show. */
function fromServiceItems(items: ServiceItem[], fallbackTitle: string): StudioResult {
  return {
    kind: 'provider',
    source: 'service',
    title: items.length === 1 ? items[0].filename || fallbackTitle : fallbackTitle,
    author: null,
    durationSeconds: null,
    thumbnail: null,
    streams: items.map((item, index) => ({
      id: `dienst-${index}`,
      label: item.filename || `Datei ${index + 1}`,
      hasVideo: item.kind === 'video' || item.kind === 'gif',
      hasAudio: item.kind === 'video' || item.kind === 'audio',
      width: null,
      height: null,
      ext: item.filename.includes('.')
        ? (item.filename.split('.').pop() ?? 'bin').toLowerCase()
        : 'bin',
      // Typed by its name: as octet-stream a loaded video sat in the session
      // as a „Datei" the player and the tools did not take for one.
      mime:
        MIME_BY_EXTENSION[item.filename.split('.').pop()?.toLowerCase() ?? ''] ??
        (item.kind === 'audio' ? 'audio/mp4' : item.kind === 'photo' ? 'image/jpeg' : 'application/octet-stream'),
      bytes: null,
      token: '',
      directUrl: item.url,
    })),
  }
}

/**
 * One address in, whatever can be had out.
 *
 * The two halves of this panel used to be strangers: the field at the top
 * asked this site's own endpoint, and the visitor's own connected service was
 * only reachable from the section underneath, with its own field and its own
 * button. Someone who had wired up a service still had to know which of the
 * two boxes to paste into.
 *
 * So the routes are tried here instead of being chosen by hand: the connected
 * service first, because somebody who set one up meant it to be used and it
 * reaches furthest, then this site's endpoint, which cascades on its own
 * (provider, then YouTube, then a plain file address).
 *
 * An address that leads to several things — a post with four images, a video
 * and its audio — comes back as several streams rather than a decision the
 * panel has to make on the visitor's behalf. Showing them is what the panel
 * already did for YouTube's formats, so it costs nothing here.
 */
/**
 * The choices made in the service settings — mode, quality, audio format.
 *
 * The address field is now the only way to load through a connected service,
 * so it has to honour them; the separate button that used to was the only
 * thing that did.
 */
function storedServiceChoices(): Partial<ServiceSettings> {
  try {
    const raw = localStorage.getItem('sondra:service') ?? localStorage.getItem('lizge:service')
    if (!raw) return {}
    const { downloadMode, videoQuality, audioFormat } = JSON.parse(raw) as Partial<ServiceSettings>
    return {
      ...(downloadMode ? { downloadMode } : {}),
      ...(videoQuality ? { videoQuality } : {}),
      ...(audioFormat ? { audioFormat } : {}),
    }
  } catch {
    return {}
  }
}

export async function resolveViaService(
  url: string,
  signal?: AbortSignal,
  extra?: { language?: string; languagePriority?: string[] },
): Promise<StudioResolveResult> {
  let connected = serviceConnection()
  if (
    connected.enabled &&
    !connected.endpoint &&
    typeof window !== 'undefined' &&
    /^(?:localhost|127\.0\.0\.1|\[::1\])$/i.test(window.location.hostname)
  ) {
    try {
      const found = await findLocalInstance(['http://localhost:9000', 'http://127.0.0.1:9000'], signal)
      if (found) {
        setServiceConnection({ endpoint: found.endpoint, info: found.info, searching: false })
        connected = serviceConnection()
      }
    } catch {
      // fall through to built-in endpoint
    }
  }
  if (connected.endpoint) {
    try {
      const outcome = await resolveMedia(
        url,
        { ...DEFAULT_SERVICE, ...storedServiceChoices(), endpoint: connected.endpoint },
        connected.apiKey,
        signal,
        extra,
      )
      if (outcome.kind === 'playlist') {
        return {
          isPlaylist: true,
          kind: 'playlist',
          title: outcome.title,
          author: outcome.author,
          items: outcome.items,
        }
      }
      if (outcome.kind === 'file') return fromServiceItems([outcome.item], url)
      if (outcome.kind === 'picker') return fromServiceItems(outcome.items, 'Mehrere Dateien')
      if (outcome.kind === 'local') {
        const job = outcome.job
        const ext = localJobExtension(job)
        return {
          kind: 'provider',
          source: 'service',
          title: job.filename,
          author: null,
          durationSeconds: null,
          thumbnail: null,
          streams: [
            {
              id: 'dienst-lokal',
              label: 'Volle Auflösung — wird hier zusammengefügt',
              hasVideo: job.type !== 'audio',
              hasAudio: job.type !== 'mute',
              width: null,
              height: null,
              ext,
              mime: job.mimeType,
              bytes: null,
              token: '',
              job,
            },
          ],
        }
      }
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') throw cause
      // A service that cannot answer is not the end of the road: this site's
      // own endpoint may still know the address.
    }
  }

  let response: Response
  try {
    response = await fetch('/api/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url,
        ...(extra?.language ? { language: extra.language } : {}),
        ...(extra?.languagePriority?.length ? { languagePriority: extra.languagePriority } : {}),
      }),
      signal,
    })
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause
    throw new StudioError(
      'offline',
      'Der Dienst war nicht erreichbar. Läuft die Seite gerade lokal aus dem Dateisystem, gibt es ' +
        'ihn nicht — dann hilft nur der Weg über das eigene Gerät.',
    )
  }

  const data = (await response.json().catch(() => null)) as
    | (StudioResolveResult & { error?: string; message?: string; status?: string })
    | null
  if (!response.ok || !data) {
    throw new StudioError(
      data?.error ?? String(response.status),
      data?.message ?? `Der Dienst antwortete mit ${response.status}.`,
    )
  }
  if ((data as any).status === 'playlist' || data.isPlaylist) {
    return {
      isPlaylist: true,
      kind: 'playlist',
      title: data.title || 'Playlist',
      author: data.author || null,
      items: (data as any).items || [],
    }
  }
  return Array.isArray(data.streams) ? withSound(data) : data
}

export interface StreamProgress {
  /** Bytes fetched so far. */
  loaded: number
  /** Total, once it is known. */
  total: number | null
}

/**
 * Fetches one stream through the proxy and hands back the bytes.
 *
 * The first request doubles as the question "how big is this": the
 * `Content-Range` header on a partial response carries the total, which is how
 * the progress bar gets a denominator even when the resolver could not say.
 */
export async function downloadStream(
  stream: StudioStream,
  options: { onProgress?: (progress: StreamProgress) => void; signal?: AbortSignal } = {},
): Promise<Uint8Array> {
  const { onProgress, signal } = options

  // A service tunnel is fetched straight from the browser: it sent the header
  // that permits it, and routing it through this site's proxy would add a hop
  // that serves nobody.
  if (stream.job) {
    const done = await finishLocalJob(stream.job, { onProgress, signal })
    return done.bytes
  }

  if (stream.sound && stream.picture) {
    void loadFfmpeg().catch(() => undefined)
    let before = 0
    const report = (p: StreamProgress) => onProgress?.({ loaded: before + p.loaded, total: stream.bytes })
    const picture = await downloadStream(stream.picture, { onProgress: report, signal })
    before = picture.byteLength
    const sound = await downloadStream(stream.sound, { onProgress: report, signal })
    await loadFfmpeg()
    const output = `out.${stream.ext}`
    const { files } = await runFfmpeg({
      input: { picture, sound },
      output: [output],
      args: ['-i', 'picture', '-i', 'sound', '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', output],
      signal,
      consumeInput: true,
    })
    const bytes = files[output]
    if (!bytes || bytes.byteLength < 1024) throw new StudioError('merge', 'Bild und Ton liessen sich nicht zusammenfügen. Meist hilft eine andere Qualität.')
    return bytes
  }

  if (stream.directUrl && isHlsStream(stream)) return downloadHls(stream.directUrl, onProgress, signal)

  if (stream.directUrl) {
    const media = await fetchMedia(
      stream.directUrl,
      // The two halves of the app count progress with different words; this is
      // the whole of the translation between them.
      (p) => onProgress?.({ loaded: p.receivedBytes, total: p.totalBytes }),
      signal,
    )
    return media.bytes
  }

  const proxied = `/api/stream?t=${encodeURIComponent(stream.token)}`
  if (isHlsStream(stream)) return downloadHls(proxied, onProgress, signal)

  const parts: Uint8Array[] = []
  let loaded = 0
  let total = stream.bytes

  // The next request starts where the last one really ended. Stepping by a
  // fixed four megabytes and stopping at the first short answer cut a file off
  // without a word wherever a host hands out smaller ranges than asked for.
  for (let offset = 0; total === null || offset < total; ) {
    const end = offset + CHUNK - 1
    let response: Response | null = null
    let fetchAttempts = 0
    while (fetchAttempts < 3) {
      try {
        response = await fetch(proxied, {
          headers: { range: `bytes=${offset}-${end}` },
          signal,
        })
        break
      } catch (err) {
        if (signal?.aborted) throw err
        fetchAttempts++
        if (fetchAttempts >= 3) throw err
        await new Promise((r) => setTimeout(r, 800 * fetchAttempts))
      }
    }
    if (!response) break

    if (response.status === 403) {
      throw new StudioError('expired', 'Der Link ist abgelaufen. Bitte die Adresse noch einmal suchen.')
    }
    if (response.status === 416 && total === null && offset > 0) break
    if (!response.ok) {
      const detail = (await response.json().catch(() => null)) as { message?: string } | null
      throw new StudioError('upstream', detail?.message ?? `Der Dienst antwortete mit ${response.status}.`)
    }

    const buffer = new Uint8Array(await response.arrayBuffer())
    const range = response.headers.get('content-range')?.match(/bytes\s+(\d+)-(\d+)\/(\d+|\*)/i)
    if (range && total === null && range[3] !== '*') {
      const declared = Number(range[3])
      if (Number.isFinite(declared) && declared > 0) total = declared
    }

    // A server that ignored the Range header sent the whole thing in one go;
    // whatever came before is the same bytes again.
    if (response.status !== 206) {
      parts.length = 0
      parts.push(buffer)
      loaded = buffer.byteLength
      onProgress?.({ loaded, total: total ?? loaded })
      break
    }

    parts.push(buffer)
    loaded += buffer.byteLength
    onProgress?.({ loaded, total })

    if (buffer.byteLength === 0) break
    offset = range ? Number(range[2]) + 1 : offset + buffer.byteLength
    // Without a total, an answer shorter than asked for is the end.
    if (total === null && buffer.byteLength < CHUNK) break
  }

  // An empty answer must not become an empty file in the session.
  if (loaded < 1024) {
    throw new StudioError(
      'empty',
      loaded === 0
        ? 'Die Quelle hat mit „in Ordnung“ geantwortet und dann nichts geschickt. Meist hilft ein zweiter Versuch oder eine andere Qualität.'
        : `Von der Quelle kamen nur ${loaded} Bytes — das ist keine abspielbare Datei.`,
    )
  }

  const whole = new Uint8Array(loaded)
  let at = 0
  for (const part of parts) {
    whole.set(part, at)
    at += part.byteLength
  }
  return whole
}

/**
 * An HLS stream through this site's service, as one MP4.
 *
 * The service hands the playlist back with every segment address signed for
 * it (`api/stream.js`); the segments come one request each, and FFmpeg copies
 * them — and the sound, where the master keeps it apart — into an ordinary
 * MP4. Before this the playlist's text itself was saved, as „video.mp4".
 */
async function downloadHls(
  address: string,
  onProgress: ((progress: StreamProgress) => void) | undefined,
  signal: AbortSignal | undefined,
): Promise<Uint8Array> {
  const absolute = new URL(address, globalThis.location?.href ?? 'http://localhost/').href
  void loadFfmpeg().catch(() => undefined)
  const { video, audio } = await fetchHlsStream(absolute, (loaded) => onProgress?.({ loaded, total: null }), signal)

  await loadFfmpeg()
  const input: Record<string, Uint8Array> = { 'video.ts': video }
  if (audio) input['audio.ts'] = audio
  const args = audio
    ? ['-i', 'video.ts', '-i', 'audio.ts', '-map', '0:v:0?', '-map', '1:a:0', '-c', 'copy', '-dn', '-sn', 'out.mp4']
    : ['-i', 'video.ts', '-map', '0:v:0?', '-map', '0:a:0?', '-c', 'copy', '-dn', '-sn', 'out.mp4']
  const { files } = await runFfmpeg({ input, output: ['out.mp4'], args, signal, consumeInput: true })
  const bytes = files['out.mp4']
  if (!bytes || bytes.byteLength < 1024) {
    throw new StudioError(
      'merge',
      'Die Teile des Streams liessen sich nicht zu einer Datei zusammenfügen. Meist hilft ein ' +
        'erneuter Versuch; bleibt es dabei, ist der Stream in einem Format, das FFmpeg hier nicht kennt.',
    )
  }
  return bytes
}

export type StealthMode = 'off' | 'standard' | 'full_security' | 'teams_office'

/** A filename that survives every filesystem, from a video title. */
export function filenameFor(
  result: StudioResult,
  stream: StudioStream,
  options: { mode?: StealthMode; anonymize?: boolean } = {},
): string {
  const mode = options.mode ?? (options.anonymize ? 'standard' : 'off')
  const ext = (stream.ext || 'mp4').toLowerCase()

  if (mode !== 'off') {
    let hash = 0
    const str = `${result.title}:${stream.id}`
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0
    }
    const posHash = Math.abs(hash)
    const hex8 = posHash.toString(16).padStart(8, '0')

    if (mode === 'standard') {
      return `media_${hex8}.${ext}`
    }

    if (mode === 'full_security') {
      const secondHash = Math.abs((posHash * 1664525 + 1013904223) | 0).toString(16).padStart(8, '0')
      const fullCode = `${hex8}${secondHash}`.slice(0, 12)
      return `${fullCode}.${ext}`
    }

    if (mode === 'teams_office') {
      const today = new Date().toISOString().slice(0, 10)
      const code = hex8.slice(0, 4).toUpperCase()
      const isAudio = ext === 'mp3' || ext === 'wav' || ext === 'm4a' || ext === 'flac' || ext === 'aac' || ext === 'ogg'

      const videoTemplates = [
        `Teams_Meeting_Aufzeichnung_${today}_${code}`,
        `Meeting_Recording_${today}_${code}`,
        `Teams_Projektbesprechung_${today}_${code}`,
        `Schulung_Aufzeichnung_${today}_${code}`,
        `Teams_Review_Meeting_${today}_${code}`,
        `Besprechung_Q4_Aufzeichnung_${today}_${code}`,
      ]

      const audioTemplates = [
        `Teams_Meeting_Audio_${today}_${code}`,
        `Besprechungsnotiz_Audio_${today}_${code}`,
        `Teams_Call_Aufzeichnung_${today}_${code}`,
        `Diktat_Audioexport_${today}_${code}`,
        `Teams_Voice_Recording_${today}_${code}`,
      ]

      const templates = isAudio ? audioTemplates : videoTemplates
      const picked = templates[posHash % templates.length]
      return `${picked}.${ext}`
    }
  }

  const stem =
    result.title
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'download'
  return stem.toLowerCase().endsWith(`.${ext}`) ? stem : `${stem}.${ext}`
}
