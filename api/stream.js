/**
 * The pipe.
 *
 * Takes a token that `resolve` signed, fetches exactly that address and passes
 * the bytes straight back. It keeps nothing and logs nothing, and what
 * comes out of it is a file, never a page (`passHeaders`).
 *
 * Range headers are forwarded in both directions, and that is the whole trick
 * that makes this work on a serverless platform at all: a function has a time
 * limit measured in seconds, so a two-hundred-megabyte file would never finish
 * in one call. The browser asks for it a few megabytes at a time instead, each
 * chunk its own short-lived invocation, and reassembles them. Which also means
 * a cancelled download stops costing anything immediately.
 */

import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { harmlessType, turnedAway } from './_gate.js'
import { peek, readUpTo } from './_net.js'
import { allowedTarget, sign, verify, youtubeStreamUrl } from './_shared.js'
import { boundedFetch } from './extractors.js'

/**
 * Where to fetch a claim from.
 *
 * A YouTube claim names the video and the itag rather than trusting the signed
 * address: that address is bound to the IP of whichever instance resolved it,
 * and this invocation may well run somewhere else (see `youtubeStreamUrl`).
 */
async function targetFor(claim, fresh = false) {
  if (claim.yt && claim.itag) {
    const url = await youtubeStreamUrl(claim.yt, claim.itag, { fresh })
    return url ? allowedTarget(url) : null
  }
  return allowedTarget(claim.u)
}

/** Playlists are text and small; anything past this is not one. */
const PLAYLIST_LIMIT = 8 * 1024 * 1024
/** A film in pieces of two seconds has a few thousand; each one gets a seal of its own, so a list without end is refused. */
const PLAYLIST_LINES = 60_000
const PLAYLIST_TYPE = /^application\/(?:vnd\.apple\.mpegurl|x-mpegurl)/i

/**
 * An HLS playlist with every address in it pointed back through this pipe.
 *
 * The browser may not fetch a segment from the media host itself — the same
 * CORS wall that is the reason this endpoint exists — so each segment, each
 * quality and each separate sound track gets its own signed token, with the
 * same referer as the playlist. Keys are left alone: an encrypted stream is
 * refused on the page, and its key is never fetched by anyone here.
 *
 * Exported for the checks in `scripts/verify-resolve.mjs`.
 */
