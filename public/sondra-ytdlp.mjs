/**
 * Sondra über yt-dlp, mit einem Befehl.
 *
 * yt-dlp ist ein Befehl, kein Dienst: es hat keine Schnittstelle, die eine
 * Webseite ansprechen könnte, und eine Webseite darf auch kein Programm auf
 * Ihrem Rechner starten. Dieses Skript ist das fehlende Stück dazwischen. Es
 * spricht nach außen genau das Protokoll, das Sondra ohnehin schon kann, und
 * ruft nach innen yt-dlp auf.
 *
 * Zusammengefügt wird nichts hier: Bild- und Tonspur gehen getrennt an Sondra,
 * und dort setzt das eingebaute FFmpeg sie zusammen. Deshalb braucht dieser Weg
 * kein ffmpeg auf Ihrem Rechner — nur die eine yt-dlp-Datei.
 *
 * Nichts wird gespeichert, nichts protokolliert, und beide Ports hören nur auf
 * der Loopback-Schnittstelle.
 *
 *   node sondra-ytdlp.mjs https://ihre-seite.example
 */

import http from 'node:http'
import https from 'node:https'
import { Readable } from 'node:stream'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import tls from 'node:tls'
import { randomUUID, createDecipheriv } from 'node:crypto'

const argv = process.argv.slice(2)
const SITE = (argv.find((value) => value.startsWith('http')) ?? '').replace(/\/$/, '')
const SERVICE_PORT = Number(process.env.SONDRA_SERVICE_PORT ?? 9000)
const PAGE_PORT = Number(process.env.SONDRA_PAGE_PORT ?? 8787)
/** Die Fassung dieser Datei; Sondra sagt Bescheid, wenn noch eine von vorher läuft. */
const BRIDGE = '1.3.13'

/** Die Zertifikatsstellen von Node und die des Systems; null lässt die Vorgabe. */
const AUTHORITIES = (() => {
  try {
    const system = typeof tls.getCACertificates === 'function' ? tls.getCACertificates('system') : []
    return system.length > 0 ? [...tls.rootCertificates, ...system] : null
  } catch {
    return null
  }
})()

/** yt-dlp prüft jedes Zertifikat; kennt seine eigene Liste die Stelle nicht, gilt die des Systems. Nie ohne Prüfung. */
let systemAuthorities = false
const CERTIFICATE = /certificate[_ ]verify[_ ]failed|unable to get local issuer|self[- ]signed certificate/i
const certificateArgs = () => (systemAuthorities ? ['--compat-options', 'no-certifi'] : [])

/**
 * Welcher Browser die Anmeldung beisteuert.
 *
 * YouTube verlangt von Anschlüssen, die es nicht mag, eine Anmeldung — die
 * Fehlermeldung lautet „Sign in to confirm you're not a bot". yt-dlp kann die
 * Sitzung aus einem lokal installierten Browser lesen, und weil alles hier auf
 * Ihrem Rechner läuft, verlässt dieses Merkmal ihn auch nicht: es geht an
 * YouTube, und zwar genau dorthin, wo Sie ohnehin angemeldet sind.
 *
 *   node sondra-ytdlp.mjs https://… --cookies firefox
 */
const cookieFlag = argv.indexOf('--cookies')
const COOKIES = cookieFlag >= 0 ? argv[cookieFlag + 1] : process.env.SONDRA_COOKIES || ''
const cookieArgs = COOKIES ? ['--cookies-from-browser', COOKIES] : []

const sourceFlag = argv.indexOf('--source-address')
let SOURCE_ADDRESS = sourceFlag >= 0 ? argv[sourceFlag + 1] : process.env.SONDRA_SOURCE_ADDRESS || ''
const sourceArgs = () => (SOURCE_ADDRESS && SOURCE_ADDRESS !== 'default' ? ['--source-address', String(SOURCE_ADDRESS)] : [])

async function boundedFetch(url, options = {}, redirectCount = 0) {
  const localAddr = options.localAddress ?? (SOURCE_ADDRESS && SOURCE_ADDRESS !== 'default' ? String(SOURCE_ADDRESS) : null)
  if (!localAddr && typeof globalThis.fetch === 'function') {
    try {
      return await globalThis.fetch(url, options)
    } catch {
      // Fall through to the client below, which also trusts what the system trusts.
    }
  }

  const parsed = typeof url === 'string' ? new URL(url) : url
  const isHttps = parsed.protocol === 'https:'
  const transport = isHttps ? https : http

  const headers = {}
  if (options.headers) {
    if (typeof options.headers.entries === 'function') {
      for (const [k, v] of options.headers.entries()) headers[k] = v
    } else {
      Object.assign(headers, options.headers)
    }
  }

  const method = (options.method || 'GET').toUpperCase()

  return new Promise((resolve, reject) => {
    const req = transport.request(parsed, {
      method,
      headers,
      localAddress: localAddr || undefined,
      // Zertifikate werden immer geprüft — hinter einem Schul- oder Firmenproxy mit der Liste des Systems.
      ...(isHttps && AUTHORITIES ? { ca: AUTHORITIES } : {}),
      signal: options.signal,
      timeout: 25_000,
    }, (res) => {
      const isRedirect = [301, 302, 303, 307, 308].includes(res.statusCode)
      if (options.redirect !== 'manual' && isRedirect && res.headers.location && redirectCount < 10) {
        res.resume()
        const nextUrl = new URL(res.headers.location, parsed.href).href
        const nextMethod = (res.statusCode === 303 || ((res.statusCode === 301 || res.statusCode === 302) && method === 'POST')) ? 'GET' : method
        const nextOptions = { ...options, method: nextMethod }
        if (nextMethod === 'GET') delete nextOptions.body
        return resolve(boundedFetch(nextUrl, nextOptions, redirectCount + 1))
      }

      if (options.redirect === 'manual' && isRedirect) {
        res.resume()
      }

      const headersObj = new Headers()
      for (const [k, v] of Object.entries(res.headers)) {
        if (Array.isArray(v)) {
          for (const item of v) headersObj.append(k, item)
        } else if (v !== undefined) {
          headersObj.set(k, v)
        }
      }

      let bodyUsed = false
      const response = {
        ok: res.statusCode >= 200 && res.statusCode < 300,
        status: res.statusCode,
        statusText: res.statusMessage || '',
        headers: headersObj,
        url: parsed.href,
        get body() {
          return Readable.toWeb(res)
        },
        async text() {
          if (bodyUsed) throw new Error('Body already used')
          bodyUsed = true
          const chunks = []
          for await (const chunk of res) chunks.push(chunk)
          return Buffer.concat(chunks).toString('utf-8')
        },
        async json() {
          return JSON.parse(await this.text())
        },
        async arrayBuffer() {
          if (bodyUsed) throw new Error('Body already used')
          bodyUsed = true
          const chunks = []
          for await (const chunk of res) chunks.push(chunk)
          return Buffer.concat(chunks).buffer
        },
      }
      resolve(response)
    })

    req.on('timeout', () => {
      req.destroy(new Error('Request timed out'))
    })
    req.on('error', reject)
    if (options.body) req.write(options.body)
    req.end()
  })
}

/* -- yt-dlp finden --------------------------------------------------------- */

/**
 * Erst der aktuelle Ordner, dann bekannte WinGet-/System-Pfade, dann der Suchpfad.
 */
function findYtDlp() {
  const local = ['yt-dlp.exe', 'yt-dlp', 'yt-dlp_linux', 'yt-dlp_macos', 'yt-dlp_x86.exe']
    .map((name) => path.resolve(name))
    .find(existsSync)
  if (local) return local

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || ''
    const wingetLocations = [
      path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'yt-dlp.exe'),
      path.join(localAppData, 'Microsoft', 'WinGet', 'Packages', 'yt-dlp.yt-dlp_Microsoft.Winget.Source_8wekyb3d8bbwe', 'yt-dlp.exe'),
      path.join(localAppData, 'Microsoft', 'WindowsApps', 'yt-dlp.exe'),
    ]
    const found = wingetLocations.find(existsSync)
    if (found) return found
    return 'yt-dlp.exe'
  }
  return 'yt-dlp'
}

const YTDLP = findYtDlp()

/** Führt yt-dlp aus und sammelt die Ausgabe ein. */
function run(args, { timeoutMs = 90_000 } = {}) {
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(YTDLP, args, { windowsHide: true })
    } catch (error) {
      return resolve({ code: -1, stdout: '', stderr: String(error.message ?? error), missing: true })
    }
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill(), timeoutMs)
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('error', (error) => {
      clearTimeout(timer)
      // ENOENT here means the file is not where we looked — the one case that
      // really is "yt-dlp is missing".
      resolve({ code: -1, stdout: '', stderr: String(error.message ?? error), missing: error.code === 'ENOENT' })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
  })
}

/* -- Formatwahl ------------------------------------------------------------ */

