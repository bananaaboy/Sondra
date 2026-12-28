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

/* -- Five previews in the making at once ------------------------------------------------------- */

const RUNNING_MAX = 5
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

/** The form of each picture once seen, for the gallery's rows (a picture keeps its form there). */
const ratios = new Map<string, number>()
export const ratioOf = (item: GalleryItem): number | null =>
  item.width && item.height ? item.width / item.height : (ratios.get(item.id) ?? null)

export function GalleryThumb({
  item,
  onOpen,
  label,
  selected = false,
  flow = false,
  quiet = false,
  bare = false,
  current = false,
  onRatio,
}: {
  item: GalleryItem
  onOpen: () => void
  label?: string
  selected?: boolean
  /** In the gallery's rows: the picture fills its tile in its own form, the name lies over it. */
  flow?: boolean
  /** Next to a button that says the same (the gallery's list): not a stop of its own for the keyboard. */
  quiet?: boolean
  /** One of a row of small ones (the viewer's): no name over it, corners to its size. */
  bare?: boolean
  current?: boolean
  onRatio?: (ratio: number) => void
}) {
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
          const small = await item
            .blob()
            .then(thumbOf)
            .catch(() => null)
          // A picture in Drive that could not be fetched (no connection, the hour ran out) is tried again next time.
          if (small || !item.remote) made.set(item.id, small)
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
  const measured = (event: { currentTarget: HTMLImageElement }) => {
    const { naturalWidth, naturalHeight } = event.currentTarget
    if (!naturalWidth || !naturalHeight || item.width) return
    const ratio = naturalWidth / naturalHeight
    if (ratios.get(item.id) === ratio) return
    ratios.set(item.id, ratio)
    onRatio?.(ratio)
  }
  if (flow) {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-pressed={selected || undefined}
        aria-current={current || undefined}
        className={`press group relative block h-full w-full overflow-hidden bg-panel-soft text-left ${bare ? 'rounded-[11px]' : 'rounded-card'}`}
        aria-label={label ?? `${name} ansehen`}
        {...(quiet ? { tabIndex: -1, 'aria-hidden': true } : {})}
      >
        <span ref={box} className="block h-full w-full">
          {url ? (
            <img
              src={url}
              alt=""
              loading="lazy"
              onLoad={measured}
              className="h-full w-full object-cover transition-transform duration-[var(--dur-base)] ease-[var(--ease-settle)] group-hover:scale-[1.03]"
            />
          ) : null}
          {failed ? <span className="flex h-full items-center justify-center text-small text-prose">{bare ? '–' : item.remote ? 'in Drive' : 'kein Bild'}</span> : null}
          {!url && !failed && item.remote ? (
            <span aria-hidden className="flex h-full items-center justify-center text-muted">
              <svg viewBox="0 0 16 16" className="size-[22px] animate-pulse motion-reduce:animate-none" fill="none" stroke="currentColor" strokeWidth="1.4">
                <path d="M4.5 12.5a3 3 0 0 1-.4-6 4 4 0 0 1 7.8.6 2.7 2.7 0 0 1 .1 5.4z" />
              </svg>
            </span>
          ) : null}
        </span>
        {quiet || bare ? null : (
        <span
          className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-[10px] pb-[7px] pt-[22px] text-small text-white opacity-0 transition-opacity duration-[var(--dur-fast)] group-hover:opacity-100 group-focus-visible:opacity-100"
          title={item.name}
        >
          {name}
        </span>
        )}
        {selected ? (
          <span aria-hidden className="absolute inset-0 rounded-card ring-[3px] ring-inset ring-ink">
            <span className="absolute right-[8px] top-[8px] grid size-[28px] place-items-center bg-ink text-on-ink [clip-path:var(--shape-flower)]">
              <svg viewBox="0 0 16 16" className="size-[13px]" fill="none">
                <path d="M4 8.4l2.6 2.6L12 5.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </span>
        ) : quiet || bare ? null : (
          // While choosing, each tile shows the place its mark goes (as in „Serien“ and „Lesen“).
          <span aria-hidden className="absolute right-[8px] top-[8px] hidden size-[28px] place-items-center bg-rule [clip-path:var(--shape-flower)] [[data-picking]_&]:grid">
            <span className="size-[24px] bg-canvas [clip-path:var(--shape-flower)]" />
          </span>
        )}
      </button>
    )
  }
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