export function rewritePlaylist(text, base, extra = {}) {
  const claim = (target, nested) => {
    let absolute
    try {
      absolute = new URL(target, base)
    } catch {
      return null
    }
    if (!allowedTarget(absolute.href)) return null
    return `/api/stream?t=${encodeURIComponent(sign(absolute.href, { ...extra, ...(nested ? { isHls: true } : {}) }))}`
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

/**
 * The headers of a foreign file, as far as they are passed on.
 *
 * The bytes leave here under Sondra's own address, so what the other server calls them decides nothing by itself: a
 * page or an SVG would run as Sondra, with everything Sondra may read (1.3.13). Only types that cannot run are kept
 * (`harmlessType`), the browser may not guess another, and opened by itself the answer is a download, never a page.
 */
function passHeaders(upstream, response, names) {
  response.setHeader('content-type', harmlessType(upstream.headers.get('content-type')))
  for (const header of names) {
    const value = upstream.headers.get(header)
    if (value) response.setHeader(header, value)
  }
  response.setHeader('Content-Disposition', 'attachment')
  response.setHeader('Cache-Control', 'no-store')
}

export default async function handler(request, response) {
  if (turnedAway(request, response, 'stream', 1800)) return
  const token = String(request.query?.t ?? request.query?.token ?? '')
  const claim = verify(token)
  if (!claim) {
    response.status(403).json({ error: 'token', message: 'Der Link ist abgelaufen. Bitte neu suchen.' })
    return
  }

  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
  }
  // A media host that gets no Range answers 200 with the whole file, which is
  // exactly what must not happen here.
  const range = request.headers.range
  if (range) headers.range = range
  const referer = claim.ref || claim.referer
  if (referer) headers.Referer = referer
  if (claim.cookie) headers.Cookie = claim.cookie

  try {
    let target = await targetFor(claim)
    if (!target) {
      response.status(claim.yt ? 502 : 400).json(
        claim.yt
          ? { error: 'upstream', message: 'YouTube bietet diese Spur gerade nicht mehr an. Bitte neu suchen.' }
          : { error: 'url', message: 'Ziel nicht erlaubt.' },
      )
      return
    }

    const localAddress = process.env.SONDRA_BIND_ADDRESS || undefined
    let upstream = await boundedFetch(target, { headers, redirect: 'follow', localAddress })
    // A cached YouTube address can go stale, or belong to an egress address
    // this instance no longer has. One fresh lookup settles which it was.
    if (upstream.status === 403 && claim.yt) {
      target = await targetFor(claim, true)
      if (target) upstream = await boundedFetch(target, { headers, redirect: 'follow', localAddress })
    }

    // Passed through, a refusal from the media host looked exactly like this
    // endpoint's own "token expired" 403, and the panel said the link had run
    // out when YouTube had simply turned this machine away.
    if (upstream.status === 403) {
      response.status(502).json({
        error: 'refused',
        message: claim.yt
          ? 'YouTube hat die Übertragung an diesen Rechner abgelehnt. Über „Optionen" mit yt-dlp auf dem eigenen Gerät geht es meist trotzdem.'
          : 'Die Quelle hat die Übertragung abgelehnt (403).',
      })
      return
    }

    // An HLS playlist is answered whole and rewritten, never in ranges: its
    // addresses have to be signed for this pipe before the page can use them.
    const type = upstream.headers.get('content-type') ?? ''
    const maybePlaylist =
      Boolean(claim.isHls) ||
      PLAYLIST_TYPE.test(type) ||
      (/\.m3u8$/i.test(target.pathname) && (/mpegurl/i.test(type) || !/^(?:video|audio)\//i.test(type)))
    let body = upstream.body
    if (maybePlaylist && upstream.ok && body) {
      const looked = await peek(body)
      body = looked.rest
      if (looked.head.toString('utf8').replace(/^\uFEFF/, '').trimStart().startsWith('#EXTM3U')) {
        let playlist = looked.rest
        // A ranged request may have cut the playlist short; fetch it whole.
        if (upstream.status === 206) {
          await looked.rest.return?.()
          const { range: _range, ...whole } = headers
          const full = await boundedFetch(target, { headers: whole, redirect: 'follow', localAddress })
          if (!full.ok || !full.body) throw new Error(`Playlist: HTTP ${full.status}`)
          playlist = full.body
        }
        const text = (await readUpTo(playlist, PLAYLIST_LIMIT))?.toString('utf8')
        if (!text || text.split('\n', PLAYLIST_LINES + 1).length > PLAYLIST_LINES) {
          response.status(502).json({ error: 'upstream', message: 'Die Playlist ist zu gross.' })
          return
        }
        const rewritten = Buffer.from(rewritePlaylist(text, upstream.url || target.href, referer ? { ref: referer } : {}), 'utf8')
        response.status(200)
        response.setHeader('content-type', 'application/vnd.apple.mpegurl')
        response.setHeader('content-length', String(rewritten.byteLength))
        response.setHeader('Content-Disposition', 'attachment')
        response.setHeader('Cache-Control', 'no-store')
        response.end(rewritten)
        return
      }
      // Not a playlist after all: the bytes as they came.
    }

    response.status(upstream.status)
    passHeaders(upstream, response, ['content-length', 'content-range', 'accept-ranges', 'last-modified'])

    if (!body) {
      response.end()
      return
    }

    // Node's stream plumbing, not `await arrayBuffer()`: buffering the chunk in
    // memory first would double the memory and add latency for no gain.
    // `pipeline`, not `pipe`: a source that drops the connection mid-chunk
    // raised an error nobody listened for, and that ended the whole process —
    // in the app, the server inside it. Now only this answer is cut off, and
    // the page sees a short chunk it can ask for again.
    try {
      await pipeline(typeof body.getReader === 'function' ? Readable.fromWeb(body) : Readable.from(body), response)
    } catch {
      if (!response.writableEnded) response.destroy()
    }
  } catch (failure) {
    response.status(502).json({
      error: 'upstream',
      message: `Der Dienst kam nicht an die Datei: ${String(failure?.message ?? failure)}`,
    })
  }
}
