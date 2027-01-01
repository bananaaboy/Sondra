/**
 * Sondra Wrapped on the screen: the scenes of `scenes.ts` one after another like stories — a tap on the right or
 * → goes on, on the left or ← back, holding (or Space) pauses, Escape closes. Below: the scenes as pictures (a ZIP,
 * or the one shown) and as a video (recorded from the same drawing). After the last scene — on its own when it has
 * played, or with → — the whole year stands on one page (`WrappedSummary`); ← goes back to the scenes. Loaded only
 * when opened.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useCoversPage } from '../../lib/pageRest'
import { haptic } from '../../lib/haptics'
import { lessMotion } from '../../lib/snow'
import { saveBytes } from '../../lib/download'
import { createZip } from '../../lib/zip'
import { computeWrapped, readCounts, type Wrapped as WrappedData } from '../../lib/wrapped'
import { merkView, lesenShown } from '../../lib/profiles'
import { currentStandPrefix, readStands, seriesKey } from '../../lib/manga'
import { lesenTitles, useSeriesPrefs } from '../../lib/mangaSeries'
import { allRecords, SCREENSHOTS } from '../../lib/gallery'
import { actsOf } from '../../lib/wrappedLog'
import { merkItems } from '../../lib/merkliste'
import { CROSSING, drawCrossing, H, readPalette, scenesFor, W, type Palette, type Scene } from './scenes'
import { WrappedSummary } from './WrappedSummary'

async function gather(year: number): Promise<WrappedData> {
  const names = new Map<string, string>()
  for (const title of lesenTitles()) names.set(seriesKey(title), title)
  const prefs = useSeriesPrefs.getState().map
  const pictures: string[] = []
  try {
    for (const record of await allRecords()) if (record.folder === SCREENSHOTS && new Date(record.createdAt).getFullYear() === year) pictures.push(record.id)
  } catch {
    // The journal still knows the ones taken here.
  }
  return computeWrapped({
    year,
    items: merkView(),
    stands: readStands(),
    prefix: currentStandPrefix(),
    showsSeries: lesenShown,
    nameOf: (key) => prefs[key]?.name?.trim() || names.get(key) || key,
    counts: readCounts(),
    pictures,
    acts: actsOf(year),
    allItemIds: new Set(merkItems().map((item) => item.id)),
  })
}

/**
 * Draws a scene at its time on a canvas of any size (the drawing is in 1080 × 1920); with `from`, the scene it
 * follows still shows behind it while it arrives.
 */
function paint(canvas: HTMLCanvasElement, scene: Scene, t: number, palette: Palette, index = 0, from?: { scene: Scene; t: number } | null): void {
  const c = canvas.getContext('2d')
  if (!c) return
  c.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0)
  drawCrossing(c, scene, t, palette, index, from)
}

/** A press shorter than this is a tap (go on or back); a longer one only held the scene. */
const TAP_MS = 280

const toPng = (canvas: HTMLCanvasElement) =>
  new Promise<Uint8Array>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject) : reject(new Error('png'))), 'image/png'),
  )