const heightOf = (format) => format.height ?? 0
// yt-dlp sagt „none", wo eine Spur fehlt, und gar nichts, wo es sie nicht kennt. Eine Tonspur eines HLS-Streams kommt als
// „kein Bild, Ton unbekannt": als „kein Ton" gelesen kam so ein Video stumm an (bis 1.3.8).
const isVideoOnly = (format) => format.vcodec !== 'none' && format.acodec === 'none'
const isAudioOnly = (format) =>
  format.acodec !== 'none' &&
  (format.vcodec === 'none' ||
    Boolean(format.acodec && !format.vcodec && !format.height && /^(?:m4a|mp3|ogg|opus|wav|flac|aac|weba)$/i.test(format.ext ?? '')))
/** Wahr, wenn das Format über HLS geliefert wird (statt als eine einzelne Datei). */
const isHlsFormat = (format) =>
  format.protocol === 'm3u8' || format.protocol === 'm3u8_native'
/** Bild und Ton in einem, als Datei oder Stream — soweit yt-dlp es weiss. */
const isWhole = (format) => format.vcodec !== 'none' && format.acodec !== 'none' && !isAudioOnly(format)

/**
 * Direkte HTTP(S)-Datei oder HLS-Stream.
 *
 * Viele Embed-Hoster (Filemoon, VoE, Doodstream, Vidmol …) liefern ihre
 * Streams als HLS (protocol = „m3u8" oder „m3u8_native"). Die frühere Prüfung
 * lehnte diese stillschweigend ab. Sondra versteht HLS-Playlisten bereits
 * selbst, daher werden sie hier ebenfalls durchgelassen — aber als solche
 * markiert, damit der Auftragsblock das korrekte Flag setzen kann.
 */
const isPlainFile = (format) =>
  !format.protocol ||
  format.protocol.startsWith('http') ||
  format.protocol === 'm3u8' ||
  format.protocol === 'm3u8_native'

/**
 * H.264 in MP4 zuerst.
 *
 * Sondra fügt die Teile mit `-c copy` zusammen, kopiert die Spuren also
 * unverändert in einen MP4-Container. VP9 und AV1 passen da nicht hinein, und
 * neu zu kodieren würde aus Sekunden Minuten machen.
 */
function scoreVideo(format) {
  const codec = String(format.vcodec ?? '')
  const container = codec.startsWith('avc') || codec.startsWith('h264') ? 3 : codec.startsWith('av01') ? 1 : 2
  return heightOf(format) * 1e6 + container * 1e4 + (format.tbr ?? 0)
}

function scoreAudio(format) {
  const codec = String(format.acodec ?? '')
  // AAC lässt sich in ein MP4 kopieren, Opus nicht.
  const container = codec.startsWith('mp4a') || codec.startsWith('aac') ? 2 : 1
  // Die Originalsprache vor einer Synchronfassung, YouTubes angeglichene „DRC"-Fassung nur, wenn es keine andere gibt.
  // (-1 heisst bei yt-dlp „nicht bekannt", also dasselbe wie nichts.)
  const said = format.language_preference ?? 0
  const language = said === -1 ? 0 : Math.max(-10, Math.min(10, said))
  const levelled = /-drc$/i.test(String(format.format_id ?? '')) || /\bDRC\b/.test(String(format.format_note ?? ''))
  return language * 1e8 + container * 1e6 - (levelled ? 5e5 : 0) + (format.abr ?? format.tbr ?? 0)
}

/**
 * Bis 1080p gibt es H.264, darüber nur noch VP9 und AV1.
 *
 * Sondra kopiert die Spuren unverändert in einen MP4-Container. Die beiden
 * neueren Codecs passen da nicht verlustfrei hinein, und neu zu kodieren würde
 * aus Sekunden Minuten machen — deshalb endet dieser Weg bei 1080p, auch wenn
 * mehr angeboten wird.
 */
function pickVideo(formats, maxHeight) {
  const fits = formats.filter((f) => isVideoOnly(f) && isPlainFile(f) && (!maxHeight || heightOf(f) <= maxHeight))
  const pool = fits.length > 0 ? fits : formats.filter((f) => isVideoOnly(f) && isPlainFile(f))
  return pool.sort((a, b) => scoreVideo(b) - scoreVideo(a))[0] ?? pickWhole(formats, maxHeight)
}

function pickAudio(formats) {
  const alone = formats.filter((f) => isAudioOnly(f) && isPlainFile(f)).sort((a, b) => scoreAudio(b) - scoreAudio(a))[0]
  // Sonst der Ton aus einer Datei mit beidem.
  return alone ?? formats.filter((f) => f.acodec !== 'none' && isPlainFile(f)).sort((a, b) => (b.abr ?? b.tbr ?? 0) - (a.abr ?? a.tbr ?? 0))[0] ?? null
}

/** Das Beste mit beidem: das höchste, das passt, sicherer Ton zuerst, eine Datei vor einem Stream. */
function pickWhole(formats, maxHeight) {
  const all = formats.filter((f) => isWhole(f) && isPlainFile(f))
  const fits = all.filter((f) => !maxHeight || heightOf(f) <= maxHeight)
  return (
    (fits.length > 0 ? fits : all).sort(
      (a, b) =>
        heightOf(b) - heightOf(a) ||
        Number(Boolean(b.acodec)) - Number(Boolean(a.acodec)) ||
        Number(isHlsFormat(a)) - Number(isHlsFormat(b)) ||
        (b.tbr ?? 0) - (a.tbr ?? 0),
    )[0] ?? null
  )
}

/* -- Aufträge -------------------------------------------------------------- */

/**
 * Was zwischen „was gibt es?" und „gib es her" gemerkt werden muss.
 *
 * Nur im Arbeitsspeicher und mit Verfallsdatum: eine Adresse, die eine Stunde
 * später noch etwas herausrückt, ist eine Adresse, die jemand weitergeben kann.
 */
const jobs = new Map()
const JOB_TTL_MS = 30 * 60 * 1000

function remember(job) {
  const id = randomUUID()
  jobs.set(id, { ...job, expires: Date.now() + JOB_TTL_MS })
  return `http://localhost:${SERVICE_PORT}/tunnel?id=${id}`
}

setInterval(() => {
  const now = Date.now()
  for (const [id, job] of jobs) if (job.expires < now) jobs.delete(id)
}, 60_000).unref()

/* -- Fehler ---------------------------------------------------------------- */

/**
 * yt-dlps Klartext in die Codes übersetzen, die Sondra schon erklären kann.
 */
function errorCode(stderr) {
  const text = stderr.toLowerCase()
  if (CERTIFICATE.test(stderr)) return 'error.api.ytdlp.certificate'
  if (text.includes('not a bot') || text.includes('sign in to confirm')) return 'error.api.ytdlp.signin'
  // Ein 403 auf den Datenstrom ist derselbe Bot-Check, nur einen Schritt
  // später — und hat dieselbe Abhilfe.
  if (text.includes('403') || text.includes('forbidden')) return 'error.api.ytdlp.signin'
  if (text.includes('unsupported url') || text.includes('is not a valid url')) return 'error.api.link.unsupported'
  if (text.includes('private video') || text.includes('members-only')) return 'error.api.content.video.private'
  if (text.includes('confirm your age') || text.includes('age-restricted')) return 'error.api.content.video.age'
  if (text.includes('not available in your country') || text.includes('geo')) return 'error.api.content.video.region'
  if (text.includes('video unavailable') || text.includes('has been removed')) return 'error.api.content.video.unavailable'
  if (text.includes('no video formats') || text.includes('unable to extract')) {
    return 'error.api.link.unsupported'
  }
  return 'error.api.fetch.fail'
}

/**
 * Nur Sondra darf fragen (seit 1.3.13): die Seite, die hier ausgeliefert wird, die Adresse aus dem Aufruf,
 * Sondras Website und die Windows-App. Vorher antwortete die Brücke jeder Website, die im Browser gerade offen war — und hätte für sie
 * mit Ihrer Anmeldung geladen.
 */
const ALLOWED = new Set([`http://localhost:${PAGE_PORT}`, `http://127.0.0.1:${PAGE_PORT}`, 'https://sondra.lizge.ch', 'https://www.sondra.lizge.ch', 'http://127.0.0.1:47199', 'http://127.0.0.1:47198'])
if (SITE) {
  try {
    ALLOWED.add(new URL(SITE).origin)
  } catch {
    /* Keine Adresse: dann gilt sie auch nicht. */
  }
}

/** Unter eigenem Namen angesprochen? Ein fremder Name, der auf diesen Rechner zeigt, ist keiner. */
const ownName = (req, port) => [`localhost:${port}`, `127.0.0.1:${port}`].includes(String(req.headers.host ?? '').toLowerCase())

