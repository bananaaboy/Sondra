/**
 * Choosing a cover and the part of it a tile shows — shared by the Merkliste
 * and „Lesen“, so a series' cover is edited the same way in both: an address
 * or a file made small first (`coverFromFile`), a frame dragged and zoomed in a
 * tile of the real shape, drawn at the device's own pixels (`CoverImage`).
 */

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

import { merkSaveFailed, coverFromFile, type CoverFrame, type TileFormat } from '../lib/merkliste'

const GalleryPicker = later(() => import('./GalleryPicker').then((module) => module.GalleryPicker))
const CoverSearchDialog = later(() => import('./CoverSearch').then((module) => module.CoverSearchDialog))
import { ChoiceRow } from './editor/EditorShell'
import { CoverImage, MIDDLE } from './CoverImage'
import { Button, Slider, TextInput } from './ui/primitives'
import type { CoverSubject } from '../lib/coverSources'
import { later } from '../lib/later'

/**
 * The two shapes an entry's tiles take, chosen per entry: a film poster —
 * 2:3, as on ThePosterDB — or a manga volume, 5:7 like the B6 paperback.
 */
const TILE_FORMATS: Record<TileFormat, { label: string; ratio: string }> = {
  poster: { label: 'Filmposter (2:3)', ratio: '2 / 3' },
  manga: { label: 'Manga (5:7)', ratio: '5 / 7' },
}
export const ratioOf = (format: TileFormat | undefined) => TILE_FORMATS[format ?? 'poster'].ratio

/** The switch between the two, above the cover it shapes. */
export function FormatChoice({ value, onChange }: { value: TileFormat | undefined; onChange: (format: TileFormat) => void }) {
  return (
    <ChoiceRow
      value={value ?? 'poster'}
      options={(Object.keys(TILE_FORMATS) as TileFormat[]).map((format) => ({ value: format, label: TILE_FORMATS[format].label }))}
      onChange={onChange}
    />
  )
}

/**
 * A cover from an address or from a file, and the part of it a tile shows.
 * A file is made small first (`coverFromFile`) — it lives in the list on
 * this device. Every tile is a 2:3 poster; the preview here is one, and the
 * picture in it can be dragged (or moved with the arrow keys) and zoomed to
 * choose what shows. Without that, the middle.
 */
