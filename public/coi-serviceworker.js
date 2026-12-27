/*
 * Service worker with two jobs.
 *
 * 1. Cross-origin isolation. On hosts that cannot set response headers (GitHub
 *    Pages, plain object storage), this re-emits every response with COOP and
 *    COEP attached, which flips `crossOriginIsolated` to true and unlocks
 *    SharedArrayBuffer — and with it the multi-threaded FFmpeg core.
 *
 * 2. Offline. An app whose whole claim is that it runs on your machine should
 *    not stop working when the network does. The app's own files are cached
 *    as they are fetched, and served from cache when the network is gone. The
 *    32 MB FFmpeg core is cached the first time it loads, so the second visit
 *    needs no network at all.
 *
 * Only the app's own files (`isOwnFile`): until 1.3.12 everything this address
 * answered was kept, and that included what `/api/stream` passed on — films,
 * and whatever else a media host called itself. A new cache name throws all of
 * that away on every device that still holds it.
 *
 * Neither job inspects, stores or forwards request bodies, and nothing
 * cross-origin is ever cached — the extraction service's traffic passes
 * straight through.
 *
 * And one errand: a film in Google Drive is streamed through `drive-media/`
 * (see below), because a media element cannot send Drive a token itself.
 */

const CACHE = 'sondra-v1.3.13'
/** Sondra's own caches; others on this address (the speech model's) are not this worker's to clear. */
const OWN_CACHE = /^sondra-v/

/**
 * Files handed over by another app's share sheet.
 *
 * A share arrives as a POST, which a page cannot read after the navigation it
 * triggers — so the worker takes the files out of the request, parks them here,
 * and redirects to the app, which collects them and empties the shelf again.
 * Kept apart from the asset cache so neither one clears the other.
 */
const SHARE_CACHE = 'sondra-share'

/**
 * The shell, by name. Hashed asset filenames are not knowable from here, so the
 * page reports those itself once the worker is in control (see the message
 * handler below). Without this, a visitor who loads the page once and then goes
 * offline would find nothing cached: the worker does not control the very
 * request that installed it.
 */
const SHELL = ['./', './index.html', './start.js', './start-offline.js', './manifest.webmanifest', './fonts.css', './favicon.svg']

/**
 * Whether an address is one of the app's own files, and so may be kept: the pages, what the build put under
 * `assets/`, fonts, icons, licences. Everything that is an answer to somebody — `api/`, a file the app hands over, a
 * film from Drive, anything with a query — is not.
 */
function isOwnFile(address) {
  const url = new URL(address, self.location.href)
  const base = new URL('./', self.registration.scope)
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) || url.search) return false
  const path = url.pathname.slice(base.pathname.length)
  if (path === '' || /^(assets|fonts|lizenzen)\/[\w.\-/]+$/.test(path)) return true
  return /^[\w.-]+\.(html|js|mjs|css|svg|png|ico|webmanifest)$/.test(path) && path !== 'coi-serviceworker.js'
}

/** Kept only when it is what its name says: a host answers a missing script with the page, and that must not stick. */
function worthKeeping(request, response) {
  if (!response || response.status !== 200 || response.type === 'opaque' || response.redirected) return false
  const page = /text\/html/.test(response.headers.get('Content-Type') || '')
  const path = new URL(request.url).pathname
  return page === (path.endsWith('/') || path.endsWith('.html'))
}

/** Fetches a file and keeps it, if it is one to keep. */
async function keep(cache, address) {
  const request = new Request(address, { cache: 'reload' })
  const response = await fetch(request)
  if (worthKeeping(request, response)) await cache.put(request, response)
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      // One failure must not fail the whole install.
      await Promise.allSettled(SHELL.map((path) => keep(cache, path)))
      await self.skipWaiting()
    })(),
  )
})

/**
 * The page hands over the URLs it actually loaded — the hashed bundles, the
 * fonts, whatever the browser fetched before this worker existed.
 */
