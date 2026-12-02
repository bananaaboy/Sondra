/**
 * A tile of the gallery (`lib/gallery.ts`): the stored preview, or — for a
 * picture in a folder of this device, which has none — one made when the tile
 * comes into view, three at a time, so a folder of thousands of photos is not
 * read all at once.
 */

import { useEffect, useRef, useState } from 'react'

import { thumbOf, type GalleryItem } from '../lib/gallery'

/** A picture's address for as long as it is shown. */
export function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!blob) {
      setUrl(null)
      return undefined
    }
    const made = URL.createObjectURL(blob)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [blob])
  return url
}

/* -- Three previews in the making at once ------------------------------------------------------- */

const RUNNING_MAX = 3
let running = 0
const waiting: (() => void)[] = []
const made = new Map<string, Blob | null>()

function inTurn<T>(work: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = () => {
      running += 1
      work()
        .then(resolve, reject)
        .finally(() => {
          running -= 1
          waiting.shift()?.()
        })
    }
    if (running < RUNNING_MAX) start()
    else waiting.push(start)
  })
}

export function GalleryThumb({ item, onOpen, label, selected = false }: { item: GalleryItem; onOpen: () => void; label?: string; selected?: boolean }) {
  const [preview, setPreview] = useState<Blob | null>(item.thumb ?? made.get(item.id) ?? null)
  const [failed, setFailed] = useState(false)
  const box = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (item.thumb || made.has(item.id)) return undefined
    const node = box.current
    if (!node) return undefined
    let live = true
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        void inTurn(async () => {
          if (!live) return
          const small = await thumbOf(await item.blob()).catch(() => null)
          made.set(item.id, small)
          if (live) (small ? setPreview(small) : setFailed(true))
        })
      },
      { rootMargin: '400px' },
    )
    observer.observe(node)
    return () => {
      live = false
      observer.disconnect()
    }
  }, [item])

  const url = useObjectUrl(preview)
  // In a folder of this device the subfolder says which „001.png“ it is.
  const name = item.name.split('/').slice(-2).join('/')
  return (
    <button type="button" onClick={onOpen} aria-pressed={selected || undefined} className="press group flex min-w-0 flex-col gap-[6px] text-left" aria-label={label ?? `${name} ansehen`}>
      <span ref={box} className={`block aspect-[3/4] w-full overflow-hidden rounded-card bg-panel-soft ${selected ? 'ring-2 ring-ink' : ''}`}>
        {url ? <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" /> : null}
        {failed ? <span className="flex h-full items-center justify-center text-small text-prose">kein Bild</span> : null}
      </span>
      <span className="truncate text-small text-prose group-hover:text-ink" title={item.name}>
        {name}
      </span>
    </button>
  )
}
