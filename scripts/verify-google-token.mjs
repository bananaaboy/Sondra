/**
 * `api/google-token.js` against a stand-in for Google's token endpoint: the
 * code exchange keeps the refresh token in the cookie and never in the
 * answer, a refresh works from the cookie alone, a withdrawn sign-in drops
 * the cookie, and nothing answers a request from another site.
 *
 *   npm run verify:google-token
 */

import { seal, unseal } from '../api/_token.js'
import handler, { googleClient } from '../api/google-token.js'

let failures = 0
const check = (ok, what, detail = '') => {
  console.log(`${ok ? '✓' : '✗'} ${what}${ok || !detail ? '' : ` — ${detail}`}`)
  if (!ok) failures += 1
}

/** Google, as far as this function sees it. */
const google = { calls: [], refresh: 'rt-1', revoked: [] }
globalThis.fetch = async (url, init = {}) => {
  const target = new URL(String(url))
  if (target.href.startsWith('https://oauth2.googleapis.com/revoke')) {
    google.revoked.push(target.search ? 'in der Adresse' : new URLSearchParams(init.body).get('token'))
    return new Response('{}', { status: 200 })
  }
  const fields = Object.fromEntries(new URLSearchParams(String(init.body)))
  google.calls.push(fields)
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  if (fields.client_secret !== 'secret-new' && fields.client_secret !== 'secret-old' && fields.client_secret !== 'secret-read') return json({ error: 'invalid_client' }, 401)
  if (fields.grant_type === 'authorization_code') {
    if (fields.code !== 'good-code') return json({ error: 'invalid_grant', error_description: 'Bad Request' }, 400)
    if (fields.client_secret === 'secret-read') return json({ access_token: 'at-read', expires_in: 3599, scope: 'https://www.googleapis.com/auth/drive.readonly', refresh_token: 'rt-read' })
    return json({ access_token: 'at-1', expires_in: 3599, scope: 'https://www.googleapis.com/auth/drive.file', refresh_token: google.refresh })
  }
  if (fields.grant_type === 'refresh_token') {
    if (fields.client_secret === 'secret-read') {
      return fields.refresh_token === 'rt-read' ? json({ access_token: 'at-read-2', expires_in: 3599, scope: 'https://www.googleapis.com/auth/drive.readonly' }) : json({ error: 'invalid_grant' }, 400)
    }
    if (fields.refresh_token !== google.refresh) return json({ error: 'invalid_grant' }, 400)
    return json({ access_token: 'at-2', expires_in: 3599, scope: 'https://www.googleapis.com/auth/drive.file' })
  }
  return json({ error: 'unsupported_grant_type' }, 400)
}

/** Vercel's request and response, as far as the handler uses them. */
async function call({ method = 'POST', body, cookie, origin = 'https://sondra.lizge.ch', host = 'sondra.lizge.ch' } = {}) {
  const headers = { host, ...(origin ? { origin } : {}), ...(cookie ? { cookie } : {}) }
  const request = { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }
  const out = { status: 0, headers: {}, body: null }
  const response = {
    setHeader: (name, value) => {
      out.headers[name.toLowerCase()] = value
    },
    status(code) {
      out.status = code
      return this
    },
    json(data) {
      out.body = data
    },
  }
  await handler(request, response)
  return out
}
/** What a sealed cookie holds; the function's own way of reading it, with the same key. */
const opened = (setCookie, name) => {
  const value = decodeURIComponent(new RegExp(`${name}=([^;]*)`).exec(setCookie ?? '')?.[1] ?? '')
  return value.startsWith('s1.') ? unseal(value.slice(3), name) : null
}
const cookieValue = (header) => /sondra_drive=([^;]*)/.exec(header ?? '')?.[1] ?? null

// Without a secret: nothing lasts, nothing is exchanged.
delete process.env.GOOGLE_CLIENT_SECRET
process.env.GOOGLE_CLIENT_ID = 'web-client.apps.googleusercontent.com'
{
  const config = await call({ method: 'GET' })
  check(config.status === 200 && config.body.lasting === false && config.body.clientId === '', 'ohne Secret: GET sagt „nicht dauerhaft“', JSON.stringify(config.body))
  const code = await call({ body: { action: 'code', code: 'good-code', redirectUri: 'https://sondra.lizge.ch/google-drive.html' } })
  check(code.status === 404 && google.calls.length === 0, 'ohne Secret: kein Tausch, Google wird nicht gefragt', `${code.status}`)
  const out = await call({ body: { action: 'signout' }, cookie: 'sondra_drive=rt-stale' })
  check(out.status === 200 && cookieValue(out.headers['set-cookie']) === '' && google.revoked.includes('rt-stale'), 'ohne Secret: Abmelden löscht ein altes Cookie trotzdem')
}

