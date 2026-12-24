/**
 * Tests the parallel HTTP Range downloader (`downloadMultipartRange` &
 * `planMultipartChunks`) against a local HTTP stand-in server:
 * - 4-way parallel `206 Partial Content` assembly verified byte-for-byte (SHA-256)
 * - Short-range server cap dynamic requeueing
 * - Automatic `200 OK` single-stream fallback when Range is ignored
 * - Transient `503` retry recovery
 * - Clean `AbortSignal` cancellation
 */

import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import http from 'node:http'

import { downloadMultipartRange, planMultipartChunks } from '../src/lib/multipart.ts'

const sha256 = (bytes: Uint8Array) => crypto.createHash('sha256').update(bytes).digest('hex')

/* 1. Chunk planner */
{
  assert.deepEqual(planMultipartChunks(0), [])
  assert.deepEqual(planMultipartChunks(100, 1000), [{ start: 0, end: 99 }])
  assert.deepEqual(planMultipartChunks(250, 100), [
    { start: 0, end: 99 },
    { start: 100, end: 199 },
    { start: 200, end: 249 },
  ])
  assert.deepEqual(planMultipartChunks(250, 100, 100), [
    { start: 100, end: 199 },
    { start: 200, end: 249 },
  ])
  console.log('ok    planMultipartChunks: Grenzen, Reste und Start-Offset')
}

/* 2. Local HTTP server simulating 206 parallel, capped ranges, 200 fallback, 503 retry, and slow abort */
const payload = crypto.randomBytes(640 * 1024 + 317) // ~640 KB non-aligned binary payload
const expectedHash = sha256(payload)

let inFlight = 0
let peakConcurrency = 0
let flakyCount = 0

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  const p = url.pathname
  const rangeHdr = req.headers.range

  if (p === '/parallel' || p === '/capped' || p === '/flaky') {
    inFlight += 1
    if (inFlight > peakConcurrency) peakConcurrency = inFlight
    res.on('close', () => {
      inFlight = Math.max(0, inFlight - 1)
    })

    if (p === '/flaky') {
      flakyCount += 1
      if (flakyCount === 2) {
        res.writeHead(503, { 'Content-Type': 'text/plain' })
        res.end('temporary busy')
        return
      }
    }

    const match = typeof rangeHdr === 'string' ? /^bytes=(\d+)-(\d*)$/.exec(rangeHdr) : null
    if (!match) {
      res.writeHead(200, { 'Content-Length': String(payload.length), 'Accept-Ranges': 'bytes' })
      res.end(payload)
      return
    }
    const start = Number(match[1])
    let end = match[2] ? Math.min(Number(match[2]), payload.length - 1) : payload.length - 1
    if (p === '/capped') {
      // Simulate a host that caps every 206 response to 48 KB even if client asked for 128 KB
      end = Math.min(end, start + 48 * 1024 - 1)
    }
    if (start >= payload.length) {
      res.writeHead(416, { 'Content-Range': `bytes */${payload.length}` })
      res.end()
      return
    }
    const slice = payload.subarray(start, end + 1)
    // Slight artificial stagger so workers demonstrably overlap
    setTimeout(() => {
      res.writeHead(206, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(slice.length),
        'Content-Range': `bytes ${start}-${end}/${payload.length}`,
        'Accept-Ranges': 'bytes',
      })
      res.end(slice)
    }, 15)
    return
  }

  if (p === '/no-range') {
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(payload.length),
    })
    res.end(payload)
    return
  }

  if (p === '/slow') {
    res.writeHead(206, {
      'Content-Type': 'application/octet-stream',
      'Content-Range': `bytes 0-${payload.length - 1}/${payload.length}`,
    })
    const timer = setTimeout(() => res.end(payload), 10_000)
    req.on('close', () => clearTimeout(timer))
    return
  }

  res.writeHead(404)
  res.end('not found')
})

await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const addr = server.address()
assert(addr && typeof addr === 'object')
const base = `http://127.0.0.1:${addr.port}`

try {
  // 2a. 4-way parallel 206 assembly + live speed/connections telemetry
  peakConcurrency = 0
  let sawMultiConn = false
  let sawSpeed = false
  const outParallel = await downloadMultipartRange(`${base}/parallel`, {
    chunkSize: 64 * 1024,
    concurrency: 4,
    isProxy: false,
    onProgress: (p) => {
      if ((p.connections ?? 0) >= 2) sawMultiConn = true
      if ((p.bytesPerSecond ?? 0) > 0) sawSpeed = true
    },
  })
  assert.equal(outParallel.byteLength, payload.byteLength)
  assert.equal(sha256(outParallel), expectedHash)
  assert(peakConcurrency >= 2, `Expected concurrent Range workers, saw peak=${peakConcurrency}`)
  assert(sawMultiConn, 'Expected progress callback to report connections >= 2')
  assert(sawSpeed, 'Expected progress callback to report bytesPerSecond > 0')
  console.log(`ok    4-fach paralleler Range-Download (Peak ${peakConcurrency} Verbindungen, SHA-256 identisch)`)

  // 2b. Short-range cap dynamic requeueing
  const outCapped = await downloadMultipartRange(`${base}/capped`, {
    chunkSize: 128 * 1024,
    concurrency: 4,
    isProxy: false,
  })
  assert.equal(outCapped.byteLength, payload.byteLength)
  assert.equal(sha256(outCapped), expectedHash)
  console.log('ok    Kurze 206-Antworten vom Server werden dynamisch nachgeladen')

  // 2c. 200 OK fallback when upstream ignores Range
  const outFallback = await downloadMultipartRange(`${base}/no-range`, {
    chunkSize: 64 * 1024,
    concurrency: 4,
    isProxy: false,
  })
  assert.equal(outFallback.byteLength, payload.byteLength)
  assert.equal(sha256(outFallback), expectedHash)
  console.log('ok    Automatischer Fallback auf Einzel-Stream bei HTTP 200')

  // 2d. Transient 503 retry recovery
  flakyCount = 0
  const outRetry = await downloadMultipartRange(`${base}/flaky`, {
    chunkSize: 128 * 1024,
    concurrency: 4,
    isProxy: false,
  })
  assert.equal(sha256(outRetry), expectedHash)
  console.log('ok    Vorübergehender 503-Fehler wird automatisch wiederholt')

  // 2e. AbortSignal cancels promptly
  const controller = new AbortController()
  setTimeout(() => controller.abort(), 50)
  await assert.rejects(
    () => downloadMultipartRange(`${base}/slow`, { chunkSize: 64 * 1024, concurrency: 4, isProxy: false, signal: controller.signal }),
    (err: unknown) => err instanceof Error && err.name === 'AbortError',
  )
  console.log('ok    Abbruch über AbortSignal beendet laufende Verbindungen sauber')
} finally {
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
}

console.log('\nMultipart-Download: alles in Ordnung')
