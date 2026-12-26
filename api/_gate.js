/**
 * Who may ask, and how often.
 *
 * The functions serve Sondra's own page. Another website's page is told so by the browser itself (`Sec-Fetch-Site`,
 * `Origin`) and turned away; a program that is no browser sends neither, and for it — as for everyone — there is a
 * number of requests per minute. The count lives in this one instance's memory: it stops somebody from leaning on the
 * service, it is no bookkeeping, and nothing about a visitor is kept longer than its minute.
 */

import { hasSecret } from './_token.js'

const minute = new Map()

/** The caller's address as the platform states it; behind nothing, the socket's. */
function callerOf(request) {
  const stated = process.env.VERCEL ? (request.headers?.['x-vercel-forwarded-for'] ?? request.headers?.['x-real-ip'] ?? request.headers?.['x-forwarded-for']) : null
  return String(stated ?? request.socket?.remoteAddress ?? '').split(',')[0].trim() || 'unbekannt'
}

/**
 * True once `limit` requests of one kind came from one address within a minute. Only where the service is open to the
 * world: the Windows app's own server answers this one computer.
 */
export function tooMany(request, kind, limit, now = Date.now()) {
  if (!process.env.VERCEL) return false
  const key = `${kind} ${callerOf(request)}`
  if (minute.size > 5000) for (const [name, entry] of minute) if (now - entry.at >= 60_000) minute.delete(name)
  const entry = minute.get(key)
  if (!entry || now - entry.at >= 60_000) {
    minute.set(key, { at: now, count: 1 })
    return false
  }
  entry.count += 1
  return entry.count > limit
}

/** A request a browser says comes from another website. */
export function isForeign(request) {
  const site = request.headers?.['sec-fetch-site']
  if (site && site !== 'same-origin' && site !== 'none') return true
  const origin = request.headers?.origin
  if (!origin) return false
  const host = String((process.env.VERCEL ? request.headers?.['x-forwarded-host'] : null) ?? request.headers?.host ?? '').split(',')[0].trim().toLowerCase()
  try {
    return new URL(origin).host.toLowerCase() !== host
  } catch {
    return true
  }
}

/** What every answer of a function carries: it is data, whatever it says it is. */
export function dataOnly(response) {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; sandbox")
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  response.setHeader('Referrer-Policy', 'no-referrer')
}

/** Places where an answer would be shown or run as a page, a script or a style, instead of being read. */
const RUNS = /^(?:document|iframe|frame|fencedframe|embed|object|script|worker|sharedworker|serviceworker|audioworklet|paintworklet|style|xslt|manifest|report)$/i
export const wouldRun = (request) => RUNS.test(String(request.headers?.['sec-fetch-dest'] ?? ''))

/**
 * The type a foreign file is passed on with. The answer comes from Sondra's own address, so a page, a script or an SVG
 * in it would act as Sondra: only sound, film and pictures that cannot hold a script keep their type, the rest is bytes.
 */
export function harmlessType(raw) {
  const type = String(raw ?? '').split(';')[0].trim().toLowerCase()
  if (/^(?:video|audio)\/[\w.+-]+$/.test(type)) return type
  if (/^image\/(?:jpeg|jpg|png|gif|webp|avif|bmp|tiff|heic|heif|x-icon|vnd\.microsoft\.icon)$/.test(type)) return type
  if (/^application\/(?:ogg|mp4|x-matroska|vnd\.apple\.mpegurl|x-mpegurl|octet-stream)$/.test(type)) return type
  return 'application/octet-stream'
}

/** Turns away what this service is not for; true when the answer is already given. */
export function turnedAway(request, response, kind, limit) {
  dataOnly(response)
  if (isForeign(request) || wouldRun(request)) {
    response.status(403).json({ error: 'origin', message: 'Dieser Dienst antwortet nur der Seite von Sondra.' })
    return true
  }
  if (tooMany(request, kind, limit)) {
    response.setHeader('Retry-After', '60')
    response.status(429).json({ error: 'busy', message: 'Zu viele Anfragen in kurzer Zeit. Bitte in einer Minute noch einmal versuchen.' })
    return true
  }
  if (!hasSecret()) {
    response.status(503).json({ error: 'not-configured', message: 'Dieser Dienst ist noch nicht fertig eingerichtet: In der Bereitstellung fehlt SONDRA_SECRET.' })
    return true
  }
  return false
}