export function CoverField({
  value,
  frame,
  format,
  onChange,
  label = 'Cover',
  stacked = false,
  search,
}: {
  value: string | undefined
  frame?: CoverFrame
  /** What the cover is for: then it can be looked for at Comick, AniList and one's own sources (1.3.17). */
  search?: CoverSubject
  /** The entry's tile shape; the preview is one of its tiles. */
  format?: TileFormat
  /** A new picture comes without a frame; a new frame keeps the picture. */
  onChange: (value: string | undefined, frame: CoverFrame | undefined) => void
  label?: string
  stacked?: boolean
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(value && !value.startsWith('data:') ? value : '')
  const [problem, setProblem] = useState<string | null>(null)
  const [live, setLive] = useState<CoverFrame | undefined>(frame)

  // Dragging changes the frame many times a second; the list is written once
  // it rests — and still written if the window closes before that.
  const pending = useRef<{ timer: number; frame: CoverFrame | undefined } | null>(null)
  const latest = useRef({ value, onChange })
  latest.current = { value, onChange }
  const frameKey = frame ? `${frame.x}/${frame.y}/${frame.zoom}` : ''
  useEffect(() => {
    if (!pending.current) setLive(frame)
    // `frameKey` stands for `frame`, which is a new object on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameKey, value])
  useEffect(
    () => () => {
      const waiting = pending.current
      if (!waiting) return
      clearTimeout(waiting.timer)
      latest.current.onChange(latest.current.value, waiting.frame)
    },
    [],
  )
  const setFrame = (next: CoverFrame | undefined) => {
    setLive(next)
    if (pending.current) clearTimeout(pending.current.timer)
    const timer = window.setTimeout(() => {
      pending.current = null
      latest.current.onChange(latest.current.value, next)
    }, 250)
    pending.current = { timer, frame: next }
  }
  const pick = (picture: string | undefined) => {
    if (pending.current) clearTimeout(pending.current.timer)
    pending.current = null
    setLive(undefined)
    onChange(picture, undefined)
  }
  const zoom = live?.zoom ?? 1
  // The gallery as a source of covers; its code is fetched only when it is opened.
  const [picking, setPicking] = useState(false)
  const [looking, setLooking] = useState(false)

  return (
    <div className="flex flex-col gap-[8px] w-full">
      {label ? <span className="text-small text-prose">{label}</span> : null}
      <div className={stacked ? "flex flex-col items-center gap-[12px] w-full" : "flex flex-col gap-[14px] sm:flex-row"}>
        {value ? (
          <div className={stacked ? "w-[140px] shrink-0 mx-auto" : ""}>
            <FrameEditor
              src={value}
              frame={live}
              format={format}
              onFrame={setFrame}
              onError={() => setProblem('Unter dieser Adresse liess sich kein Bild laden.')}
              onLoad={() => setProblem(null)}
            />
          </div>
        ) : (
          <span
            className={`relative shrink-0 overflow-hidden rounded-card bg-panel-mid ring-1 ring-inset ring-line ${
              stacked ? 'w-[140px] mx-auto' : 'w-[120px]'
            }`}
            style={{ aspectRatio: ratioOf(format) }}
          >
            <span className="absolute inset-0 flex items-center justify-center text-small text-prose">kein Bild</span>
          </span>
        )}
        <div className="flex min-w-0 flex-1 w-full flex-col gap-[8px]">
          {search ? (
            <Button type="button" size="sm" variant="quiet" className="w-full" disabled={!search.title.trim()} onClick={() => setLooking(true)} data-cover-look>
              Cover suchen …
            </Button>
          ) : null}
          <TextInput
            value={draft}
            placeholder="https://… Bildadresse"
            inputMode="url"
            spellCheck={false}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
              const next = draft.trim()
              if (next !== (value && !value.startsWith('data:') ? value : '')) pick(next || undefined)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                pick(draft.trim() || undefined)
              }
            }}
          />
          <span className="flex flex-wrap items-center gap-x-[16px] gap-y-[4px] text-small">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="press rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
            >
              Bild vom Gerät
            </button>
            <button
              type="button"
              onClick={() => setPicking(true)}
              className="press rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
            >
              Aus der Galerie
            </button>
            {value ? (
              <button
                type="button"
                onClick={() => {
                  setDraft('')
                  setProblem(null)
                  pick(undefined)
                }}
                className="press rounded-nav text-prose hover:text-ink"
              >
                Entfernen
              </button>
            ) : null}
          </span>
          {problem ? <span className="text-small text-ink">! {problem}</span> : null}
          {value ? (
            <div className="mt-[4px] flex max-w-[360px] flex-col gap-[8px] border-t border-line pt-[10px]">
              <Slider
                label="Zoom"
                display={`${zoom.toFixed(1).replace('.', ',')} ×`}
                min={1}
                max={3}
                step={0.05}
                value={zoom}
                onChange={(event) => setFrame({ ...(live ?? MIDDLE), zoom: Number(event.target.value) })}
              />
              <span className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[4px] text-small">
                <span className="text-prose">Bild ziehen, um den Ausschnitt zu wählen. Passt es genau ins Format, erst zoomen.</span>
                {live ? (
                  <button type="button" onClick={() => setFrame(undefined)} className="press rounded-nav text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
                    Zurücksetzen
                  </button>
                ) : null}
              </span>
            </div>
          ) : null}
          {looking && search ? (
            <CoverSearchDialog
              subject={search}
              current={value}
              format={format}
              onClose={() => setLooking(false)}
              onPick={(cover) => {
                setDraft(cover)
                setProblem(null)
                pick(cover)
              }}
            />
          ) : null}
          {picking ? (
            <>
              <GalleryPicker
                open
                onClose={() => setPicking(false)}
                onPick={(picture) => {
                  setDraft('')
                  setProblem(null)
                  pick(picture)
                  if (merkSaveFailed()) setProblem('Für dieses Bild ist auf dem Gerät kein Platz mehr. Eine Bildadresse braucht keinen.')
                }}
              />
            </>
          ) : null}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={async (event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              try {
                const picture = await coverFromFile(file)
                setDraft('')
                setProblem(null)
                pick(picture)
                if (merkSaveFailed()) setProblem('Für dieses Bild ist auf dem Gerät kein Platz mehr. Eine Bildadresse braucht keinen.')
              } catch {
                setProblem('Diese Datei liess sich nicht als Bild lesen.')
              }
            }}
          />
        </div>
      </div>
    </div>
  )
}

/**
 * The tile, to choose its part of the cover: drag the picture, or move it
 * with the arrow keys; plus and minus zoom. The picture follows the pointer
 * one to one — a drag across the whole range moves the frame from one edge
 * of the picture to the other.
 */
