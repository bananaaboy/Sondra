/**
 * Pictures from the player (1.3.18, Wunsch: „das Screenshot, wo man im Manhwa und so machen kann und dann in der
 * Galerie gespeichert wird, brauche ich in Serien auch“): the whole picture as the film holds it, or a stretch drawn
 * over it — taken from the film's own pixels, not from the screen, so neither the size of the window nor a zoom blurs
 * it. The person's own picture settings (brightness, mirrored) are part of what they see and go along.
 */

import type { ShotRect } from './readerShot'

export type PictureFit = 'contain' | 'cover' | 'fill'

/** Where the picture of `natural` size lies in a box it is fitted into, in the box's own coordinates. */
export function pictureIn(box: ShotRect, natural: { width: number; height: number }, fit: PictureFit): ShotRect {
  if (fit === 'fill') return box
  const scale = (fit === 'cover' ? Math.max : Math.min)(box.width / natural.width, box.height / natural.height)
  const width = natural.width * scale
  const height = natural.height * scale
  return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height }
}

/** The part of the film's own pixels under `rect`, a stretch on the screen — null where no picture lies. `frame` cuts off what is zoomed out of sight. */
export function sourceRect(rect: ShotRect, box: ShotRect, frame: ShotRect, natural: { width: number; height: number }, fit: PictureFit, mirrored: boolean): ShotRect | null {
  const picture = pictureIn(box, natural, fit)
  const left = Math.max(rect.left, frame.left, picture.left)
  const top = Math.max(rect.top, frame.top, picture.top)
  const right = Math.min(rect.left + rect.width, frame.left + frame.width, picture.left + picture.width)
  const bottom = Math.min(rect.top + rect.height, frame.top + frame.height, picture.top + picture.height)
  if (right - left < 1 || bottom - top < 1) return null
  const across = natural.width / picture.width
  const down = natural.height / picture.height
  const from = mirrored ? picture.left + picture.width - right : left - picture.left
  return { left: from * across, top: (top - picture.top) * down, width: (right - left) * across, height: (bottom - top) * down }
}

/** The film gives no pixels away: its address belongs to another site that does not allow it. */
export class ShotRefused extends Error {}

/** The picture standing in the player now, whole or the given part of its own pixels. */
export async function shotOfVideo(video: HTMLVideoElement, look: { filter: string; mirrored: boolean }, part?: ShotRect): Promise<Blob | null> {
  const natural = { width: video.videoWidth, height: video.videoHeight }
  if (!natural.width || !natural.height) return null
  const from = part ?? { left: 0, top: 0, ...natural }
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(from.width))
  canvas.height = Math.max(1, Math.round(from.height))
  const context = canvas.getContext('2d')
  if (!context) return null
  context.imageSmoothingQuality = 'high'
  // Where a browser cannot (Safari), the picture comes as the film has it.
  context.filter = look.filter
  if (look.mirrored) {
    context.translate(canvas.width, 0)
    context.scale(-1, 1)
  }
  context.drawImage(video, from.left, from.top, from.width, from.height, 0, 0, canvas.width, canvas.height)
  try {
    // A film's picture is a photograph: as PNG it would weigh ten times as much without showing more.
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95))
  } catch (error) {
    throw error instanceof DOMException && error.name === 'SecurityError' ? new ShotRefused() : error
  }
}
