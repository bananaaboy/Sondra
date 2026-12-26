/**
 * The protective headers of the website, for every server on this machine that hands out the page: the app
 * (`server.mjs`) and the test server (`scripts/dev-service.mjs`).
 *
 * `vercel.json` is the one place they are written down. What a policy forbids shows up as a tool that does not work,
 * so the page here must live under exactly the rules it lives under online.
 */
import vercel from '../vercel.json' with { type: 'json' }

/** Only means something over https; on 127.0.0.1 it would only be ignored. */
const ONLINE_ONLY = new Set(['strict-transport-security', 'cache-control'])

/**
 * A page that comes over http from this machine may ask a service in the same network (an own cobalt on the NAS, in
 * Docker). Online that never worked: a page over https may not, whatever the rule says.
 */
const local = ({ key, value }) => ({ key, value: key.toLowerCase() === 'content-security-policy' ? value.replace(/connect-src ([^;]*)/, "connect-src $1 http:") : value })

const rules = vercel.headers.map(({ source, headers }) => ({
  match: new RegExp(`^${source}$`),
  headers: headers.filter(({ key }) => !ONLINE_ONLY.has(key.toLowerCase())).map(local),
}))

/** Sets on `response` what `vercel.json` gives this path. */
export function protect(response, pathname) {
  for (const rule of rules) {
    if (rule.match.test(pathname)) for (const { key, value } of rule.headers) response.setHeader(key, value)
  }
}
