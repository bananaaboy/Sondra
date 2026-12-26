/**
 * The one place that knows how to ask YouTube anything, and a provider.
 *
 * Files whose name starts with an underscore are not routed as functions by
 * Vercel, so this is a plain module rather than an endpoint.
 */

import { allowedTarget, isPrivateHost, isPrivateIp } from './_net.js'
import { getSecret, sign, verify } from './_token.js'
import { runPlayerScript } from './_player-script.js'

// Where the pipe may go, and the sealed addresses it takes: one door for whoever used to find them here.
export { allowedTarget, getSecret, isPrivateHost, isPrivateIp, sign, verify }

/* -------------------------------------------------------------------------- */
/* YouTube                                                                     */
/* -------------------------------------------------------------------------- */

let innertube = null

/**
 * One Innertube session per warm instance.
 *
 * MWEB (Mobile Web) client is used: unlike desktop WEB which restricts high
 * resolutions to SABR, MWEB provides full adaptive formats (4K, 1440p, 1080p,
 * 720p, etc.) and complete audio streams with decipherable playback signatures.
 */
async function youtube() {
  if (innertube) return innertube
  const { Innertube, Platform } = await import('youtubei.js')
  Platform.load({
    ...Platform.shim,
    // In an engine of its own that can only compute (`_player-script.js`), never in Node.
    eval: (data) => runPlayerScript(data.output),
  })
  try {
    innertube = await Innertube.create({ retrieve_player: true, client_type: 'MWEB' })
  } catch {
    try {
      innertube = await Innertube.create({ retrieve_player: true, client_type: 'ANDROID' })
    } catch {
      innertube = await Innertube.create({ retrieve_player: true })
    }
  }
  return innertube
}

const YOUTUBE_HOST = /(?:^|\.)(?:youtube\.com|youtu\.be|youtube-nocookie\.com)$/i

export function youtubeId(raw) {
  let url
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (!YOUTUBE_HOST.test(url.hostname)) return null
  if (url.hostname.endsWith('youtu.be')) return url.pathname.slice(1).split('/')[0] || null
  if (url.pathname.startsWith('/shorts/') || url.pathname.startsWith('/embed/')) {
    return url.pathname.split('/')[2] || null
  }
  return url.searchParams.get('v')
}

const sizeLabel = (format) => {
  const quality = format.quality_label || (format.height ? `${format.height}p` : null)
  if (format.has_video && format.has_audio) {
    return `${quality ?? 'Video'} mit Ton`
  }
  if (format.has_video) {
    const fps = format.fps && format.fps > 30 ? ` · ${format.fps} fps` : ''
    return `${quality ?? 'Video'}${fps}`
  }
  const bitrate = format.bitrate ? ` · ${Math.round(format.bitrate / 1000)} kbit/s` : ''
  return `Nur Ton${bitrate}`
}

/**
 * What YouTube will actually hand over to a server.
 *
 * Far less than it looks like from a browser, and the reason is worth writing
 * down: the high-resolution streams are served over SABR, a negotiated
 * protocol with no plain URL to fetch. They come back from the API with no
 * address at all — not a signed one, not an encrypted one — so there is
 * nothing for a proxy to pass on, with or without a PoToken (measured: minting
 * a valid one changes none of it). What is left is the progressive stream,
 * picture and sound already in one file, which tops out at 360p and which some
 * videos do not offer either.
 *
 * So this returns whatever really carries a URL and says plainly what it is.
 * The full-quality path is yt-dlp on the visitor's own machine, and the panel
 * offers it right next to this.
 */
/**
 * Deciphered addresses, per warm instance.
 *
 * A googlevideo address is bound to the IP that asked for it (`ip` is in its
 * `sparams`). On a serverless platform the call that resolves and the calls
 * that stream are separate invocations, often on separate machines with
 * separate egress addresses — and YouTube answers such a mismatched request
 * with 403. So a token carries the video and the itag, and whichever instance
 * streams looks the address up itself. This map saves it doing that for every
 * 4-MB chunk; it lives exactly as long as the instance, and therefore as long
 * as the IP the addresses in it belong to.
 */