self.addEventListener('message', (event) => {
  const data = event.data
  if (!data || data.type !== 'precache' || !Array.isArray(data.urls)) return
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      const missing = []
      for (const url of data.urls) {
        if (typeof url !== 'string' || !isOwnFile(url)) continue
        if (!(await cache.match(url))) missing.push(url)
      }
      await Promise.allSettled(missing.map((url) => keep(cache, url)))
      await keepWholeBuild(cache)
    })(),
  )
})

/**
 * Every tool of the current build, and nothing of the old ones.
 *
 * Tools are loaded when opened, so a first visit alone left most of them
 * uncached and offline they would not open. `offline.json` lists this build's
 * files: all of them are fetched now, apart from the WebAssembly cores (cached
 * on first use), and any cached asset from an earlier build is deleted — each
 * deploy used to leave its bundles behind for good.
 */
async function keepWholeBuild(cache) {
  let list
  try {
    const response = await fetch(new URL('./offline.json', self.registration.scope), { cache: 'no-store' })
    if (!response.ok) return
    list = await response.json()
  } catch {
    return // offline, or an older build without the list
  }
  const base = new URL('./', self.registration.scope)
  const current = new Set([...(list.keep ?? []), ...(list.onDemand ?? [])].map((name) => new URL(name, base).href))
  const wanted = (list.keep ?? []).map((name) => new URL(name, base).href)
  const missing = []
  for (const url of wanted) if (!(await cache.match(url))) missing.push(url)
  await Promise.allSettled(missing.map((url) => keep(cache, url)))
  for (const request of await cache.keys()) {
    if (request.url.startsWith(new URL('./assets/', base).href) && !current.has(request.url)) await cache.delete(request)
  }
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Drop caches from older versions of the app.
      const names = await caches.keys()
      await Promise.all(names.filter((name) => OWN_CACHE.test(name) && name !== CACHE).map((name) => caches.delete(name)))
      await self.clients.claim()
    })(),
  )
})

/* -------------------------------------------------------------------------- */
/* Google Drive, streamed                                                      */
/* -------------------------------------------------------------------------- */

/**
 * What a film, a song or a picture may call itself here. The type stands in the address, and an address can be
 * written by anybody: anything a browser would run or show as a page — HTML, SVG, XML, scripts — is only bytes.
 */
function mediaType(url) {
  const type = (url.searchParams.get('type') || '').toLowerCase()
  if (/^(video|audio)\/[\w.+-]+$/.test(type)) return type
  if (/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(type)) return type
  return 'application/octet-stream'
}

/** These bytes are for a player on Sondra's own page: never a page, a frame or a script of their own. */
function mayPlay(request) {
  if (request.mode === 'navigate') return false
  return ['video', 'audio', 'image', 'track', ''].includes(request.destination)
}

const MEDIA_GUARD = { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" }

const DRIVE_API = 'https://www.googleapis.com/drive/v3/files/'

/**
 * The token for Drive, in memory only, as on the page. Gone when the browser
 * stops this worker; then it is asked for again.
 */
let driveToken = null

/** Asks the page that plays the film for a token; null when it has none. */
async function tokenFromPage(clientId, refused) {
  const client = (clientId && (await self.clients.get(clientId))) || (await self.clients.matchAll({ type: 'window' }))[0]
  if (!client) return null
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => resolve(null), 8000)
    channel.port1.onmessage = (event) => {
      clearTimeout(timer)
      resolve((event.data && event.data.token) || null)
    }
    client.postMessage({ type: 'drive-token-wanted', refused }, [channel.port2])
  })
}

/**
 * `drive-media/<id>?size=…&type=…`: the bytes the player asks for, from
 * Drive. A range goes on as a range; the answer is put together here, so
 * it does not matter which of Drive's headers the browser lets through.
 */
