/**
 * Universal video extractors for AniWorld, SerienStream (s.to), and embed hosters
 * (VOE, FileMoon, Vidmoly, DoodStream, Streamtape, Vidoza).
 *
 * Runs seamlessly in pure Node.js (Web serverless, Desktop Electron, and CLI)
 * with zero external dependencies, using native fetch and node:crypto.
 */

import { createDecipheriv } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import { Readable } from 'node:stream'
import tls from 'node:tls'
import { checkHop, headersForHop, publicLookup, readUpTo } from './_net.js'
import { resolveYoutube } from './_shared.js'

/* -------------------------------------------------------------------------- */
/* Constants & URL matchers                                                   */
/* -------------------------------------------------------------------------- */

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36'

const ANIWORLD_HOSTS = /^(?:[a-z0-9-]+\.)*(?:aniworld\.(?:to|la)|s\.to|serienstream\.(?:to|sx))$/i
const VOE_HOSTS =
  /(?:^|\.)(?:voe\.sx|tube\.sx|jamesbornmain\.com|chaliceguzzlerlandlord\.com|jeremyparticipantanything\.com|voe-network\.net|repackcloud\.com|playercdn\.net|launchingforgive\.com|youdadad\.com|generousscoundrel\.com|bigtitssexy\.com|greenteabear\.com|jilliandietrich\.com|leonaheavens\.com|tuktukstream\.com|stephaniecorneliussen\.net)$/i
const FILEMOON_HOSTS = /(?:^|\.)(?:filemoon\.(?:sx|to|in|nl|wf|top|me)|kerapoxy\.cc|moonmov\.pro|moonplayer\.net|embedmoon\.xyz)$/i
const VIDMOLY_HOSTS = /(?:^|\.)(?:vidmoly\.(?:to|me|net|in|org))$/i
const DOOD_HOSTS =
  /(?:^|\.)(?:dood\.(?:to|so|ws|wf|re|pm|la|li|watch|cx|yt|stream)|doodstream\.(?:com|co)|dsvplay\.com|myvidplay\.com|playmogo\.com|d0o0d\.com|dooood\.com|ds2play\.com)$/i
const STREAMTAPE_HOSTS = /(?:^|\.)(?:streamtape\.(?:com|net|to|xyz)|streamta\.pe|streamadblocker\.com)$/i
const VIDOZA_HOSTS = /(?:^|\.)(?:vidoza\.(?:net|org|co))$/i
const BILIBILI_HOSTS = /(?:^|\.)(?:bilibili\.com|b23\.tv)$/i
const SPOTIFY_HOSTS = /(?:^|\.)(?:spotify\.com|spoti\.fi|spotify\.link)$/i
const MVFLIX_HOSTS = /(?:^|\.)mvflix\.net$/i
const NINEANIME_HOSTS = /(?:^|\.)(?:9anime\.[a-z]+|9animez\.to)$/i
const ANIMEKAIZEN_HOSTS = /(?:^|\.)(?:animekaizen\.org|anime4u\.org)$/i
const GOOGLEDRIVE_HOSTS = /(?:^|\.)(?:drive\.google\.com|drive\.usercontent\.google\.com)$/i

export function isMvflixUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    return MVFLIX_HOSTS.test(u.hostname)
  } catch {
    return false
  }
}

export function is9AnimeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    return NINEANIME_HOSTS.test(u.hostname)
  } catch {
    return false
  }
}

export function isAnimeKaizenUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    return ANIMEKAIZEN_HOSTS.test(u.hostname)
  } catch {
    return false
  }
}

export function isGoogleDriveUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    return GOOGLEDRIVE_HOSTS.test(u.hostname)
  } catch {
    return false
  }
}

export function isSpotifyUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    return SPOTIFY_HOSTS.test(u.hostname)
  } catch {
    return false
  }
}

export function isBilibiliUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    return BILIBILI_HOSTS.test(u.hostname)
  } catch {
    return false
  }
}

export function isAniworldUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    return ANIWORLD_HOSTS.test(u.hostname)
  } catch {
    return false
  }
}

export function isAniworldSeasonUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    if (!ANIWORLD_HOSTS.test(u.hostname)) return false
    const isEpisode = /\/episode-\d+/i.test(u.pathname) || /\/film-\d+/i.test(u.pathname)
    const isSeasonOrSeries = /^\/(?:anime|serie)(?:\/stream)?\/(?!stream(?:\/|$))[^/]+(?:\/(?:staffel-\d+|filme))?\/?$/i.test(u.pathname)
    return !isEpisode && isSeasonOrSeries
  } catch {
    return false
  }
}

export function isFilemoonUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    return FILEMOON_HOSTS.test(u.hostname) || u.hostname.includes('filemoon') || u.pathname.includes('/filemoon/')
  } catch {
    return false
  }
}

export function isVidmolyUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    return VIDMOLY_HOSTS.test(u.hostname) || u.hostname.includes('vidmoly') || u.pathname.includes('/vidmoly/')
  } catch {
    return false
  }
}

export function isDoodstreamUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    return (
      DOOD_HOSTS.test(u.hostname) ||
      u.hostname.includes('dood') ||
      u.hostname.includes('dsvplay') ||
      u.hostname.includes('playmogo') ||
      u.pathname.includes('/dood/')
    )
  } catch {
    return false
  }
}

export function isStreamtapeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    return (
      STREAMTAPE_HOSTS.test(u.hostname) ||
      u.hostname.includes('streamtape') ||
      u.pathname.includes('/streamtape/')
    )
  } catch {
    return false
  }
}

export function isVidozaUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    return VIDOZA_HOSTS.test(u.hostname) || u.hostname.includes('vidoza') || u.pathname.includes('/vidoza/')
  } catch {
    return false
  }
}

export function isVoeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    if (VOE_HOSTS.test(u.hostname) || u.hostname.includes('voe') || u.pathname.includes('/voe/')) return true
    // Do not falsely claim other known hosters when pathname starts with /e/
    if (
      isFilemoonUrl(rawUrl) ||
      isVidmolyUrl(rawUrl) ||
      isDoodstreamUrl(rawUrl) ||
      isStreamtapeUrl(rawUrl) ||
      isVidozaUrl(rawUrl) ||
      isAniworldUrl(rawUrl)
    ) {
      return false
    }
    return u.pathname.startsWith('/e/')
  } catch {
    return false
  }
}

export function isHosterUrl(rawUrl) {
  return (
    isVoeUrl(rawUrl) ||
    isFilemoonUrl(rawUrl) ||
    isVidmolyUrl(rawUrl) ||
    isDoodstreamUrl(rawUrl) ||
    isStreamtapeUrl(rawUrl) ||
    isVidozaUrl(rawUrl)
  )
}

/* -------------------------------------------------------------------------- */
/* Dean Edwards P.A.C.K.E.R unpacker                                          */
/* -------------------------------------------------------------------------- */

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

/**
 * Unpacks code packed with Dean Edwards P.A.C.K.E.R.
 * Returns the unpacked code string, or null if parsing fails.
 */
export function unpackPackedJs(source) {
  if (!source || !source.includes('eval(function(p,a,c,k,e,d)')) return null
  const match = source.match(
    /eval\(function\(p,a,c,k,e,d\)\{[\s\S]*?\}\((['"][\s\S]*?['"]),\s*(\d+),\s*(\d+),\s*(['"][\s\S]*?['"])\.split\(['"]\|['"]\)/,
  )
  if (!match) return null

  let payload = match[1]
  if (payload.startsWith("'") && payload.endsWith("'")) {
    payload = payload.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, '\\')
  } else if (payload.startsWith('"') && payload.endsWith('"')) {
    payload = payload.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  }

  const radix = Number(match[2])
  const count = Number(match[3])
  let keywordsStr = match[4]
  if (keywordsStr.startsWith("'") && keywordsStr.endsWith("'")) {
    keywordsStr = keywordsStr.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, '\\')
  } else if (keywordsStr.startsWith('"') && keywordsStr.endsWith('"')) {
    keywordsStr = keywordsStr.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  }
  const keywords = keywordsStr.split('|')
  if (keywords.length < count && count > 0) {
    while (keywords.length < count) keywords.push('')
  }

  return payload.replace(/\b\w+\b/g, (token) => {
    const index = baseDecode(token, radix)
    if (index !== null && index < keywords.length && keywords[index] !== '') {
      return keywords[index]
    }
    return token
  })
}

/* -------------------------------------------------------------------------- */
/* Common HTTP fetch helper with network adapter (localAddress) support      */
/* -------------------------------------------------------------------------- */

/**
 * The certificate authorities a request trusts: Node's own list and, where
 * this Node can read it, the operating system's store.
 *
 * That second half is what a school or company network needs. Such networks
 * often inspect HTTPS with a certificate of their own that Windows trusts and
 * Node's bundled list does not, so every request failed there. Switching the
 * check off would have "fixed" that and let anyone on the same network pass
 * off a server of their own as the real one; trusting what the system trusts
 * fixes it without that. `null` keeps Node's default.
 */
let trustedCas
function trustedAuthorities() {
  if (trustedCas !== undefined) return trustedCas
  try {
    const system = typeof tls.getCACertificates === 'function' ? tls.getCACertificates('system') : []
    trustedCas = system.length > 0 ? [...tls.rootCertificates, ...system] : null
  } catch {
    trustedCas = null
  }
  return trustedCas
}

/** A certificate problem, as opposed to a host that is simply not there. */
function isCertificateFailure(error) {
  const code = String(error?.cause?.code ?? error?.code ?? '')
  return /CERT|SELF_SIGNED|UNABLE_TO_(?:GET|VERIFY)|DEPTH_ZERO|ERR_TLS/i.test(code)
}

const nativeFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : null
const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 32, timeout: 30_000 })
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 32, timeout: 30_000 })

const VIRTUAL_ADAPTER_RE =
  /(?:vethernet|wsl|hyper-v|virtualbox|vbox|vmware|vmnet|docker|loopback|tailscale|zerotier|hamachi|radmin|npcap|tap-|tun-|utun|wireguard|nordlynx|proton|bluetooth)/i

export function isVirtualAdapterName(name) {
  return VIRTUAL_ADAPTER_RE.test(String(name || ''))
}

let cachedPrimaryIpv4 = null
let cachedPrimaryIpv4At = 0

export function detectPrimaryIpv4() {
  if (process.env.SONDRA_TEST_STUB) return null
  const now = Date.now()
  if (now - cachedPrimaryIpv4At < 15_000) return cachedPrimaryIpv4
  cachedPrimaryIpv4At = now
  try {
    const nets = os.networkInterfaces()
    const physical = []
    const virtual = []
    for (const [name, addrs] of Object.entries(nets)) {
      if (!addrs) continue
      for (const a of addrs) {
        if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) {
          if (isVirtualAdapterName(name)) virtual.push(a.address)
          else physical.push(a.address)
        }
      }
    }
    if (physical.length >= 1) {
      cachedPrimaryIpv4 = physical[0]
    } else if (virtual.length === 1) {
      cachedPrimaryIpv4 = virtual[0]
    } else {
      cachedPrimaryIpv4 = null
    }
  } catch {
    cachedPrimaryIpv4 = null
  }
  return cachedPrimaryIpv4
}

/** Pages, playlists and answers of an API are read whole; nothing here is bigger than this, and nobody gets to fill the memory. */
const WHOLE_LIMIT = 48 * 1024 * 1024
async function wholeBody(res) {
  const bytes = await readUpTo(res, WHOLE_LIMIT)
  if (bytes) return bytes
  res.destroy()
  throw new Error('Die Antwort ist zu gross.')
}

export async function boundedFetch(url, options = {}, redirectCount = 0) {
  // Honour unit-test mocks that replace globalThis.fetch temporarily.
  if (typeof globalThis.fetch === 'function' && globalThis.fetch !== nativeFetch) {
    return await globalThis.fetch(url, options)
  }

  // Every hop is looked at anew: never into a private network, never from https back to http (`_net.js`).
  const parsed = checkHop(typeof url === 'string' ? new URL(url) : url)
  const isHttps = parsed.protocol === 'https:'
  const transport = isHttps ? https : http
  const isLoopbackHost = /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\]|::1)$/i.test(parsed.hostname)
  const isIpv6Literal = parsed.hostname.startsWith('[') || parsed.hostname.includes(':')

  const explicitAddr =
    options.localAddress && options.localAddress !== 'default'
      ? String(options.localAddress)
      : process.env.SONDRA_BIND_ADDRESS && process.env.SONDRA_BIND_ADDRESS !== 'default'
        ? String(process.env.SONDRA_BIND_ADDRESS)
        : null
  const autoAddr = !explicitAddr && !options._noAutoBind && !isLoopbackHost ? detectPrimaryIpv4() : null
  const effectiveLocalAddr = isLoopbackHost ? null : explicitAddr || autoAddr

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
    let settled = false
    const doneResolve = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    const doneReject = (err) => {
      if (settled) return
      settled = true
      reject(err)
    }

    const authorities = isHttps ? trustedAuthorities() : null
    const req = transport.request(parsed, {
      method,
      headers,
      agent: isHttps ? httpsAgent : httpAgent,
      ...(!isIpv6Literal && !isLoopbackHost ? { family: 4 } : {}),
      localAddress: effectiveLocalAddr || undefined,
      // The name is resolved by the connection itself, and refused there when it leads into a private network.
      ...(isLoopbackHost ? {} : { lookup: publicLookup }),
      // Certificates are always checked: a network that inspects HTTPS is handled by trusting
      // what the system trusts (`authorities`), never by switching the check off.
      ...(authorities ? { ca: authorities } : {}),
      timeout: options.timeout ?? 25_000,
      signal: options.signal,
    }, (res) => {
      res.once('end', () => req.setTimeout(0))
      const isRedirect = [301, 302, 303, 307, 308].includes(res.statusCode)
      if (options.redirect !== 'manual' && isRedirect && res.headers.location && redirectCount < 10) {
        res.resume()
        let nextUrl
        try {
          nextUrl = checkHop(new URL(res.headers.location, parsed.href), parsed)
        } catch (refused) {
          return doneReject(refused)
        }
        const nextMethod = (res.statusCode === 303 || ((res.statusCode === 301 || res.statusCode === 302) && method === 'POST')) ? 'GET' : method
        const nextOptions = { ...options, method: nextMethod, headers: headersForHop(headers, parsed, nextUrl) }
        if (nextMethod === 'GET') delete nextOptions.body
        return doneResolve(boundedFetch(nextUrl.href, nextOptions, redirectCount + 1))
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
      // One stream for the one body. Created anew on every read, each copy
      // started pulling from the same socket and the bytes went to whichever
      // was first — `stream.js` reads it twice.
      let webBody = null
      const response = {
        ok: res.statusCode >= 200 && res.statusCode < 300,
        status: res.statusCode,
        statusText: res.statusMessage || '',
        headers: headersObj,
        url: parsed.href,
        get body() {
          if (!webBody) {
            bodyUsed = true
            webBody = Readable.toWeb(res)
          }
          return webBody
        },
        async text() {
          if (bodyUsed) throw new Error('Body already used')
          bodyUsed = true
          return (await wholeBody(res)).toString('utf-8')
        },
        async json() {
          return JSON.parse(await this.text())
        },
        async arrayBuffer() {
          if (bodyUsed) throw new Error('Body already used')
          bodyUsed = true
          // A small Buffer lives inside a shared pool; its `.buffer` is the
          // whole pool, other data and all. Only its own bytes are the body.
          const joined = await wholeBody(res)
          return joined.buffer.slice(joined.byteOffset, joined.byteOffset + joined.byteLength)
        },
      }
      doneResolve(response)
    })

    req.on('timeout', () => {
      if (settled) {
        req.destroy()
        return
      }
      req.destroy(new Error(`Timeout after ${options.timeout ?? 25_000}ms`))
    })
    req.on('error', (err) => {
      if (settled) return
      if (autoAddr && !explicitAddr && !options._noAutoBind && !options.signal?.aborted) {
        doneResolve(boundedFetch(url, { ...options, _noAutoBind: true }, redirectCount))
        return
      }
      doneReject(err)
    })
    if (options.body) req.write(options.body)
    req.end()
  })
}

/**
 * Why nothing was found. Every extractor answers `null`, whatever the reason; whoever wants to say it hands in
 * `options.report`, an object the reason is written into (1.3.12: „kein aktiver Stream“ was the one sentence for a page
 * that is not there, one that lets no server through and one nobody could reach).
 *
 * `site-blocked` the site refuses the request · `not-there` no page under this address · `no-hosters` the page is there
 * and lists no stream · `unreachable` no answer at all · `site-error` the site answered with a fault of its own.
 */
function noteMiss(options, reason) {
  if (options?.report && !options.report.reason) options.report.reason = reason
}

/** The reason in an answer that is not OK. */
const missOfStatus = (status) =>
  status === 404 || status === 410 ? 'not-there' : status === 401 || status === 403 || status === 429 || status === 451 || status === 503 ? 'site-blocked' : 'site-error'

async function fetchHtml(url, options = {}) {
  const headers = {
    'User-Agent': DEFAULT_USER_AGENT,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
    'Accept-Language': 'de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7',
    ...options.headers,
  }
  let res
  try {
    res = await boundedFetch(url, {
      method: options.method || 'GET',
      headers,
      redirect: options.redirect || 'follow',
      signal: options.signal,
      body: options.body,
      localAddress: options.localAddress,
    })
  } catch (failure) {
    if (options.report) options.report.last = 'unreachable'
    throw failure
  }
  if (options.report) options.report.last = res.ok ? null : missOfStatus(res.status)
  return res
}

/* -------------------------------------------------------------------------- */
/* VOE Extractor                                                              */
/* -------------------------------------------------------------------------- */

function rot13(str) {
  return str.replace(/[a-zA-Z]/g, (c) => {
    const base = c <= 'Z' ? 65 : 97
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base)
  })
}

