/**
 * Draws covers beside the page's thread (1.3.19): a page of a manga made small for the library, and the picture of a tile
 * at exactly the pixels it stands on. On the page itself the first look through a long library halted at every new row,
 * and the finished drawing was a canvas of its own in every tile, which the page carried along with each scrolled frame.
 */
import { partOf } from '../lib/coverPart'
import type { CoverAnswer, CoverJob } from '../lib/coverTiles'

const scope = self as unknown as DedicatedWorkerGlobalScope

function surface(width: number, height: number): [OffscreenCanvas, OffscreenCanvasRenderingContext2D] {
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('canvas')
  context.imageSmoothingEnabled = true
  return [canvas, context]
}

/** At half its size, every four pixels as their average. */
function halve(picture: ImageBitmap | OffscreenCanvas): OffscreenCanvas {
  const [canvas, context] = surface(picture.width / 2, picture.height / 2)
  context.imageSmoothingQuality = 'low'
  context.drawImage(picture, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function tile(bitmap: ImageBitmap, job: Extract<CoverJob, { kind: 'tile' }>): Promise<Blob> {
  const { sx, sy, sw, sh, step } = partOf(bitmap.width, bitmap.height, job.part, job.w, job.h)
  let level: ImageBitmap | OffscreenCanvas = bitmap
  for (let i = 0; i < step && level.width >= 2 && level.height >= 2; i += 1) level = halve(level)
  const scale = level.width / bitmap.width
  const [canvas, context] = surface(job.w, job.h)
  context.imageSmoothingQuality = 'high'
  context.drawImage(level, sx * scale, sy * scale, sw * scale, sh * scale, 0, 0, job.w, job.h)
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.93 })
}

async function small(bitmap: ImageBitmap, blob: Blob, tallest: number): Promise<Blob> {
  const scale = Math.min(1, tallest / bitmap.height)
  if (scale >= 1 && blob.size < 200_000) return blob
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  let level: ImageBitmap | OffscreenCanvas = bitmap
  while (level.width / 2 >= width) level = halve(level)
  const [canvas, context] = surface(width, height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(level, 0, 0, width, height)
  const made = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.88 })
  return made.size < blob.size ? made : blob
}

// One after another: what is asked for first stands first, and two large pages are never held at once.
let turn = Promise.resolve()
scope.addEventListener('message', ({ data: job }: MessageEvent<CoverJob>) => {
  turn = turn.then(async () => {
    try {
      const blob = typeof job.from === 'string' ? await (await fetch(job.from)).blob() : job.from
      const bitmap = await createImageBitmap(blob)
      try {
        const { width, height } = bitmap
        scope.postMessage({ id: job.id, blob: job.kind === 'tile' ? await tile(bitmap, job) : await small(bitmap, blob, job.tallest), width, height } satisfies CoverAnswer)
      } finally {
        bitmap.close()
      }
    } catch {
      scope.postMessage({ id: job.id, blob: null, width: 0, height: 0 } satisfies CoverAnswer)
    }
  })
})
