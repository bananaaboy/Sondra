/**
 * The server's key, and what it seals.
 *
 * An address the pipe (`stream.js`) may fetch travels through the visitor's browser as a token. Until 1.3.12 it was
 * signed but readable; now it is encrypted and authenticated (AES-256-GCM), with a short expiry: the endpoint fetches
 * only what this deployment itself handed out, and nobody reads from a token where it leads or with which cookie.
 */
import crypto from 'node:crypto'

/** The word that stood here as a fallback, in a public repository: worth nothing as a key. */
const KNOWN = new Set(['sondra-unconfigured'])

/** In a program of one's own (development, a check) a key made up on the spot; it ends with the process. */
let own = null

/**
 * Everything a key may be derived from, best first. `SONDRA_SECRET` is the one meant for it. Where it was never set, a
 * secret that only the server knows stands in — derived, so neither gives the other away. Nothing public ever does.
 */
function roots() {
  const found = []
  const named = (process.env.SONDRA_SECRET || '').trim()
  if (named && !KNOWN.has(named)) found.push(named)
  for (const name of ['GOOGLE_CLIENT_SECRET', 'VERCEL_GOOGLE_CLIENT_SECRET', 'GOOGLE_DRIVE_CLIENT_SECRET', 'GOOGLE_READ_CLIENT_SECRET', 'SONDRA_PROVIDER_KEY']) {
    const value = (process.env[name] || '').trim()
    if (value.length >= 16) found.push(`${name}\0${value}`)
  }
  return found
}

export class NoSecretError extends Error {
  constructor() {
    super('SONDRA_SECRET muss in production gesetzt sein.')
    this.code = 'no-secret'
  }
}

const isDeployed = () => Boolean(process.env.VERCEL_ENV || process.env.VERCEL) || process.env.NODE_ENV === 'production'

/** Whether this deployment has a key of its own; without one it hands out nothing. */
export const hasSecret = () => roots().length > 0 || !isDeployed()

export function getSecret() {
  const [first] = roots()
  if (first) return first
  if (isDeployed()) throw new NoSecretError()
  own ??= crypto.randomBytes(32).toString('base64url')
  return own
}

const derive = (root, purpose) => Buffer.from(crypto.hkdfSync('sha256', root, 'sondra', purpose, 32))

/** `value` sealed for one purpose. */
export function seal(value, purpose) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', derive(getSecret(), purpose), iv)
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')
}

/** What was sealed for that purpose, or null. Every key this deployment has is tried: naming a better one later must not undo what a derived one sealed. */
export function unseal(text, purpose) {
  if (typeof text !== 'string' || !/^[\w-]{38,}$/.test(text)) return null
  const data = Buffer.from(text, 'base64url')
  const keys = roots()
  if (keys.length === 0) {
    if (isDeployed()) return null
    keys.push(getSecret())
  }
  for (const root of keys) {
    try {
      const open = crypto.createDecipheriv('aes-256-gcm', derive(root, purpose), data.subarray(0, 12))
      open.setAuthTag(data.subarray(12, 28))
      return Buffer.concat([open.update(data.subarray(28)), open.final()]).toString('utf8')
    } catch {
      // the next key
    }
  }
  return null
}

/** How long a sealed target stays usable. Long enough for a slow download. */
const TTL_SECONDS = 60 * 60 * 4

export function sign(target, extra = {}) {
  return seal(JSON.stringify({ u: target, exp: Math.floor(Date.now() / 1000) + TTL_SECONDS, ...extra }), 'stream')
}

export function verify(token) {
  const text = unseal(token, 'stream')
  if (text === null) return null
  try {
    const data = JSON.parse(text)
    return typeof data.exp === 'number' && data.exp * 1000 >= Date.now() ? data : null
  } catch {
    return null
  }
}
