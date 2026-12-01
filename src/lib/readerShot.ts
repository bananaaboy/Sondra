/**
 * Pictures taken from the reader: a stretch the person drags over the pages
 * (the only way in the strip view, where a „whole page“ is not a thing), or
 * the page or the two pages of a spread whole.
 *
 * Both are drawn from the page images themselves — `<img data-shot>` — at
 * their own pixels, not from the screen: what is zoomed, scaled or scrolled
 * does not blur the result, and a stretch across two pages of a strip is one
 * seamless picture.
 */

export interface ShotRect {
  left: number
  top: number
  width: number
  height: number
}

/** Longest side of a picture made here, in pixels. */
const MAX_EDGE = 8192

const intersect = (a: ShotRect, b: DOMRect): ShotRect | null => {
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  const right = Math.min(a.left + a.width, b.right)
  const bottom = Math.min(a.top + a.height, b.bottom)
  return right - left > 0.5 && bottom - top > 0.5 ? { left, top, width: right - left, height: bottom - top } : null
}

const png = (canvas: HTMLCanvasElement) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
const pageImages = (frame: HTMLElement) => [...frame.querySelectorAll<HTMLImageElement>('img[data-shot]')].filter((image) => image.naturalWidth > 0)

/** The part of the pages on screen inside `rect` (screen coordinates), as one picture — null when no page lies there. */
export async function shotOfRegion(frame: HTMLElement, rect: ShotRect): Promise<Blob | null> {
  const parts = pageImages(frame)
    .map((image) => ({ image, box: image.getBoundingClientRect() }))
    .map((part) => ({ ...part, hit: intersect(rect, part.box) }))
    .filter((part): part is typeof part & { hit: ShotRect } => part.hit !== null)
  if (parts.length === 0) return null
  // Only what lies on a page: the margins round a narrow strip are not part of the picture.
  const left = Math.min(...parts.map((part) => part.hit.left))
  const top = Math.min(...parts.map((part) => part.hit.top))
  const right = Math.max(...parts.map((part) => part.hit.left + part.hit.width))
  const bottom = Math.max(...parts.map((part) => part.hit.top + part.hit.height))
  // The pages' own pixels per CSS pixel — the finest of them, so none is blown up from less.
  const natural = Math.max(...parts.map((part) => part.image.naturalWidth / part.box.width))
  const scale = Math.max(0.25, Math.min(natural, MAX_EDGE / Math.max(right - left, bottom - top)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round((right - left) * scale))
  canvas.height = Math.max(1, Math.round((bottom - top) * scale))
  const context = canvas.getContext('2d')
  if (!context) return null
  context.imageSmoothingQuality = 'high'
  for (const { image, box, hit } of parts) {
    const per = image.naturalWidth / box.width
    context.drawImage(
      image,
      (hit.left - box.left) * per,
      (hit.top - box.top) * (image.naturalHeight / box.height),
      hit.width * per,
      hit.height * (image.naturalHeight / box.height),
      (hit.left - left) * scale,
      (hit.top - top) * scale,
      hit.width * scale,
      hit.height * scale,
    )
  }
  return png(canvas)
}

/** The page, or the two of a spread side by side, whole at their own size — however they are zoomed or scrolled. */
export async function shotOfPages(frame: HTMLElement): Promise<Blob | null> {
  const images = pageImages(frame).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
  if (images.length === 0) return null
  const width = images.reduce((sum, image) => sum + image.naturalWidth, 0)
  const height = Math.max(...images.map((image) => image.naturalHeight))
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) return null
  context.imageSmoothingQuality = 'high'
  let at = 0
  for (const image of images) {
    context.drawImage(image, at * scale, 0, image.naturalWidth * scale, image.naturalHeight * scale)
    at += image.naturalWidth
  }
  return png(canvas)
}
