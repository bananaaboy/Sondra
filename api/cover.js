/**
 * A cover, fetched for the page (1.3.17).
 *
 * Most hosts of covers do not let another page read their pictures. Shown the ordinary way, such a picture stays in
 * the browser's own cache, readable, and it cannot be put into the person's Drive. So the page asks here when the
 * host refuses it: the picture is fetched, handed on and forgotten — nothing is kept, nothing is written down.
 *
 * The address comes in the body of a POST and never in the address of the request: that one stands in the hosting's
 * log, and a row of covers says which series somebody follows.
 */

import { turnedAway } from './_gate.js'
import { allowedTarget } from './_net.js'
import { pictureFrom } from './_picture.js'
import { boundedFetch } from './extractors.js'

/** What a function may answer with here ends at 4.5 MB; a cover is a tenth of that. */
const LIMIT = 4 * 1024 * 1024

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store')
  if (request.method !== 'POST') return response.status(405).json({ error: 'method' })
  if (turnedAway(request, response, 'cover', 400)) return
  let address = ''
  try {
    const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body
    address = typeof body?.u === 'string' && body.u.length < 2000 ? body.u : ''
  } catch {
    // Said below.
  }
  const target = allowedTarget(address)
  if (!target) return response.status(400).json({ error: 'address' })
  const { status, type, bytes } = await pictureFrom(target.href, boundedFetch, LIMIT)
  if (status !== 200) return response.status(status).json({ error: 'picture' })
  response.statusCode = 200
  response.setHeader('Content-Type', type)
  response.setHeader('Content-Length', bytes.byteLength)
  response.end(bytes)
}
