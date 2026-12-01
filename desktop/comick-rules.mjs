/**
 * What the app lets through to Comick, as plain functions (desktop/comick.mjs
 * uses them; `npm run verify:comick` tests them without Electron).
 */

const HOSTS = new Set(['comick.dev', 'api.comick.dev'])
export const KEPT_HEADERS = new Set(['authorization', 'content-type', 'accept'])
export const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])

/** Is this address one of Comick's two hosts, over https? */
export function comickAddress(address) {
  try {
    const url = new URL(String(address))
    return url.protocol === 'https:' && HOSTS.has(url.hostname) && !url.username && !url.password
  } catch {
    return false
  }
}

/** The redirect, without its query: an https address ending in /comick.html. */
export function redirectBase(redirect) {
  try {
    const url = new URL(String(redirect))
    return url.protocol === 'https:' && url.pathname === '/comick.html' && !url.username && !url.password ? `${url.origin}${url.pathname}` : null
  } catch {
    return null
  }
}

/** What an address coming back to the redirect says: the code, the state, an error — or null for any other address. */
export function readRedirect(address, base) {
  try {
    const url = new URL(String(address))
    if (`${url.origin}${url.pathname}` !== base) return null
    return { code: url.searchParams.get('code') ?? '', state: url.searchParams.get('state') ?? '', error: url.searchParams.get('error') ?? '' }
  } catch {
    return null
  }
}
