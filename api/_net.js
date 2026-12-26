/**
 * Where a request that starts from an address somebody typed may go (1.3.13).
 *
 * Only the first address used to be checked, and only by its name: a redirect, or a public name that resolves to
 * 127.0.0.1 or to the router, led into the network this code runs in — on a person's computer that is their home. Now
 * every hop is checked, and the check that counts is the one at the moment of connecting: `publicLookup` is what the
 * socket itself resolves with, so a name cannot answer one way for the check and another way for the connection.
 */
import dns from 'node:dns'
import net from 'node:net'

/** The eight groups of an IPv6 address, or null. */
function groupsOf(ip) {
  let text = ip.toLowerCase().split('%')[0]
  const dotted = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/)
  if (dotted) {
    const [a, b, c, d] = dotted[2].split('.').map(Number)
    text = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const [head, tail, ...more] = text.split('::')
  if (more.length > 0) return null
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const gap = 8 - left.length - right.length
  if (tail === undefined ? gap !== 0 : gap < 0) return null
  const all = [...left, ...Array(tail === undefined ? 0 : gap).fill('0'), ...right].map((part) => parseInt(part || '0', 16))
  return all.length === 8 && all.every((n) => n >= 0 && n <= 0xffff) ? all : null
}
const v4Of = (high, low) => `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`

/**
 * Whether an IP address belongs to private, loopback, link-local, carrier-grade NAT, test, multicast or reserved
 * address space — also where an IPv6 address only carries such an IPv4 one inside.
 */
export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [b0, b1, b2] = ip.split('.').map(Number)
    if (b0 === 0 || b0 === 10 || b0 === 127) return true // this network, RFC 1918, loopback
    if (b0 === 100 && b1 >= 64 && b1 <= 127) return true // carrier-grade NAT
    if (b0 === 169 && b1 === 254) return true // link-local, cloud metadata
    if (b0 === 172 && b1 >= 16 && b1 <= 31) return true // RFC 1918
    if (b0 === 192 && b1 === 0 && (b2 === 0 || b2 === 2)) return true // IETF assignments, TEST-NET-1
    if (b0 === 192 && b1 === 88 && b2 === 99) return true // 6to4 relay
    if (b0 === 192 && b1 === 168) return true // RFC 1918
    if (b0 === 198 && (b1 === 18 || b1 === 19)) return true // benchmark
    if (b0 === 198 && b1 === 51 && b2 === 100) return true // TEST-NET-2
    if (b0 === 203 && b1 === 0 && b2 === 113) return true // TEST-NET-3
    return b0 >= 224 // multicast and reserved
  }
  if (net.isIPv6(ip)) {
    const g = groupsOf(ip)
    if (!g) return true
    if (g.slice(0, 5).every((n) => n === 0)) {
      // ::, ::1, IPv4-mapped (::ffff:a.b.c.d) and the old compatible form (::a.b.c.d)
      if (g[5] === 0xffff) return isPrivateIp(v4Of(g[6], g[7]))
      return true
    }
    if (g[0] === 0x64 && g[1] === 0xff9b) return g.slice(2, 6).every((n) => n === 0) ? isPrivateIp(v4Of(g[6], g[7])) : true // NAT64
    if (g[0] === 0x2002) return isPrivateIp(v4Of(g[1], g[2])) // 6to4
    if (g[0] === 0x2001 && g[1] === 0) return true // Teredo
    if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true // link-local, site-local
    if ((g[0] & 0xfe00) === 0xfc00) return true // unique local
    if ((g[0] & 0xff00) === 0xff00) return true // multicast
    if (g[0] === 0x100 || (g[0] === 0x2001 && g[1] === 0xdb8)) return true // discard, documentation
    return false
  }
  return false
}