function videoType(): { mime: string; ext: string } | null {
  if (typeof MediaRecorder === 'undefined') return null
  const options = [
    { mime: 'video/mp4;codecs=avc1', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ]
  return options.find((option) => MediaRecorder.isTypeSupported(option.mime)) ?? null
}

/** How much faster than real time a recording runs: 1, except where a check asks for a short one. */
const recordSpeed = (): number => {
  const asked = (globalThis as { __sondraWrappedSpeed?: number }).__sondraWrappedSpeed
  return typeof asked === 'number' && asked > 0 ? asked : 1
}

export default function Wrapped({ year, onClose }: { year: number; onClose: () => void }) {
  useCoversPage()
  const ref = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [data, setData] = useState<WrappedData | null>(null)
  const scenes = useMemo(() => (data ? scenesFor(data) : []), [data])
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  /** The page after the last scene: everything at once. */
  const [summary, setSummary] = useState(false)
  const [held, setHeld] = useState(false)
  const [work, setWork] = useState<{ kind: 'bilder' | 'video' | 'bild'; done: number } | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const palette = useMemo(() => readPalette(), [])
  const still = useMemo(() => lessMotion(), [])
  /** Seconds into the scene shown, kept outside React: the canvas is drawn every frame. */
  const time = useRef(0)
  /** The scene being left, drawn behind the new one while it arrives. */
  const leaving = useRef<{ scene: Scene; t: number } | null>(null)
  /** The fill of each segment of the progress, set every frame from the time — never left over from React. */
  const segments = useRef<(HTMLSpanElement | null)[]>([])
  const pressed = useRef(0)

  useEffect(() => {
    let alive = true
    void (async () => {
      await document.fonts?.ready.catch(() => undefined)
      const gathered = await gather(year)
      if (alive) setData(gathered)
    })()
    return () => {
      alive = false
    }
  }, [year])

  useEffect(() => {
    const node = ref.current
    if (node && !node.open) node.showModal()
  }, [])

  const go = useCallback(
    (step: number) => {
      if (summary) {
        if (step < 0) setSummary(false)
        return
      }
      if (step > 0 && index >= scenes.length - 1 && scenes.length) {
        haptic('tick')
        setSummary(true)
        return
      }
      const next = Math.max(0, Math.min(scenes.length - 1, index + step))
      if (next !== index) {
        const was = scenes[index]
        leaving.current = was && !still ? { scene: was, t: Math.min(time.current, was.duration) } : null
        time.current = 0
        haptic('tick')
        setIndex(next)
      } else if (step < 0) {
        // Back on the first scene: from its start again, without a crossing.
        leaving.current = null
        time.current = 0
      }
    },
    [scenes, summary, index, still],
  )

  // The frame loop: the scene shown, at its time; at its end, the next one (the last one stays).
  const stopped = paused || held || work !== null
  useEffect(() => {
    const node = canvas.current
    const scene = scenes[index]
    if (!node || !scene || summary) return undefined
    let frame = 0
    let last = performance.now()
    const tick = (now: number) => {
      const step = Math.min(0.1, (now - last) / 1000)
      last = now
      if (!stopped) time.current += step
      const at = still ? scene.duration : Math.min(time.current, scene.duration)
      if (leaving.current && at >= CROSSING) leaving.current = null
      paint(node, scene, at, palette, index, leaving.current)
      const done = Math.min(1, time.current / scene.duration)
      segments.current.forEach((bar, at) => {
        if (bar) bar.style.transform = `scaleX(${at < index ? 1 : at === index ? done : 0})`
      })
      if (time.current >= scene.duration && !stopped) {
        // The last one, played to its end, gives way to the summary.
        go(1)
        return
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [scenes, index, stopped, still, palette, go, summary])

  // The canvas in device pixels, as large as fits.
  useEffect(() => {
    const node = canvas.current
    if (!node) return undefined
    const size = () => {
      const rect = node.getBoundingClientRect()
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      node.width = Math.max(1, Math.round(rect.width * ratio))
      node.height = Math.max(1, Math.round(rect.height * ratio))
    }
    size()
    const observer = new ResizeObserver(size)
    observer.observe(node)
    return () => observer.disconnect()
  }, [data, summary])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (work) return
      if (event.key === 'ArrowRight') go(1)
      else if (event.key === 'ArrowLeft') go(-1)
      else if (event.key === ' ') {
        event.preventDefault()
        setPaused((was) => !was)
      } else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, work])

  const savePictures = async (only?: Scene) => {
    setWork({ kind: only ? 'bild' : 'bilder', done: 0 })
    setNote(null)
    try {
      const off = document.createElement('canvas')
      off.width = W
      off.height = H
      if (only) {
        paint(off, only, only.duration, palette)
        saveBytes(await toPng(off), `Sondra-Wrapped-${year}-${only.name}.png`, 'image/png')
        setNote('Das Bild ist gespeichert.')
      } else {
        const entries = []
        for (const [at, scene] of scenes.entries()) {
          paint(off, scene, scene.duration, palette)
          entries.push({ name: `${String(at + 1).padStart(2, '0')}-${scene.name}.png`, data: await toPng(off) })
          setWork({ kind: 'bilder', done: at + 1 })
        }
        saveBytes(createZip(entries), `Sondra-Wrapped-${year}-Bilder.zip`, 'application/zip')
        setNote(`${entries.length} Bilder sind gespeichert, als ZIP.`)
      }
    } catch {
      setNote('Die Bilder liessen sich nicht machen.')
    } finally {
      setWork(null)
    }
  }

  const saveVideo = async () => {
    const type = videoType()
    const off = document.createElement('canvas')
    if (!type || typeof off.captureStream !== 'function') {
      setNote('Dieser Browser kann kein Video aufnehmen. Die Bilder gehen.')
      return
    }
    setWork({ kind: 'video', done: 0 })
    setNote(null)
    try {
      off.width = 720
      off.height = 1280
      const stream = off.captureStream(30)
      const recorder = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 6_000_000 })
      const chunks: Blob[] = []
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data)
      }
      const finished = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve()
      })
      const total = scenes.reduce((sum, scene) => sum + scene.duration, 0)
      const speed = recordSpeed()
      // The first frame is there before the recorder starts.
      paint(off, scenes[0], 0, palette)
      recorder.start(500)
      const started = performance.now()
      await new Promise<void>((resolve) => {
        const tick = () => {
          let at = ((performance.now() - started) / 1000) * speed
          if (at >= total) {
            paint(off, scenes[scenes.length - 1], scenes[scenes.length - 1].duration, palette)
            resolve()
            return
          }
          let scene = scenes[0]
          let index = 0
          for (const [position, next] of scenes.entries()) {
            scene = next
            index = position
            if (at < next.duration) break
            at -= next.duration
          }
          const before = index > 0 ? scenes[index - 1] : null
          paint(off, scene, Math.min(at, scene.duration), palette, index, before ? { scene: before, t: before.duration } : null)
          setWork({ kind: 'video', done: Math.round((((performance.now() - started) / 1000) * speed * 100) / total) })
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
      // The last picture stays a moment.
      await new Promise((resolve) => setTimeout(resolve, 400 / speed))
      recorder.stop()
      await finished
      stream.getTracks().forEach((track) => track.stop())
      const blob = new Blob(chunks, { type: type.mime.split(';')[0] })
      if (!blob.size) throw new Error('empty')
      saveBytes(blob, `Sondra-Wrapped-${year}.${type.ext}`, blob.type)
      setNote(`Das Video ist gespeichert (${type.ext.toUpperCase()}).`)
    } catch {
      setNote('Das Video liess sich nicht aufnehmen. Die Bilder gehen.')
    } finally {
      setWork(null)
    }
  }

  const scene = scenes[index]
  const busyLabel = work ? (work.kind === 'video' ? `Video wird aufgenommen … ${Math.min(100, work.done)} %` : work.kind === 'bilder' ? `Bilder … ${work.done} von ${scenes.length}` : 'Bild …') : null

  return (
    <dialog
      ref={ref}
      aria-label={`Sondra Wrapped ${year}`}
      data-wrapped={year}
      onCancel={(event) => {
        event.preventDefault()
        if (!work) onClose()
      }}
      className="wrapped m-0 h-full max-h-none w-full max-w-none bg-stage p-0 text-stage-ink backdrop:bg-stage"
    >
      <div className="flex h-full flex-col items-center justify-center gap-[12px] px-[max(12px,var(--edge-left))] pb-[max(12px,var(--edge-bottom))] pt-[max(12px,var(--edge-top))]">
        {/* The progress: one segment per scene. */}
        <div className="flex w-full max-w-[calc((100dvh-150px)*9/16)] items-center gap-[10px]">
          <div className="flex flex-1 gap-[4px]" aria-hidden>
            {scenes.map((entry, at) => (
              <span key={entry.id} className="relative h-[3px] flex-1 overflow-hidden rounded-pill bg-stage-line" data-wrapped-segment={at}>
                <span
                  ref={(node) => {
                    segments.current[at] = node
                    // React sets only the ends; the frame loop sets the one that runs. A segment that ran and was
                    // left by going back is set again here, not kept at its half.
                    if (node && (summary || at !== index || !node.style.transform)) node.style.transform = `scaleX(${summary || at < index ? 1 : 0})`
                  }}
                  className="absolute inset-0 origin-left bg-stage-ink"
                />
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setPaused((was) => !was)}
            aria-label={paused ? 'Weiter abspielen' : 'Anhalten'}
            className="press grid size-[36px] place-items-center rounded-pill text-stage-ink hover:bg-stage-soft"
          >
            <svg viewBox="0 0 16 16" className="size-[15px]" fill="currentColor" aria-hidden>
              {paused ? <path d="M5 3.5v9l7-4.5z" /> : <path d="M4.5 3.5h2.5v9H4.5zM9 3.5h2.5v9H9z" />}
            </svg>
          </button>
          <button
            type="button"
            onClick={() => !work && onClose()}
            aria-label="Schliessen"
            className="press grid size-[36px] place-items-center rounded-pill text-stage-ink hover:bg-stage-soft"
            data-wrapped-close
          >
            <svg viewBox="0 0 16 16" className="size-[15px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>

        <div
          key={summary ? 'summary' : 'scenes'}
          className={
            summary
              ? 'wrapped-in relative h-[calc(100dvh-150px)] w-full max-w-[680px] overflow-hidden rounded-card bg-stage'
              : 'wrapped-in relative aspect-[9/16] h-[min(calc(100dvh-150px),calc((100vw-24px)*16/9))] max-w-full overflow-hidden rounded-card bg-stage-soft'
          }
        >
          {data && summary ? (
            <WrappedSummary
              data={data}
              onAgain={() => {
                time.current = 0
                setIndex(0)
                setSummary(false)
              }}
              onBack={() => {
                time.current = 0
                setSummary(false)
              }}
            />
          ) : data ? (
            <canvas
              ref={canvas}
              className="block size-full touch-none select-none"
              data-wrapped-canvas
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button > 0) return
                pressed.current = performance.now()
                setHeld(true)
              }}
              onPointerUp={(event) => {
                setHeld(false)
                if (!pressed.current) return
                const short = performance.now() - pressed.current < TAP_MS
                pressed.current = 0
                // Holding paused the scene; letting go goes on with it, not to the next one.
                if (!short) return
                const rect = event.currentTarget.getBoundingClientRect()
                go(event.clientX - rect.left < rect.width / 3 ? -1 : 1)
              }}
              onPointerLeave={() => {
                pressed.current = 0
                setHeld(false)
              }}
              onPointerCancel={() => {
                pressed.current = 0
                setHeld(false)
              }}
            />
          ) : (
            <span className="absolute inset-0 grid place-items-center text-small text-stage-muted" data-wrapped-loading>
              Ihr Jahr wird zusammengezählt …
            </span>
          )}
          {/* What the scene says, for screen readers (the canvas is a picture). */}
          <p className="sr-only" aria-live="polite" data-wrapped-text>
            {summary ? 'Zusammenfassung' : scene ? scene.text : ''}
          </p>
        </div>

        <div className="flex min-h-[40px] flex-wrap items-center justify-center gap-[8px]">
          {busyLabel ? (
            <span className="text-small text-stage-ink" role="status" data-wrapped-busy>
              {busyLabel}
            </span>
          ) : (
            <>
              <button type="button" disabled={!scenes.length} onClick={() => void savePictures()} className="press rounded-pill bg-stage-soft px-[14px] py-[7px] text-small font-semibold text-stage-ink ring-1 ring-inset ring-stage-line hover:bg-stage-line" data-wrapped-save="bilder">
                Als Bilder speichern
              </button>
              {summary ? null : (
                <button type="button" disabled={!scene} onClick={() => scene && void savePictures(scene)} className="press rounded-pill bg-stage-soft px-[14px] py-[7px] text-small font-semibold text-stage-ink ring-1 ring-inset ring-stage-line hover:bg-stage-line" data-wrapped-save="bild">
                Dieses Bild
                </button>
              )}
              <button type="button" disabled={!scenes.length} onClick={() => void saveVideo()} className="press rounded-pill bg-stage-accent px-[14px] py-[7px] text-small font-semibold text-stage hover:opacity-90" data-wrapped-save="video">
                Als Video speichern
              </button>
              {note ? (
                <span className="w-full text-center text-small text-stage-muted" role="status" data-wrapped-note>
                  {note}
                </span>
              ) : null}
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}
