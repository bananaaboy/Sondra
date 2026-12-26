/**
 * Who is asking (1.3.13). Everything on this computer reaches 127.0.0.1 — every website open in a browser too —, so
 * each of the app's two servers and every message from the page looks at where a request comes from first.
 */

/** Exactly this origin. Compared as origins: „http://127.0.0.1:47199@boese.example/“ begins the same and is not. */
export function sameOrigin(address, origin) {
  try {
    return Boolean(origin) && new URL(String(address)).origin === new URL(origin).origin
  } catch {
    return false
  }
}

/** Whether the request names this server by one of its own names: a foreign name that leads here (DNS rebinding) does not. */
export function namesThisServer(request, port) {
  const host = String(request.headers.host ?? '').toLowerCase()
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`
}

/**
 * True for a request that comes from this server's own page (or from a program that is no browser: curl, a test). A
 * web page elsewhere can make a browser POST to 127.0.0.1, with a content type that needs no permission, and these
 * servers must not do its bidding.
 */
export function isOwnRequest(request, port) {
  if (!namesThisServer(request, port)) return false
  const site = request.headers['sec-fetch-site']
  if (site && site !== 'same-origin' && site !== 'none') return false
  const origin = request.headers.origin
  return !origin || origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`
}