process.env.GOOGLE_CLIENT_SECRET = 'secret-old'
check(googleClient().clientSecret === 'secret-old', 'das Secret kommt aus GOOGLE_CLIENT_SECRET')
{
  const config = await call({ method: 'GET' })
  check(config.body.lasting === true && config.body.clientId === 'web-client.apps.googleusercontent.com', 'mit Secret: GET nennt die Client-ID, nie das Secret', JSON.stringify(config.body))
  check(!JSON.stringify(config.body).includes('secret-old'), 'GET verrät das Secret nicht')

  const code = await call({ body: { action: 'code', code: 'good-code', redirectUri: 'https://sondra.lizge.ch/google-drive.html' } })
  const setCookie = code.headers['set-cookie'] ?? ''
  check(code.status === 200 && code.body.access_token === 'at-1', 'Code gegen Zugang getauscht', JSON.stringify(code.body))
  check(!('refresh_token' in code.body) && !JSON.stringify(code.body).includes('rt-1'), 'der Refresh-Token steht nicht in der Antwort')
  check(opened(setCookie, 'sondra_drive') === 'rt-1' && !setCookie.includes('rt-1'), 'der Refresh-Token liegt verschlüsselt im Cookie', setCookie)
  check(google.calls.at(-1)?.redirect_uri === 'https://sondra.lizge.ch/google-drive.html' && google.calls.at(-1)?.client_secret === 'secret-old', 'Google bekommt Secret und Weiterleitung vom Server')
  const again = await call({ body: { action: 'refresh' }, cookie: setCookie.split(';')[0] })
  check(again.status === 200 && again.body.access_token === 'at-2' && !again.headers['set-cookie'], 'das verschlüsselte Cookie gibt eine neue Stunde')
  const bent = await call({ body: { action: 'refresh' }, cookie: `${setCookie.split(';')[0].slice(0, -3)}AAA` })
  check(bent.status === 401, 'ein verändertes Cookie gilt nicht', `${bent.status}`)
  check(/HttpOnly/.test(setCookie) && /Secure/.test(setCookie) && /SameSite=Strict/.test(setCookie) && /Path=\/api\/google-token/.test(setCookie), 'Cookie: HttpOnly, Secure, SameSite=Strict, nur für diese Funktion', setCookie)
  check(code.headers['cache-control'] === 'no-store', 'Antworten werden nicht zwischengespeichert')

  const foreign = await call({ body: { action: 'code', code: 'good-code', redirectUri: 'https://boese.example/google-drive.html' } })
  check(foreign.status === 400, 'eine fremde Weiterleitung wird abgelehnt', `${foreign.status}`)
  const cross = await call({ body: { action: 'refresh' }, cookie: 'sondra_drive=rt-1', origin: 'https://boese.example' })
  check(cross.status === 403, 'eine Anfrage von einer anderen Seite wird abgelehnt', `${cross.status}`)
  const bad = await call({ body: { action: 'code', code: 'bad-code', redirectUri: 'https://sondra.lizge.ch/google-drive.html' } })
  check(bad.status === 502 && !bad.headers['set-cookie'], 'ein abgelehnter Code setzt kein Cookie', `${bad.status}`)

  const refresh = await call({ body: { action: 'refresh' }, cookie: 'other=1; sondra_drive=rt-1' })
  check(refresh.status === 200 && refresh.body.access_token === 'at-2', 'eine neue Stunde aus dem Cookie', JSON.stringify(refresh.body))
  check(opened(refresh.headers['set-cookie'], 'sondra_drive') === 'rt-1', 'ein Cookie von vor 1.3.13 wird dabei verschlüsselt', refresh.headers['set-cookie'])
  const none = await call({ body: { action: 'refresh' } })
  check(none.status === 401, 'ohne Cookie: 401', `${none.status}`)
}

// Rotation: a new secret in the environment, the same cookie still works — the key that sealed it is SONDRA_SECRET.
process.env.SONDRA_SECRET = 'ein-schluessel-nur-fuer-diese-pruefung'
const kept = `sondra_drive=s1.${seal('rt-1', 'sondra_drive')}`
process.env.GOOGLE_CLIENT_SECRET = 'secret-new'
{
  const refresh = await call({ body: { action: 'refresh' }, cookie: kept })
  check(refresh.status === 200 && google.calls.at(-1)?.client_secret === 'secret-new', 'nach dem Rotieren: dasselbe Cookie, das neue Secret, keine neue Anmeldung')
  process.env.GOOGLE_CLIENT_SECRET = 'secret-gone'
  const wrong = await call({ body: { action: 'refresh' }, cookie: 'sondra_drive=rt-1' })
  check(wrong.status === 502 && !wrong.headers['set-cookie'], 'ein falsches Secret löscht kein Cookie (der Fehler liegt beim Server)', `${wrong.status}`)
  process.env.GOOGLE_CLIENT_SECRET = 'secret-new'
}