export async function extractVoe(url, options = {}) {
  try {
    let currentUrl = url
    let res = await fetchHtml(currentUrl, options)
    if (!res.ok) return null
    let html = await res.text()

    // 1. Follow any client-side redirect stub
    const redirectMatch = html.match(/(?:window\.)?location(?:\.href|\.replace)?\s*(?:=\s*|\()\s*['"]([^'"]+)['"]/i)
    if (redirectMatch && redirectMatch[1]) {
      try {
        currentUrl = new URL(redirectMatch[1], currentUrl).href
        res = await fetchHtml(currentUrl, options)
        if (res.ok) html = await res.text()
      } catch {
        /* continue with current HTML */
      }
    }

    const titleMatch = html.match(/<title>([^<]+)<\/title>/i) || html.match(/property="og:title"\s+content="([^"]+)"/i)
    const fallbackTitle = titleMatch ? titleMatch[1].replace(/ - VOE.*$/i, '').trim() : 'VOE Video'

    // 2. Decode modern application/json script tags
    const scriptMatches = html.matchAll(
      /<script\b[^>]*\btype\s*=\s*(['"])application\/json\1[^>]*>([\s\S]*?)<\/script>/gi,
    )
    for (const match of scriptMatches) {
      try {
        const rawJson = JSON.parse(match[2].trim())
        const encodedStr = Array.isArray(rawJson) && typeof rawJson[0] === 'string' ? rawJson[0] : null
        if (!encodedStr) continue

        let step1 = rot13(encodedStr)
        for (const pat of ['@$', '^^', '~@', '%?', '*~', '!!', '#&']) {
          step1 = step1.replaceAll(pat, '')
        }
        const step2 = Buffer.from(step1, 'base64').toString('latin1')
        const step3 = Array.from(step2)
          .map((c) => String.fromCharCode(c.charCodeAt(0) - 3))
          .join('')
        const step4 = step3.split('').reverse().join('')
        const step5 = Buffer.from(step4, 'base64').toString('utf-8')
        const data = JSON.parse(step5)

        const streamUrl = data.source || data.direct_access_url
        if (streamUrl) {
          return {
            title: data.title || fallbackTitle,
            url: streamUrl,
            isHls: streamUrl.includes('.m3u8') || Boolean(data.source),
            referer: currentUrl,
            hoster: 'VOE',
          }
        }
      } catch {
        // Skip non-stream JSON payloads
      }
    }

    // 2b. Check for wc0 / sourcesContent script variable payload
    const wcMatch = html.match(/(?:var|const|let)\s+(?:wc0|sourcesContent|payload)\s*=\s*['"]([A-Za-z0-9+/=@$^~%*!#&]+)['"]/)
    if (wcMatch) {
      try {
        let step1 = rot13(wcMatch[1])
        for (const pat of ['@$', '^^', '~@', '%?', '*~', '!!', '#&']) {
          step1 = step1.replaceAll(pat, '')
        }
        const step2 = Buffer.from(step1, 'base64').toString('latin1')
        const step3 = Array.from(step2)
          .map((c) => String.fromCharCode(c.charCodeAt(0) - 3))
          .join('')
        const step4 = step3.split('').reverse().join('')
        const step5 = Buffer.from(step4, 'base64').toString('utf-8')
        const data = JSON.parse(step5)

        const streamUrl = data.source || data.direct_access_url
        if (streamUrl) {
          return {
            title: data.title || fallbackTitle,
            url: streamUrl,
            isHls: streamUrl.includes('.m3u8') || Boolean(data.source),
            referer: currentUrl,
            hoster: 'VOE',
          }
        }
      } catch {}
    }

    // 3. Fallback: Check for inline HLS/MP4 definitions or wc0 variable
    const hlsMatch = html.match(/['"]hls['"]\s*:\s*['"]([^'"]+)['"]/i)
    if (hlsMatch && hlsMatch[1]) {
      let candidate = hlsMatch[1]
      if (!candidate.startsWith('http')) {
        try {
          candidate = Buffer.from(candidate, 'base64').toString('utf-8')
        } catch {}
      }
      if (candidate.startsWith('http')) {
        return {
          title: fallbackTitle,
          url: candidate,
          isHls: true,
          referer: currentUrl,
          hoster: 'VOE',
        }
      }
    }

    const mp4Match = html.match(/['"]mp4['"]\s*:\s*['"]([^'"]+)['"]/i)
    if (mp4Match && mp4Match[1]) {
      let candidate = mp4Match[1]
      if (!candidate.startsWith('http')) {
        try {
          candidate = Buffer.from(candidate, 'base64').toString('utf-8')
        } catch {}
      }
      if (candidate.startsWith('http')) {
        return {
          title: fallbackTitle,
          url: candidate,
          isHls: false,
          referer: currentUrl,
          hoster: 'VOE',
        }
      }
    }

    // 4. Generic m3u8 scan in script
    const directM3u8 = html.match(/(https?:\/\/[^'"\s]+\.m3u8[^'"\s]*)/)
    if (directM3u8) {
      return {
        title: fallbackTitle,
        url: directM3u8[1],
        isHls: true,
        referer: currentUrl,
        hoster: 'VOE',
      }
    }

    return null
  } catch {
    return null
  }
}

/* -------------------------------------------------------------------------- */
/* FileMoon Extractor                                                         */
/* -------------------------------------------------------------------------- */

function tryDecryptFilemoonAesGcm(key, iv, ciphertext, tag) {
  if (!key || key.length !== 32 || !iv || !ciphertext || !tag || tag.length !== 16) return null
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAuthTag(tag)
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
    return JSON.parse(decrypted.toString('utf-8'))
  } catch {
    return null
  }
}

function decryptFilemoonPlayback(pb) {
  if (!pb || typeof pb !== 'object') return null
  const payloads = []
  if (pb.iv && pb.payload) payloads.push({ iv: pb.iv, payload: pb.payload })
  if (pb.iv2 && pb.payload2) payloads.push({ iv: pb.iv2, payload: pb.payload2 })
  if (payloads.length === 0) return null

  const rawParts = []
  if (Array.isArray(pb.key_parts)) rawParts.push(...pb.key_parts)
  if (Array.isArray(pb.decrypt_keys)) {
    rawParts.push(...pb.decrypt_keys)
  } else if (pb.decrypt_keys && typeof pb.decrypt_keys === 'object') {
    if (pb.decrypt_keys.edge_1) rawParts.push(pb.decrypt_keys.edge_1)
    if (pb.decrypt_keys.edge_2) rawParts.push(pb.decrypt_keys.edge_2)
  }
  const keyParts = rawParts
    .filter((p) => typeof p === 'string' && p.length > 0)
    .map((p) => Buffer.from(p, 'base64url'))
  if (keyParts.length === 0) return null

  // Candidate 32-byte keys: classic direct concat first, then modern Byse/FileMoon
  // payloads (v11/v18+) which embed two 16-byte key halves among 24-byte decoys.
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
      const parsed = tryDecryptFilemoonAesGcm(key, iv, ciphertext, tag)
      if (parsed && (Array.isArray(parsed.sources) || parsed.url || parsed.file)) return parsed
    }
  }
  return null
}

export async function extractFilemoon(url, options = {}) {
  try {
    let currentUrl = url
    let res = await fetchHtml(currentUrl, options)
    if (!res.ok) return null
    if (res.url) currentUrl = res.url
    let html = await res.text()

    // 1. Follow iframe if player is nested
    const iframeMatch = html.match(/<iframe\b[^>]*\bsrc\s*=\s*['"]([^'"]+)['"]/i)
    if (iframeMatch && iframeMatch[1] && !iframeMatch[1].includes('about:blank')) {
      try {
        const iframeUrl = new URL(iframeMatch[1], currentUrl).href
        const iframeRes = await fetchHtml(iframeUrl, {
          ...options,
          headers: { ...options.headers, Referer: currentUrl },
        })
        if (iframeRes.ok) {
          html = await iframeRes.text()
          currentUrl = iframeRes.url || iframeUrl
        }
      } catch {
        /* continue with parent HTML */
      }
    }

    const parsed = new URL(currentUrl)
    const code = parsed.pathname.replace(/\/$/, '').split('/').pop()

    // 2. Approach A: Modern /api/videos/{code} AES-256-GCM
    if (code && code !== 'e' && code !== 'd') {
      try {
        // Handle basePath if path has prefixes (e.g. mock server or subdirectory)
        const pathPrefix = parsed.pathname.includes('/filemoon/') ? '/filemoon' : ''
        const apiUrl = `${parsed.protocol}//${parsed.host}${pathPrefix}/api/videos/${code}`
        const apiRes = await fetchHtml(apiUrl, {
          ...options,
          headers: {
            Referer: currentUrl,
            'User-Agent': DEFAULT_USER_AGENT,
            Accept: 'application/json, text/javascript, */*',
            'X-Requested-With': 'XMLHttpRequest',
          },
        })
        if (apiRes.ok) {
          const data = await apiRes.json()
          const parsedPb = decryptFilemoonPlayback(data?.playback)
          if (parsedPb) {
            const hls = parsedPb.sources?.find((s) => s.mime_type?.includes('mpegurl') || s.url?.includes('.m3u8') || s.file?.includes('.m3u8')) ||
              parsedPb.sources?.[0]
            const rawStreamUrl = hls?.url || hls?.file || parsedPb.url || parsedPb.file
            if (rawStreamUrl) {
              const streamUrl = new URL(rawStreamUrl, currentUrl).href
              return {
                title: data.title || 'FileMoon Video',
                url: streamUrl,
                isHls: true,
                referer: currentUrl,
                hoster: 'Filemoon',
              }
            }
          }
        }
      } catch {
        /* fall through to packed code */
      }
    }

    // 3. Approach B: Unpack packed JavaScript
    const unpacked = unpackPackedJs(html)
    const searchTarget = unpacked || html

    const fileMatch =
      searchTarget.match(/file\s*:\s*['"]([^'"]+\.m3u8[^'"]*)['"]/) ||
      searchTarget.match(/sources\s*:\s*\[\s*\{\s*file\s*:\s*['"]([^'"]+)['"]/) ||
      searchTarget.match(/(https?:\/\/[^'"\s]+\.m3u8[^'"\s]*)/)

    if (fileMatch && fileMatch[1]) {
      const titleMatch = html.match(/<title>([^<]+)<\/title>/i)
      const title = titleMatch ? titleMatch[1].replace(/ - FileMoon.*$/i, '').trim() : 'FileMoon Video'
      const streamUrl = new URL(fileMatch[1], currentUrl).href
      return {
        title,
        url: streamUrl,
        isHls: true,
        referer: currentUrl,
        hoster: 'Filemoon',
      }
    }

    return null
  } catch {
    return null
  }
}

/* -------------------------------------------------------------------------- */
/* Vidmoly Extractor                                                          */
/* -------------------------------------------------------------------------- */

export async function extractVidmoly(url, options = {}) {
  try {
    const parsed = new URL(url)
    const embedMatch = parsed.pathname.match(/\/embed-([a-zA-Z0-9]+)\.html/) || parsed.pathname.match(/\/([a-zA-Z0-9]+)$/)
    const embedId = embedMatch ? embedMatch[1] : ''
    const targetUrl = embedId && !parsed.pathname.includes('/embed-') ? `${parsed.origin}/embed-${embedId}.html` : url
    const referer = `${parsed.origin}/`

    const headers = {
      'User-Agent': DEFAULT_USER_AGENT,
      Referer: referer,
      Cookie: embedId ? `cf_turnstile_demo_pass_${embedId}=1` : '',
      ...options.headers,
    }

    const res = await fetchHtml(targetUrl, { ...options, headers })
    if (!res.ok) return null
    const html = await res.text()
    if (isVerificationGateHtml(html)) return null

    const unpacked = unpackPackedJs(html)
    const searchTarget = unpacked ? `${html}\n${unpacked}` : html

    const match =
      searchTarget.match(/sources\s*:\s*\[\s*\{\s*file\s*:\s*['"]([^'"]+)['"]/) ||
      searchTarget.match(/file\s*:\s*['"](https?:\/\/[^'"]+\.(?:m3u8|mp4)[^'"]*)['"]/) ||
      searchTarget.match(/['"](https?:\/\/[^'"]+\.m3u8[^'"]*)['"]/)
    if (!match) return null

    const streamUrl = new URL(match[1], targetUrl).href
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i)
    const title = titleMatch ? titleMatch[1].replace(/ - Vidmoly.*$/i, '').trim() : 'Vidmoly Video'

    return {
      title,
      url: streamUrl,
      isHls: streamUrl.includes('.m3u8'),
      referer,
      hoster: 'Vidmoly',
    }
  } catch {
    return null
  }
}

/* -------------------------------------------------------------------------- */
/* DoodStream Extractor                                                       */
/* -------------------------------------------------------------------------- */

export async function extractDoodstream(url, options = {}) {
  try {
    let normalizedUrl = url.replace(/\/(?:d|f)\//, '/e/')
    if (!normalizedUrl.includes('/e/')) {
      normalizedUrl = normalizedUrl.replace(/\/([a-zA-Z0-9]+)$/, '/e/$1')
    }
    const res = await fetchHtml(normalizedUrl, options)
    if (!res.ok) return null
    const html = await res.text()
    if (isVerificationGateHtml(html)) return null

    const passMatch = html.match(/\/pass_md5\/[^'"<>\s]+/)
    if (!passMatch) return null

    const baseOrigin = new URL(res.url || normalizedUrl).origin
    const passUrl = `${baseOrigin}${passMatch[0]}`

    const passRes = await fetchHtml(passUrl, {
      ...options,
      headers: { Referer: res.url || normalizedUrl, 'User-Agent': DEFAULT_USER_AGENT },
    })
    if (!passRes.ok) return null
    const baseStream = (await passRes.text()).trim()
    if (!baseStream || baseStream.includes('RELOAD')) return null

    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    let token = ''
    for (let i = 0; i < 10; i++) token += alphabet.charAt(Math.floor(Math.random() * alphabet.length))
    const rawUrl = `${baseStream}${token}?token=${passMatch[0].split('/').pop()}&expiry=${Date.now()}`
    const finalUrl = rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl

    const titleMatch = html.match(/<title>([^<]+)<\/title>/i)
    const title = titleMatch ? titleMatch[1].replace(/ - Dood.*$/i, '').trim() : 'DoodStream Video'

    return {
      title,
      url: finalUrl,
      isHls: false,
      referer: res.url || normalizedUrl,
      hoster: 'Doodstream',
    }
  } catch {
    return null
  }
}

/* -------------------------------------------------------------------------- */
/* Streamtape Extractor                                                       */
/* -------------------------------------------------------------------------- */

export async function extractStreamtape(url, options = {}) {
  try {
    const normalizedUrl = url.replace(/\/v\//, '/e/')
    const res = await fetchHtml(normalizedUrl, options)
    if (!res.ok) return null
    const html = await res.text()
    if (isVerificationGateHtml(html)) return null

    // Streamtape constructs URL in JavaScript by concatenating substrings
    const match =
      html.match(/ById\(['"]([a-zA-Z0-9_]*link[a-zA-Z0-9_]*)['"]\)\.innerHTML\s*=\s*([^;]+);/i) ||
      html.match(/innerHTML\s*=\s*([^\n;]+norobotlink[^\n;]+)/i) ||
      html.match(/(['"]\/\/streamtape\.com\/get_video\?[^;]+)/i)

    let finalLink = null
    if (match) {
      const expr = match[2] || match[1]
      // Split on '+' and evaluate string substrings
      const parts = expr.split('+')
      let assembled = ''
      for (const part of parts) {
        const strMatch = part.match(/['"]([^'"]*)['"]/)
        if (!strMatch) continue
        let val = strMatch[1]
        // Sum up all .substring(n) / .substr(n) offsets in this part
        const subMatches = [...part.matchAll(/\.substr(?:ing)?\((\d+)\)/g)]
        for (const sm of subMatches) {
          val = val.substring(Number(sm[1]))
        }
        assembled += val
      }
      if (assembled) {
        let link = assembled.startsWith('//') ? `https:${assembled}` : assembled
        if (!link.startsWith('http')) link = `https://${link}`
        if (!link.includes('stream=1')) link += (link.includes('?') ? '&' : '?') + 'stream=1'
        finalLink = link
      }
    }

    if (!finalLink) {
      // Fallback: search get_video in page
      const gvMatch = html.match(/(https?:\/\/[^'"]+(?:streamtape\.com|tapecontent\.net)\/get_video\?[^'"]+)/)
      if (gvMatch) {
        let link = gvMatch[1]
        if (!link.includes('stream=1')) link += (link.includes('?') ? '&' : '?') + 'stream=1'
        finalLink = link
      }
    }

    if (!finalLink) return null

    const titleMatch = html.match(/<title>([^<]+)<\/title>/i) || html.match(/name="og:title"\s+content="([^"]+)"/i)
    const title = titleMatch ? titleMatch[1].replace(/ - Streamtape.*$/i, '').trim() : 'Streamtape Video'

    return {
      title,
      url: finalLink,
      isHls: false,
      referer: normalizedUrl || 'https://streamtape.com/',
      hoster: 'Streamtape',
    }
  } catch {
    return null
  }
}

/* -------------------------------------------------------------------------- */
/* Vidoza Extractor                                                           */
/* -------------------------------------------------------------------------- */

export async function extractVidoza(url, options = {}) {
  try {
    const targetUrl = url.replace(/\/([a-zA-Z0-9]+)(\.html)?$/, (m, id) => (id.startsWith('embed-') ? m : `/embed-${id}.html`))
    const res = await fetchHtml(targetUrl, options)
    if (!res.ok) return null
    const html = await res.text()
    if (isVerificationGateHtml(html)) return null

    const srcMatch =
      html.match(/<source\b[^>]*\bsrc=['"]([^'"]+)['"][^>]*>/i) ||
      html.match(/sourcesCode\s*:\s*\[\{\s*src\s*:\s*['"]([^'"]+)['"]/i) ||
      html.match(/file\s*:\s*['"](https?:\/\/[^'"]+\.(?:mp4|m3u8)[^'"]*)['"]/i) ||
      html.match(/file\s*:\s*['"]([^'"]+\.mp4[^'"]*)['"]/i)

    if (!srcMatch) return null

    const streamUrl = new URL(srcMatch[1], targetUrl).href
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i)
    const title = titleMatch ? titleMatch[1].replace(/ - Vidoza.*$/i, '').trim() : 'Vidoza Video'

    return {
      title,
      url: streamUrl,
      isHls: streamUrl.includes('.m3u8'),
      referer: targetUrl || 'https://vidoza.net/',
      hoster: 'Vidoza',
    }
  } catch {
    return null
  }
}

/* -------------------------------------------------------------------------- */
/* AniWorld & SerienStream (s.to) Parser                                      */
/* -------------------------------------------------------------------------- */

const LANGUAGE_LABELS = {
  1: 'Deutsch',
  2: 'Englisch Sub',
  3: 'Deutsch Sub',
}

function decodeHtmlEntities(str) {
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

function stripTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' '))
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function parseAniworldPath(pathname) {
  const m = String(pathname || '').match(/^\/(anime|serie)(?:\/(stream))?\/(?!stream(?:\/|$))([^/?#]+)(?:\/(.*))?$/i)
  if (!m) return null
  const type = m[1].toLowerCase()
  const hasStreamPrefix = Boolean(m[2])
  const slug = m[3]
  return {
    type,
    hasStreamPrefix,
    slug,
    basePath: `/${type}${hasStreamPrefix ? '/stream' : ''}/${slug}`,
    canonicalBasePath: `/${type}/${slug}`,
    rest: m[4] || '',
  }
}

function extractCookieHeader(res) {
  try {
    const list =
      typeof res?.headers?.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [res?.headers?.get('set-cookie')].filter(Boolean)
    return list
      .map((c) => String(c || '').split(';')[0].trim())
      .filter((p) => p.includes('='))
      .join('; ')
  } catch {
    return ''
  }
}

function mergeCookieHeaders(existing, extra) {
  const parts = [existing, extra].filter((s) => typeof s === 'string' && s.trim().length > 0)
  if (parts.length === 0) return ''
  const map = new Map()
  for (const part of parts) {
    for (const pair of part.split(';')) {
      const trimmed = pair.trim()
      const eq = trimmed.indexOf('=')
      if (eq > 0) map.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim())
    }
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
}

function extractAniworldSeriesTitle(html) {
  const legacySeries =
    html.match(/<div\b[^>]*class=['"][^'"]*series-title[^'"]*['"][^>]*>[\s\S]*?<h1[^>]*>[\s\S]*?<span>([^<]+)<\/span>/i) ||
    html.match(/<h1\b[^>]*\bitemprop=['"]name['"][^>]*>[\s\S]*?<span>([^<]+)<\/span>/i)
  if (legacySeries?.[1]) return decodeHtmlEntities(legacySeries[1])

  const heroTitle = html.match(/<h1\b[^>]*class=['"][^'"]*series-hero__title[^'"]*['"][^>]*>([\s\S]*?)<\/h1>/i)
  if (heroTitle?.[1]) {
    const cleaned = stripTags(heroTitle[1])
    if (cleaned) return cleaned
  }

  const infoCardTitle = html.match(
    /<h2\b[^>]*class=['"][^'"]*series-info-card__title[^'"]*['"][^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i,
  )
  if (infoCardTitle?.[1]) {
    const cleaned = stripTags(infoCardTitle[1])
    if (cleaned) return cleaned
  }

  const episodeContext = html.match(
    /<span\b[^>]*class=['"][^'"]*episode-title__context[^'"]*['"][^>]*>([\s\S]*?)<\/span>/i,
  )
  if (episodeContext?.[1]) {
    const firstPart = stripTags(episodeContext[1]).split('·')[0].trim()
    if (firstPart) return firstPart
  }

  const stoH1 = html.match(/<h1\b[^>]*class=['"][^'"]*\bh2\b[^'"]*['"][^>]*>([\s\S]*?)<\/h1>/i)
  if (stoH1?.[1]) {
    const cleaned = stripTags(stoH1[1])
    if (cleaned) return cleaned
  }

  const ogTitle = html.match(/<meta\b[^>]*property=['"]og:title['"][^>]*content=['"]([^'"]+)['"]/i)
  if (ogTitle?.[1]) {
    const cleaned = decodeHtmlEntities(ogTitle[1])
      .replace(/\s+(?:S\d+E\d+|Staffel\s+\d+)(?:\s*\|\s*(?:AniWorld|SerienStream|S\.to).*)?$/i, '')
      .replace(/\s*\|\s*(?:AniWorld|SerienStream|S\.to).*$/i, '')
      .trim()
    if (cleaned) return cleaned
  }

  return 'Anime'
}

function extractAniworldEpisodeTitle(html) {
  const legacyGerman = html.match(/<span\b[^>]*class=['"][^'"]*episodeGermanTitle[^'"]*['"][^>]*>([^<]+)<\/span>/i)
  if (legacyGerman?.[1]) return decodeHtmlEntities(legacyGerman[1])

  const legacyEnglish = html.match(/<small\b[^>]*class=['"][^'"]*episodeEnglishTitle[^'"]*['"][^>]*>([^<]+)<\/small>/i)
  if (legacyEnglish?.[1]) return decodeHtmlEntities(legacyEnglish[1])

  const newMain = html.match(/<span\b[^>]*class=['"][^'"]*episode-title__main[^'"]*['"][^>]*>([\s\S]*?)<\/span>/i)
  if (newMain?.[1]) {
    const cleaned = stripTags(newMain[1])
    if (cleaned) return cleaned
  }

  const stoSub = html.match(/<h2\b[^>]*class=['"][^'"]*\bh4\b[^'"]*['"][^>]*>([\s\S]*?)<\/h2>/i)
  if (stoSub?.[1]) {
    const cleaned = stripTags(stoSub[1]).replace(/^S\d+E\d+\s*:\s*/i, '').trim()
    if (cleaned) return cleaned
  }

  return ''
}

function isVerificationGateHtml(html) {
  if (!html) return false
  return /cf-turnstile|challenges\.cloudflare\.com|player-prepare-form|frameBridge|data-altcha|ddos-guard/i.test(html)
}

function resolveLangKeyFromAttrs(langIdRaw, trackKeyRaw, langLabelRaw) {
  const trackKey = String(trackKeyRaw || '').toLowerCase().trim()
  if (trackKey === 'de') return 1
  if (trackKey === 'ja+de' || trackKey === 'de+sub') return 3
  if (trackKey === 'ja+en' || trackKey === 'en+sub') return 2

  if (langIdRaw && /^\d+$/.test(String(langIdRaw).trim())) {
    return Number(langIdRaw)
  }

  const label = String(langLabelRaw || '').toLowerCase()
  if (/deutsch.*untertitel|ger[-_ ]?sub/i.test(label)) return 3
  if (/deutsch|german/i.test(label)) return 1
  if (/englisch|english/i.test(label)) return 2
  return 1
}

function extractAniworldHosters(html, baseOrigin) {
  const hosterEntries = []
  const seenTargets = new Set()

  const addEntry = ({ langKey, langLabel, hosterName, rawTarget, linkId }) => {
    if (!rawTarget) return
    const cleanTarget = decodeHtmlEntities(rawTarget)
    let redirectUrl
    try {
      redirectUrl = new URL(cleanTarget, baseOrigin).href
    } catch {
      return
    }
    const dedupeKey = linkId ? `id:${linkId}` : `url:${redirectUrl}`
    if (seenTargets.has(dedupeKey)) return
    seenTargets.add(dedupeKey)
    hosterEntries.push({
      langKey,
      langLabel: LANGUAGE_LABELS[langKey] || (langLabel ? decodeHtmlEntities(langLabel) : 'Sprache'),
      hosterName: (hosterName ? decodeHtmlEntities(hosterName) : '') || 'Provider',
      redirectUrl,
    })
  }

  // 1. Modern AniWorld & SerienStream (Laravel) buttons:
  //    <button ... data-link-id="..." data-play-url="/r?t=..." data-provider-name="VOE"
  //            data-language-label="Deutsch · Synchron" data-track-key="de" data-language-id="1">
  const playTagMatches = html.matchAll(
    /<(?:button|a|li|div)\b[^>]*\bdata-play-url=['"]([^'"]+)['"][^>]*>/gi,
  )
  for (const match of playTagMatches) {
    const tag = match[0]
    const rawTarget = match[1]
    const linkId = tag.match(/\bdata-link-id=['"]([^'"]+)['"]/i)?.[1] || ''
    const providerAttr = tag.match(/\bdata-provider-name=['"]([^'"]+)['"]/i)?.[1] || ''
    const langIdRaw = tag.match(/\bdata-language-id=['"](\d+)['"]/i)?.[1] || ''
    const trackKeyRaw = tag.match(/\bdata-track-key=['"]([^'"]+)['"]/i)?.[1] || ''
    const langLabelRaw = tag.match(/\bdata-language-label=['"]([^'"]+)['"]/i)?.[1] || ''
    const langKey = resolveLangKeyFromAttrs(langIdRaw, trackKeyRaw, langLabelRaw)
    addEntry({
      langKey,
      langLabel: langLabelRaw,
      hosterName: providerAttr || 'Provider',
      rawTarget,
      linkId,
    })
  }

  // 2. Legacy AniWorld markup: <li class="... episodeLink..." data-lang-key="X" data-link-target="/redirect/Y">
  if (hosterEntries.length === 0) {
    const liMatches = html.matchAll(/<li\b[^>]*class=['"][^'"]*episodeLink[^'"]*['"][^>]*>([\s\S]*?)<\/li>/gi)
    for (const match of liMatches) {
      const liInner = match[1]
      const wholeLi = match[0]

      const langMatch = wholeLi.match(/data-lang-key=['"](\d+)['"]/)
      const linkId = wholeLi.match(/data-link-id=['"]([^'"]+)['"]/)?.[1] || ''
      const targetMatch =
        wholeLi.match(/data-link-target=['"]([^'"]+)['"]/) ||
        wholeLi.match(/href=['"]([^'"]*\/redirect\/\d+)['"]/)
      const hosterNameMatch =
        liInner.match(/<h4[^>]*>([^<]+)<\/h4>/i) ||
        wholeLi.match(/title=['"](?:Hoster\s+)?([A-Za-z0-9_-]+)['"]/i)

      if (targetMatch && hosterNameMatch) {
        const langKey = langMatch ? Number(langMatch[1]) : 1
        addEntry({
          langKey,
          langLabel: LANGUAGE_LABELS[langKey] || 'Sprache',
          hosterName: hosterNameMatch[1].trim(),
          rawTarget: targetMatch[1],
          linkId,
        })
      }
    }
  }

  // 3. Fallback: scan directly for legacy /redirect/ links
  if (hosterEntries.length === 0) {
    const redirectMatches = html.matchAll(/href=['"](\/redirect\/\d+)['"][^>]*>[\s\S]*?<h4[^>]*>([^<]+)<\/h4>/gi)
    for (const m of redirectMatches) {
      addEntry({
        langKey: 1,
        langLabel: 'Standard',
        hosterName: m[2].trim(),
        rawTarget: m[1],
      })
    }
  }

  return hosterEntries
}

/**
 * Resolves an aniworld.to / s.to /r?t=... or /redirect/{id} link to its hoster destination.
 */
async function resolveAniworldRedirect(redirectUrl, referer, options = {}) {
  try {
    const res = await fetchHtml(redirectUrl, {
      ...options,
      redirect: 'manual',
      headers: { Referer: referer, ...options.headers },
    })
    const loc = res.headers.get('location')
    if (loc) {
      const resolved = new URL(loc, redirectUrl).href
      // Reject redirects back to the portal's own login/verify pages
      try {
        const dest = new URL(resolved)
        const src = new URL(redirectUrl)
        if (dest.hostname === src.hostname && /^\/(?:login|register|verify|captcha)/i.test(dest.pathname)) {
          return null
        }
      } catch {}
      return resolved
    }
    if (res.status === 410 || res.status === 403 || res.status === 429) {
      return null
    }
    // If followed by fetch mock to another origin
    if (res.url && res.url !== redirectUrl) {
      try {
        if (new URL(res.url).hostname !== new URL(redirectUrl).hostname) {
          return res.url
        }
      } catch {
        return res.url
      }
    }
    if (res.ok) {
      const text = await res.text()
      if (isVerificationGateHtml(text)) return null
      const metaMatch = text.match(/<meta[^>]+http-equiv=['"]refresh['"][^>]+content=['"]\d+;\s*url=['"]?([^'">]+)/i)
      if (metaMatch) return new URL(metaMatch[1], redirectUrl).href
      const jsMatch = text.match(/(?:window\.)?location(?:\.href|\.replace)?\s*(?:=\s*|\()\s*['"]([^'"]+)['"]/i)
      if (jsMatch) return new URL(jsMatch[1], redirectUrl).href
      const linkMatch = text.match(/<a\b[^>]+href=['"]([^'"]+)['"][^>]*>\s*(?:hier|click|weiter|redirect)/i)
      if (linkMatch) return new URL(linkMatch[1], redirectUrl).href
    }
    return null
  } catch {
    return null
  }
}

/**
 * Known live mirrors for domains whose primary hostname can be DNS-blocked or
 * discontinued (e.g. `s.to` -> `serienstream.to`). Only attempted when the
 * primary request fails at the network level or returns a non-OK status.
 */
const ANIWORLD_MIRROR_FALLBACKS = {
  's.to': 'serienstream.to',
  'www.s.to': 'serienstream.to',
  'serienstream.sx': 'serienstream.to',
  'www.serienstream.sx': 'serienstream.to',
  'aniworld.la': 'aniworld.to',
  'www.aniworld.la': 'aniworld.to',
}

function mirrorFallbackUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl)
    const replacement = ANIWORLD_MIRROR_FALLBACKS[parsed.hostname.toLowerCase()]
    if (!replacement) return null
    parsed.hostname = replacement
    return parsed.href
  } catch {
    return null
  }
}

async function fetchAniworldWithFallback(rawUrl, options = {}) {
  let primaryError = null
  let res = null
  try {
    res = await fetchHtml(rawUrl, options)
    if (res.ok) return { res, effectiveUrl: res.url || rawUrl }
  } catch (err) {
    primaryError = err
  }
  const candidates = []
  const altUrl = mirrorFallbackUrl(rawUrl)
  if (altUrl) candidates.push(altUrl)
  const strippedPrimary = rawUrl.replace(/\/(anime|serie)\/stream\//i, '/$1/')
  if (strippedPrimary !== rawUrl) candidates.push(strippedPrimary)
  if (altUrl) {
    const strippedAlt = altUrl.replace(/\/(anime|serie)\/stream\//i, '/$1/')
    if (strippedAlt !== altUrl) candidates.push(strippedAlt)
  }
  // … and the other way round: a site that still wants „/stream/“.
  if (strippedPrimary === rawUrl) {
    const legacy = rawUrl.replace(/^(https?:\/\/[^/]+)\/(anime|serie)\//i, '$1/$2/stream/')
    if (legacy !== rawUrl && res && missOfStatus(res.status) === 'not-there') candidates.push(legacy)
  }
  for (const candidate of candidates) {
    try {
      const altRes = await fetchHtml(candidate, options)
      if (altRes.ok) {
        return { res: altRes, effectiveUrl: altRes.url || candidate }
      }
      if (!res) res = altRes
    } catch {
      // Try next fallback candidate.
    }
  }
  if (res) return { res, effectiveUrl: res.url || rawUrl }
  throw primaryError || new Error('AniWorld/SerienStream nicht erreichbar')
}

const LANGUAGE_GENRE_SLUGS = new Set([
  'ger',
  'gersub',
  'engsub',
  'eng',
  'sub',
  'dub',
  'deutsch',
  'englisch',
  'german',
  'english',
])

/**
 * Extracts all structured series metadata and season/movie tabs from an
 * AniWorld or SerienStream HTML page.
 */
function extractAniworldRichMetadata(html, baseUrl, slugPattern) {
  const seriesTitle = extractAniworldSeriesTitle(html)

  // Cover image (prefer full desktop poster over data: placeholders)
  const coverCandidates = [
    html.match(/<div\b[^>]*class=['"][^'"]*series-hero__poster[^'"]*['"][^>]*>[\s\S]*?<img[^>]+data-src=['"]([^'"]+)['"]/i)?.[1],
    html.match(/<div\b[^>]*class=['"][^'"]*seriesCoverBox[^'"]*['"][^>]*>[\s\S]*?<img[^>]+(?:data-src|src)=['"]([^'"]+)['"]/i)?.[1],
    html.match(/<img[^>]+data-src=['"]([^'"]*\/media\/images\/channel\/[^'"]+)['"]/i)?.[1],
    html.match(/<img[^>]+itemprop=['"]image['"][^>]+(?:data-src|src)=['"]([^'"]+)['"]/i)?.[1],
    html.match(/<meta\b[^>]*property=['"]og:image['"][^>]*content=['"]([^'"]+)['"]/i)?.[1],
  ].filter((u) => u && !/^data:/i.test(u.trim()))
  let coverUrl = null
  if (coverCandidates.length > 0) {
    try {
      coverUrl = new URL(decodeHtmlEntities(coverCandidates[0]), baseUrl).href
    } catch {
      coverUrl = null
    }
  }

  // Description
  const descMatch =
    html.match(/data-full-description=['"]([^'"]+)['"]/i) ||
    html.match(/<span\b[^>]*\bdata-desc-body\b[^>]*>([\s\S]*?)<\/span>/i) ||
    html.match(/<span\b[^>]*class=['"][^'"]*description-text[^'"]*['"][^>]*>([\s\S]*?)<\/span>/i) ||
    html.match(/<p\b[^>]*class=['"][^'"]*seri_des[^'"]*['"][^>]*>([\s\S]*?)<\/p>/i)
  const description = descMatch ? stripTags(descMatch[1]) || null : null

  // Genres (collect visible and hidden `data-genre-extra` items, skip language chips)
  const genres = []
  const seenGenres = new Set()
  const pushGenre = (slug, rawLabel) => {
    const cleanSlug = String(slug || '').toLowerCase().trim()
    if (cleanSlug && LANGUAGE_GENRE_SLUGS.has(cleanSlug)) return
    const label = stripTags(rawLabel || '').trim()
    if (!label || label.length > 42 || /^[\d+%]+$/.test(label)) return
    const key = label.toLowerCase()
    if (seenGenres.has(key)) return
    seenGenres.add(key)
    genres.push(label)
  }

  const genreBlocks = [
    ...html.matchAll(/<(?:div|span|ul)\b[^>]*(?:data-genre-list|class=['"][^'"]*(?:series-hero__genres|genres)[^'"]*['"])[^>]*>([\s\S]*?)<\/(?:div|ul)>/gi),
  ]
  for (const block of genreBlocks) {
    for (const m of block[1].matchAll(/<a\b[^>]*href=['"][^'"]*\/genre\/([^/'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi)) {
      pushGenre(m[1], m[2])
    }
  }
  if (genres.length === 0) {
    const metaGenreSpan = html.match(/<span\b[^>]*class=['"][^'"]*series-hero__meta-genres[^'"]*['"][^>]*>([\s\S]*?)<\/button>/i)
    if (metaGenreSpan) {
      for (const m of metaGenreSpan[1].matchAll(/<a\b[^>]*href=['"][^'"]*\/genre\/([^/'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi)) {
        pushGenre(m[1], m[2])
      }
    }
  }
  if (genres.length === 0) {
    // Fallback for SerienStream & legacy layouts: scan header region before episode list
    const headCutoff = html.indexOf('<table')
    const headSlice = headCutoff > 0 ? html.slice(0, Math.min(headCutoff, 45_000)) : html.slice(0, 35_000)
    for (const m of headSlice.matchAll(/<a\b[^>]*href=['"][^'"]*\/genre\/([^/'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi)) {
      pushGenre(m[1], m[2])
    }
  }

  // Years & ongoing indicator
  const headSection = html.slice(0, Math.min(html.length, 35_000))
  const yearLinks = [...headSection.matchAll(/<a\b[^>]*href=['"]\/jahr\/(\d{4})['"][^>]*>\s*(\d{4})\s*<\/a>/gi)].map((m) =>
    Number(m[1]),
  )
  let yearStart = yearLinks.length > 0 ? yearLinks[0] : null
  let yearEnd = yearLinks.length > 1 ? yearLinks[1] : null
  if (!yearStart) {
    const startMatch = headSection.match(/itemprop=['"]startDate['"][^>]*>[\s\S]*?(\d{4})/i)
    if (startMatch) yearStart = Number(startMatch[1])
  }
  if (!yearEnd) {
    const endMatch = headSection.match(/itemprop=['"]endDate['"][^>]*>[\s\S]*?(\d{4}|Heute|\?)/i)
    if (endMatch && /^\d{4}$/.test(endMatch[1])) yearEnd = Number(endMatch[1])
  }
  const hasOpenEnd =
    /\/jahr\/\d{4}['"][^>]*>\s*\d{4}\s*<\/a>\s*[–-]\s*(?:Heute|\?|laufend|ongoing)/i.test(headSection) ||
    /itemprop=['"]endDate['"][^>]*>[\s\S]*?(?:Heute|\?)/i.test(headSection)
  const isOngoing = Boolean(hasOpenEnd || (yearStart !== null && yearEnd === null && !/\/jahr\/\d{4}['"][^>]*>\s*\d{4}\s*<\/a>\s*[–-]\s*<a/i.test(headSection)))

  // Age rating, IMDb link, rating percent
  const ageMatch = headSection.match(/\bFSK\s*(\d{1,2})\b/i)
  const ageRating = ageMatch ? `FSK ${ageMatch[1]}` : null
  const imdbMatch = headSection.match(/https?:\/\/(?:www\.)?imdb\.com\/title\/(tt\d+)\/?/i)
  const imdbUrl = imdbMatch ? `https://www.imdb.com/title/${imdbMatch[1]}/` : null
  const ratingMatch = headSection.match(/(\d{1,3})\s*%\s*(?:von\s*[\d.,]+\s*Bewertungen|\([\d.,]+\))/i)
  const ratingPercent = ratingMatch ? Number(ratingMatch[1]) : null

  // Available languages from hero language chips
  const langKeys = []
  const langSection = headSection.match(/class=['"][^'"]*series-hero__langs[^'"]*['"][\s\S]*?<\/div>/i)?.[0] || ''
  if (langSection) {
    if (/\/genre\/ger(?:['"/]|$)/i.test(langSection) || /Deutsche Synchronisation/i.test(langSection)) langKeys.push(1)
    if (/\/genre\/gersub/i.test(langSection) || /Deutsche Untertitel/i.test(langSection)) langKeys.push(3)
    if (/\/genre\/engsub/i.test(langSection) || /Englische Untertitel/i.test(langSection)) langKeys.push(2)
  }
  const availableLanguages = langKeys.length > 0 ? aniworldLanguageList(langKeys) : undefined

  // Season & Filme tabs belonging strictly to this series
  const origin = (() => {
    try {
      return new URL(baseUrl).origin
    } catch {
      return ''
    }
  })()
  const tabMap = new Map()
  const addTab = (num, href) => {
    if (!Number.isFinite(num) || num < 0) return
    if (tabMap.has(num)) return
    let fullUrl = href
    try {
      fullUrl = new URL(href, baseUrl).href
    } catch {}
    tabMap.set(num, {
      number: num,
      label: num === 0 ? 'Filme' : `Staffel ${num}`,
      isMovies: num === 0,
      url: fullUrl,
    })
  }

  const navMatch = html.match(/<nav\b[^>]*\bid=['"]season-nav['"][^>]*>([\s\S]*?)<\/nav>/i)
  if (navMatch) {
    for (const a of navMatch[1].matchAll(/<a\b[^>]*href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi)) {
      const tag = a[0]
      const href = a[1]
      const pillAttr = tag.match(/data-season-pill=['"](\d+)['"]/i)?.[1]
      const staffelMatch = href.match(/\/staffel-(\d+)(?:\/|$)/i)
      const isFilme = /\/filme(?:\/|$)/i.test(href) || /filme/i.test(stripTags(a[2]))
      const num =
        pillAttr !== undefined
          ? Number(pillAttr)
          : isFilme
            ? 0
            : staffelMatch
              ? Number(staffelMatch[1])
              : NaN
      if (Number.isFinite(num)) addTab(num, href)
    }
  }

  if (slugPattern) {
    const seasonRe = new RegExp(`href=['"](\\/(?:anime|serie)(?:\\/stream)?\\/${slugPattern}\\/(?:staffel-(\\d+)|filme))['"]`, 'gi')
    for (const m of html.matchAll(seasonRe)) {
      const href = m[1]
      const num = m[2] !== undefined ? Number(m[2]) : 0
      addTab(num, origin ? `${origin}${href}` : href)
    }
  }

  // Sort regular seasons 1..N first, then Filme (0) at the end
  const seasonTabs = [...tabMap.values()].sort((a, b) => {
    if (a.number === 0 && b.number !== 0) return 1
    if (b.number === 0 && a.number !== 0) return -1
    return a.number - b.number
  })

  return {
    seriesTitle,
    coverUrl,
    description,
    genres,
    yearStart,
    yearEnd,
    isOngoing,
    ageRating,
    imdbUrl,
    ratingPercent,
    availableLanguages,
    seasonTabs,
  }
}

/**
 * Parses an AniWorld or SerienStream (s.to) season or series page,
 * extracting all episode URLs, season/movie tabs, and rich metadata in order.
 */
export async function extractAniworldSeason(url, options = {}) {
  try {
    let { res, effectiveUrl } = await fetchAniworldWithFallback(url, options)
    // Legacy /filme URLs on the new AniWorld site moved to /staffel-0
    if (!res.ok && /\/filme\/?$/i.test(effectiveUrl)) {
      const parsedIn = new URL(effectiveUrl)
      const parsedPath = parseAniworldPath(parsedIn.pathname)
      if (parsedPath) {
        const retry = await fetchAniworldWithFallback(`${parsedIn.origin}${parsedPath.canonicalBasePath}/staffel-0`, options)
        if (retry.res.ok) {
          res = retry.res
          effectiveUrl = retry.effectiveUrl
        }
      }
    }
    if (!res.ok) {
      noteMiss(options, missOfStatus(res.status))
      return null
    }
    const html = await res.text()

    const pageUrl = new URL(res.url || effectiveUrl || url)
    const baseOrigin = pageUrl.origin
    const pathInfo = parseAniworldPath(pageUrl.pathname)
    const effectiveSeriesUrl = pathInfo ? `${baseOrigin}${pathInfo.basePath}` : pageUrl.href
    const isFilmPage = /\/filme(?:\/|$)/i.test(pageUrl.pathname) || /\/staffel-0(?:\/|$)/i.test(pageUrl.pathname)

    const slugPattern = pathInfo ? escapeRegex(pathInfo.slug) : ''
    const rich = extractAniworldRichMetadata(html, effectiveSeriesUrl, slugPattern)
    const seriesTitle = rich.seriesTitle

    const seasonMatch = pageUrl.pathname.match(/\/staffel-(\d+)/i)
    const seasonNum = isFilmPage ? 0 : seasonMatch ? Number(seasonMatch[1]) : 1

    const episodes = []
    const seenEpUrls = new Set()

    const trMatches = [
      ...html.matchAll(/<tr\b[^>]*(?:data-episode-id=|class=['"][^'"]*episode-row[^'"]*['"])[\s\S]*?<\/tr>/gi),
    ]

    for (const trMatch of trMatches) {
      const tr = trMatch[0]
      const linkMatch =
        tr.match(/href=['"](\/(?:anime|serie)(?:\/stream)?\/[^/'"\s]+\/(?:staffel-\d+\/episode-\d+|filme\/film-\d+))['"]/i) ||
        tr.match(/window\.location(?:\.href)?\s*=\s*['"](\/(?:anime|serie)(?:\/stream)?\/[^/'"\s]+\/(?:staffel-\d+\/episode-\d+|filme\/film-\d+))['"]/i) ||
        tr.match(/href=['"](\/(?:anime|serie)(?:\/stream)?\/[^/'"\s]+\/[^'"]+)['"]/i)
      if (!linkMatch) continue

      const epPath = linkMatch[1]
      const epUrl = `${baseOrigin}${epPath}`
      if (seenEpUrls.has(epUrl)) continue
      seenEpUrls.add(epUrl)

      const epNumMatch =
        tr.match(/itemprop=['"]episodeNumber['"]\s+content=['"](\d+)['"]/i) ||
        tr.match(/<th\b[^>]*class=['"][^'"]*episode-number-cell[^'"]*['"][^>]*>\s*(\d+)\s*<\/th>/i) ||
        epPath.match(/(?:episode|film)-(\d+)/i)
      const epNum = epNumMatch ? Number(epNumMatch[1]) : episodes.length + 1

      const newGerMatch = tr.match(/<strong\b[^>]*class=['"][^'"]*episode-title-ger[^'"]*['"][^>]*>([\s\S]*?)<\/strong>/i)
      const newEngMatch = tr.match(/<span\b[^>]*class=['"][^'"]*episode-title-eng[^'"]*['"][^>]*>([\s\S]*?)<\/span>/i)
      let epName = ''
      if (newGerMatch || newEngMatch) {
        epName = stripTags(newGerMatch?.[1] || '') || stripTags(newEngMatch?.[1] || '')
      } else {
        const deTitleMatch = tr.match(/<strong>([^<]+)<\/strong>/i)
        const subTitleMatch = tr.match(/<span>([^<]+)<\/span>/i)
        epName = decodeHtmlEntities(deTitleMatch?.[1] || '') || decodeHtmlEntities(subTitleMatch?.[1] || '')
      }

      const rowSeasonMatch = epPath.match(/\/staffel-(\d+)/i)
      const rowIsFilm = /\/filme\//i.test(epPath) || (rowSeasonMatch ? Number(rowSeasonMatch[1]) === 0 : isFilmPage)
      const rowSeasonNum = rowIsFilm ? 0 : rowSeasonMatch ? Number(rowSeasonMatch[1]) : seasonNum
      const numTag = rowIsFilm
        ? `Film ${epNum}`
        : `S${String(rowSeasonNum).padStart(2, '0')}E${String(epNum).padStart(2, '0')}`
      const fullTitle = `${seriesTitle} - ${numTag}${epName ? ` - ${epName}` : ''}`

      episodes.push({
        episodeNumber: epNum,
        seasonNumber: rowSeasonNum,
        title: fullTitle,
        url: epUrl,
      })
    }

    if (episodes.length === 0) {
      const slugFilter = pathInfo ? escapeRegex(pathInfo.slug) : '[^/\'"\\s]+'
      const epPattern = new RegExp(
        `(?:href=|window\\.location(?:\\.href)?\\s*=\\s*)['"](\\/(?:anime|serie)(?:\\/stream)?\\/${slugFilter}\\/(?:staffel-\\d+\\/episode-\\d+|filme\\/film-\\d+))['"]`,
        'gi',
      )
      const epLinks = [...new Set([...html.matchAll(epPattern)].map((m) => m[1]))]
      for (let i = 0; i < epLinks.length; i++) {
        const epPath = epLinks[i]
        const epNumMatch = epPath.match(/(?:episode|film)-(\d+)/i)
        const epNum = epNumMatch ? Number(epNumMatch[1]) : i + 1
        const rowSeasonMatch = epPath.match(/\/staffel-(\d+)/i)
        const rowIsFilm = /\/filme\//i.test(epPath) || (rowSeasonMatch ? Number(rowSeasonMatch[1]) === 0 : isFilmPage)
        const rowSeasonNum = rowIsFilm ? 0 : rowSeasonMatch ? Number(rowSeasonMatch[1]) : seasonNum
        const numTag = rowIsFilm
          ? `Film ${epNum}`
          : `S${String(rowSeasonNum).padStart(2, '0')}E${String(epNum).padStart(2, '0')}`
        episodes.push({
          episodeNumber: epNum,
          seasonNumber: rowSeasonNum,
          title: `${seriesTitle} - ${numTag}`,
          url: `${baseOrigin}${epPath}`,
        })
      }
    }

    // If a series root page has no inline episodes (e.g. a movie-only entry),
    // follow the first discovered season/Filme tab once.
    if (episodes.length === 0 && !options._followedTab && rich.seasonTabs.length > 0) {
      const firstTab = rich.seasonTabs[0]
      if (firstTab?.url && firstTab.url !== pageUrl.href) {
        return extractAniworldSeason(firstTab.url, { ...options, _followedTab: true })
      }
    }

    if (episodes.length === 0) {
      noteMiss(options, isVerificationGateHtml(html) && !/episode|staffel|film/i.test(stripTags(html)) ? 'site-blocked' : 'no-episodes')
      return null
    }

    // Build complete seasons list (all regular seasons + Filme) with the
    // currently loaded season already populated and others lazy-loadable.
    const tabsSource =
      rich.seasonTabs.length > 0
        ? rich.seasonTabs
        : [
            {
              number: seasonNum,
              label: isFilmPage ? 'Filme' : `Staffel ${seasonNum}`,
              isMovies: isFilmPage,
              url: pageUrl.href,
            },
          ]
    if (!tabsSource.some((t) => t.number === seasonNum)) {
      tabsSource.push({
        number: seasonNum,
        label: isFilmPage ? 'Filme' : `Staffel ${seasonNum}`,
        isMovies: isFilmPage,
        url: pageUrl.href,
      })
      tabsSource.sort((a, b) => {
        if (a.number === 0 && b.number !== 0) return 1
        if (b.number === 0 && a.number !== 0) return -1
        return a.number - b.number
      })
    }

    const seasons = tabsSource.map((tab) =>
      tab.number === seasonNum
        ? {
            ...tab,
            loaded: true,
            count: episodes.length,
            items: episodes,
          }
        : {
            ...tab,
            loaded: false,
            count: null,
            items: [],
          },
    )

    return {
      isPlaylist: true,
      title: isFilmPage ? `${seriesTitle} - Filme` : `${seriesTitle} - Staffel ${seasonNum}`,
      seriesTitle,
      seasonNumber: seasonNum,
      count: episodes.length,
      items: episodes,
      canonicalUrl: effectiveSeriesUrl,
      pageUrl: pageUrl.href,
      seasons,
      ...(rich.coverUrl ? { coverUrl: rich.coverUrl } : {}),
      ...(rich.description ? { description: rich.description } : {}),
      ...(rich.genres.length > 0 ? { genres: rich.genres } : {}),
      ...(rich.yearStart ? { yearStart: rich.yearStart } : {}),
      ...(rich.yearEnd ? { yearEnd: rich.yearEnd } : {}),
      ...(rich.isOngoing ? { isOngoing: true } : {}),
      ...(rich.ageRating ? { ageRating: rich.ageRating } : {}),
      ...(rich.imdbUrl ? { imdbUrl: rich.imdbUrl } : {}),
      ...(rich.ratingPercent !== null ? { ratingPercent: rich.ratingPercent } : {}),
      ...(rich.availableLanguages ? { availableLanguages: rich.availableLanguages } : {}),
      ...(seasons.some((s) => s.number === 0) ? { hasMovies: true } : {}),
    }
  } catch {
    noteMiss(options, options.report?.last ?? 'site-error')
    return null
  }
}

/**
 * Checks AniWorld/SerienStream series page to find the latest season
 * and episode released online, plus full series metadata when requested.
 */
export async function checkAniworldOnlineUpdates(rawUrl, options = {}) {
  try {
    const parsed = new URL(rawUrl)
    if (!ANIWORLD_HOSTS.test(parsed.hostname)) return null
    const pathInfo = parseAniworldPath(parsed.pathname)
    if (!pathInfo) return null
    const baseUrl = `${parsed.origin}${pathInfo.basePath}`

    const { res, effectiveUrl } = await fetchAniworldWithFallback(baseUrl, options)
    if (!res.ok) return null
    const html = await res.text()

    // Follow any redirect (e.g. /anime/stream/<slug> -> /anime/<slug> or s.to -> serienstream.to)
    // so subsequent season requests and link regexes use the live canonical path.
    let effectiveBaseUrl = baseUrl
    let effectiveSlug = pathInfo.slug
    const resolvedTarget = res.url || effectiveUrl
    if (resolvedTarget) {
      try {
        const finalParsed = new URL(resolvedTarget)
        const finalInfo = parseAniworldPath(finalParsed.pathname)
        if (finalInfo) {
          effectiveBaseUrl = `${finalParsed.origin}${finalInfo.basePath}`
          effectiveSlug = finalInfo.slug
        }
      } catch {}
    }

    // Into a pattern below; a dot or bracket in a slug must stay itself.
    const slugChoices = [...new Set([effectiveSlug, pathInfo.slug])].map(escapeRegex)
    const slugPattern = slugChoices.length > 1 ? `(?:${slugChoices.join('|')})` : slugChoices[0]

    const rich = extractAniworldRichMetadata(html, effectiveBaseUrl, slugPattern)
    const seriesTitle = rich.seriesTitle

    // Seasons are the links to this series' own season pages. Any staffel
    // link or data-season-id counted too, and a sidebar with another series'
    // „Staffel 21“ — or a database id — became this one's newest season.
    const seasonMatches = [
      ...html.matchAll(new RegExp(`/(?:anime|serie)(?:/stream)?/${slugPattern}/staffel-(\\d+)`, 'gi')),
    ]
    const seasonNums = [
      ...seasonMatches.map((m) => Number(m[1])),
      ...rich.seasonTabs.map((t) => t.number),
    ].filter((n) => Number.isFinite(n) && n > 0)
    const maxSeason = seasonNums.length > 0 ? Math.max(...seasonNums) : 1

    let seasonHtml = html
    if (maxSeason > 1) {
      try {
        const seasonRes = await fetchHtml(`${effectiveBaseUrl}/staffel-${maxSeason}`, options)
        if (seasonRes.ok) seasonHtml = await seasonRes.text()
      } catch {}
    }

    const epMatches = [
      ...seasonHtml.matchAll(
        new RegExp(`/(?:anime|serie)(?:/stream)?/${slugPattern}/staffel-${maxSeason}/episode-(\\d+)`, 'gi'),
      ),
      ...seasonHtml.matchAll(/itemprop=['"]episodeNumber['"]\s+content=['"](\d+)['"]/gi),
    ]
    const epNums = epMatches
      .map((m) => Number(m[1]))
      .filter((n) => Number.isFinite(n) && n > 0)
    const maxEpisode = epNums.length > 0 ? Math.max(...epNums) : 1

    const hasStaffel0 =
      rich.seasonTabs.some((t) => t.number === 0 && /\/staffel-0(?:\/|$)/i.test(t.url)) ||
      new RegExp(`/(?:anime|serie)(?:/stream)?/${slugPattern}/staffel-0(?:\\b|['"/])`, 'i').test(html)
    const hasLegacyFilme =
      rich.seasonTabs.some((t) => t.number === 0 && /\/filme(?:\/|$)/i.test(t.url)) ||
      new RegExp(`/(?:anime|serie)(?:/stream)?/${slugPattern}/filme(?:\\b|['"/])`, 'i').test(html)
    const hasMovies = hasStaffel0 || hasLegacyFilme

    let seasons = undefined
    if (options.fullMetadata) {
      const uniqueSeasons = [...new Set(seasonNums.length > 0 ? seasonNums : [1])].sort((a, b) => a - b)
      const countForHtml = (pageHtml, sNum, isFilm) => {
        const matches = isFilm
          ? [
              ...pageHtml.matchAll(
                new RegExp(`/(?:anime|serie)(?:/stream)?/${slugPattern}/(?:filme/film|staffel-0/episode)-(\\d+)`, 'gi'),
              ),
              ...pageHtml.matchAll(/itemprop=['"]episodeNumber['"]\s+content=['"](\d+)['"]/gi),
            ]
          : [
              ...pageHtml.matchAll(
                new RegExp(`/(?:anime|serie)(?:/stream)?/${slugPattern}/staffel-${sNum}/episode-(\\d+)`, 'gi'),
              ),
              ...pageHtml.matchAll(/itemprop=['"]episodeNumber['"]\s+content=['"](\d+)['"]/gi),
            ]
        const nums = matches.map((m) => Number(m[1])).filter((n) => Number.isFinite(n) && n > 0)
        return nums.length > 0 ? Math.max(...nums) : null
      }

      const seasonEntries = await Promise.all(
        uniqueSeasons.map(async (sNum) => {
          if (sNum === 1) {
            return { number: 1, episodes: countForHtml(html, 1, false) }
          }
          if (sNum === maxSeason && seasonHtml !== html) {
            return { number: maxSeason, episodes: maxEpisode }
          }
          try {
            const sRes = await fetchHtml(`${effectiveBaseUrl}/staffel-${sNum}`, options)
            if (sRes.ok) {
              const sHtml = await sRes.text()
              return { number: sNum, episodes: countForHtml(sHtml, sNum, false) }
            }
          } catch {}
          return { number: sNum, episodes: null }
        }),
      )
      if (hasMovies) {
        try {
          const primaryMoviesUrl = hasStaffel0 ? `${effectiveBaseUrl}/staffel-0` : `${effectiveBaseUrl}/filme`
          let fRes = await fetchHtml(primaryMoviesUrl, options)
          if (!fRes.ok && !hasStaffel0) {
            fRes = await fetchHtml(`${effectiveBaseUrl}/staffel-0`, options)
          }
          if (fRes.ok) {
            const fHtml = await fRes.text()
            seasonEntries.push({ number: 0, episodes: countForHtml(fHtml, 0, true) })
          }
        } catch {}
      }
      seasons = seasonEntries
    }

    return {
      seriesTitle,
      canonicalUrl: effectiveBaseUrl,
      maxSeason,
      maxEpisode,
      ...(rich.coverUrl ? { coverUrl: rich.coverUrl } : {}),
      ...(rich.description ? { description: rich.description } : {}),
      ...(rich.genres.length > 0 ? { genres: rich.genres } : {}),
      ...(rich.yearStart ? { yearStart: rich.yearStart } : {}),
      ...(rich.yearEnd ? { yearEnd: rich.yearEnd } : {}),
      ...(rich.isOngoing ? { isOngoing: true } : {}),
      ...(rich.ageRating ? { ageRating: rich.ageRating } : {}),
      ...(rich.imdbUrl ? { imdbUrl: rich.imdbUrl } : {}),
      ...(rich.ratingPercent !== null ? { ratingPercent: rich.ratingPercent } : {}),
      ...(rich.availableLanguages ? { availableLanguages: rich.availableLanguages } : {}),
      ...(hasMovies ? { hasMovies: true } : {}),
      ...(seasons ? { seasons } : {}),
      checkedAt: Date.now(),
    }
  } catch {
    return null
  }
}

export function parseAniworldLanguage(pref) {
  if (!pref || pref === 'auto') return null
  const s = String(pref).toLowerCase().trim()
  if (s === '3' || s === 'ger_sub' || s.includes('ger-sub') || s.includes('desub') || s.includes('german_sub') || s.includes('deutsch sub')) return 3
  if (s === '1' || s === 'ger_dub' || s.includes('ger-dub') || s.includes('dedub') || s.includes('german_dub') || s.includes('deutsch dub') || s === 'de') return 1
  if (s === '2' || s === 'eng_sub' || s.includes('eng-sub') || s.includes('ensub') || s.includes('english') || s === 'en') return 2
  return null
}

/** The three language versions AniWorld offers, by the codes the page and the Merkliste use. */
export const ANIWORLD_LANGUAGE_CODES = ['ger_dub', 'ger_sub', 'eng_sub']

/**
 * The language key to prefer for one episode, out of the keys it has: the one
 * asked for, if it is there; otherwise the first of the person's order that
 * is there („Deutsch, sonst Deutsch untertitelt, sonst Englisch“); otherwise
 * `null`, which leaves the built-in order (German sub, German dub, English).
 * A language asked for that this episode lacks no longer ends in whatever
 * hoster ranks highest — the order decides.
 */
export function chooseAniworldLanguage(availableKeys, options = {}) {
  const have = new Set(availableKeys)
  const asked = parseAniworldLanguage(options.language || options.preferredLanguage || options.langKey)
  if (asked !== null && have.has(asked)) return asked
  const order = Array.isArray(options.languagePriority) ? options.languagePriority : []
  for (const code of order) {
    const key = parseAniworldLanguage(code)
    if (key !== null && have.has(key)) return key
  }
  return null
}

/** Language keys as the codes the page uses; unknown keys keep a `lang_<n>` code. */
export function aniworldLanguageList(keys) {
  return [...new Set(keys)].map((key) => ({
    key,
    code: key === 1 ? 'ger_dub' : key === 3 ? 'ger_sub' : key === 2 ? 'eng_sub' : `lang_${key}`,
    label: LANGUAGE_LABELS[key] || `Sprache ${key}`,
  }))
}

/**
 * Parses an AniWorld or SerienStream (s.to) episode or movie page, finds all
 * available hoster links, and resolves them to direct playable streams.
 */
export async function extractAniworld(url, options = {}) {
  if (isAniworldSeasonUrl(url)) {
    return extractAniworldSeason(url, options)
  }
  try {
    let { res, effectiveUrl } = await fetchAniworldWithFallback(url, options)
    // Asked for one episode or film, the answer has to be the page of one; a site that does not know it answers 404 or
    // sends on to the series.
    const oneOf = /\/(?:episode|film)-\d+/i
    const asked = oneOf.test(new URL(url).pathname)
    const landed = () => res.ok && (!asked || oneOf.test(new URL(res.url || effectiveUrl).pathname))
    // A film has two addresses: `/filme/film-N` on the old site, `/staffel-0/episode-N` on the new one. Whichever the
    // Merkliste holds, the other one is asked when it is not there (until 1.3.12 only the old one led to the new).
    if (!landed()) {
      const film = url.match(/\/(?:filme\/film|staffel-0\/episode)-(\d+)/i)
      const pathInfo = parseAniworldPath(new URL(url).pathname)
      if (film && pathInfo) {
        const other = /\/filme\/film-/i.test(url) ? `staffel-0/episode-${film[1]}` : `filme/film-${film[1]}`
        const retry = await fetchAniworldWithFallback(`${new URL(effectiveUrl).origin}${pathInfo.canonicalBasePath}/${other}`, options)
        if (retry.res.ok && oneOf.test(new URL(retry.res.url || retry.effectiveUrl).pathname)) {
          res = retry.res
          effectiveUrl = retry.effectiveUrl
        }
      }
    }
    if (!landed()) {
      // Never the first episode the other page links to: that played episode 1 of season 1 for a film nobody has.
      noteMiss(options, res.ok ? 'not-there' : missOfStatus(res.status))
      return null
    }
    const pageCookies = extractCookieHeader(res)
    const html = await res.text()

    const pageUrl = new URL(res.url || effectiveUrl || url)
    const baseOrigin = pageUrl.origin
    const pagePathInfo = parseAniworldPath(pageUrl.pathname)
    const canonicalSeriesUrl = pagePathInfo ? `${baseOrigin}${pagePathInfo.basePath}` : undefined

    // 1. Extract titles & metadata
    const seriesTitle = extractAniworldSeriesTitle(html)
    const episodeTitle = extractAniworldEpisodeTitle(html)

    const seasonMatch = pageUrl.pathname.match(/\/staffel-(\d+)/i)
    const epMatch = pageUrl.pathname.match(/\/episode-(\d+)/i)
    const filmMatch = pageUrl.pathname.match(/\/filme(?:\/film-(\d+))?/i)

    const isFilm = Boolean(filmMatch) || (seasonMatch ? Number(seasonMatch[1]) === 0 : false)
    const seasonNum = isFilm ? 0 : seasonMatch ? Number(seasonMatch[1]) : 1
    const epNum = epMatch ? Number(epMatch[1]) : filmMatch ? Number(filmMatch[1] || 1) : 1

    const numTag = isFilm ? `Film ${epNum}` : `S${String(seasonNum).padStart(2, '0')}E${String(epNum).padStart(2, '0')}`
    const compoundTitle = `${seriesTitle} - ${numTag}${episodeTitle ? ` - ${episodeTitle}` : ''}`

    // 2. Extract hoster elements (modern data-play-url="/r?t=..." buttons and legacy episodeLink items)
    const hosterEntries = extractAniworldHosters(html, baseOrigin)

    if (hosterEntries.length === 0) {
      // A check for robots instead of the page: the site let nobody in, the episode may well be there.
      if (isVerificationGateHtml(html) && !/episode|staffel|film/i.test(stripTags(html))) {
        noteMiss(options, 'site-blocked')
        return null
      }
      // If it's a season or series page with episode links, return episode discovery
      const episodeLinkMatches = [
        ...html.matchAll(
          /(?:href=|window\.location(?:\.href)?\s*=\s*)['"](\/(?:anime|serie)(?:\/stream)?\/[^/'"\s]+\/(?:staffel-\d+\/episode-\d+|filme\/film-\d+))['"]/gi,
        ),
      ]
      if (!asked && episodeLinkMatches.length > 0) {
        const firstEp = `${baseOrigin}${episodeLinkMatches[0][1]}`
        if (firstEp !== pageUrl.href) {
          return extractAniworld(firstEp, options)
        }
      }
      noteMiss(options, 'no-hosters')
      return null
    }

    // Which versions the episode has, and nothing more: one page read, no hoster resolved.
    // The Merkliste asks this when it looks for a better version of an episode already loaded.
    if (options.languagesOnly) {
      return {
        languagesOnly: true,
        canonicalUrl: pageUrl.href,
        canonicalSeriesUrl,
        availableLanguages: aniworldLanguageList(hosterEntries.map((e) => e.langKey)),
      }
    }

    // 3. Provider priority order: VOE > Filemoon > Vidmoly > Streamtape > Vidoza > Doodstream
    //    Candidates are probed concurrently in batches of 4 while preserving this priority
    //    so a blocked/gated hoster never stalls a fast working mirror like Vidmoly.
    const hosterPriority = ['voe', 'filemoon', 'vidmoly', 'streamtape', 'vidoza', 'doodstream', 'dood']
    const preferredLangKey = chooseAniworldLanguage(
      hosterEntries.map((e) => e.langKey),
      options,
    )

    function scoreEntry(entry) {
      const hostIdx = hosterPriority.findIndex((h) => entry.hosterName.toLowerCase().includes(h))
      const hostScore = hostIdx >= 0 ? 100 - hostIdx * 10 : 0
      let langScore = 0
      if (preferredLangKey !== null) {
        langScore = entry.langKey === preferredLangKey ? 500 : 0
      } else {
        // Standard-Reihenfolge: German Sub (3) oder German Dub (1) vor English (2)
        langScore = entry.langKey === 3 ? 30 : entry.langKey === 1 ? 25 : 15
      }
      return hostScore + langScore
    }

    const sortedEntries = [...hosterEntries].sort((a, b) => scoreEntry(b) - scoreEntry(a))

    // Forward session cookies from the episode page to /r?t=... redirects
    const mergedCookie = mergeCookieHeaders(options.headers?.Cookie || options.headers?.cookie, pageCookies)
    const redirectOptions = mergedCookie
      ? { ...options, headers: { ...options.headers, Cookie: mergedCookie } }
      : options

    // 4. Resolve candidates in parallel batches of 4 (collect up to 3 mirrors/languages)
    const resolvedStreams = []
    const seenCombos = new Set()
    const failedHosters = new Set()
    const BATCH_SIZE = 4

    for (let i = 0; i < sortedEntries.length && resolvedStreams.length < 3; i += BATCH_SIZE) {
      const batch = sortedEntries.slice(i, i + BATCH_SIZE)
      const batchResults = await Promise.all(
        batch.map(async (entry) => {
          try {
            const embedUrl = await resolveAniworldRedirect(entry.redirectUrl, pageUrl.href, redirectOptions)
            if (!embedUrl) return { entry, direct: null }
            const direct = await extractDirectHoster(embedUrl, options)
            return { entry, direct }
          } catch {
            return { entry, direct: null }
          }
        }),
      )

      for (const { entry, direct } of batchResults) {
        if (direct && direct.url) {
          const providerName =
            entry.hosterName.toLowerCase() === 'provider' && direct.hoster ? direct.hoster : entry.hosterName
          const comboKey = `${providerName.toLowerCase()}-${entry.langKey}`
          if (seenCombos.has(comboKey)) continue
          seenCombos.add(comboKey)
          resolvedStreams.push({
            id: comboKey,
            label: `${providerName} · ${entry.langLabel}`,
            provider: providerName,
            language: entry.langLabel,
            langKey: entry.langKey,
            url: direct.url,
            isHls: direct.isHls,
            referer: direct.referer,
            ext: direct.isHls ? 'mp4' : direct.url.includes('.mp4') ? 'mp4' : 'm4a',
          })
          if (resolvedStreams.length >= 3) break
        } else {
          failedHosters.add(entry.hosterName)
        }
      }
    }

    const availableLanguages = aniworldLanguageList(hosterEntries.map((e) => e.langKey))

    if (resolvedStreams.length === 0) {
      if (options.reportBlocked) {
        return {
          blocked: true,
          blockedHosters: [...failedHosters],
          canonicalUrl: pageUrl.href,
          canonicalSeriesUrl,
          title: compoundTitle,
          seriesTitle,
          availableLanguages,
        }
      }
      return null
    }

    const primary = resolvedStreams[0]
    const langTag = primary.langKey === 3 ? 'Ger-Sub' : primary.langKey === 1 ? 'Ger-Dub' : primary.langKey === 2 ? 'Eng-Sub' : primary.language
    const finalCompoundTitle = (options.language || options.preferredLanguage || options.langKey)
      ? `${compoundTitle} [${langTag}]`
      : compoundTitle

    return {
      title: finalCompoundTitle,
      seriesTitle,
      season: seasonNum,
      episode: epNum,
      canonicalUrl: pageUrl.href,
      canonicalSeriesUrl,
      url: primary.url,
      isHls: primary.isHls,
      referer: primary.referer,
      hoster: primary.provider,
      language: primary.language,
      langKey: primary.langKey,
      availableLanguages,
      streams: resolvedStreams,
      allEntries: hosterEntries,
    }
  } catch {
    noteMiss(options, options.report?.last ?? 'site-error')
    return null
  }
}

/* -------------------------------------------------------------------------- */
/* Universal Hosters Dispatcher                                               */
/* -------------------------------------------------------------------------- */

export async function extractDirectHoster(rawUrl, options = {}) {
  // Check specific distinct hosters first to avoid false positives and wasted fallback fetches
  if (isFilemoonUrl(rawUrl)) {
    return await extractFilemoon(rawUrl, options)
  }
  if (isStreamtapeUrl(rawUrl)) {
    return await extractStreamtape(rawUrl, options)
  }
  if (isVidmolyUrl(rawUrl)) {
    return await extractVidmoly(rawUrl, options)
  }
  if (isVidozaUrl(rawUrl)) {
    return await extractVidoza(rawUrl, options)
  }
  if (isDoodstreamUrl(rawUrl)) {
    return await extractDoodstream(rawUrl, options)
  }

  let triedVoe = false
  if (isVoeUrl(rawUrl)) {
    triedVoe = true
    const res = await extractVoe(rawUrl, options)
    if (res) return res
    // If it's a known VOE domain (not just a generic /e/ path), do not probe other hosters
    try {
      const u = new URL(rawUrl)
      if (VOE_HOSTS.test(u.hostname) || u.hostname.includes('voe') || u.pathname.includes('/voe/')) {
        return null
      }
    } catch {}
  }

  // Generic fallback for unbranded clones: test VOE decoding, FileMoon, and Streamtape
  if (!triedVoe) {
    try {
      const voeAttempt = await extractVoe(rawUrl, options)
      if (voeAttempt) return voeAttempt
    } catch {}
  }
  try {
    const fmAttempt = await extractFilemoon(rawUrl, options)
    if (fmAttempt) return fmAttempt
  } catch {}
  try {
    const stAttempt = await extractStreamtape(rawUrl, options)
    if (stAttempt) return stAttempt
  } catch {}

  return null
}

/**
 * Top-level media extraction for any URL:
 * Handles AniWorld, SerienStream (s.to), and all embed hosters.
 */
export async function extractDirectMedia(rawUrl, options = {}) {
  if (isSpotifyUrl(rawUrl)) {
    return extractSpotify(rawUrl, options)
  }
  if (isAniworldUrl(rawUrl)) {
    return extractAniworld(rawUrl, options)
  }
  if (isPodcastOrRssUrl(rawUrl)) {
    return extractPodcast(rawUrl, options)
  }
  if (isBilibiliUrl(rawUrl)) {
    return extractBilibili(rawUrl, options)
  }
  if (isMvflixUrl(rawUrl)) {
    return extractMvflix(rawUrl, options)
  }
  if (is9AnimeUrl(rawUrl)) {
    return extract9Anime(rawUrl, options)
  }
  if (isAnimeKaizenUrl(rawUrl)) {
    return extractAnimeKaizen(rawUrl, options)
  }
  if (isGoogleDriveUrl(rawUrl)) {
    return extractGoogleDrive(rawUrl, options)
  }
  return extractDirectHoster(rawUrl, options)
}

/* -------------------------------------------------------------------------- */
/* Podcast & RSS Feed Extractor                                               */
/* -------------------------------------------------------------------------- */

export function isPodcastOrRssUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    return (
      /\.(?:rss|xml)(?:\?.*)?$/i.test(u.pathname) ||
      /(?:feed|podcast|rss)/i.test(u.pathname) ||
      /(?:feeds\.megaphone\.fm|feed\.podbean\.com|anchor\.fm\/s\/|podcasts\.apple\.com)/i.test(u.hostname)
    )
  } catch {
    return false
  }
}

function unescapeXml(str) {
  if (!str) return ''
  return str
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim()
}

export function parsePodcastFeed(xmlText, feedUrl = '') {
  if (!xmlText || typeof xmlText !== 'string') return null
  const isRss = /<rss[\s>]/i.test(xmlText) || /<channel[\s>]/i.test(xmlText)
  const isAtom = /<feed[\s>]/i.test(xmlText)
  if (!isRss && !isAtom) return null

  // Extract channel / feed title
  let title = 'Podcast Feed'
  const titleMatch = xmlText.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)
  if (titleMatch && titleMatch[1]) {
    title = unescapeXml(titleMatch[1].replace(/<[^>]+>/g, ''))
  }

  // Extract author
  let author = 'Podcast'
  const authorMatch = xmlText.match(/<(?:itunes:author|author)[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/(?:itunes:author|author)>/i)
  if (authorMatch && authorMatch[1]) {
    author = unescapeXml(authorMatch[1].replace(/<[^>]+>/g, ''))
  }

  const items = []
  const itemRegex = /<(?:item|entry)[\s>]([\s\S]*?)<\/(?:item|entry)>/gi
  let match
  while ((match = itemRegex.exec(xmlText)) !== null) {
    const itemXml = match[1]

    const epTitleMatch = itemXml.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)
    const epTitle = epTitleMatch ? unescapeXml(epTitleMatch[1].replace(/<[^>]+>/g, '')) : `Episode ${items.length + 1}`

    let epUrl = null
    const encMatch = itemXml.match(/<enclosure[^>]+url=["']([^"']+)["']/i)
    if (encMatch) {
      epUrl = encMatch[1].trim()
    } else {
      const mediaMatch = itemXml.match(/<media:content[^>]+url=["']([^"']+)["']/i)
      if (mediaMatch) {
        epUrl = mediaMatch[1].trim()
      } else {
        const linkMatch =
          itemXml.match(/<link[^>]+(?:rel=["']enclosure["']|type=["'](?:audio|video)\/[^"']+["'])[^>]+href=["']([^"']+)["']/i) ||
          itemXml.match(/<link[^>]*>([^<]+\.(?:mp3|m4a|ogg|opus|wav|flac|mp4))<\/link>/i)
        if (linkMatch) {
          epUrl = linkMatch[1].trim()
        }
      }
    }

    if (epUrl) {
      epUrl = epUrl.replace(/&amp;/g, '&')
      if (feedUrl) {
        try {
          epUrl = new URL(epUrl, feedUrl).href
        } catch {}
      }
      items.push({
        title: epTitle,
        url: epUrl,
        episodeNumber: items.length + 1,
      })
    }
  }

  if (items.length === 0) return null

  return {
    isPlaylist: true,
    title,
    seriesTitle: author,
    items,
  }
}

export async function extractPodcast(rawUrl, options = {}) {
  let feedUrl = rawUrl

  // Apple Podcasts: podcasts.apple.com/.../id123456789
  if (/podcasts\.apple\.com/i.test(rawUrl)) {
    const idMatch = rawUrl.match(/\/id(\d+)/i)
    if (idMatch) {
      const itunesUrl = `https://itunes.apple.com/lookup?id=${idMatch[1]}&entity=podcast`
      try {
        const itunesRes = await boundedFetch(itunesUrl, { ...options, headers: { 'User-Agent': DEFAULT_USER_AGENT } })
        if (itunesRes.ok) {
          const itunesData = JSON.parse(await itunesRes.text())
          if (itunesData.results?.[0]?.feedUrl) {
            feedUrl = itunesData.results[0].feedUrl
          }
        }
      } catch {}
    }
  }

  const feedRes = await boundedFetch(feedUrl, { ...options, headers: { 'User-Agent': DEFAULT_USER_AGENT } })
  if (!feedRes.ok) return null
  const xml = await feedRes.text()
  return parsePodcastFeed(xml, feedUrl)
}

export async function extractBilibili(rawUrl, options = {}) {
  let targetUrl = rawUrl
  try {
    const u = new URL(rawUrl)
    if (u.hostname.includes('b23.tv')) {
      const resp = await boundedFetch(rawUrl, {
        ...options,
        method: 'HEAD',
        headers: { 'User-Agent': 'curl/8.0' },
      })
      if (resp.url) targetUrl = resp.url
    }
  } catch {}

  const bvidMatch = targetUrl.match(/(BV[a-zA-Z0-9]+)/i)
  const aidMatch = targetUrl.match(/(?:av|\/video\/av)(\d+)/i)
  if (!bvidMatch && !aidMatch) return null

  const queryParam = bvidMatch ? `bvid=${encodeURIComponent(bvidMatch[1])}` : `aid=${encodeURIComponent(aidMatch[1])}`
  const viewApiUrl = `https://api.bilibili.com/x/web-interface/view?${queryParam}`

  const viewRes = await boundedFetch(viewApiUrl, {
    ...options,
    headers: { 'User-Agent': 'curl/8.0' },
  })
  if (!viewRes.ok) return null
  const viewData = JSON.parse(await viewRes.text())
  if (viewData.code !== 0 || !viewData.data) return null

  const data = viewData.data
  const title = data.title || 'Bilibili Video'
  const bvid = data.bvid || (bvidMatch ? bvidMatch[1] : '')
  const aid = data.aid || (aidMatch ? aidMatch[1] : '')

  let pageIndex = 0
  try {
    const u = new URL(targetUrl)
    const p = parseInt(u.searchParams.get('p'), 10)
    if (!isNaN(p) && p > 0) pageIndex = p - 1
  } catch {}

  const pages = Array.isArray(data.pages) && data.pages.length > 0 ? data.pages : null
  const page = pages && pages[pageIndex] ? pages[pageIndex] : pages ? pages[0] : null
  const cid = page?.cid || data.cid

  if (!cid) return null

  const playApiUrl = `https://api.bilibili.com/x/player/playurl?${bvid ? `bvid=${encodeURIComponent(bvid)}` : `avid=${encodeURIComponent(aid)}`}&cid=${cid}&qn=80&type=mp4&platform=html5`
  const playRes = await boundedFetch(playApiUrl, {
    ...options,
    headers: {
      'User-Agent': 'curl/8.0',
      'Referer': 'https://www.bilibili.com',
    },
  })
  if (!playRes.ok) return null
  const playData = JSON.parse(await playRes.text())
  if (playData.code !== 0 || !playData.data) return null

  const durl = playData.data.durl
  const streamUrl = durl && durl[0]?.url
  if (!streamUrl) return null

  const format = playData.data.format || 'mp4'
  const isHls = Boolean(streamUrl && streamUrl.includes('.m3u8'))

  return {
    title: page?.part && pages.length > 1 ? `${title} - ${page.part}` : title,
    url: streamUrl,
    format,
    isHls,
    referer: 'https://www.bilibili.com',
    hoster: 'Bilibili',
    duration: data.duration,
  }
}

/* -------------------------------------------------------------------------- */
/* Spotify Extractor (Tracks, Albums, Playlists)                             */
/* -------------------------------------------------------------------------- */

export async function extractSpotify(rawUrl, options = {}) {
  try {
    let target = rawUrl
    if (/(?:spotify\.link|spoti\.fi)/i.test(target)) {
      try {
        const headRes = await boundedFetch(target, { method: 'HEAD', redirect: 'follow', ...options })
        if (headRes?.url) target = headRes.url
      } catch {}
    }

    const u = new URL(target)
    const match = u.pathname.match(/\/(track|album|playlist|artist|episode|show)\/([a-zA-Z0-9]+)/i)
    if (!match) return null

    const type = match[1].toLowerCase()
    const id = match[2]
    const embedUrl = `https://open.spotify.com/embed/${type}/${id}`

    let entity = null
    try {
      const res = await boundedFetch(embedUrl, {
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          'Accept-Language': 'de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7',
        },
        ...options,
      })
      if (res.ok) {
        const html = await res.text()
        const nextDataMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)
        if (nextDataMatch) {
          const parsed = JSON.parse(nextDataMatch[1])
          entity = parsed.props?.pageProps?.state?.data?.entity || null
        }
      }
    } catch {}

    let oembed = null
    if (!entity || !entity.title) {
      try {
        const oembedRes = await boundedFetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(target)}`, options)
        if (oembedRes.ok) {
          oembed = await oembedRes.json()
        }
      } catch {}
    }

    if (type === 'album' || type === 'playlist') {
      const title = entity?.title || entity?.name || oembed?.title || 'Spotify Playlist'
      const author = entity?.subtitle || (entity?.artists && entity.artists.map((a) => a.name).join(', ')) || 'Spotify'
      const trackList = entity?.trackList || []
      const items = trackList
        .map((t, idx) => {
          const trackId = t.uri ? t.uri.replace('spotify:track:', '') : t.id || ''
          const artist = t.subtitle || (t.artists && t.artists.map((a) => a.name).join(', ')) || ''
          return {
            title: t.title ? (artist ? `${t.title} - ${artist}` : t.title) : `Track ${idx + 1}`,
            url: trackId ? `https://open.spotify.com/track/${trackId}` : null,
            duration: t.duration ? Math.round(t.duration / 1000) : null,
          }
        })
        .filter((item) => item.url)

      return {
        isPlaylist: true,
        type,
        id,
        title,
        seriesTitle: author,
        thumbnail: oembed?.thumbnail_url || null,
        items,
      }
    }

    const title = entity?.title || entity?.name || oembed?.title || 'Spotify Track'
    let artists = ''
    if (entity?.artists && Array.isArray(entity.artists)) {
      artists = entity.artists.map((a) => a.name).join(', ')
    } else if (entity?.subtitle) {
      artists = entity.subtitle
    }

    const searchTerms = [title, artists].filter(Boolean).join(' ')
    const searchQuery = `ytsearch1:${searchTerms} audio`.trim()

    return {
      isSpotifyTrack: true,
      type: 'track',
      id,
      title: artists ? `${artists} - ${title}` : title,
      trackTitle: title,
      artist: artists,
      duration: entity?.duration ? Math.round(entity.duration / 1000) : null,
      thumbnail: oembed?.thumbnail_url || null,
      searchQuery,
      previewUrl: entity?.audioPreview?.url || null,
    }
  } catch {
    return null
  }
}

/* -------------------------------------------------------------------------- */
/* Google Drive Extractor                                                     */
/* -------------------------------------------------------------------------- */

export async function extractGoogleDriveFile(fileId, options = {}) {
  const initialUrl = `https://drive.usercontent.google.com/download?id=${fileId}&export=download`
  const res = await boundedFetch(initialUrl, {
    headers: { 'User-Agent': DEFAULT_USER_AGENT },
    localAddress: options.localAddress,
    redirect: 'follow',
  })
  const html = await res.text()
  const cookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')].filter(Boolean)
  const cookieHeader = cookies.map((c) => c.split(';')[0]).join('; ')

  const uuidMatch = html.match(/name="uuid" value="([^"]+)"/)
  const confirmMatch = html.match(/name="confirm" value="([^"]+)"/)

  let downloadUrl = initialUrl
  if (confirmMatch || uuidMatch) {
    const confirm = confirmMatch ? confirmMatch[1] : 't'
    const uuid = uuidMatch ? uuidMatch[1] : ''
    downloadUrl = `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=${encodeURIComponent(confirm)}&uuid=${encodeURIComponent(uuid)}`
  }

  let filename = 'download.mkv'
  let size = null
  try {
    const probeRes = await boundedFetch(downloadUrl, {
      method: 'HEAD',
      headers: {
        'User-Agent': DEFAULT_USER_AGENT,
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      localAddress: options.localAddress,
    })
    const disposition = probeRes.headers.get('content-disposition')
    if (disposition) {
      const fnMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i) || disposition.match(/filename="([^"]+)"/i)
      if (fnMatch) filename = decodeURIComponent(fnMatch[1])
    }
    const len = Number(probeRes.headers.get('content-length') || 0)
    if (len > 0) size = len
  } catch {}

  const ext = filename.includes('.') ? filename.split('.').pop().toLowerCase() : 'mkv'
  const isVideo = ['mkv', 'mp4', 'webm', 'mov', 'avi', 'ts'].includes(ext)

  return {
    title: filename,
    seriesTitle: 'Google Drive',
    author: 'Google Drive',
    thumbnail: null,
    streams: [
      {
        id: 'gdrive-stream',
        label: `Google Drive (${size ? (size / 1024 / 1024).toFixed(0) + ' MB' : ext.toUpperCase()})`,
        url: downloadUrl,
        cookie: cookieHeader,
        ext,
        mime: ext === 'mkv' ? 'video/x-matroska' : isVideo ? 'video/mp4' : 'application/octet-stream',
        bytes: size,
        hasVideo: isVideo,
        hasAudio: true,
      },
    ],
  }
}

export async function extractGoogleDriveFolder(folderId, options = {}) {
  const url = `https://drive.google.com/drive/folders/${folderId}`
  const res = await boundedFetch(url, {
    headers: { 'User-Agent': DEFAULT_USER_AGENT },
    localAddress: options.localAddress,
    redirect: 'follow',
  })
  if (!res.ok) throw new Error(`Google Drive Ordner nicht erreichbar (HTTP ${res.status})`)
  const html = await res.text()

  const titleMatch = html.match(/<title>([^<]+)<\/title>/i)
  const folderTitle = titleMatch ? titleMatch[1].replace(/\s*-\s*Google Drive.*$/i, '').trim() : 'Google Drive Ordner'

  const items = []
  const matches = [...html.matchAll(/aria-label="([^"]+\.(?:mkv|mp4|webm|avi|mov|ts|m4v))[^"]*"[^>]*ssk='5:[^:]+:([a-zA-Z0-9_-]+)-0-/gi)]
  for (const m of matches) {
    const rawName = m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim()
    const id = m[2]
    if (!items.some((it) => it.id === `gdrive-${id}`)) {
      items.push({
        id: `gdrive-${id}`,
        title: rawName,
        url: `https://drive.google.com/file/d/${id}/view`,
        author: folderTitle,
        thumbnail: null,
      })
    }
  }

  if (items.length > 0) {
    return {
      isPlaylist: true,
      title: folderTitle,
      seriesTitle: folderTitle,
      author: 'Google Drive',
      items,
    }
  }

  throw new Error('Keine Mediendateien in diesem Google Drive Ordner gefunden.')
}

export async function extractGoogleDrive(rawUrl, options = {}) {
  const u = new URL(rawUrl)
  const folderMatch = u.pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/i)
  if (folderMatch) {
    return extractGoogleDriveFolder(folderMatch[1], options)
  }
  const fileMatch =
    u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/i) ||
    u.searchParams.get('id') ||
    u.pathname.match(/\/open\/([a-zA-Z0-9_-]+)/i)
  const fileId = typeof fileMatch === 'string' ? fileMatch : fileMatch?.[1]
  if (fileId) {
    return extractGoogleDriveFile(fileId, options)
  }
  return null
}

/* -------------------------------------------------------------------------- */
/* AnimeKaizen Extractor                                                      */
/* -------------------------------------------------------------------------- */

export async function extractAnimeKaizen(url, options = {}) {
  const pageRes = await boundedFetch(url, {
    headers: {
      'User-Agent': DEFAULT_USER_AGENT,
      Referer: url,
    },
    localAddress: options.localAddress,
    redirect: 'follow',
  })
  if (!pageRes.ok) throw new Error(`AnimeKaizen antwortete mit HTTP ${pageRes.status}`)
  const html = await pageRes.text()

  const titleMatch = html.match(/<title>([^<]+)<\/title>/i)
  const rawTitle = titleMatch ? titleMatch[1].replace(/\s*-\s*AnimeKaizen.*$/i, '').trim() : 'Anime'
  const posterMatch =
    html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i) ||
    html.match(/<img[^>]+class=["'][^"']*a4u-poster[^"']*["'][^>]*src=["']([^"']+)["']/i)
  const thumbnail = posterMatch ? posterMatch[1] : null

  // Find all /open/?id= download links
  const openLinks = [...html.matchAll(/<a[^>]+href=["'](\/open\/\?id=[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
  const allPlaylistItems = []

  for (const match of openLinks) {
    const openPath = match[1]
    const label = match[2].replace(/<[^>]+>/g, '').trim()
    const fullOpenUrl = new URL(openPath, url).toString()

    try {
      const openRes = await boundedFetch(fullOpenUrl, {
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Referer: url,
        },
        localAddress: options.localAddress,
      })
      if (!openRes.ok) continue
      const openHtml = await openRes.text()

      // Extract destination URL
      const destMatch =
        openHtml.match(/fallback\s*=\s*["']([^"']+)["']/) ||
        openHtml.match(/class=["']btn["'][^>]*href=["'](https?:\/\/[^"']+)["']/) ||
        openHtml.match(/class=["']url-box["'][\s\S]*?<span>(https?:\/\/[^<]+)<\/span>/)

      const destUrl = destMatch ? destMatch[1] : null
      if (!destUrl) continue

      if (isGoogleDriveUrl(destUrl)) {
        const driveData = await extractGoogleDrive(destUrl, options)
        if (driveData && driveData.isPlaylist && Array.isArray(driveData.items)) {
          for (const item of driveData.items) {
            allPlaylistItems.push({
              ...item,
              author: rawTitle,
              thumbnail: thumbnail || item.thumbnail,
            })
          }
        } else if (driveData && driveData.streams) {
          allPlaylistItems.push({
            id: `kaizen-${allPlaylistItems.length + 1}`,
            title: label ? `${rawTitle} - ${label}` : rawTitle,
            url: destUrl,
            author: rawTitle,
            thumbnail,
          })
        }
      }
    } catch {}
  }

  if (allPlaylistItems.length > 0) {
    return {
      isPlaylist: true,
      title: rawTitle,
      seriesTitle: rawTitle,
      author: 'AnimeKaizen',
      thumbnail,
      items: allPlaylistItems,
    }
  }

  throw new Error('Keine herunterladbaren Folgen auf AnimeKaizen gefunden.')
}

/* -------------------------------------------------------------------------- */
/* 9anime Extractor                                                           */
/* -------------------------------------------------------------------------- */

export async function extract9Anime(rawUrl, options = {}) {
  const u = new URL(rawUrl)
  let iframeUrl = null
  let title = 'Anime Video'
  let thumbnail = null

  if (/(?:9animez\.to)$/i.test(u.hostname) && (u.pathname.startsWith('/v/') || u.pathname.startsWith('/d/'))) {
    iframeUrl = rawUrl
  } else {
    // Watch page
    const pageRes = await boundedFetch(rawUrl, {
      headers: {
        'User-Agent': DEFAULT_USER_AGENT,
        Referer: rawUrl,
      },
      localAddress: options.localAddress,
      redirect: 'follow',
    })
    if (!pageRes.ok) throw new Error(`9anime antwortete mit HTTP ${pageRes.status}`)
    const html = await pageRes.text()

    const titleMatch = html.match(/<title>([^<]+)<\/title>/i)
    if (titleMatch) {
      title = titleMatch[1].replace(/\s*-\s*9anime.*$/i, '').trim()
    }
    const posterMatch =
      html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i) ||
      html.match(/<img[^>]+class=["'][^"']*poster[^"']*["'][^>]*src=["']([^"']+)["']/i)
    if (posterMatch) {
      const rawPoster = posterMatch[1]
      thumbnail = rawPoster.startsWith('/') ? new URL(rawPoster, rawUrl).toString() : rawPoster
    }

    const iframeMatch = html.match(/<iframe[^>]+src=["'](https?:\/\/[^"']*9animez\.[^"']+)["']/i)
    if (iframeMatch) {
      iframeUrl = iframeMatch[1]
    } else {
      const tokenMatch = html.match(/data-token=["']([A-Za-z0-9+/=]+)["']/)
      if (tokenMatch) {
        try {
          const decoded = JSON.parse(Buffer.from(tokenMatch[1], 'base64').toString('utf8'))
          if (decoded.u) iframeUrl = decoded.u
        } catch {}
      }
    }
  }

  if (!iframeUrl) throw new Error('Kein Videoplayer auf 9anime gefunden.')

  const slug = iframeUrl.split('/').filter(Boolean).pop()
  const dlUrl = `https://cdn.9animez.to/d/${slug}`
  const streams = []

  try {
    const dlRes = await boundedFetch(dlUrl, {
      headers: {
        'User-Agent': DEFAULT_USER_AGENT,
        Referer: iframeUrl,
      },
      localAddress: options.localAddress,
    })
    if (dlRes.ok) {
      const dlHtml = await dlRes.text()
      const dlItems = [...dlHtml.matchAll(/<a[^>]+href=["'](\/stream\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]

      for (const item of dlItems) {
        const streamRel = item[1]
        const itemText = item[2]
        const qualityMatch = itemText.match(/<strong>([^<]+)<\/strong>/i) || itemText.match(/(\d+p)/i)
        const quality = qualityMatch ? qualityMatch[1].trim() : 'Video'
        const streamEndpoint = new URL(streamRel, 'https://cdn.9animez.to').toString()

        let finalUrl = streamEndpoint
        try {
          const redirectRes = await boundedFetch(streamEndpoint, {
            headers: {
              'User-Agent': DEFAULT_USER_AGENT,
              Referer: dlUrl,
            },
            localAddress: options.localAddress,
            redirect: 'manual',
          })
          const loc = redirectRes.headers.get('location')
          if (loc) finalUrl = loc
        } catch {}

        streams.push({
          id: `9anime-${quality.toLowerCase()}`,
          label: `9anime (${quality})`,
          url: finalUrl,
          ext: 'mp4',
          mime: 'video/mp4',
          referer: 'https://cdn.9animez.to/',
          hasVideo: true,
          hasAudio: true,
        })
      }
    }
  } catch {}

  // Fallback: Check iframe html for qualities
  if (streams.length === 0) {
    try {
      const vRes = await boundedFetch(`https://cdn.9animez.to/v/${slug}`, {
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Referer: rawUrl,
        },
        localAddress: options.localAddress,
      })
      if (vRes.ok) {
        const vHtml = await vRes.text()
        const qMatch = vHtml.match(/var\s+qualities\s*=\s*(\[[^;]+\]);/)
        if (qMatch) {
          const qualities = JSON.parse(qMatch[1])
          for (const q of qualities) {
            const streamEndpoint = new URL(q.url, 'https://cdn.9animez.to').toString()
            let finalUrl = streamEndpoint
            try {
              const redirectRes = await boundedFetch(streamEndpoint, {
                headers: {
                  'User-Agent': DEFAULT_USER_AGENT,
                  Referer: `https://cdn.9animez.to/v/${slug}`,
                },
                localAddress: options.localAddress,
                redirect: 'manual',
              })
              const loc = redirectRes.headers.get('location')
              if (loc) finalUrl = loc
            } catch {}

            streams.push({
              id: `9anime-${(q.name || 'mp4').toLowerCase()}`,
              label: `9anime (${q.name || 'Auto'})`,
              url: finalUrl,
              ext: 'mp4',
              mime: 'video/mp4',
              referer: 'https://cdn.9animez.to/',
              hasVideo: true,
              hasAudio: true,
            })
          }
        }
      }
    } catch {}
  }

  if (streams.length > 0) {
    return {
      title,
      seriesTitle: title,
      author: '9anime',
      thumbnail,
      streams,
    }
  }

  throw new Error('Kein abspielbarer Stream für 9anime gefunden.')
}

/* -------------------------------------------------------------------------- */
/* MovieFlix Extractor                                                        */
/* -------------------------------------------------------------------------- */

export async function extractMvflix(rawUrl, options = {}) {
  const u = new URL(rawUrl)
  const movieMatch = u.pathname.match(/(?:\/player)?\/movie\/(\d+)(?:\/([^/?#]+))?/i)
  const tvMatch = u.pathname.match(/(?:\/player)?\/tv\/(\d+)(?:\/(\d+))?(?:\/(\d+))?(?:\/([^/?#]+))?/i)

  let id = null
  let type = 'movie'
  let season = 1
  let episode = 1

  if (movieMatch) {
    id = movieMatch[1]
    type = 'movie'
  } else if (tvMatch) {
    id = tvMatch[1]
    type = 'tv'
    season = tvMatch[2] ? parseInt(tvMatch[2], 10) : 1
    episode = tvMatch[3] ? parseInt(tvMatch[3], 10) : 1
  } else {
    throw new Error('Ungültiges URL-Format für MovieFlix.')
  }

  const tmdbUrl = `https://mvflix.net/api/tmdb?endpoint=/${type}/${id}&append_to_response=videos,credits&language=en-US`
  const metaRes = await boundedFetch(tmdbUrl, {
    headers: { 'User-Agent': DEFAULT_USER_AGENT },
    localAddress: options.localAddress,
  })
  if (!metaRes.ok) throw new Error(`MovieFlix Metadaten nicht erreichbar (HTTP ${metaRes.status})`)
  const data = await metaRes.json()

  const titleName = data.title || data.name || 'Movie'
  const year = (data.release_date || data.first_air_date || '').slice(0, 4)
  const fullTitle = year ? `${titleName} (${year})` : titleName
  const thumbnail = data.poster_path ? `https://image.tmdb.org/t/p/w500${data.poster_path}` : null
  const duration = data.runtime ? data.runtime * 60 : null

  const streams = []

  // Resolve official YouTube trailer/teasers so users get high quality video instantly
  const videos = (data.videos?.results || []).filter(
    (v) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'),
  )

  if (videos.length > 0) {
    const topTrailers = videos.filter((v) => v.official && v.type === 'Trailer')
    const candidates = topTrailers.length > 0 ? topTrailers.slice(0, 2) : videos.slice(0, 2)
    for (const v of candidates) {
      try {
        const yt = await resolveYoutube(v.key)
        if (yt && Array.isArray(yt.streams)) {
          for (const s of yt.streams) {
            streams.push({
              id: `trailer-${v.key}-${s.id}`,
              label: `${v.type}: ${v.name} (${s.label || s.ext})`,
              url: s.url || null,
              token: s.token || null,
              ext: s.ext || 'mp4',
              mime: s.mime || 'video/mp4',
              hasVideo: s.hasVideo,
              hasAudio: s.hasAudio,
              width: s.width,
              height: s.height,
            })
          }
        }
      } catch {}
    }
  }

  // Also include CineSrc player stream entry
  const embedUrl =
    type === 'tv'
      ? `https://cinesrc.st/embed/tv/${id}?s=${season}&e=${episode}`
      : `https://cinesrc.st/embed/movie/${id}`

  streams.push({
    id: 'mvflix-cinesrc',
    label: `MovieFlix Player (${type === 'tv' ? `S${season}E${episode}` : 'Film'})`,
    url: embedUrl,
    ext: 'mp4',
    mime: 'video/mp4',
    referer: 'https://mvflix.net/',
    hasVideo: true,
    hasAudio: true,
  })

  return {
    title: type === 'tv' ? `${fullTitle} S${season}E${episode}` : fullTitle,
    seriesTitle: fullTitle,
    author: 'MovieFlix',
    thumbnail,
    duration,
    streams,
  }
}

/* -------------------------------------------------------------------------- */
/* Universal Link Metadata Extractor (for Merkliste Auto-Fill & Reset)        */
/* -------------------------------------------------------------------------- */

function parseIso8601Minutes(raw) {
  if (!raw || typeof raw !== 'string') return null
  const m = raw.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i)
  if (!m) return null
  const hours = Number(m[1] || 0)
  const mins = Number(m[2] || 0)
  const secs = Number(m[3] || 0)
  const total = Math.round(hours * 60 + mins + secs / 60)
  return total > 0 && total <= 600 ? total : null
}

function cleanPageTitle(rawTitle) {
  if (!rawTitle) return ''
  return decodeHtmlEntities(rawTitle)
    .replace(
      /\s*(?:\||–|—|-)\s*(?:AniWorld|SerienStream|S\.to|Crunchyroll|Netflix|Disney\+|Prime Video|IMDb|The Movie Database|TMDB|AniList|MyAnimeList(?:\.net)?|Wikipedia|YouTube|LiveChart\.me|Stream.*|Online.*|Watch.*)$/i,
      '',
    )
    .replace(/\s*\(TV Series\s*\d{4}[^)]*\)$/i, '')
    .trim()
}

function extractMetaContent(html, attrName, attrValue) {
  const re1 = new RegExp(
    `<meta\\b[^>]*${attrName}=['"]${escapeRegex(attrValue)}['"][^>]*content=['"]([^'"]+)['"]`,
    'i',
  )
  const re2 = new RegExp(
    `<meta\\b[^>]*content=['"]([^'"]+)['"][^>]*${attrName}=['"]${escapeRegex(attrValue)}['"]`,
    'i',
  )
  const m = html.match(re1) || html.match(re2)
  return m?.[1] ? decodeHtmlEntities(m[1]) : null
}

/**
 * Extracts as much structured metadata as possible from any link so the
 * Merkliste can pre-fill title, cover, seasons, genres, notes, runtime, and
 * canonical URL — and reset customized entries back to what lives behind the link.
 */
export async function extractGenericUrlMetadata(rawUrl, options = {}) {
  try {
    if (isAniworldUrl(rawUrl)) {
      return await checkAniworldOnlineUpdates(rawUrl, { ...options, fullMetadata: true })
    }

    const parsed = new URL(rawUrl)

    // 1. MovieFlix (TMDB-backed rich metadata)
    if (isMvflixUrl(rawUrl)) {
      const movieMatch = parsed.pathname.match(/(?:\/player)?\/movie\/(\d+)/i)
      const tvMatch = parsed.pathname.match(/(?:\/player)?\/tv\/(\d+)/i)
      const id = movieMatch?.[1] || tvMatch?.[1]
      const type = tvMatch ? 'tv' : movieMatch ? 'movie' : null
      if (id && type) {
        const tmdbUrl = `https://mvflix.net/api/tmdb?endpoint=/${type}/${id}&language=de-DE`
        const res = await boundedFetch(tmdbUrl, {
          headers: { 'User-Agent': DEFAULT_USER_AGENT },
          localAddress: options.localAddress,
        })
        if (res.ok) {
          const data = await res.json()
          const seriesTitle = data.name || data.title || data.original_name || data.original_title || null
          const coverUrl = data.poster_path ? `https://image.tmdb.org/t/p/w500${data.poster_path}` : null
          const description = typeof data.overview === 'string' && data.overview.trim() ? data.overview.trim() : null
          const genres = Array.isArray(data.genres)
            ? data.genres.map((g) => String(g?.name || '').trim()).filter(Boolean)
            : []
          const yearStart = Number((data.first_air_date || data.release_date || '').slice(0, 4)) || null
          const yearEnd = Number((data.last_air_date || '').slice(0, 4)) || null
          const isOngoing = data.status === 'Returning Series' || data.in_production === true
          const runtimeArr = Array.isArray(data.episode_run_time) ? data.episode_run_time : []
          const episodeDuration = Number(runtimeArr[0] || data.runtime || 0) || null
          const rawSeasons = Array.isArray(data.seasons) ? data.seasons : []
          const seasons = rawSeasons
            .filter((s) => typeof s.season_number === 'number' && s.season_number >= 0)
            .map((s) => ({
              number: s.season_number,
              episodes: typeof s.episode_count === 'number' && s.episode_count > 0 ? s.episode_count : null,
            }))
            .sort((a, b) => (a.number === 0 ? 1 : b.number === 0 ? -1 : a.number - b.number))
          const regularSeasons = seasons.filter((s) => s.number > 0)
          const maxSeason = regularSeasons.length > 0 ? Math.max(...regularSeasons.map((s) => s.number)) : 1
          const lastRegular = regularSeasons.find((s) => s.number === maxSeason)
          return {
            ...(seriesTitle ? { seriesTitle } : {}),
            canonicalUrl: rawUrl,
            ...(coverUrl ? { coverUrl } : {}),
            ...(description ? { description } : {}),
            ...(genres.length > 0 ? { genres } : {}),
            ...(yearStart ? { yearStart } : {}),
            ...(yearEnd ? { yearEnd } : {}),
            ...(isOngoing ? { isOngoing: true } : {}),
            ...(episodeDuration ? { episodeDuration } : {}),
            ...(typeof data.vote_average === 'number' && data.vote_average > 0
              ? { ratingPercent: Math.round(data.vote_average * 10) }
              : {}),
            maxSeason,
            maxEpisode: lastRegular?.episodes || 1,
            ...(seasons.some((s) => s.number === 0) ? { hasMovies: true } : {}),
            ...(seasons.length > 0 ? { seasons } : {}),
            checkedAt: Date.now(),
          }
        }
      }
    }

    // 2. AniList direct URL (anilist.co/anime/<id> or anilist.co/manga/<id>)
    if (/(?:^|\.)anilist\.co$/i.test(parsed.hostname)) {
      const m = parsed.pathname.match(/^\/(anime|manga)\/(\d+)/i)
      if (m) {
        const mediaId = Number(m[2])
        const query = `query ($id: Int) {
          Media(id: $id) {
            id siteUrl status episodes chapters duration meanScore
            startDate { year } endDate { year }
            title { romaji english native }
            coverImage { extraLarge large }
            description(asHtml: false)
            genres
          }
        }`
        const res = await boundedFetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'User-Agent': DEFAULT_USER_AGENT,
          },
          body: JSON.stringify({ query, variables: { id: mediaId } }),
          localAddress: options.localAddress,
        })
        if (res.ok) {
          const payload = await res.json()
          const media = payload?.data?.Media
          if (media) {
            const seriesTitle = media.title?.english || media.title?.romaji || media.title?.native || null
            const coverUrl = media.coverImage?.extraLarge || media.coverImage?.large || null
            const description = media.description ? stripTags(media.description) : null
            const epCount = Number(media.episodes || media.chapters || 0) || null
            const genres = Array.isArray(media.genres) ? media.genres.filter(Boolean) : []
            return {
              ...(seriesTitle ? { seriesTitle } : {}),
              canonicalUrl: media.siteUrl || rawUrl,
              ...(coverUrl ? { coverUrl } : {}),
              ...(description ? { description } : {}),
              ...(genres.length > 0 ? { genres } : {}),
              ...(media.startDate?.year ? { yearStart: media.startDate.year } : {}),
              ...(media.endDate?.year ? { yearEnd: media.endDate.year } : {}),
              ...(media.status === 'RELEASING' ? { isOngoing: true } : {}),
              ...(media.status === 'HIATUS' ? { isHiatus: true } : {}),
              ...(media.status === 'NOT_YET_RELEASED' ? { isUpcoming: true } : {}),
              ...(media.duration ? { episodeDuration: media.duration } : {}),
              ...(typeof media.meanScore === 'number' ? { ratingPercent: media.meanScore } : {}),
              maxSeason: 1,
              maxEpisode: epCount || 1,
              ...(epCount ? { seasons: [{ number: 1, episodes: epCount }] } : {}),
              checkedAt: Date.now(),
            }
          }
        }
      }
    }

    // 3. Generic HTML page (OpenGraph + JSON-LD + canonical link)
    const res = await fetchHtml(rawUrl, options)
    if (!res.ok) return null
    const contentType = res.headers.get('content-type') || ''
    if (contentType && !/html|xhtml|xml/i.test(contentType)) return null
    const html = await res.text()
    const finalUrl = res.url || rawUrl

    // Canonical URL from <link rel="canonical"> if on a valid http(s) origin
    let canonicalUrl = finalUrl
    const canonMatch =
      html.match(/<link\b[^>]*rel=['"]canonical['"][^>]*href=['"]([^'"]+)['"]/i) ||
      html.match(/<link\b[^>]*href=['"]([^'"]+)['"][^>]*rel=['"]canonical['"]/i)
    if (canonMatch?.[1]) {
      try {
        const resolvedCanon = new URL(decodeHtmlEntities(canonMatch[1]), finalUrl)
        if (resolvedCanon.protocol === 'https:' || resolvedCanon.protocol === 'http:') {
          canonicalUrl = resolvedCanon.href
        }
      } catch {}
    }

    // Parse any JSON-LD structured blocks
    let ldTitle = null
    let ldImage = null
    let ldDescription = null
    let ldGenres = []
    let ldYear = null
    let ldDuration = null
    let ldSeasons = null
    let ldEpisodes = null
    let ldRating = null

    for (const m of html.matchAll(/<script\b[^>]*type=['"]application\/ld\+json['"][^>]*>([\s\S]*?)<\/script>/gi)) {
      try {
        const parsedJson = JSON.parse(m[1].trim())
        const nodes = Array.isArray(parsedJson)
          ? parsedJson
          : Array.isArray(parsedJson?.['@graph'])
            ? parsedJson['@graph']
            : [parsedJson]
        for (const node of nodes) {
          if (!node || typeof node !== 'object') continue
          const t = String(node['@type'] || '')
          const preferred = /TVSeries|TVSeason|Movie|VideoObject|CreativeWork|Book/i.test(t)
          if (!ldTitle && typeof node.name === 'string' && (preferred || nodes.length === 1)) {
            ldTitle = decodeHtmlEntities(node.name)
          }
          if (!ldDescription && typeof node.description === 'string') {
            ldDescription = stripTags(node.description)
          }
          if (!ldImage && node.image) {
            const img = Array.isArray(node.image)
              ? typeof node.image[0] === 'string'
                ? node.image[0]
                : node.image[0]?.url
              : typeof node.image === 'string'
                ? node.image
                : node.image?.url
            if (img) {
              try {
                ldImage = new URL(img, finalUrl).href
              } catch {}
            }
          }
          if (ldGenres.length === 0 && node.genre) {
            const rawG = Array.isArray(node.genre) ? node.genre : String(node.genre).split(',')
            ldGenres = rawG.map((g) => decodeHtmlEntities(String(g).trim())).filter((g) => g && g.length <= 42)
          }
          if (!ldYear && (node.datePublished || node.startDate)) {
            const y = Number(String(node.datePublished || node.startDate).slice(0, 4))
            if (y >= 1900 && y <= 2100) ldYear = y
          }
          if (!ldDuration && typeof node.duration === 'string') {
            ldDuration = parseIso8601Minutes(node.duration)
          }
          if (!ldSeasons && Number.isFinite(Number(node.numberOfSeasons)) && Number(node.numberOfSeasons) > 0) {
            ldSeasons = Number(node.numberOfSeasons)
          }
          if (!ldEpisodes && Number.isFinite(Number(node.numberOfEpisodes)) && Number(node.numberOfEpisodes) > 0) {
            ldEpisodes = Number(node.numberOfEpisodes)
          }
          if (ldRating === null && node.aggregateRating?.ratingValue) {
            const val = Number(node.aggregateRating.ratingValue)
            const best = Number(node.aggregateRating.bestRating || 10)
            if (Number.isFinite(val) && Number.isFinite(best) && best > 0) {
              ldRating = Math.round((val / best) * 100)
            }
          }
        }
      } catch {
        // Ignore malformed JSON-LD blocks
      }
    }

    const ogTitle = extractMetaContent(html, 'property', 'og:title') || extractMetaContent(html, 'name', 'twitter:title')
    const rawHtmlTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
    const seriesTitle = cleanPageTitle(ldTitle || ogTitle || (rawHtmlTitle ? stripTags(rawHtmlTitle) : '')) || null

    const ogImage = extractMetaContent(html, 'property', 'og:image') || extractMetaContent(html, 'name', 'twitter:image')
    let coverUrl = ldImage
    if (!coverUrl && ogImage && !/^data:/i.test(ogImage)) {
      try {
        coverUrl = new URL(ogImage, finalUrl).href
      } catch {}
    }

    const description =
      ldDescription ||
      extractMetaContent(html, 'property', 'og:description') ||
      extractMetaContent(html, 'name', 'description') ||
      null

    let genres = ldGenres
    if (genres.length === 0) {
      const kw = extractMetaContent(html, 'name', 'keywords')
      if (kw) {
        genres = kw
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s.length >= 2 && s.length <= 32)
          .slice(0, 8)
      }
    }

    let seasons = undefined
    if (ldSeasons && ldSeasons > 0) {
      const perSeason = ldEpisodes && ldSeasons === 1 ? ldEpisodes : null
      seasons = Array.from({ length: Math.min(ldSeasons, 50) }, (_, idx) => ({
        number: idx + 1,
        episodes: perSeason,
      }))
    } else if (ldEpisodes && ldEpisodes > 0) {
      seasons = [{ number: 1, episodes: ldEpisodes }]
    }

    if (!seriesTitle && !coverUrl && !description) return null

    return {
      ...(seriesTitle ? { seriesTitle } : {}),
      canonicalUrl,
      ...(coverUrl ? { coverUrl } : {}),
      ...(description ? { description } : {}),
      ...(genres.length > 0 ? { genres } : {}),
      ...(ldYear ? { yearStart: ldYear } : {}),
      ...(ldDuration ? { episodeDuration: ldDuration } : {}),
      ...(ldRating !== null ? { ratingPercent: ldRating } : {}),
      ...(ldSeasons ? { maxSeason: ldSeasons } : {}),
      ...(ldEpisodes ? { maxEpisode: ldEpisodes } : {}),
      ...(seasons ? { seasons } : {}),
      checkedAt: Date.now(),
    }
  } catch {
    return null
  }
}

/* -------------------------------------------------------------------------- */
/* Release Calendar Parsers & Universal Fetcher                               */
/* -------------------------------------------------------------------------- */

function pad2(n) {
  return String(n).padStart(2, '0')
}

function formatUtcYmd(date) {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`
}

function formatUtcHm(date) {
  return `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}`
}

function normalizeSeriesKey(title) {
  return String(title || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function seriesRootFromEpisodeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    const info = parseAniworldPath(u.pathname)
    if (info) return `${u.origin}${info.canonicalBasePath}`
    return rawUrl
  } catch {
    return rawUrl
  }
}

function aniworldLangCodeFromEntry(item) {
  const id = Number(item?.language_id ?? item?.track?.legacyLanguageId ?? 0)
  if (id === 1) return { langCode: 'ger_dub', langLabel: 'Deutsch' }
  if (id === 3) return { langCode: 'ger_sub', langLabel: 'Deutsch Sub' }
  if (id === 2) return { langCode: 'eng_sub', langLabel: 'Englisch Sub' }
  const trackKey = String(item?.track?.key || '').toLowerCase()
  if (trackKey === 'de') return { langCode: 'ger_dub', langLabel: 'Deutsch' }
  if (trackKey === 'ja+de' || trackKey === 'de+sub') return { langCode: 'ger_sub', langLabel: 'Deutsch Sub' }
  if (trackKey === 'ja+en' || trackKey === 'en+sub') return { langCode: 'eng_sub', langLabel: 'Englisch Sub' }
  const rawLabel = String(item?.language || item?.track?.label || '').trim()
  const lower = rawLabel.toLowerCase()
  if (/deutsch.*untertitel|ger[-_ ]?sub/i.test(lower)) return { langCode: 'ger_sub', langLabel: 'Deutsch Sub' }
  if (/deutsch|german/i.test(lower)) return { langCode: 'ger_dub', langLabel: 'Deutsch' }
  if (/englisch|english/i.test(lower)) return { langCode: 'eng_sub', langLabel: 'Englisch Sub' }
  return { langCode: 'other', langLabel: rawLabel || '' }
}

/**
 * Summarizes distinct series across calendar entries so the UI can offer a
 * clean per-series picker with search and language badges.
 */
export function summarizeCalendarSeries(entries) {
  const map = new Map()
  for (const e of entries) {
    const key = e.seriesKey || normalizeSeriesKey(e.title)
    if (!key) continue
    const existing = map.get(key)
    if (existing) {
      existing.count += 1
      if (e.langCode && !existing.languages.includes(e.langCode)) existing.languages.push(e.langCode)
      if (!existing.coverUrl && e.coverUrl) existing.coverUrl = e.coverUrl
      if (!existing.seriesUrl && e.seriesUrl) existing.seriesUrl = e.seriesUrl
    } else {
      map.set(key, {
        key,
        title: e.title,
        seriesUrl: e.seriesUrl || e.url || '',
        coverUrl: e.coverUrl || '',
        count: 1,
        languages: e.langCode ? [e.langCode] : [],
      })
    }
  }
  return [...map.values()].sort((a, b) => a.title.localeCompare(b.title, 'de', { sensitivity: 'base' }))
}

/**
 * Parses the structured JSON returned by `https://aniworld.to/api/calendar`
 * and `https://serienstream.to/api/calendar`.
 */
export function parseAniworldCalendarJson(json, origin = 'https://aniworld.to', providerKey = 'aniworld') {
  if (!json || typeof json !== 'object') return []
  const entries = []
  const seen = new Set()

  for (const [dateKey, list] of Object.entries(json)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !Array.isArray(list)) continue
    for (const item of list) {
      const title = decodeHtmlEntities(String(item?.title || '')).trim()
      if (!title) continue
      const season = Number.isFinite(Number(item?.season)) ? Number(item.season) : null
      const episode = Number.isFinite(Number(item?.episode)) ? Number(item.episode) : null
      const { langCode, langLabel } = aniworldLangCodeFromEntry(item)
      const rawTime = String(item?.time || '').trim()
      const time = /^\d{2}:\d{2}$/.test(rawTime) && rawTime !== '00:00' ? rawTime : ''
      let url = ''
      if (item?.url) {
        try {
          url = new URL(item.url, origin).href
        } catch {}
      }
      const seriesUrl = url ? seriesRootFromEpisodeUrl(url) : ''
      let coverUrl = ''
      if (item?.cover_url) {
        try {
          const resolvedCover = new URL(item.cover_url, origin)
          if (!resolvedCover.searchParams.has('format')) resolvedCover.searchParams.set('format', 'jpg')
          coverUrl = resolvedCover.href
        } catch {}
      }
      const seriesKey = normalizeSeriesKey(title)
      const id = `${providerKey}:${dateKey}:${seriesKey}:${season ?? 'x'}:${episode ?? 'x'}:${langCode}`
      if (seen.has(id)) continue
      seen.add(id)
      entries.push({
        id,
        date: dateKey,
        time,
        title,
        seriesKey,
        season,
        episode,
        langCode,
        langLabel,
        released: Boolean(item?.released),
        url,
        seriesUrl,
        coverUrl,
      })
    }
  }
  return entries
}

/**
 * Parses AniList GraphQL `airingSchedules` nodes into normalized release entries.
 */
export function parseAnilistScheduleJson(schedules) {
  if (!Array.isArray(schedules)) return []
  const entries = []
  const seen = new Set()
  for (const node of schedules) {
    const airingAt = Number(node?.airingAt || 0)
    const media = node?.media
    if (!airingAt || !media) continue
    const title = String(media.title?.english || media.title?.romaji || media.title?.native || '').trim()
    if (!title) continue
    const dt = new Date(airingAt * 1000)
    const date = formatUtcYmd(dt)
    const time = formatUtcHm(dt)
    const episode = Number.isFinite(Number(node.episode)) ? Number(node.episode) : null
    const seriesKey = normalizeSeriesKey(title)
    const id = `anilist:${node.id || `${date}:${seriesKey}:${episode ?? 'x'}`}`
    if (seen.has(id)) continue
    seen.add(id)
    entries.push({
      id,
      date,
      time,
      airingAt,
      title,
      seriesKey,
      season: null,
      episode,
      langCode: 'eng_sub',
      langLabel: 'Japanisch / Sub',
      released: airingAt * 1000 <= Date.now(),
      url: media.siteUrl || '',
      seriesUrl: media.siteUrl || '',
      coverUrl: media.coverImage?.large || media.coverImage?.medium || '',
    })
  }
  return entries
}

/**
 * Parses LiveChart.me schedule HTML (`https://www.livechart.me/schedule`) into
 * normalized release entries.
 */
export function parseLiveChartHtml(html, baseOrigin = 'https://www.livechart.me') {
  if (!html || typeof html !== 'string') return []
  const entries = []
  const seen = new Set()
  const slotRe = /data-timestamp=['"](\d+)['"][^>]*>/gi
  const slots = []
  let m
  while ((m = slotRe.exec(html)) !== null) {
    slots.push({ ts: Number(m[1]), index: m.index })
  }

  for (let i = 0; i < slots.length; i++) {
    const start = slots[i].index
    const end = i + 1 < slots.length ? slots[i + 1].index : Math.min(html.length, start + 30_000)
    const chunk = html.slice(start, end)
    const ts = slots[i].ts
    if (!Number.isFinite(ts) || ts <= 0) continue
    const dt = new Date(ts * 1000)
    const date = formatUtcYmd(dt)
    const time = formatUtcHm(dt)

    const blocks = chunk.split(/class=['"][^'"]*lc-timetable-anime-block\b/i).slice(1)
    for (const block of blocks) {
      const idAttr = block.match(/data-anime-item-id=['"](\d+)['"]/i)?.[1] || ''
      const engTitle = block.match(/data-preferred-title-english=['"]([^'"]+)['"]/i)?.[1]
      const romajiTitle =
        block.match(/data-anime-item-romanized-native-title=['"]([^'"]+)['"]/i)?.[1] ||
        block.match(/data-preferred-title-romanized-native=['"]([^'"]+)['"]/i)?.[1]
      const title = decodeHtmlEntities(engTitle || romajiTitle || '').trim()
      if (!title) continue
      const epMatch = block.match(/\bEP\s*(\d+)\b/i)
      const episode = epMatch ? Number(epMatch[1]) : null
      const hrefMatch = block.match(/href=['"](\/anime\/\d+[^'"]*)['"]/i)
      const url = hrefMatch ? new URL(hrefMatch[1], baseOrigin).href : idAttr ? `${baseOrigin}/anime/${idAttr}` : ''
      const imgMatch = block.match(/<img\b[^>]*src=['"](https?:\/\/[^'"]+)['"]/i)
      const coverUrl = imgMatch?.[1] || ''
      const seriesKey = normalizeSeriesKey(title)
      const id = `livechart:${ts}:${idAttr || seriesKey}:${episode ?? 'x'}`
      if (seen.has(id)) continue
      seen.add(id)
      entries.push({
        id,
        date,
        time,
        airingAt: ts,
        title,
        seriesKey,
        season: null,
        episode,
        langCode: 'eng_sub',
        langLabel: 'Broadcast / Sub',
        released: ts * 1000 <= Date.now(),
        url,
        seriesUrl: url,
        coverUrl,
      })
    }
  }
  return entries
}

/**
 * Parses a standard iCalendar (`.ics` / RFC 5545) feed into normalized release entries.
 */
export function parseIcalFeed(text, sourceUrl = '') {
  if (!text || !/BEGIN:VCALENDAR/i.test(text)) return []
  // Unfold RFC 5545 folded lines (CRLF/LF followed by single space or tab)
  const unfolded = text.replace(/\r?\n[ \t]/g, '')
  const eventBlocks = unfolded.split(/BEGIN:VEVENT/i).slice(1)
  const entries = []
  const seen = new Set()

  for (const rawBlock of eventBlocks) {
    const endIdx = rawBlock.search(/END:VEVENT/i)
    const block = endIdx >= 0 ? rawBlock.slice(0, endIdx) : rawBlock
    const lines = block.split(/\r?\n/)
    let summary = ''
    let dtstart = ''
    let url = ''
    let uid = ''
    for (const line of lines) {
      const colon = line.indexOf(':')
      if (colon <= 0) continue
      const key = line.slice(0, colon).toUpperCase().split(';')[0]
      const val = line.slice(colon + 1).trim()
      if (key === 'SUMMARY') summary = val.replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\n/gi, ' ').trim()
      else if (key === 'DTSTART') dtstart = val
      else if (key === 'URL') url = val
      else if (key === 'UID') uid = val
    }
    if (!summary || !dtstart) continue

    let date = ''
    let time = ''
    let airingAt = undefined
    const dtMatch = dtstart.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(?:\d{2})?(Z)?)?$/i)
    if (!dtMatch) continue
    date = `${dtMatch[1]}-${dtMatch[2]}-${dtMatch[3]}`
    if (dtMatch[4] && dtMatch[5]) {
      time = `${dtMatch[4]}:${dtMatch[5]}`
      if (dtMatch[6]) {
        const ms = Date.UTC(
          Number(dtMatch[1]),
          Number(dtMatch[2]) - 1,
          Number(dtMatch[3]),
          Number(dtMatch[4]),
          Number(dtMatch[5]),
        )
        if (Number.isFinite(ms)) airingAt = Math.floor(ms / 1000)
      }
    }

    let title = summary
    let season = null
    let episode = null
    const seMatch = summary.match(/^(.*?)\s*[-–:|]?\s*S(\d{1,2})E(\d{1,3})\b/i)
    if (seMatch) {
      title = seMatch[1].replace(/[-–:|]+$/, '').trim() || summary
      season = Number(seMatch[2])
      episode = Number(seMatch[3])
    } else {
      const epOnly = summary.match(/^(.*?)\s*[-–:|]?\s*(?:Episode|Folge|Ep\.?)\s*(\d{1,4})\b/i)
      if (epOnly) {
        title = epOnly[1].replace(/[-–:|]+$/, '').trim() || summary
        episode = Number(epOnly[2])
      }
    }

    const seriesKey = normalizeSeriesKey(title)
    const id = `ical:${uid || `${date}:${seriesKey}:${season ?? 'x'}:${episode ?? 'x'}`}`
    if (seen.has(id)) continue
    seen.add(id)
    entries.push({
      id,
      date,
      time,
      ...(airingAt ? { airingAt } : {}),
      title,
      seriesKey,
      season,
      episode,
      langCode: 'other',
      langLabel: '',
      released: false,
      url: url || sourceUrl,
      seriesUrl: '',
      coverUrl: '',
    })
  }
  return entries
}

/**
 * Fetches and normalizes a release calendar from any supported provider URL:
 * AniWorld, SerienStream (with s.to fallback), AniList, LiveChart, or `.ics` iCalendar feeds.
 */
export async function fetchReleaseCalendar(rawUrl, options = {}) {
  const parsed = new URL(rawUrl)
  const host = parsed.hostname.toLowerCase()

  // 1. AniWorld & SerienStream (live JSON API at /api/calendar)
  if (ANIWORLD_HOSTS.test(host)) {
    const isSerienStream = /(?:^|\.)(?:s\.to|serienstream\.(?:to|sx))$/i.test(host)
    const apiUrl = `${parsed.origin}/api/calendar`
    const { res, effectiveUrl } = await fetchAniworldWithFallback(apiUrl, {
      ...options,
      headers: { Accept: 'application/json, */*', ...options.headers },
    })
    if (!res.ok) {
      throw new Error(`Kalender-API antwortete mit HTTP ${res.status}`)
    }
    const effectiveOrigin = new URL(effectiveUrl).origin
    const json = await res.json()
    const provider = isSerienStream ? 'serienstream' : 'aniworld'
    const providerLabel = isSerienStream ? 'SerienStream' : 'AniWorld'
    const canonicalSourceUrl = isSerienStream
      ? `${effectiveOrigin}/serienkalender`
      : `${effectiveOrigin}/animekalender`
    const entries = parseAniworldCalendarJson(json, effectiveOrigin, provider)
    return {
      provider,
      providerLabel,
      sourceUrl: canonicalSourceUrl,
      fetchedAt: Date.now(),
      entries,
      series: summarizeCalendarSeries(entries),
    }
  }

  // 2. AniList Airing Schedule (GraphQL)
  if (/(?:^|\.)anilist\.co$/i.test(host)) {
    const nowSec = Math.floor(Date.now() / 1000)
    const fromSec = nowSec - 86400
    const toSec = nowSec + 14 * 86400
    const query = `query ($page: Int, $from: Int, $to: Int) {
      Page(page: $page, perPage: 50) {
        pageInfo { hasNextPage }
        airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
          id airingAt episode
          media {
            id siteUrl isAdult
            title { romaji english native }
            coverImage { large }
          }
        }
      }
    }`
    const allNodes = []
    for (let page = 1; page <= 3; page++) {
      const res = await boundedFetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': DEFAULT_USER_AGENT,
        },
        body: JSON.stringify({ query, variables: { page, from: fromSec, to: toSec } }),
        localAddress: options.localAddress,
      })
      if (!res.ok) break
      const payload = await res.json()
      const pageData = payload?.data?.Page
      const list = Array.isArray(pageData?.airingSchedules) ? pageData.airingSchedules : []
      allNodes.push(...list.filter((n) => !n?.media?.isAdult))
      if (!pageData?.pageInfo?.hasNextPage) break
    }
    const entries = parseAnilistScheduleJson(allNodes)
    return {
      provider: 'anilist',
      providerLabel: 'AniList',
      sourceUrl: 'https://anilist.co/airing',
      fetchedAt: Date.now(),
      entries,
      series: summarizeCalendarSeries(entries),
    }
  }

  // 3. LiveChart.me Schedule
  if (/(?:^|\.)livechart\.me$/i.test(host)) {
    const targetUrl = /\/(?:schedule|timetable)/i.test(parsed.pathname)
      ? rawUrl
      : 'https://www.livechart.me/schedule'
    const res = await fetchHtml(targetUrl, options)
    if (!res.ok) throw new Error(`LiveChart antwortete mit HTTP ${res.status}`)
    const html = await res.text()
    const entries = parseLiveChartHtml(html, 'https://www.livechart.me')
    return {
      provider: 'livechart',
      providerLabel: 'LiveChart',
      sourceUrl: 'https://www.livechart.me/schedule',
      fetchedAt: Date.now(),
      entries,
      series: summarizeCalendarSeries(entries),
    }
  }

  // 4. Generic `.ics` iCalendar feed or JSON calendar endpoint
  const res = await fetchHtml(rawUrl, {
    ...options,
    headers: { Accept: 'text/calendar, application/json, text/plain, */*', ...options.headers },
  })
  if (!res.ok) throw new Error(`Kalender-Adresse antwortete mit HTTP ${res.status}`)
  const text = await res.text()
  const trimmed = text.trim()

  if (/BEGIN:VCALENDAR/i.test(trimmed)) {
    const entries = parseIcalFeed(trimmed, res.url || rawUrl)
    return {
      provider: 'ical',
      providerLabel: parsed.hostname.replace(/^www\./, ''),
      sourceUrl: res.url || rawUrl,
      fetchedAt: Date.now(),
      entries,
      series: summarizeCalendarSeries(entries),
    }
  }

  if (trimmed.startsWith('{')) {
    try {
      const json = JSON.parse(trimmed)
      const entries = parseAniworldCalendarJson(json, parsed.origin, parsed.hostname.replace(/^www\./, ''))
      if (entries.length > 0) {
        return {
          provider: 'json',
          providerLabel: parsed.hostname.replace(/^www\./, ''),
          sourceUrl: res.url || rawUrl,
          fetchedAt: Date.now(),
          entries,
          series: summarizeCalendarSeries(entries),
        }
      }
    } catch {}
  }

  // Check if an HTML page advertises an alternate `.ics` calendar link
  const icsLink = trimmed.match(/<link\b[^>]*type=['"]text\/calendar['"][^>]*href=['"]([^'"]+)['"]/i)?.[1]
  if (icsLink) {
    const resolvedIcs = new URL(decodeHtmlEntities(icsLink), res.url || rawUrl).href
    const icsRes = await fetchHtml(resolvedIcs, options)
    if (icsRes.ok) {
      const icsText = await icsRes.text()
      const entries = parseIcalFeed(icsText, resolvedIcs)
      if (entries.length > 0) {
        return {
          provider: 'ical',
          providerLabel: parsed.hostname.replace(/^www\./, ''),
          sourceUrl: resolvedIcs,
          fetchedAt: Date.now(),
          entries,
          series: summarizeCalendarSeries(entries),
        }
      }
    }
  }

  throw new Error(
    'Unter dieser Adresse wurde kein bekannter Release-Kalender gefunden. Unterstützt werden AniWorld, SerienStream, AniList, LiveChart und .ics-Kalender-Feeds.',
  )
}