function FrameEditor({
  src,
  frame,
  format,
  onFrame,
  onError,
  onLoad,
}: {
  src: string
  frame: CoverFrame | undefined
  format?: TileFormat
  onFrame: (frame: CoverFrame | undefined) => void
  onError: () => void
  onLoad: () => void
}) {
  const boxRef = useRef<HTMLSpanElement>(null)
  const natural = useRef<{ width: number; height: number } | null>(null)
  const drag = useRef<{ x: number; y: number; start: CoverFrame } | null>(null)
  const current = frame ?? MIDDLE
  const clampPercent = (value: number) => Math.min(100, Math.max(0, value))

  // How far, in screen pixels, the picture can travel across the tile on each
  // axis at a zoom: the picture as it covers the tile, scaled, less the tile.
  const travel = (zoom: number) => {
    const box = boxRef.current
    const picture = natural.current
    if (!box || !picture) return { x: 0, y: 0 }
    const fit = Math.max(box.clientWidth / picture.width, box.clientHeight / picture.height)
    return { x: zoom * picture.width * fit - box.clientWidth, y: zoom * picture.height * fit - box.clientHeight }
  }
  const moveBy = (start: CoverFrame, dx: number, dy: number) => {
    const room = travel(start.zoom)
    onFrame({
      ...start,
      x: room.x > 0.5 ? clampPercent(start.x - (dx / room.x) * 100) : start.x,
      y: room.y > 0.5 ? clampPercent(start.y - (dy / room.y) * 100) : start.y,
    })
  }

  return (
    <span
      ref={boxRef}
      tabIndex={0}
      role="group"
      aria-label="Ausschnitt des Covers: ziehen oder Pfeiltasten, Plus und Minus zoomen"
      // A block of its own: as an inline span inside the wrapper the 1.1.6
      // layout put around it, width and aspect ratio did nothing — the tile
      // measured 0 × 0, and there was no picture to drag.
      className="relative block w-[140px] shrink-0 cursor-grab touch-none overflow-hidden rounded-card bg-stage outline-none ring-1 ring-line focus-visible:ring-2 focus-visible:ring-ink active:cursor-grabbing"
      style={{ aspectRatio: ratioOf(format) }}
      onPointerDown={(event) => {
        event.preventDefault()
        event.currentTarget.focus()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, y: event.clientY, start: current }
      }}
      onPointerMove={(event) => {
        const held = drag.current
        if (held) moveBy(held.start, event.clientX - held.x, event.clientY - held.y)
      }}
      onPointerUp={() => {
        drag.current = null
      }}
      onPointerCancel={() => {
        drag.current = null
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 40 : 10
        const zoomTo = (zoom: number) => onFrame({ ...current, zoom: Math.min(3, Math.max(1, Math.round(zoom * 20) / 20)) })
        const moves: Record<string, [number, number]> = {
          ArrowLeft: [step, 0],
          ArrowRight: [-step, 0],
          ArrowUp: [0, step],
          ArrowDown: [0, -step],
        }
        if (moves[event.key]) moveBy(current, ...moves[event.key])
        else if (event.key === '+' || event.key === '=') zoomTo(current.zoom + 0.1)
        else if (event.key === '-') zoomTo(current.zoom - 0.1)
        else return
        event.preventDefault()
      }}
    >
      <CoverImage
        live
        src={src}
        frame={frame}
        onError={onError}
        onLoad={(size) => {
          natural.current = size
          onLoad()
        }}
      />
    </span>
  )
}

/**
 * A field or a row of choices under its name. Named as a group, so a screen
 * reader says the name on reaching what is inside — the span alone named
 * nothing, and every field in these dialogs was read out blank.
 */
export function Group({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className={`flex min-w-0 flex-col gap-[6px] ${className}`}>
      <span id={id} className="text-small text-prose">
        {label}
      </span>
      {children}
    </div>
  )
}

/** „Cover" with the tile shape beside it — the two decide one picture. */
export function CoverWithFormat({
  value,
  frame,
  format,
  onChange,
  onFormat,
  stacked = false,
  search,
}: {
  value: string | undefined
  frame?: CoverFrame
  format?: TileFormat
  onChange: (value: string | undefined, frame: CoverFrame | undefined) => void
  onFormat: (format: TileFormat) => void
  stacked?: boolean
  search?: CoverSubject
}) {
  return (
    <div className="flex flex-col gap-[10px] w-full">
      <div className="flex flex-wrap items-center justify-between gap-x-[16px] gap-y-[6px]">
        <span className="text-small font-semibold text-ink">Cover & Format</span>
        <FormatChoice value={format} onChange={onFormat} />
      </div>
      <CoverField label="" value={value} frame={frame} format={format} onChange={onChange} stacked={stacked} search={search} />
    </div>
  )
}