{
  google.refresh = 'rt-2'
  const withdrawn = await call({ body: { action: 'refresh' }, cookie: 'sondra_drive=rt-1' })
  check(withdrawn.status === 401 && cookieValue(withdrawn.headers['set-cookie']) === '', 'bei Google zurückgezogen: 401, Cookie gelöscht')
  const out = await call({ body: { action: 'signout' }, cookie: 'sondra_drive=rt-2' })
  check(out.status === 200 && google.revoked.includes('rt-2') && /Max-Age=0/.test(out.headers['set-cookie']), 'Abmelden zieht bei Google zurück und löscht das Cookie')
}

// The reader's second access: its own client, secret and cookie.
{
  delete process.env.GOOGLE_READ_CLIENT_SECRET
  process.env.GOOGLE_READ_CLIENT_ID = 'read-client.apps.googleusercontent.com'
  const without = await call({ method: 'GET' })
  check(without.body.read?.lasting === false && without.body.read?.clientId === '' && without.body.lasting === true, 'Lesezugang ohne Secret: nicht dauerhaft, der andere Zugang bleibt', JSON.stringify(without.body))
  const nothing = await call({ body: { kind: 'read', action: 'code', code: 'good-code', redirectUri: 'https://sondra.lizge.ch/google-drive.html' } })
  check(nothing.status === 404, 'Lesezugang ohne Secret: kein Tausch', `${nothing.status}`)

  process.env.GOOGLE_READ_CLIENT_SECRET = 'secret-read'
  const config = await call({ method: 'GET' })
  check(config.body.read?.lasting === true && config.body.read.clientId === 'read-client.apps.googleusercontent.com', 'Lesezugang mit Secret: GET nennt seine Client-ID', JSON.stringify(config.body))
  check(!JSON.stringify(config.body).includes('secret-read'), 'GET verrät das Lese-Secret nicht')
  const code = await call({ body: { kind: 'read', action: 'code', code: 'good-code', redirectUri: 'https://sondra.lizge.ch/google-drive.html' } })
  const setCookie = code.headers['set-cookie'] ?? ''
  check(code.status === 200 && code.body.access_token === 'at-read' && google.calls.at(-1)?.client_id === 'read-client.apps.googleusercontent.com', 'Lesezugang: Code mit der eigenen Client-ID getauscht', JSON.stringify(code.body))
  check(opened(setCookie, 'sondra_drive_read') === 'rt-read' && !setCookie.includes('rt-read') && !JSON.stringify(code.body).includes('rt-read'), 'Lesezugang: eigener Cookie, kein Refresh-Token in der Antwort', setCookie)
  // A cookie of the one is no use to the other.
  const crossed = await call({ body: { kind: 'read', action: 'refresh' }, cookie: 'sondra_drive=rt-2' })
  check(crossed.status === 401, 'der Cookie des Datei-Zugangs gilt für den Lesezugang nicht', `${crossed.status}`)
  const crossed2 = await call({ body: { action: 'refresh' }, cookie: 'sondra_drive_read=rt-read' })
  check(crossed2.status === 401, 'und umgekehrt', `${crossed2.status}`)
  const refresh = await call({ body: { kind: 'read', action: 'refresh' }, cookie: 'sondra_drive=rt-2; sondra_drive_read=rt-read' })
  check(refresh.status === 200 && refresh.body.access_token === 'at-read-2', 'Lesezugang: eine neue Stunde aus seinem Cookie', JSON.stringify(refresh.body))
  const out = await call({ body: { kind: 'read', action: 'signout' }, cookie: 'sondra_drive_read=rt-read' })
  check(out.status === 200 && google.revoked.includes('rt-read') && /^sondra_drive_read=;/.test(out.headers['set-cookie']) && /Max-Age=0/.test(out.headers['set-cookie']), 'Lesezugang: Abmelden trifft nur seinen Cookie')
}

if (failures) {
  console.error(`\n${failures} Prüfung(en) fehlgeschlagen`)
  process.exit(1)
}
console.log('\nGoogle-Anmeldung über den Server: alles in Ordnung')
