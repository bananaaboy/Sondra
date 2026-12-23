/**
 * Enlarges a picture four times with a small network, on this machine, off the page's thread.
 *
 * The model (`src/assets/upscale`, 1.2 MB, made by `scripts/make-upscaler.py`) comes with Sondra: nothing is fetched
 * from anywhere else, and the picture stays here. It runs on the graphics card where there is a real one, otherwise in
 * WebAssembly on several threads. The picture goes through in tiles that overlap, so memory stays small and no seam
 * shows; every tile reports how far it is.
 */

import modelUrl from '../assets/upscale/vergroessern-4x.onnx?url'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'
import type { UpscaleRequest, UpscaleResponse } from '../lib/upscale'

const scope = self as unknown as DedicatedWorkerGlobalScope
const post = (message: UpscaleResponse) => scope.postMessage(message)

type Ort = typeof import('onnxruntime-web/webgpu')
let ready: Promise<{ ort: Ort; session: import('onnxruntime-web/webgpu').InferenceSession; gpu: boolean }> | null = null
let noGpu = false

function load() {
  ready ??= (async () => {
    const [ort, model] = await Promise.all([
      import('onnxruntime-web/webgpu'),
      fetch(modelUrl).then((answer) => {
        if (!answer.ok) throw new Error('model')
        return answer.arrayBuffer()
      }),
    ])
    ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href }
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, navigator.hardwareConcurrency || 4) : 1
    ort.env.logLevel = 'error'
    if (!noGpu) {
      try {
        const adapter = await (navigator as unknown as { gpu?: { requestAdapter: () => Promise<{ isFallbackAdapter?: boolean; info?: { isFallbackAdapter?: boolean } } | null> } }).gpu?.requestAdapter()
        // A software stand-in for a graphics card is slower than WebAssembly.
        if (adapter && !adapter.isFallbackAdapter && !adapter.info?.isFallbackAdapter) {
          return { ort, session: await ort.InferenceSession.create(model.slice(0), { executionProviders: ['webgpu'] }), gpu: true }
        }
      } catch {
        // Then without it.
      }
    }
    return { ort, session: await ort.InferenceSession.create(model, { executionProviders: ['wasm'] }), gpu: false }
  })()
  ready.catch(() => (ready = null))
  return ready
}

const PAD = 10
const clamp = (value: number, low: number, high: number) => (value < low ? low : value > high ? high : value)

/** Catmull-Rom weights for the four places between two pixels. */
const CUBIC = [0, 1, 2, 3].map((step) => {
  const t = (step + 0.5) / 4 - 0.5
  const from = t < 0 ? -1 : 0
  const f = t < 0 ? t + 1 : t
  const w = [-0.5 * f + f * f - 0.5 * f ** 3, 1 - 2.5 * f * f + 1.5 * f ** 3, 0.5 * f + 2 * f * f - 1.5 * f ** 3, -0.5 * f * f + 0.5 * f ** 3]
  return { from: from - 1, w }
})

async function enlarge({ id, picture, scale, soft, lossy }: UpscaleRequest & { type: 'start' }): Promise<void> {
  const { width, height } = picture
  const board = new OffscreenCanvas(width, height)
  const read = board.getContext('2d', { willReadFrequently: true })
  const out = new OffscreenCanvas(width * scale, height * scale)
  const write = out.getContext('2d')
  if (!read || !write) throw new Error('canvas')
  read.drawImage(picture, 0, 0)
  picture.close()
  const source = read.getImageData(0, 0, width, height).data
  let clear = false
  for (let at = 3; at < source.length && !clear; at += 4) clear = source[at] < 255

  let { ort, session, gpu } = await load()
  const size = gpu ? 256 : 128
  const across = Math.ceil(width / size)
  const total = across * Math.ceil(height / size)
  const began = performance.now()
  for (let index = 0; index < total; index += 1) {
    if (stopped.has(id)) return void stopped.delete(id)
    const left = (index % across) * size
    const top = Math.floor(index / across) * size
    const w = Math.min(size, width - left)
    const h = Math.min(size, height - top)
    const tw = w + PAD * 2
    const th = h + PAD * 2
    // The tile with its surroundings; past the edge the last pixel goes on.
    const plane = tw * th
    const input = new Float32Array(plane * 3)
    for (let y = 0; y < th; y += 1) {
      const row = clamp(top + y - PAD, 0, height - 1) * width
      for (let x = 0; x < tw; x += 1) {
        const from = (row + clamp(left + x - PAD, 0, width - 1)) * 4
        const to = y * tw + x
        input[to] = source[from] / 255
        input[to + plane] = source[from + 1] / 255
        input[to + plane * 2] = source[from + 2] / 255
      }
    }
    const feed = () => session.run({ klein: new ort.Tensor('float32', input, [1, 3, th, tw]) })
    let result: Awaited<ReturnType<typeof feed>>
    try {
      result = await feed()
    } catch (error) {
      // A graphics card that gives up (memory, driver): the same tile again without it.
      if (!gpu) throw error
      noGpu = true
      ready = null
      ;({ ort, session, gpu } = await load())
      result = await feed()
    }
    const big = (await result.bild.getData()) as Float32Array
    result.bild.dispose()
    const bw = tw * 4
    const bigPlane = bw * th * 4

    const tile = write.createImageData(w * scale, h * scale)
    const each = 4 / scale
    const part = 1 / (each * each)
    for (let y = 0; y < tile.height; y += 1) {
      for (let x = 0; x < tile.width; x += 1) {
        const to = (y * tile.width + x) * 4
        const alphaAt = ((top + Math.floor(y / scale)) * width + left + Math.floor(x / scale)) * 4 + 3
        for (let c = 0; c < 3; c += 1) {
          let sum = 0
          for (let dy = 0; dy < each; dy += 1) {
            const by = y * each + dy + PAD * 4
            for (let dx = 0; dx < each; dx += 1) {
              const bx = x * each + dx + PAD * 4
              let value = big[c * bigPlane + by * bw + bx]
              if (soft > 0) {
                // For photos: part of the plain enlargement stays, or skin and leaves look painted.
                const cy = CUBIC[by & 3]
                const cx = CUBIC[bx & 3]
                let plain = 0
                for (let j = 0; j < 4; j += 1) {
                  const line = c * plane + ((by >> 2) + cy.from + j) * tw + (bx >> 2) + cx.from
                  plain += cy.w[j] * (input[line] * cx.w[0] + input[line + 1] * cx.w[1] + input[line + 2] * cx.w[2] + input[line + 3] * cx.w[3])
                }
                value += (plain - value) * soft
              }
              sum += value
            }
          }
          tile.data[to + c] = sum * part * 255
        }
        tile.data[to + 3] = clear ? source[alphaAt] : 255
      }
    }
    write.putImageData(tile, left * scale, top * scale)
    const done = index + 1
    post({ type: 'progress', id, fraction: done / total, left: done > 1 ? ((performance.now() - began) / done) * (total - done) : null, gpu })
  }
  const blob = await out.convertToBlob(lossy && !clear ? { type: 'image/jpeg', quality: 0.95 } : { type: 'image/png' })
  post({ type: 'done', id, blob, width: out.width, height: out.height })
}

const stopped = new Set<number>()
scope.onmessage = ({ data }: MessageEvent<UpscaleRequest>) => {
  if (data.type === 'stop') return void stopped.add(data.id)
  enlarge(data).catch((error: unknown) => post({ type: 'failed', id: data.id, message: error instanceof Error ? error.message : String(error) }))
}
