/**
 * Pictures from other addresses — a cover from AniList, the thumbnail of a video — without a trace on the disk (1.3.16).
 *
 * The browser inside the app keeps what it fetches in a cache of its own, readable, address and all: which series one
 * watches stood there as a row of covers. That cache cannot be sealed, so no picture gets into it. The window asks for
 * them as before; the request is turned to this app's own server, which fetches the picture itself and hands it on as
 * not to be kept (`no-store`). What is worth keeping for the next start the page keeps, sealed (`CoverImage.tsx`).
 */
import crypto from 'node:crypto'

import { pictureFrom } from '../api/_picture.js'

export const PICTURE_PATH = '/api/bild'
const LIMIT = 15 * 1024 * 1024

/** New at every start: a turned request looks like one from elsewhere to the server, this says it came from here. */
export const createPictureKey = () => crypto.randomBytes(24).toString('base64url')

/** Where the window's request for a picture goes instead; null for one that may go its own way (the app's own). */
export function turnedPicture(address, origin, key) {
  let target
  try {
    target = new URL(address)
  } catch {
    return null
  }
  if (target.protocol !== 'https:') return null
  return `${origin}${PICTURE_PATH}?k=${key}&u=${encodeURIComponent(target.href)}`
}

/** Whether this request carries the key of this start, and is for a picture shown in a page — nothing else is answered. */
export function turnedHere(request, url, key) {
  if (!key || url.pathname !== PICTURE_PATH) return false
  const given = Buffer.from(url.searchParams.get('k') ?? '')
  const right = Buffer.from(key)
  return given.length === right.length && crypto.timingSafeEqual(given, right) && (request.headers['sec-fetch-dest'] ?? 'image') === 'image'
}

/** Fetches the picture and hands it on. `fetchFrom` looks at every hop: never into the own network (`_net.js`). */
export async function sendPicture(request, response, url, fetchFrom) {
  const end = (status) => {
    response.statusCode = status
    response.end()
  }
  response.setHeader('Cache-Control', 'no-store')
  // A turned request keeps counting as one from elsewhere, and the window would refuse „same-origin“ for it (measured in
  // Electron 44). Who may ask is settled before this: only with the key of this start.
  response.setHeader('Cross-Origin-Resource-Policy', url.searchParams.has('k') ? 'cross-origin' : 'same-origin')
  if (request.method !== 'GET') return end(405)
  const { status, type, bytes } = await pictureFrom(url.searchParams.get('u') ?? '', fetchFrom, LIMIT)
  if (status !== 200) return end(status)
  response.setHeader('Content-Type', type)
  response.setHeader('Content-Length', bytes.byteLength)
  response.statusCode = 200
  response.end(bytes)
}