export function isPrivateHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase()
  if (!host) return true
  if (net.isIP(host)) return isPrivateIp(host)
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  if (/\.(?:local|internal|localdomain|domain|lan|home|corp|test|invalid|example|onion)$/i.test(host)) return true
  if (/\.home\.arpa$|\.fritz\.box$|^fritz\.box$/i.test(host)) return true
  if (host === 'metadata' || host === 'instance-data' || host.startsWith('metadata.')) return true
  // Hostnames without a dot (single label like router, nas, etc.)
  return !host.includes('.')
}

export function allowedTarget(raw) {
  let url
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (url.username || url.password) return null
  if (url.port && url.port !== '443' && url.port !== '8443') return null
  if (isPrivateHost(url.hostname)) return null
  return url
}

export class PrivateAddressError extends Error {
  constructor(host) {
    super(`${host} liegt in einem privaten Netz.`)
    this.code = 'EPRIVATE'
  }
}

/** Only the checks under `scripts/` set this: their stand-ins for media hosts run on this very machine. */
const localAllowed = () => process.env.SONDRA_TEST_LOCAL === '1'

/**
 * `dns.lookup` that refuses a name leading into a private network. One private answer among several is enough: that is
 * how a rebinding name looks. 198.18.0.0/15 passes here — some VPN programs answer every name with it, and nobody's
 * router lives there; typed as an address it stays refused (`isPrivateHost`).
 */
export function publicLookup(hostname, options, callback) {
  const wanted = typeof options === 'function' ? {} : typeof options === 'number' ? { family: options } : { ...options }
  const done = typeof options === 'function' ? options : callback
  dns.lookup(hostname, { ...wanted, all: true }, (failure, found) => {
    if (failure) return done(failure)
    const bad = found.some(({ address }) => isPrivateIp(address) && !/^198\.1[89]\./.test(address))
    if (bad && !localAllowed()) return done(new PrivateAddressError(hostname))
    if (wanted.all) return done(null, found)
    return done(null, found[0].address, found[0].family)
  })
}

/** Throws for a hop that must not be made. `from` is the address that led here. */
export function checkHop(url, from = null) {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error(`Weiterleitung auf ${url.protocol} abgelehnt.`)
  if (!localAllowed() && isPrivateHost(url.hostname)) throw new PrivateAddressError(url.hostname)
  // An encrypted connection is never continued unencrypted: the same address over https, or nothing.
  if (from?.protocol === 'https:' && url.protocol === 'http:') {
    const secure = new URL(url.href)
    secure.protocol = 'https:'
    if (secure.port === '80') secure.port = ''
    return secure
  }
  return url
}

/** Headers for the next hop: what identifies somebody at one host is not carried to another. */
export function headersForHop(headers, from, to) {
  if (from.hostname === to.hostname) return headers
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !/^(?:cookie|authorization|proxy-authorization)$/i.test(name)))
}

/** The first bytes of a body, and the whole of it again as an async iterable: to look at what came without holding it. */
export async function peek(body, wanted = 64) {
  const source = body[Symbol.asyncIterator] ? body[Symbol.asyncIterator]() : null
  if (!source) return { head: Buffer.alloc(0), rest: body }
  const held = []
  let size = 0
  let ended = false
  while (size < wanted) {
    const { value, done } = await source.next()
    if (done) {
      ended = true
      break
    }
    held.push(Buffer.from(value))
    size += value.byteLength
  }
  const rest = (async function* () {
    try {
      yield* held
      if (ended) return
      for (;;) {
        const { value, done } = await source.next()
        if (done) return
        yield Buffer.from(value)
      }
    } finally {
      await source.return?.()
    }
  })()
  return { head: Buffer.concat(held).subarray(0, wanted), rest }
}

/** A body as bytes, up to `limit`; null when it is longer (what was read so far is dropped, the rest never fetched). */
export async function readUpTo(chunks, limit) {
  const held = []
  let size = 0
  for await (const chunk of chunks) {
    size += chunk.byteLength
    if (size > limit) return null
    held.push(chunk)
  }
  return Buffer.concat(held)
}