async function driveMedia(request, url, clientId) {
  const id = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf('/drive-media/') + '/drive-media/'.length))
  const size = Number(url.searchParams.get('size')) || 0
  const type = mediaType(url)
  const asked = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('Range') || '')
  const start = asked ? Number(asked[1]) : 0
  const end = asked && asked[2] ? Math.min(Number(asked[2]), size ? size - 1 : Number(asked[2])) : size ? size - 1 : null
  if (asked && size && start >= size) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (!driveToken || attempt > 0) driveToken = await tokenFromPage(clientId, attempt > 0)
    if (!driveToken) return new Response('Bei Google nicht angemeldet', { status: 401 })
    const headers = { Authorization: `Bearer ${driveToken}` }
    if (asked) headers.Range = `bytes=${start}-${end ?? ''}`
    let upstream
    try {
      upstream = await fetch(`${DRIVE_API}${encodeURIComponent(id)}?alt=media`, { headers, signal: request.signal, cache: 'no-store' })
    } catch {
      return new Response('Google Drive nicht erreichbar', { status: 504 })
    }
    if (upstream.status === 401) continue
    if (!upstream.ok) return new Response(null, { status: upstream.status })
    const out = new Headers({ ...MEDIA_GUARD, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' })
    const length = Number(upstream.headers.get('Content-Length')) || (end !== null ? end - start + 1 : 0)
    if (length) out.set('Content-Length', String(length))
    if (asked && upstream.status === 206) {
      out.set('Content-Range', `bytes ${start}-${start + length - 1}/${size || '*'}`)
      return new Response(upstream.body, { status: 206, headers: out })
    }
    return new Response(upstream.body, { status: 200, headers: out })
  }
  return new Response('Bei Google nicht angemeldet', { status: 401 })
}

/**
 * `safe-media/<id>?size=…&type=…`: a film out of the Tresor (1.3.10). Its pieces lie sealed and only the page holds
 * the key, so the page opens them and hands them over in ranges; nothing opened is kept here or on the disk.
 */
const SAFE_STEP = 2 * 1024 * 1024
async function safeMedia(request, url, clientId) {
  const id = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf('/safe-media/') + '/safe-media/'.length))
  const size = Number(url.searchParams.get('size')) || 0
  const type = mediaType(url)
  const asked = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('Range') || '')
  const start = asked ? Number(asked[1]) : 0
  if (start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  const last = asked && asked[2] ? Math.min(Number(asked[2]), size - 1) : size - 1
  const client = (clientId && (await self.clients.get(clientId))) || (await self.clients.matchAll({ type: 'window' }))[0]
  if (!client) return new Response(null, { status: 503 })
  const piece = (from, to) =>
    new Promise((resolve) => {
      const channel = new MessageChannel()
      const timer = setTimeout(() => resolve(null), 15000)
      channel.port1.onmessage = (event) => {
        clearTimeout(timer)
        resolve(event.data instanceof ArrayBuffer ? new Uint8Array(event.data) : null)
      }
      client.postMessage({ type: 'safe-range', id, start: from, end: to }, [channel.port2])
    })
  const first = await piece(start, Math.min(start + SAFE_STEP - 1, last))
  if (!first) return new Response('Gesperrt', { status: 403 })
  let at = start + first.length
  let waiting = first
  const body = new ReadableStream({
    async pull(controller) {
      const next = waiting || (at <= last ? await piece(at, Math.min(at + SAFE_STEP - 1, last)) : null)
      if (!next) {
        if (at <= last) controller.error(new Error('Gesperrt'))
        else controller.close()
        return
      }
      if (!waiting) at += next.length
      waiting = null
      controller.enqueue(next)
    },
  })
  return new Response(body, {
    status: asked ? 206 : 200,
    headers: {
      ...MEDIA_GUARD,
      'Content-Type': type,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Content-Length': String(last - start + 1),
      ...(asked ? { 'Content-Range': `bytes ${start}-${last}/${size}` } : {}),
    },
  })
}