const deciphered = new Map()
const DECIPHERED_TTL_MS = 60 * 60 * 1000

async function decipheredUrl(yt, format) {
  try {
    return (await format.decipher(yt.session.player)) || null
  } catch {
    // SABR-only, or a signature this player script cannot solve. Either way
    // there is no address, so there is nothing to offer.
    return null
  }
}

/**
 * The address of one YouTube stream, valid for this instance's IP.
 *
 * `fresh` skips the cache — for when the cached address was just refused.
 */
export async function youtubeStreamUrl(id, itag, { fresh = false } = {}) {
  const key = `${id}:${itag}`
  const cached = deciphered.get(key)
  if (!fresh && cached && Date.now() - cached.at < DECIPHERED_TTL_MS) return cached.url

  const yt = await youtube()
  const info = await yt.getBasicInfo(id)
  const data = info.streaming_data
  const format = [...(data?.formats ?? []), ...(data?.adaptive_formats ?? [])].find(
    (candidate) => String(candidate.itag) === String(itag),
  )
  const url = format ? await decipheredUrl(yt, format) : null
  if (url) deciphered.set(key, { url, at: Date.now() })
  else deciphered.delete(key)
  return url
}

export async function resolveYoutube(id) {
  const yt = await youtube()
  const info = await yt.getBasicInfo(id)

  const status = info.playability_status?.status
  if (status && status !== 'OK') {
    const reason = info.playability_status?.reason || ''
    throw Object.assign(new Error(reason || 'Das Video ist nicht abspielbar.'), {
      code: status === 'LOGIN_REQUIRED' ? 'youtube.signin' : 'youtube.unplayable',
    })
  }

  const data = info.streaming_data
  const all = [...(data?.formats ?? []), ...(data?.adaptive_formats ?? [])]

  const streams = []
  for (const format of all) {
    const url = await decipheredUrl(yt, format)
    if (!url) continue
    // If the stream calls land on this same instance, they need not ask again.
    deciphered.set(`${id}:${format.itag}`, { url, at: Date.now() })
    streams.push({
      id: String(format.itag),
      label: sizeLabel(format),
      hasVideo: Boolean(format.has_video),
      hasAudio: Boolean(format.has_audio),
      width: format.width ?? null,
      height: format.height ?? null,
      ext: format.mime_type?.includes('webm') ? 'webm' : format.has_video ? 'mp4' : 'm4a',
      mime: format.mime_type?.split(';')[0] ?? 'application/octet-stream',
      bytes: format.content_length ? Number(format.content_length) : null,
      // `u` stays in for the direct path; `yt` and `itag` let the streaming
      // instance fetch an address bound to its own IP (see above).
      token: sign(url, { yt: id, itag: String(format.itag) }),
    })
  }

  // Highest resolution video first (with mp4 preferred over webm at same resolution), then audio
  streams.sort((a, b) => {
    if (a.hasVideo && b.hasVideo) {
      if ((b.height ?? 0) !== (a.height ?? 0)) return (b.height ?? 0) - (a.height ?? 0)
      const aComplete = Number(a.hasAudio)
      const bComplete = Number(b.hasAudio)
      if (bComplete !== aComplete) return bComplete - aComplete
      const aMp4 = a.ext === 'mp4' ? 1 : 0
      const bMp4 = b.ext === 'mp4' ? 1 : 0
      return bMp4 - aMp4
    }
    if (a.hasVideo !== b.hasVideo) return a.hasVideo ? -1 : 1
    return (b.bytes ?? 0) - (a.bytes ?? 0)
  })

  return {
    kind: 'youtube',
    title: info.basic_info?.title ?? 'Video',
    author: info.basic_info?.author ?? null,
    durationSeconds: info.basic_info?.duration ?? null,
    thumbnail: info.basic_info?.thumbnail?.[0]?.url ?? null,
    streams,
  }
}

/* -------------------------------------------------------------------------- */
/* A provider, when the deployment has one                                     */
/* -------------------------------------------------------------------------- */