/** Setzt, was jede Antwort trägt; false, wenn die Anfrage nicht von Sondra kommt. */
function admit(req, res) {
  const from = req.headers.origin
  res.setHeader('x-content-type-options', 'nosniff')
  res.setHeader('content-security-policy', "default-src 'none'; frame-ancestors 'none'; sandbox")
  res.setHeader('vary', 'Origin')
  // Ein Bild oder ein Link einer fremden Seite nennt keinen „Origin“, der Browser aber, woher er kommt.
  const foreign = !from && ['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site'] ?? '')) && !(req.method === 'GET' && String(req.url).startsWith('/tunnel?'))
  if (!ownName(req, SERVICE_PORT) || foreign || (from && !ALLOWED.has(from))) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('Dieser Dienst gehört zu Sondra und antwortet nur Sondra.')
    return false
  }
  if (from) res.setHeader('access-control-allow-origin', from)
  return true
}

/** Der Typ fremder Bytes, soweit er nichts ausführen kann: Film, Ton und Bilder ohne Skript, sonst blosse Bytes. */
function harmlessType(raw) {
  const type = String(raw ?? '').split(';')[0].trim().toLowerCase()
  return /^(?:video|audio)\/[\w.+-]+$/.test(type) || /^image\/(?:jpeg|png|gif|webp|avif|bmp)$/.test(type) ? type : 'application/octet-stream'
}

const json = (res, status, body) => {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
  })
  res.end(JSON.stringify(body))
}

/* -- Die API --------------------------------------------------------------- */

const SERVICES = [
  'youtube', 'soundcloud', 'bandcamp', 'vimeo', 'twitch', 'twitter', 'tiktok', 'instagram',
  'facebook', 'reddit', 'dailymotion', 'bilibili', 'streamable', 'tumblr', 'bluesky', 'loom',
  'pinterest', 'mixcloud', 'ard', 'zdf', 'arte', 'srf',
  'aniworld', 'serienstream', 'filemoon', 'voe', 'vidmoly', 'streamtape', 'vidoza', 'doodstream',
  'spotify', 'applepodcasts', 'threads', 'snapchat', 'patreon', 'vk', 'rumble', 'odysee',
  'archive', 'kick', 'substack', 'peertube', 'orf', '3sat', 'ok', 'rutube',
]

let versionLabel = 'yt-dlp'

/* -- Benutzerdefinierte Extraktoren (AniWorld, VOE, FileMoon, Vidmoly, Streamtape, Vidoza, DoodStream) ---- */

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36'

const ANIWORLD_HOSTS = /^(?:[a-z0-9-]+\.)*(?:aniworld\.(?:to|la)|s\.to|serienstream\.(?:to|sx))$/i
const VOE_HOSTS =
  /(?:^|\.)(?:voe\.sx|tube\.sx|jamesbornmain\.com|chaliceguzzlerlandlord\.com|jeremyparticipantanything\.com|voe-network\.net)$/i
const FILEMOON_HOSTS = /(?:^|\.)(?:filemoon\.(?:sx|to|in|nl|wf)|kerapoxy\.cc|moonmov\.pro)$/i
const VIDMOLY_HOSTS = /(?:^|\.)(?:vidmoly\.(?:to|me|net))$/i
const DOOD_HOSTS =
  /(?:^|\.)(?:dood\.(?:to|so|ws|wf|re|pm|la|li|watch|cx|yt|stream)|doodstream\.com|dsvplay\.com|myvidplay\.com|playmogo\.com|d0o0d\.com|dooood\.com|ds2play\.com)$/i
const STREAMTAPE_HOSTS = /(?:^|\.)(?:streamtape\.(?:com|net|to)|streamta\.pe|streamadblocker\.com)$/i
const VIDOZA_HOSTS = /(?:^|\.)(?:vidoza\.net)$/i

function isAniworld(raw) {
  try { return ANIWORLD_HOSTS.test(new URL(raw).hostname) } catch { return false }
}
function isVoe(raw) {
  try { const u = new URL(raw); return VOE_HOSTS.test(u.hostname) || u.pathname.startsWith('/e/') } catch { return false }
}
function isFilemoon(raw) {
  try { return FILEMOON_HOSTS.test(new URL(raw).hostname) || new URL(raw).hostname.includes('filemoon') } catch { return false }
}
function isVidmoly(raw) {
  try { return VIDMOLY_HOSTS.test(new URL(raw).hostname) || new URL(raw).hostname.includes('vidmoly') } catch { return false }
}
function isDood(raw) {
  try { const h = new URL(raw).hostname; return DOOD_HOSTS.test(h) || h.includes('dood') || h.includes('dsvplay') || h.includes('playmogo') } catch { return false }
}
function isStreamtape(raw) {
  try { return STREAMTAPE_HOSTS.test(new URL(raw).hostname) || new URL(raw).hostname.includes('streamtape') } catch { return false }
}
function isVidoza(raw) {
  try { return VIDOZA_HOSTS.test(new URL(raw).hostname) || new URL(raw).hostname.includes('vidoza') } catch { return false }
}

const PACKER_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
function baseDecode(token, radix) {
  let value = 0
  for (let i = 0; i < token.length; i++) {
    const digit = PACKER_ALPHABET.indexOf(token[i])
    if (digit === -1 || digit >= radix) return null
    value = value * radix + digit
  }
  return value
}
function unpackPackedJs(source) {
  if (!source || !source.includes('eval(function(p,a,c,k,e,d)')) return null
  const match = source.match(
    /eval\(function\(p,a,c,k,e,d\)\{[\s\S]*?\}\((['"][\s\S]*?['"]),\s*(\d+),\s*(\d+),\s*(['"][\s\S]*?['"])\.split\(['"]\|['"]\)/,
  )
  if (!match) return null
  let payload = match[1]
  if (payload.startsWith("'") && payload.endsWith("'")) payload = payload.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, '\\')
  else if (payload.startsWith('"') && payload.endsWith('"')) payload = payload.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  const radix = Number(match[2])
  const count = Number(match[3])
  let keywordsStr = match[4]
  if (keywordsStr.startsWith("'") && keywordsStr.endsWith("'")) keywordsStr = keywordsStr.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, '\\')
  else if (keywordsStr.startsWith('"') && keywordsStr.endsWith('"')) keywordsStr = keywordsStr.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  const keywords = keywordsStr.split('|')
  while (keywords.length < count) keywords.push('')
  return payload.replace(/\b\w+\b/g, (token) => {
    const index = baseDecode(token, radix)
    return (index !== null && index < keywords.length && keywords[index] !== '') ? keywords[index] : token
  })
}