/** The page asks whether this worker can stream from Drive or the Tresor — an older one cannot. */
self.addEventListener('message', (event) => {
  const data = event.data
  if (data && data.type === 'safe-ping' && event.ports[0]) return event.ports[0].postMessage('safe-media')
  if (!data || data.type !== 'drive-ping' || !event.ports[0]) return
  event.ports[0].postMessage('drive-media')
})

/** Copies a response, adding the isolation headers. */
function isolate(response) {
  if (response.status === 0) return response // opaque; nothing to rewrite
  const headers = new Headers(response.headers)
  headers.set('Cross-Origin-Embedder-Policy', 'credentialless')
  headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

/**
 * Takes the files out of a share and parks them for the app to collect.
 *
 * The redirect is what turns a POST into something the app can handle: the
 * browser follows it with a plain GET, the app starts normally, and the query
 * string tells it how many files are waiting.
 */
async function receiveShare(request) {
  const form = await request.formData()
  const files = form.getAll('media').filter((entry) => entry instanceof File)
  const cache = await caches.open(SHARE_CACHE)

  // Whatever an earlier share left behind is stale by now.
  for (const key of await cache.keys()) await cache.delete(key)

  for (const [index, file] of files.entries()) {
    await cache.put(
      new Request(`./shared/${index}`),
      new Response(file, {
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          // A Response carries no filename, so it travels as a header.
          'X-Filename': encodeURIComponent(file.name || `geteilt-${index}`),
        },
      }),
    )
  }

  const target = new URL('./', self.registration.scope)
  target.searchParams.set('shared', String(files.length))
  return Response.redirect(target.href, 303)
}

self.addEventListener('fetch', (event) => {
  const request = event.request

  // A cache-only request from another context is not ours to touch.
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return

  const url = new URL(request.url)

  // A share sheet handing over a file. Answered before anything else, because
  // the body can only be read once and a redirect cannot be rewritten.
  if (request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(receiveShare(request))
    return
  }
  const sameOrigin = url.origin === self.location.origin
  // Files the Android app hands the page (`android/…/Bridge.java`): served by
  // the app once, never kept here.
  if (sameOrigin && url.pathname.startsWith('/__app/')) return
  const media = sameOrigin && request.method === 'GET' && /\/(drive|safe)-media\//.test(url.pathname)
  if (media && !mayPlay(request)) {
    event.respondWith(new Response(null, { status: 403 }))
    return
  }
  if (media && url.pathname.includes('/drive-media/')) {
    event.respondWith(driveMedia(request, url, event.clientId).then(isolate))
    return
  }
  if (media) {
    event.respondWith(safeMedia(request, url, event.clientId).then(isolate))
    return
  }
  const cacheable = sameOrigin && request.method === 'GET' && isOwnFile(request.url)

  event.respondWith(
    (async () => {
      // The page itself, opened with a query („?shared=2“): not stored, but offline it is still the page.
      const page = sameOrigin && request.mode === 'navigate' && !url.pathname.includes('/api/')
      if (!cacheable && !page) {
        // Cross-origin, or an answer of this address: pass through untouched, and never store it.
        return isolate(await fetch(request));
      }

      try {
        const response = await fetch(request)
        if (cacheable && worthKeeping(request, response)) {
          // Cache a clone; the original still streams to the page.
          const copy = response.clone()
          void caches.open(CACHE).then((cache) => cache.put(request, copy))
        }
        return isolate(response)
      } catch (error) {
        const cache = await caches.open(CACHE)
        const cached = cacheable ? await cache.match(request) : undefined
        if (cached) return isolate(cached)
        // A navigation with nothing cached still deserves the app shell.
        if (request.mode === 'navigate') {
          const shell = await cache.match('./index.html')
          if (shell) return isolate(shell)
        }
        throw error
      }
    })(),
  )
})