/**
 * The way past what YouTube hands a bare server.
 *
 * Measured, and the measurement is why this exists: asked directly, YouTube
 * gives a server the progressive stream and nothing else — picture and sound
 * in one file, 360p, and for some videos not even that. Everything above it
 * runs over SABR and has no address to fetch. A provider is a service that has
 * already solved that (its own extractors, its own addresses, residential
 * egress), and it also speaks to the fifty other portals this file never will.
 *
 * It is deliberately *not* hard-coded. Baking in a stranger's instance would
 * send every address a visitor types to a third party they never chose, and it
 * would rot the day that instance goes down. So the deployment names one:
 *
 *   SONDRA_PROVIDER_URL   a cobalt-compatible endpoint
 *   SONDRA_PROVIDER_KEY   its Api-Key, if it wants one
 *
 * With one set it is tried first and answers most things at full resolution.
 * Without one, everything still works — just within the limits above, and the
 * panel says which of the two answered.
 */
const PROVIDER = (process.env.SONDRA_PROVIDER_URL || '').trim().replace(/\/$/, '')
const PROVIDER_KEY = (process.env.SONDRA_PROVIDER_KEY || '').trim()

export function hasProvider() {
  return PROVIDER.length > 0
}

const QUALITY_LABEL = {
  audio: 'Nur Ton',
  mute: 'Video ohne Ton',
  auto: 'Video mit Ton',
}

/** Turns one cobalt item into the shape the browser already understands. */
function providerStream(url, filename, mode) {
  const ext = (filename?.split('.').pop() || (mode === 'audio' ? 'mp3' : 'mp4')).toLowerCase()
  const video = mode !== 'audio'
  return {
    id: `provider-${mode}`,
    label: QUALITY_LABEL[mode] ?? 'Datei',
    hasVideo: video,
    hasAudio: mode !== 'mute',
    width: null,
    height: null,
    ext,
    mime: video ? `video/${ext === 'webm' ? 'webm' : 'mp4'}` : `audio/${ext === 'mp3' ? 'mpeg' : ext}`,
    bytes: null,
    token: sign(url),
  }
}

/**
 * Asks the provider once per download mode.
 *
 * Three small requests rather than one, because cobalt answers a single mode
 * per call and "the video" and "just the sound" are the two things people
 * actually want — offering only one of them would mean going somewhere else
 * for the other.
 */
export async function resolveViaProvider(target, signal) {
  if (!PROVIDER) return null

  const headers = {
    'content-type': 'application/json',
    accept: 'application/json',
  }
  if (PROVIDER_KEY) headers.authorization = `Api-Key ${PROVIDER_KEY}`

  const streams = []
  let filename = null
  let failure = null

  for (const mode of ['auto', 'audio']) {
    let answer
    try {
      const response = await fetch(PROVIDER, {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify({
          url: target,
          videoQuality: '1080',
          audioFormat: 'mp3',
          downloadMode: mode,
          filenameStyle: 'basic',
          disableMetadata: true,
        }),
      })
      answer = await response.json()
    } catch (cause) {
      failure = String(cause?.message ?? cause)
      continue
    }

    if (answer?.status === 'tunnel' || answer?.status === 'redirect') {
      filename = filename ?? answer.filename ?? null
      streams.push(providerStream(answer.url, answer.filename, mode))
    } else if (answer?.status === 'picker' && Array.isArray(answer.picker)) {
      // A gallery or a post with several attachments: every item is offered.
      for (const [index, item] of answer.picker.entries()) {
        if (!item?.url) continue
        const stream = providerStream(item.url, item.url.split('/').pop(), item.type === 'photo' ? 'mute' : mode)
        streams.push({ ...stream, id: `provider-${mode}-${index}`, label: `${stream.label} ${index + 1}` })
      }
    } else if (answer?.status === 'error') {
      failure = answer?.error?.code ?? 'error.api'
    }
  }

  if (streams.length === 0) {
    return failure ? { error: failure } : null
  }

  return {
    kind: 'provider',
    title: (filename ?? 'Download').replace(/\.[^.]+$/, ''),
    author: new URL(target).hostname,
    durationSeconds: null,
    thumbnail: null,
    streams,
  }
}
