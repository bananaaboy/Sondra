/** Enlarging a picture with the model Sondra brings along; the work is in `workers/upscale.worker.ts`. */

const ON_PHONE = typeof navigator !== 'undefined' && /\b(Android|iPhone|iPad|iPod)\b/.test(navigator.userAgent)

export type UpscaleRequest = { type: 'start'; id: number; picture: ImageBitmap; scale: 2 | 4; soft: number; lossy: boolean } | { type: 'stop'; id: number }
export type UpscaleResponse =
  | { type: 'progress'; id: number; fraction: number; left: number | null; gpu: boolean }
  | { type: 'done'; id: number; blob: Blob; width: number; height: number }
  | { type: 'failed'; id: number; message: string }

export type Drawn = 'drawing' | 'photo'
/** How much of the plain enlargement stays in. */
const SOFT: Record<Drawn, number> = { drawing: 0, photo: 0.4 }

/** The most pixels the result may have: a browser holds four bytes for each, several times over. */
export const MOST_PIXELS = ON_PHONE ? 16_000_000 : 64_000_000
export const fits = (width: number, height: number, scale: number) => width * height * scale * scale <= MOST_PIXELS && Math.max(width, height) * scale <= 16_384

export interface Enlarging {
  done: Promise<{ blob: Blob; width: number; height: number }>
  stop: () => void
}
export class EnlargingStopped extends Error {}

let worker: Worker | null = null
let count = 0
export function enlarge(picture: ImageBitmap, options: { scale: 2 | 4; drawn: Drawn; lossy: boolean }, onProgress: (fraction: number, secondsLeft: number | null) => void): Enlarging {
  const id = ++count
  worker ??= new Worker(new URL('../workers/upscale.worker.ts', import.meta.url), { type: 'module' })
  const used = worker
  let stop = () => {}
  const done = new Promise<{ blob: Blob; width: number; height: number }>((resolve, reject) => {
    const end = () => (used.removeEventListener('message', hear), used.removeEventListener('error', broke))
    const hear = ({ data }: MessageEvent<UpscaleResponse>) => {
      if (data.id !== id) return
      if (data.type === 'progress') return onProgress(data.fraction, data.left === null ? null : data.left / 1000)
      end()
      if (data.type === 'done') resolve({ blob: data.blob, width: data.width, height: data.height })
      else reject(new Error(problemOf(data.message)))
    }
    const broke = () => (end(), (worker = null), reject(new Error(problemOf(''))))
    stop = () => {
      end()
      used.postMessage({ type: 'stop', id } satisfies UpscaleRequest)
      reject(new EnlargingStopped())
    }
    used.addEventListener('message', hear)
    used.addEventListener('error', broke)
    used.postMessage({ type: 'start', id, picture, scale: options.scale, soft: SOFT[options.drawn], lossy: options.lossy } satisfies UpscaleRequest, [picture])
  })
  return { done, stop: () => stop() }
}

function problemOf(message: string): string {
  if (message === 'model' || /fetch/i.test(message)) return 'Das Modell zum Vergrössern liess sich nicht laden. Prüfen Sie die Verbindung — es kommt beim ersten Mal von Sondra selbst.'
  if (/OffscreenCanvas|canvas/i.test(message)) return 'Dieser Browser kann das nicht. Edge, Chrome und Firefox können es.'
  if (/memory|alloc|bounds/i.test(message)) return 'Dafür reicht der Speicher dieses Geräts nicht. Versuchen Sie es doppelt statt vierfach, oder mit einem Ausschnitt.'
  return `Das Vergrössern ging nicht${message ? `: ${message}` : '.'}`
}