async function extractVoe(url) {
  try {
    const res = await boundedFetch(url, {
      headers: {
        'User-Agent': DEFAULT_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
    })
    if (!res.ok) return null
    const finalUrl = res.url || url
    const html = await res.text()

    const cloneRedirect = html.match(/window\.location\.href\s*=\s*['"](https?:\/\/[^'"]+)['"]/i)
    if (cloneRedirect && cloneRedirect[1] !== url && cloneRedirect[1] !== finalUrl) {
      return extractVoe(cloneRedirect[1])
    }

    const scripts = html.matchAll(/<script\b[^>]*\btype\s*=\s*(['"])application\/json\1[^>]*>([\s\S]*?)<\/script>/gi)
    let b64Payload = ''
    for (const script of scripts) {
      try {
        const val = JSON.parse(script[2].trim())
        if (Array.isArray(val) && typeof val[0] === 'string' && val[0].length > 20) {
          b64Payload = val[0]
          break
        }
      } catch {}
    }

    if (b64Payload) {
      const rot13 = (s) =>
        s.replace(/[a-zA-Z]/g, (c) => {
          const code = c.charCodeAt(0)
          const base = code <= 90 ? 65 : 97
          return String.fromCharCode(((code - base + 13) % 26) + base)
        })
      const removeJunk = (s) => {
        let t = s
        for (const pat of ['@$', '^^', '~@', '%?', '*~', '!!', '#&']) t = t.replaceAll(pat, '')
        return t
      }
      const shiftChars = (s, shift) => Array.from(s).map((c) => String.fromCharCode(c.charCodeAt(0) - shift)).join('')

      const s1 = rot13(b64Payload)
      const s2 = removeJunk(s1)
      const s3 = Buffer.from(s2, 'base64').toString('latin1')
      const s4 = shiftChars(s3, 3)
      const s5 = s4.split('').reverse().join('')
      const s6 = Buffer.from(s5, 'base64').toString('utf8')
      const data = JSON.parse(s6)
      const streamUrl = data.source || data.direct_access_url
      if (streamUrl) {
        return {
          title: data.title || 'VOE Video',
          url: streamUrl,
          referer: finalUrl,
          isHls: streamUrl.includes('.m3u8'),
        }
      }
    }

    const hlsMatch = html.match(/['"]hls['"]\s*:\s*['"]([A-Za-z0-9+/=]+)['"]/i)
    if (hlsMatch) {
      try {
        const decoded = Buffer.from(hlsMatch[1], 'base64').toString('utf8')
        if (decoded.startsWith('http')) {
          return { title: 'VOE Video', url: decoded, referer: finalUrl, isHls: decoded.includes('.m3u8') }
        }
      } catch {}
    }

    const directSrcMatch = html.match(/(?:sources|mp4|source)\s*:\s*['"](https?:\/\/[^'"]+\.(?:m3u8|mp4)[^'"]*)['"]/i)
    if (directSrcMatch) {
      return { title: 'VOE Video', url: directSrcMatch[1], referer: finalUrl, isHls: directSrcMatch[1].includes('.m3u8') }
    }
    return null
  } catch {
    return null
  }
}

function decryptFileMoonPlayback(playback) {
  if (!playback || typeof playback !== 'object') return null
  const payloads = []
  if (playback.iv && playback.payload) payloads.push({ iv: playback.iv, payload: playback.payload })
  if (playback.iv2 && playback.payload2) payloads.push({ iv: playback.iv2, payload: playback.payload2 })
  if (payloads.length === 0) return null

  const rawParts = []
  if (Array.isArray(playback.key_parts)) rawParts.push(...playback.key_parts)
  if (Array.isArray(playback.decrypt_keys)) {
    rawParts.push(...playback.decrypt_keys)
  } else if (playback.decrypt_keys && typeof playback.decrypt_keys === 'object') {
    if (playback.decrypt_keys.edge_1) rawParts.push(playback.decrypt_keys.edge_1)
    if (playback.decrypt_keys.edge_2) rawParts.push(playback.decrypt_keys.edge_2)
  }
  const keyParts = rawParts.filter((p) => typeof p === 'string' && p.length > 0).map((p) => Buffer.from(p, 'base64url'))
  if (keyParts.length === 0) return null

  const candidates = []
  const direct = Buffer.concat(keyParts)
  if (direct.length === 32) candidates.push(direct)
  for (const part of keyParts) {
    if (part.length === 32) candidates.push(part)
  }
  const parts16 = keyParts.filter((b) => b.length === 16).slice(0, 20)
  for (let i = 0; i < parts16.length; i += 1) {
    for (let j = i + 1; j < parts16.length; j += 1) {
      candidates.push(Buffer.concat([parts16[i], parts16[j]]))
    }
  }
  for (let i = 0; i < parts16.length; i += 1) {
    for (let j = i + 1; j < parts16.length; j += 1) {
      candidates.push(Buffer.concat([parts16[j], parts16[i]]))
    }
  }
  if (candidates.length === 0 && keyParts.length <= 16) {
    for (let i = 0; i < keyParts.length; i += 1) {
      for (let j = 0; j < keyParts.length; j += 1) {
        if (i !== j && keyParts[i].length + keyParts[j].length === 32) {
          candidates.push(Buffer.concat([keyParts[i], keyParts[j]]))
        }
      }
    }
  }

  for (const entry of payloads) {
    const iv = Buffer.from(entry.iv, 'base64url')
    const payload = Buffer.from(entry.payload, 'base64url')
    if (payload.length < 16) continue
    const tag = payload.subarray(payload.length - 16)
    const ciphertext = payload.subarray(0, payload.length - 16)
    for (const key of candidates) {
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, iv)
        decipher.setAuthTag(tag)
        const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
        const parsed = JSON.parse(decrypted.toString('utf8'))
        if (parsed && (Array.isArray(parsed.sources) || parsed.url || parsed.file)) return parsed
      } catch {}
    }
  }
  return null
}

async function extractFileMoon(url) {
  try {
    const res = await boundedFetch(url, {
      headers: { Referer: url, 'User-Agent': DEFAULT_UA },
      redirect: 'follow',
    })
    if (!res.ok) return null
    const finalUrl = res.url || url
    const html = await res.text()

    const parsed = new URL(finalUrl)
    const parts = parsed.pathname.replace(/\/$/, '').split('/')
    const code = parts[parts.length - 1]

    if (code && code !== 'e' && code !== 'd') {
      const apiUrl = `${parsed.protocol}//${parsed.host}/api/videos/${code}`
      try {
        const apiRes = await boundedFetch(apiUrl, {
          headers: { Referer: finalUrl, 'User-Agent': DEFAULT_UA, Accept: 'application/json, */*' },
        })
        if (apiRes.ok) {
          const data = await apiRes.json()
          const parsedPlayback = decryptFileMoonPlayback(data?.playback)
          if (parsedPlayback) {
            const src = parsedPlayback.sources?.find((s) => s.mime_type?.includes('mpegurl') || s.url?.includes('.m3u8')) || parsedPlayback.sources?.[0]
            const rawUrl = src?.url || src?.file || parsedPlayback.url || parsedPlayback.file
            if (rawUrl) {
              const streamUrl = new URL(rawUrl, finalUrl).href
              return { title: data.title || 'FileMoon Video', url: streamUrl, referer: finalUrl, isHls: streamUrl.includes('.m3u8') }
            }
          }
        }
      } catch {}
    }

    if (html.includes('eval(function(p,a,c,k,e,d)')) {
      const unpacked = unpackPackedJs(html)
      if (unpacked) {
        const m3u8Match = unpacked.match(/['"](https?:\/\/[^'"]+?\.m3u8[^'"]*)['"]/) || unpacked.match(/file\s*:\s*['"]([^'"]+)['"]/)
        if (m3u8Match) {
          const streamUrl = new URL(m3u8Match[1], finalUrl).href
          return { title: 'FileMoon Video', url: streamUrl, referer: finalUrl, isHls: streamUrl.includes('.m3u8') }
        }
      }
    }

    const directMatch = html.match(/['"](https?:\/\/[^'"]+?\.(?:m3u8|mp4)[^'"]*)['"]/)
    if (directMatch) {
      return { title: 'FileMoon Video', url: directMatch[1], referer: finalUrl, isHls: directMatch[1].includes('.m3u8') }
    }
    return null
  } catch {
    return null
  }
}

async function extractVidmoly(url) {
  try {
    const parsed = new URL(url)
    const embedIdMatch = parsed.pathname.match(/\/embed-([a-zA-Z0-9]+)\.html/) || parsed.pathname.match(/\/([a-zA-Z0-9]+)$/)
    const embedId = embedIdMatch ? embedIdMatch[1] : ''
    const headers = {
      'User-Agent': DEFAULT_UA,
      Referer: url,
      Cookie: embedId ? `cf_turnstile_demo_pass_${embedId}=1` : '',
    }
    const res = await boundedFetch(url, { headers, redirect: 'follow' })
    if (!res.ok) return null
    const finalUrl = res.url || url
    const html = await res.text()
    const match = html.match(/sources\s*:\s*\[\s*\{\s*file\s*:\s*['"]([^'"]+)/)
    if (!match) return null
    const streamUrl = new URL(match[1], finalUrl).href
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i)
    const title = titleMatch ? titleMatch[1].replace(/ - Vidmoly.*$/i, '').trim() : 'Vidmoly Video'
    return { title, url: streamUrl, referer: finalUrl, isHls: streamUrl.includes('.m3u8') }
  } catch {
    return null
  }
}

async function extractStreamtape(url) {
  try {
    const res = await boundedFetch(url, { headers: { 'User-Agent': DEFAULT_UA, Referer: url }, redirect: 'follow' })
    if (!res.ok) return null
    const finalUrl = res.url || url
    const html = await res.text()
    const tokenMatch = html.match(/document\.getElementById\(['"](?:robotlink|norobotlink)['"]\)\.innerHTML\s*=\s*(.+?);/i)
    if (!tokenMatch) return null
    const parts = tokenMatch[1].matchAll(/['"]([^'"]+)['"]|\+.*substring\((\d+)\)/g)
    let streamUrl = ''
    for (const p of parts) {
      if (p[1]) streamUrl += p[1]
    }
    const subMatch = tokenMatch[1].match(/\+.*substring\((\d+)\)/)
    if (subMatch) {
      const offset = Number(subMatch[1])
      const targetStr = html.match(new RegExp(`id=['"](?:norobotlink|robotlink)['"][^>]*>([^<]+)<`))
      if (targetStr && targetStr[1]) streamUrl += targetStr[1].substring(offset)
    }
    if (!streamUrl.startsWith('http')) streamUrl = `https:${streamUrl}`
    if (!streamUrl.includes('&stream=1')) streamUrl += '&stream=1'
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i)
    const title = titleMatch ? titleMatch[1].replace(/ - Streamtape.*$/i, '').trim() : 'Streamtape Video'
    return { title, url: streamUrl, referer: finalUrl, isHls: false }
  } catch {
    return null
  }
}

async function extractVidoza(url) {
  try {
    const res = await boundedFetch(url, { headers: { 'User-Agent': DEFAULT_UA, Referer: url }, redirect: 'follow' })
    if (!res.ok) return null
    const finalUrl = res.url || url
    const html = await res.text()
    const srcMatch = html.match(/<source\s+[^>]*src=['"]([^'"]+\.mp4[^'"]*)['"]/i) || html.match(/['"](https?:\/\/[^'"]+\.mp4[^'"]*)['"]/)
    if (!srcMatch) return null
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i)
    const title = titleMatch ? titleMatch[1].replace(/ - Vidoza.*$/i, '').trim() : 'Vidoza Video'
    return { title, url: srcMatch[1], referer: finalUrl, isHls: false }
  } catch {
    return null
  }
}

async function extractDoodStream(url) {
  try {
    const res = await boundedFetch(url, { headers: { 'User-Agent': DEFAULT_UA, Referer: url }, redirect: 'follow' })
    if (!res.ok) return null
    const finalUrl = res.url || url
    const html = await res.text()
    const passMatch = html.match(/\/pass_md5\/[^'"<>\s]+/)
    if (!passMatch) return null
    const baseOrigin = new URL(finalUrl).origin
    const passUrl = `${baseOrigin}${passMatch[0]}`
    const passRes = await boundedFetch(passUrl, { headers: { 'User-Agent': DEFAULT_UA, Referer: finalUrl } })
    if (!passRes.ok) return null
    const baseStream = (await passRes.text()).trim()
    if (!baseStream || baseStream.includes('RELOAD')) return null
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    let token = ''
    for (let i = 0; i < 10; i++) token += chars.charAt(Math.floor(Math.random() * chars.length))
    const finalStreamUrl = `${baseStream}${token}?token=${passMatch[0].split('/').pop()}&expiry=${Date.now()}`
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i)
    const title = titleMatch ? titleMatch[1].replace(/ - Dood.*$/i, '').trim() : 'DoodStream Video'
    return { title, url: finalStreamUrl, referer: finalUrl, isHls: false }
  } catch {
    return null
  }
}

function decodeBridgeEntities(str) {
  if (!str) return ''
  return String(str)
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

async function extractAniworld(url, options = {}) {
  try {
    let res = await boundedFetch(url, { headers: { 'User-Agent': DEFAULT_UA, Accept: 'text/html,*/*' }, redirect: 'follow' })
    if (!res.ok) {
      const filmNum = url.match(/\/filme\/film-(\d+)/i)
      const isFilmeList = /\/filme\/?$/i.test(url)
      const basePathMatch = new URL(url).pathname.match(/^\/(anime|serie)(?:\/stream)?\/(?!stream(?:\/|$))([^/?#]+)/i)
      if (basePathMatch && (filmNum || isFilmeList)) {
        const origin = new URL(url).origin
        const retryUrl = filmNum
          ? `${origin}/${basePathMatch[1]}/${basePathMatch[2]}/staffel-0/episode-${filmNum[1]}`
          : `${origin}/${basePathMatch[1]}/${basePathMatch[2]}/staffel-0`
        const retryRes = await boundedFetch(retryUrl, { headers: { 'User-Agent': DEFAULT_UA, Accept: 'text/html,*/*' }, redirect: 'follow' })
        if (retryRes.ok) res = retryRes
      }
    }
    if (!res.ok) return null
    const finalUrl = res.url || url
    const cookieList = typeof res.headers?.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers?.get('set-cookie')].filter(Boolean)
    const pageCookie = cookieList.map((c) => String(c || '').split(';')[0].trim()).filter((p) => p.includes('=')).join('; ')
    const html = await res.text()

    const seriesTitleRaw =
      html.match(/<div\b[^>]*class=["'][^"']*series-title[^"']*["'][^>]*>[\s\S]*?<h1[^>]*>[\s\S]*?<span[^>]*>([^<]+)<\/span>/i)?.[1] ||
      html.match(/<h1\b[^>]*class=["'][^"']*series-hero__title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, ' ') ||
      html.match(/<h2\b[^>]*class=["'][^"']*series-info-card__title[^"']*["'][^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i)?.[1]?.replace(/<[^>]+>/g, ' ') ||
      html.match(/<span\b[^>]*class=["'][^"']*episode-title__context[^"']*["'][^>]*>([^<]+)<\/span>/i)?.[1]?.split('·')[0] ||
      html.match(/<h1\b[^>]*class=["'][^"']*\bh2\b[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, ' ') ||
      html.match(/<h1[^>]*>.*?<span[^>]*>([^<]+)<\/span>/i)?.[1] ||
      html.match(/data-series-title=["']([^"']+)["']/i)?.[1] ||
      ''
    const seriesTitle = decodeBridgeEntities(seriesTitleRaw)
    const isEpisodeUrl = /\/(?:episode|film)-\d+/i.test(finalUrl)

    if (!isEpisodeUrl) {
      const origin = new URL(finalUrl).origin
      const episodeRowRegex = /<tr\b[^>]*(?:data-episode-id=["']\d+["']|class=["'][^"']*episode-row[^"']*["'])[^>]*>([\s\S]*?)<\/tr>/gi
      const items = []
      const seenUrls = new Set()
      let rowMatch
      while ((rowMatch = episodeRowRegex.exec(html)) !== null) {
        const wholeRow = rowMatch[0]
        const rowHtml = rowMatch[1]
        const linkMatch =
          wholeRow.match(/href=["']([^"']*\/(?:staffel-\d+\/episode-\d+|filme\/film-\d+)[^"']*)["']/i) ||
          wholeRow.match(/window\.location(?:\.href)?\s*=\s*["']([^"']*\/(?:staffel-\d+\/episode-\d+|filme\/film-\d+)[^"']*)["']/i) ||
          rowHtml.match(/href=["']([^"']*\/(?:episode|film)-\d+[^"']*)["']/i)
        if (!linkMatch) continue
        const epUrl = new URL(linkMatch[1], origin).href
        if (seenUrls.has(epUrl)) continue
        seenUrls.add(epUrl)
        const sMatch = epUrl.match(/staffel-(\d+)/i)
        const eMatch = epUrl.match(/(?:episode|film)-(\d+)/i)
        const isFilm = /\/filme\//i.test(epUrl) || (sMatch ? Number(sMatch[1]) === 0 : false)
        const sNum = isFilm ? 0 : sMatch ? Number(sMatch[1]) : 1
        const eNum = eMatch ? Number(eMatch[1]) : items.length + 1
        const newGer = rowHtml.match(/<strong\b[^>]*class=["'][^"']*episode-title-ger[^"']*["'][^>]*>([\s\S]*?)<\/strong>/i)
        const newEng = rowHtml.match(/<span\b[^>]*class=["'][^"']*episode-title-eng[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)
        let epName = ''
        if (newGer || newEng) {
          epName = decodeBridgeEntities((newGer?.[1] || '').replace(/<[^>]+>/g, ' ')) ||
            decodeBridgeEntities((newEng?.[1] || '').replace(/<[^>]+>/g, ' '))
        } else {
          const deMatch = rowHtml.match(/<strong>([^<]+)<\/strong>/i)
          const enMatch = rowHtml.match(/<span>([^<]+)<\/span>/i)
          epName = decodeBridgeEntities(deMatch?.[1] || enMatch?.[1] || '')
        }
        const tag = isFilm ? `Film ${eNum}` : `S${String(sNum).padStart(2, '0')}E${String(eNum).padStart(2, '0')}`
        const label = `${seriesTitle ? `${seriesTitle} - ` : ''}${tag}${epName ? ` - ${epName}` : ''}`
        items.push({ title: label, url: epUrl })
      }
      if (items.length > 0) {
        return {
          isPlaylist: true,
          title: seriesTitle || 'AniWorld Serie',
          seriesTitle: seriesTitle || 'AniWorld',
          items,
        }
      }
    }

    const germanTitleMatch = html.match(/<span\s+class=["']episodeGermanTitle["'][^>]*>([^<]+)<\/span>/i)
    const englishTitleMatch = html.match(/<small\s+class=["']episodeEnglishTitle["'][^>]*>([^<]+)<\/small>/i)
    const newEpTitleMatch = html.match(/<span\b[^>]*class=["'][^"']*episode-title__main[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)
    const stoEpTitleMatch = html.match(/<h2\b[^>]*class=["'][^"']*\bh4\b[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i)
    const episodeTitle = decodeBridgeEntities(
      germanTitleMatch?.[1] ||
        englishTitleMatch?.[1] ||
        newEpTitleMatch?.[1]?.replace(/<[^>]+>/g, ' ') ||
        stoEpTitleMatch?.[1]?.replace(/<[^>]+>/g, ' ').replace(/^S\d+E\d+\s*:\s*/i, '') ||
        '',
    )

    const seasonMatch = finalUrl.match(/\/staffel-(\d+)/i)
    const episodeMatch = finalUrl.match(/\/(?:episode|film)-(\d+)/i)
    const isFilmEp = /\/filme\//i.test(finalUrl) || (seasonMatch ? Number(seasonMatch[1]) === 0 : false)
    const seasonNumber = isFilmEp ? 0 : seasonMatch ? Number(seasonMatch[1]) : 1
    const episodeNumber = episodeMatch ? Number(episodeMatch[1]) : 1
    const epTag = isFilmEp ? `Film ${episodeNumber}` : `S${String(seasonNumber).padStart(2, '0')}E${String(episodeNumber).padStart(2, '0')}`

    const compoundTitle = seriesTitle
      ? `${seriesTitle} - ${epTag}${episodeTitle ? ` - ${episodeTitle}` : ''}`
      : episodeTitle || 'AniWorld Episode'

    const hosters = []
    const seenTargets = new Set()

    // 1. Modern AniWorld & SerienStream buttons with data-play-url="/r?t=..."
    const playRegex = /<(?:button|a|li|div)\b[^>]*\bdata-play-url=["']([^"']+)["'][^>]*>/gi
    let hMatch
    while ((hMatch = playRegex.exec(html)) !== null) {
      const tag = hMatch[0]
      const rawTarget = decodeBridgeEntities(hMatch[1])
      const linkId = tag.match(/\bdata-link-id=["']([^"']+)["']/i)?.[1] || ''
      const redirectUrl = new URL(rawTarget, finalUrl).href
      const dedupeKey = linkId ? `id:${linkId}` : `url:${redirectUrl}`
      if (seenTargets.has(dedupeKey)) continue
      seenTargets.add(dedupeKey)

      const trackKey = (tag.match(/\bdata-track-key=["']([^"']+)["']/i)?.[1] || '').toLowerCase().trim()
      const langIdRaw = tag.match(/\bdata-language-id=["'](\d+)["']/i)?.[1] || ''
      const langLabelRaw = tag.match(/\bdata-language-label=["']([^"']+)["']/i)?.[1] || ''
      const langKey =
        trackKey === 'de' ? 1
          : trackKey === 'ja+de' ? 3
            : trackKey === 'ja+en' ? 2
              : langIdRaw ? Number(langIdRaw)
                : /deutsch.*untertitel/i.test(langLabelRaw) ? 3
                  : /deutsch/i.test(langLabelRaw) ? 1
                    : /englisch|english/i.test(langLabelRaw) ? 2 : 1
      const provider = decodeBridgeEntities(tag.match(/\bdata-provider-name=["']([^"']+)["']/i)?.[1] || 'provider').toLowerCase()
      hosters.push({ langKey, redirectUrl, hosterName: provider })
    }

    // 2. Legacy AniWorld <li data-lang-key="..." data-link-target="/redirect/...">
    if (hosters.length === 0) {
      const hosterRegex = /<li\s+[^>]*?data-lang-key=["'](\d+)["'][^>]*?data-link-target=["'](\/redirect\/\d+)["'][^>]*>[\s\S]*?<h4[^>]*>([^<]+)<\/h4>/gi
      while ((hMatch = hosterRegex.exec(html)) !== null) {
        hosters.push({ langKey: Number(hMatch[1]), redirectUrl: new URL(hMatch[2], finalUrl).href, hosterName: hMatch[3].trim().toLowerCase() })
      }
    }

    if (hosters.length === 0) {
      const fallbackRegex = /<li\s+[^>]*?data-link-target=["'](\/redirect\/\d+)["'][^>]*>[\s\S]*?<h4[^>]*>([^<]+)<\/h4>/gi
      while ((hMatch = fallbackRegex.exec(html)) !== null) {
        hosters.push({ langKey: 1, redirectUrl: new URL(hMatch[1], finalUrl).href, hosterName: hMatch[2].trim().toLowerCase() })
      }
    }

    function parseAniworldLanguage(pref) {
      if (!pref || pref === 'auto') return null
      const s = String(pref).toLowerCase().trim()
      if (s === '3' || s === 'ger_sub' || s.includes('ger-sub') || s.includes('desub') || s.includes('german_sub') || s.includes('deutsch sub')) return 3
      if (s === '1' || s === 'ger_dub' || s.includes('ger-dub') || s.includes('dedub') || s.includes('german_dub') || s.includes('deutsch dub') || s === 'de') return 1
      if (s === '2' || s === 'eng_sub' || s.includes('eng-sub') || s.includes('ensub') || s.includes('english') || s === 'en') return 2
      return null
    }

    const priority = ['voe', 'filemoon', 'vidmoly', 'streamtape', 'vidoza', 'doodstream']
    const prefLang = parseAniworldLanguage(options.language || options.preferredLanguage)

    hosters.sort((a, b) => {
      if (prefLang !== null) {
        const isPrefA = a.langKey === prefLang ? 1 : 0
        const isPrefB = b.langKey === prefLang ? 1 : 0
        if (isPrefA !== isPrefB) return isPrefB - isPrefA
      }
      const langRankA = a.langKey === 3 ? 3 : a.langKey === 1 ? 2 : 1
      const langRankB = b.langKey === 3 ? 3 : b.langKey === 1 ? 2 : 1
      if (langRankA !== langRankB) return langRankB - langRankA
      const prioA = priority.indexOf(a.hosterName) !== -1 ? priority.indexOf(a.hosterName) : 999
      const prioB = priority.indexOf(b.hosterName) !== -1 ? priority.indexOf(b.hosterName) : 999
      return prioA - prioB
    })

    for (const h of hosters) {
      try {
        const redirRes = await boundedFetch(h.redirectUrl, {
          headers: {
            'User-Agent': DEFAULT_UA,
            Referer: finalUrl,
            ...(pageCookie ? { Cookie: pageCookie } : {}),
          },
          redirect: 'manual',
        })
        const location = redirRes.headers.get('location')
        if (location) {
          const resolvedLoc = new URL(location, h.redirectUrl).href
          const direct = await extractDirectStream(resolvedLoc, options)
          if (direct) {
            const langLabel = h.langKey === 1 ? 'Ger-Dub' : h.langKey === 3 ? 'Ger-Sub' : h.langKey === 2 ? 'Eng-Sub' : 'Stream'
            return {
              title: `${compoundTitle} [${langLabel}]`,
              url: direct.url,
              referer: direct.referer,
              isHls: direct.isHls,
              hoster: h.hosterName,
              language: langLabel,
            }
          }
        }
      } catch {}
    }
    return null
  } catch {
    return null
  }
}

/** Erkennt den Hoster und extrahiert die direkte Stream-Adresse vor dem yt-dlp-Aufruf. */
async function extractDirectStream(rawUrl, options = {}) {
  if (isAniworld(rawUrl)) return extractAniworld(rawUrl, options)
  if (isFilemoon(rawUrl)) return extractFileMoon(rawUrl)
  if (isVidmoly(rawUrl)) return extractVidmoly(rawUrl)
  if (isStreamtape(rawUrl)) return extractStreamtape(rawUrl)
  if (isVidoza(rawUrl)) return extractVidoza(rawUrl)
  if (isDood(rawUrl)) return extractDoodStream(rawUrl)
  if (isVoe(rawUrl)) return extractVoe(rawUrl)
  return null
}

function rewriteTunnelPlaylist(text, baseUrl, { referer = null } = {}) {
  const claim = (raw, nested) => {
    let absolute
    try {
      absolute = new URL(raw.trim(), baseUrl)
    } catch {
      return null
    }
    if (!/^https?:$/i.test(absolute.protocol)) return null
    return remember({
      url: absolute.href,
      referer,
      format: { format_id: 'best' },
      mime: nested ? 'application/vnd.apple.mpegurl' : 'video/mp2t',
      directFetch: true,
      isHls: Boolean(nested),
    })
  }
  let nextIsPlaylist = false
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim()
      if (!trimmed) return line
      if (trimmed.startsWith('#')) {
        if (/^#EXT-X-STREAM-INF/i.test(trimmed)) nextIsPlaylist = true
        if (/^#EXT-X-(?:SESSION-)?KEY/i.test(trimmed)) return line
        const nested = /^#EXT-X-(?:MEDIA|I-FRAME-STREAM-INF)/i.test(trimmed)
        return line.replace(/URI="([^"]+)"/g, (whole, uri) => {
          const proxied = claim(uri, nested)
          return proxied ? `URI="${proxied}"` : whole
        })
      }
      const nested = nextIsPlaylist || /\.m3u8?(?:$|\?)/i.test(trimmed)
      nextIsPlaylist = false
      return claim(trimmed, nested) ?? line
    })
    .join('\n')
}

function directSourceResponse(directSource) {
  const stem = String(directSource.title ?? 'download').replace(/[\\/:*?"<>|]/g, '-').slice(0, 120)
  if (directSource.isHls) {
    return {
      status: 'local-processing',
      type: 'remux',
      tunnel: [
        remember({
          url: directSource.url,
          referer: directSource.referer,
          format: { format_id: 'best' },
          mime: 'application/vnd.apple.mpegurl',
          directFetch: true,
          isHls: true,
        }),
      ],
      output: { filename: `${stem}.mp4`, type: 'video/mp4' },
      isHLS: true,
    }
  }
  return {
    status: 'tunnel',
    url: remember({
      url: directSource.url,
      referer: directSource.referer,
      format: { format_id: 'best' },
      mime: 'video/mp4',
      directFetch: true,
    }),
    filename: `${stem}.mp4`,
  }
}

async function resolve(body) {
  const target = String(body.url ?? '').trim()
  if (!target) return { status: 'error', error: { code: 'error.api.link.invalid' } }

  // 1. Spezielle Hoster direkt auflösen (AniWorld, VOE, FileMoon, Vidmoly, DoodStream)
  let directSource = null
  try {
    directSource = await extractDirectStream(target, { language: body.language || body.preferredLanguage })
    if (directSource?.isPlaylist) {
      return {
        status: 'playlist',
        title: directSource.title,
        author: directSource.seriesTitle,
        items: directSource.items,
      }
    }
  } catch {
    /* Weiter mit normalem yt-dlp */
  }

  if (directSource && directSource.url) {
    return directSourceResponse(directSource)
  }

  const queryUrl = directSource ? directSource.url : target
  const refererArgs = directSource?.referer ? ['--referer', directSource.referer] : []

  const probeArgs = () => ['-J', '--no-warnings', '--no-playlist', ...certificateArgs(), ...sourceArgs(), ...refererArgs, ...cookieArgs, '--', queryUrl]
  let probe = await run(probeArgs())
  if (probe.code !== 0 && !systemAuthorities && CERTIFICATE.test(probe.stderr)) {
    systemAuthorities = true
    probe = await run(probeArgs())
  }
  if (probe.missing) return { status: 'error', error: { code: 'error.api.ytdlp.missing' } }

  if (probe.code !== 0) return { status: 'error', error: { code: errorCode(probe.stderr) } }

  let info
  try {
    info = JSON.parse(probe.stdout)
  } catch {
    return { status: 'error', error: { code: 'error.api.fetch.empty' } }
  }

  const formats = Array.isArray(info.formats) ? info.formats : []
  if (formats.length === 0) return { status: 'error', error: { code: 'error.api.fetch.empty' } }

  const quality = String(body.videoQuality ?? 'max')
  const maxHeight = quality === 'max' ? 0 : Number(quality) || 0
  const titleCandidate =
    directSource?.title && directSource.title !== 'master' ? directSource.title : info.title ?? 'download'
  const stem = String(titleCandidate).replace(/[\\/:*?"<>|]/g, '-').slice(0, 120)
  const mode = String(body.downloadMode ?? 'auto')

  const makeJob = (format, mime) =>
    remember({
      url: isHlsFormat(format) && format.url ? format.url : queryUrl,
      referer: format.http_headers?.Referer || directSource?.referer,
      format,
      mime: isHlsFormat(format) ? 'application/vnd.apple.mpegurl' : mime,
      directFetch: Boolean(isHlsFormat(format) && format.url),
      isHls: isHlsFormat(format),
    })

  if (mode === 'audio') {
    const audio = pickAudio(formats)
    if (!audio) return { status: 'error', error: { code: 'error.api.fetch.empty' } }
    const wanted = String(body.audioFormat ?? 'best')
    return {
      status: 'local-processing',
      type: 'audio',
      tunnel: [makeJob(audio, 'audio/mp4')],
      output: { filename: `${stem}.${wanted === 'best' ? 'm4a' : wanted}`, type: 'audio/mp4' },
      // Kopieren geht nur, wenn kein anderes Format verlangt wurde.
      audio: { format: wanted, copy: wanted === 'best' },
      isHLS: isHlsFormat(audio),
    }
  }

  if (mode === 'mute') {
    const video = pickVideo(formats, maxHeight)
    if (!video) return { status: 'error', error: { code: 'error.api.fetch.empty' } }
    return {
      status: 'local-processing',
      type: 'mute',
      tunnel: [makeJob(video, 'video/mp4')],
      output: { filename: `${stem} (${heightOf(video)}p, ohne Ton).mp4`, type: 'video/mp4' },
      isHLS: isHlsFormat(video),
    }
  }

  // Bild und Ton. Liegt beides schon in einer Datei, ist nichts zu tun.
  const whole = pickWhole(formats, maxHeight)
  const video = pickVideo(formats, maxHeight)
  const audio = pickAudio(formats)

  if (whole && !isHlsFormat(whole) && (!isVideoOnly(video) || !audio || heightOf(whole) >= heightOf(video))) {
    return {
      status: 'tunnel',
      url: makeJob(whole, 'video/mp4'),
      filename: `${stem}${heightOf(whole) ? ` (${heightOf(whole)}p)` : ''}.${whole.ext ?? 'mp4'}`,
    }
  }

  if (!video || !audio || !isVideoOnly(video) || (whole && heightOf(whole) >= heightOf(video))) {
    const only = whole ?? video ?? audio ?? formats.find((f) => isPlainFile(f)) ?? null
    if (!only) return { status: 'error', error: { code: 'error.api.fetch.empty' } }
    if (isHlsFormat(only)) {
      return {
        status: 'local-processing',
        type: 'remux',
        tunnel: [makeJob(only, 'application/vnd.apple.mpegurl')],
        output: { filename: `${stem}.mp4`, type: 'video/mp4' },
        isHLS: true,
      }
    }
    return {
      status: 'tunnel',
      url: makeJob(only, 'video/mp4'),
      filename: `${stem}.${only.ext ?? 'mp4'}`,
    }
  }

  return {
    status: 'local-processing',
    type: 'merge',
    tunnel: [
      makeJob(video, 'video/mp4'),
      makeJob(audio, 'audio/mp4'),
    ],
    output: { filename: `${stem} (${heightOf(video)}p).mp4`, type: 'video/mp4' },
    // Beides kann eine Playlist sein; die Seite sieht sich jede Antwort an, bevor sie ihr glaubt.
    isHLS: isHlsFormat(video) || isHlsFormat(audio),
  }
}

/* -- Durchreichen ---------------------------------------------------------- */

/**
 * Ein Format, von yt-dlp geholt oder direkt per HTTP/HLS weitergereicht.
 */
function tunnel(job, req, res) {
  const cors = {
    'access-control-expose-headers': 'Estimated-Content-Length, Content-Length, Content-Range, Content-Type',
  }

  if (job.directFetch) {
    let cancelled = false
    res.on('close', () => { cancelled = true })

    const reqHeaders = {
      ...(job.referer ? { Referer: job.referer } : {}),
      'User-Agent': DEFAULT_UA,
    }
    if (req?.headers?.range && !job.isHls) {
      reqHeaders.Range = req.headers.range
    }

    boundedFetch(job.url, { headers: reqHeaders })
      .then(async (up) => {
        if (!up.ok && up.status !== 206) {
          return json(res, 502, { status: 'error', error: { code: 'error.api.fetch.fail' } })
        }
        const contentType = up.headers.get('content-type') || job.mime || 'application/octet-stream'
        const maybePlaylist =
          Boolean(job.isHls) ||
          /mpegurl/i.test(contentType) ||
          (/\.m3u8(?:$|\?)/i.test(job.url) && !/^(?:video|audio)\/(?!.*mpegurl)/i.test(contentType))

        if (maybePlaylist) {
          const buffer = Buffer.from(await up.arrayBuffer())
          const head = buffer.subarray(0, 64).toString('utf8').replace(/^\uFEFF/, '').trimStart()
          if (head.startsWith('#EXTM3U')) {
            const rewritten = rewriteTunnelPlaylist(buffer.toString('utf8'), up.url || job.url, {
              referer: job.referer,
            })
            const body = Buffer.from(rewritten, 'utf8')
            res.writeHead(200, {
              'content-type': 'application/vnd.apple.mpegurl',
              'content-length': String(body.byteLength),
              'cache-control': 'no-store',
              ...cors,
            })
            res.end(body)
            return
          }
          res.writeHead(up.status === 206 ? 206 : 200, {
            'content-type': harmlessType(contentType),
            'content-length': String(buffer.byteLength),
            'cache-control': 'no-store',
            ...cors,
          })
          res.end(buffer)
          return
        }

        const headers = {
          'content-type': harmlessType(contentType),
          'cache-control': 'no-store',
          'accept-ranges': 'bytes',
          ...cors,
        }
        const cl = up.headers.get('content-length')
        if (cl) headers['content-length'] = cl
        const cr = up.headers.get('content-range')
        if (cr) headers['content-range'] = cr

        res.writeHead(up.status === 206 ? 206 : 200, headers)
        const reader = up.body?.getReader()
        if (!reader) return res.end()
        for (;;) {
          if (cancelled) { reader.cancel(); break }
          const { done, value } = await reader.read()
          if (done) { res.end(); break }
          if (!res.write(value)) {
            await new Promise((r) => res.once('drain', r))
          }
        }
      })
      .catch(() => {
        if (!res.headersSent) json(res, 502, { status: 'error', error: { code: 'error.api.fetch.fail' } })
        else res.destroy()
      })
    return
  }

  const size = Number(job.format.filesize) || 0
  const headers = {
    'content-type': job.mime,
    'cache-control': 'no-store',
    ...cors,
  }
  // Nur die exakte Größe, nie die geschätzte — eine falsche Längenangabe
  // bricht die Übertragung im Browser.
  if (size > 0) headers['content-length'] = String(size)
  else if (job.format.filesize_approx) headers['estimated-content-length'] = String(job.format.filesize_approx)

  const child = spawn(
    YTDLP,
    [
      '-f', String(job.format.format_id),
      '-o', '-',
      '--no-part', '--no-warnings', '--quiet', '--no-playlist', ...certificateArgs(),
      ...sourceArgs(),
      ...(job.referer ? ['--referer', job.referer] : []),
      ...cookieArgs,
      '--', job.url,
    ],
    { windowsHide: true },
  )

  let sent = 0
  let started = false
  let complaints = ''

  /**
   * Die Kopfzeilen warten auf das erste Byte.
   *
   * Sobald „200 OK" heraus ist, lässt sich nicht mehr sagen, dass es doch
   * nicht geklappt hat — dann bleibt nur, die Verbindung abzureißen, und der
   * Empfänger sieht eine leere Datei statt eines Grundes. Genau so entstand
   * die 9-Byte-Datei. Also erst schreiben, wenn wirklich etwas fließt.
   */
  const begin = () => {
    if (started) return
    started = true
    res.writeHead(200, headers)
  }

  child.stdout.on('data', (chunk) => {
    begin()
    sent += chunk.length
    if (!res.write(chunk)) child.stdout.pause()
  })
  res.on('drain', () => child.stdout.resume())
  child.stderr.on('data', (chunk) => {
    complaints += chunk
    process.stderr.write(chunk)
  })

  child.on('close', (code) => {
    if (!started) {
      // Nie ein Byte gesehen: das lässt sich noch sauber als Fehler sagen.
      return json(res, 502, { status: 'error', error: { code: errorCode(complaints) } })
    }
    // Zu wenig Bytes bei angekündigter Länge und fehlgeschlagenem Prozess: Verbindung abreißen lassen
    if (size > 0 && sent !== size && code !== 0) res.destroy()
    else res.end()
  })
  child.on('error', () => {
    if (!started) return json(res, 502, { status: 'error', error: { code: 'error.api.ytdlp.missing' } })
    res.destroy()
  })
  // Abbruch im Browser beendet auch den Download.
  res.on('close', () => child.kill())
}

/* -- Server ---------------------------------------------------------------- */

http
  .createServer(async (req, res) => {
    if (!admit(req, res)) return
    const url = new URL(req.url, `http://localhost:${SERVICE_PORT}`)

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        // Chrome fragt, bevor eine Seite aus dem Internet einen Dienst auf diesem Rechner anspricht.
        ...(req.headers['access-control-request-private-network'] ? { 'access-control-allow-private-network': 'true' } : {}),
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'content-type, authorization, accept',
        'access-control-max-age': '86400',
      })
      return res.end()
    }

    if (req.method === 'GET' && url.pathname === '/') {
      return json(res, 200, {
        cobalt: { version: versionLabel, url: `http://localhost:${SERVICE_PORT}/`, services: SERVICES },
      })
    }

    if (req.method === 'GET' && url.pathname === '/adapters') {
      const os = await import('node:os')
      const nets = os.default.networkInterfaces()
      const list = []
      for (const [name, addrs] of Object.entries(nets)) {
        for (const a of addrs || []) {
          if (a.family === 'IPv4' && !a.internal) list.push({ id: a.address, name: `${name} (${a.address})`, address: a.address })
        }
      }
      return json(res, 200, {
        adapters: [
          { id: 'default', name: 'Automatisch (Windows-Standard)', address: null },
          ...list,
        ],
        selected: SOURCE_ADDRESS || 'default',
      })
    }

    if (req.method === 'POST' && url.pathname === '/adapters') {
      let raw = ''
      for await (const chunk of req) raw += chunk
      let body = {}
      try { body = raw ? JSON.parse(raw) : {} } catch {}
      const { networkInterfaces } = await import('node:os')
      const known = Object.values(networkInterfaces()).some((list) => list?.some((entry) => entry.address === body.bindAddress))
      SOURCE_ADDRESS = known ? body.bindAddress : 'default'
      return json(res, 200, { ok: true, selected: SOURCE_ADDRESS })
    }

    if (req.method === 'GET' && url.pathname === '/tunnel') {
      const job = jobs.get(url.searchParams.get('id') ?? '')
      if (!job || job.expires < Date.now()) return json(res, 404, { status: 'error', error: { code: 'error.api.tunnel.missing' } })
      return tunnel(job, req, res)
    }

    if (req.method === 'POST' && url.pathname === '/') {
      let raw = ''
      for await (const chunk of req) raw += chunk
      let body = {}
      try {
        body = raw ? JSON.parse(raw) : {}
      } catch {
        return json(res, 400, { status: 'error', error: { code: 'error.api.invalid_body' } })
      }
      const answer = await resolve(body)
      if (answer.error?.code === 'error.api.ytdlp.signin' && !COOKIES) {
        console.error('')
        console.error('  YouTube verlangt für diese Adresse eine Anmeldung.')
        console.error('  Mit dem Browser neu starten, in dem Sie bei YouTube angemeldet sind:')
        console.error('')
        console.error(`    node sondra-ytdlp.mjs ${SITE || '<Adresse>'} --cookies firefox`)
        console.error('')
        console.error('  Statt firefox geht auch chrome, edge, brave, opera oder safari.')
        console.error('')
      }
      return json(res, answer.status === 'error' ? 400 : 200, answer)
    }

    json(res, 404, { status: 'error', error: { code: 'error.api.not_found' } })
  })
  .listen(SERVICE_PORT, '127.0.0.1', async () => {
    const version = await run(['--version'], { timeoutMs: 15_000 })
    if (version.code !== 0) {
      console.error('')
      console.error(`  yt-dlp wurde nicht gefunden (gesucht als "${YTDLP}").`)
      console.error('  Die Einzeldatei von https://github.com/yt-dlp/yt-dlp/releases/latest')
      console.error('  in diesen Ordner legen, dann noch einmal starten.')
      console.error('')
      process.exit(1)
    }
    versionLabel = `yt-dlp ${version.stdout.trim()} · Sondra-Brücke ${BRIDGE}`
    console.log('')
    console.log(`  Gefunden: ${versionLabel}`)
    if (COOKIES) console.log(`  Anmeldung: aus ${COOKIES}`)
    if (!SITE) {
      console.log(`  Dienst:   http://localhost:${SERVICE_PORT}/`)
      console.log('')
      console.log('  Kein Seitenspiegel — die Adresse oben in Sondra eintragen.')
      console.log('')
    }
  })

/* -- Die Seite ------------------------------------------------------------- */

/**
 * Derselbe Spiegel wie im anderen Starter: eine Seite aus dem Internet darf
 * einen Dienst auf Ihrem Rechner nicht ansprechen. Von hier ausgeliefert
 * sitzen beide auf derselben Maschine, und es gibt keine Grenze zu überqueren.
 */
if (SITE) {
  http
    .createServer(async (req, res) => {
      if (!ownName(req, PAGE_PORT) || (req.headers.origin && !ALLOWED.has(req.headers.origin))) {
        res.writeHead(403)
        return res.end()
      }
      try {
        const upstream = await fetch(SITE + req.url, {
          method: req.method,
          headers: {
            'user-agent': req.headers['user-agent'] ?? 'sondra-ytdlp',
            accept: req.headers.accept ?? '*/*',
          },
          redirect: 'follow',
        })

        const headers = {}
        upstream.headers.forEach((value, name) => {
          if (['content-encoding', 'content-length', 'transfer-encoding'].includes(name)) return
          headers[name] = value
        })
        headers['cross-origin-opener-policy'] = 'same-origin'
        headers['cross-origin-embedder-policy'] = 'credentialless'

        res.writeHead(upstream.status, headers)
        if (!upstream.body) return res.end()
        for await (const chunk of upstream.body) res.write(chunk)
        res.end()
      } catch (error) {
        res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end(`${SITE} war nicht erreichbar: ${error.message}`)
      }
    })
    .listen(PAGE_PORT, '127.0.0.1', () => {
      console.log(`  Sondra:   http://localhost:${PAGE_PORT}/   ← diese Adresse öffnen`)
      console.log(`  Dienst:   http://localhost:${SERVICE_PORT}/`)
      console.log('')
      console.log('  Dieses Fenster offen lassen. Strg+C beendet beides.')
      console.log('')
    })
}

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0))
