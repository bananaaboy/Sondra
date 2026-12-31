/**
 * Taking a picture from the film (1.3.18): one press takes what stands there, it shrinks into its card and lies in the
 * gallery under „Screenshots“, on every device once Drive is linked. From the card a stretch can be drawn instead, the
 * picture be made the cover of a series, or the gallery be opened. Nothing leaves the safe: a film from there has no
 * such button (`PlayerPanel`).
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

import { addImage, SCREENSHOTS, type GalleryItem } from '../../lib/gallery'
import { syncGalleryWithDrive } from '../../lib/galleryDrive'
import { driveReadable } from '../../lib/googleDrive'
import { haptic } from '../../lib/haptics'
import { later } from '../../lib/later'
import { calm } from '../../lib/motion'
import { shotOfVideo, ShotRefused, sourceRect, type PictureFit } from '../../lib/playerShot'
import type { ShotRect } from '../../lib/readerShot'
import { VaultClosedError } from '../../lib/vaultFiles'
import { useSession } from '../../state/store'

const CoverTarget = later(() => import('../GalleryPicker').then((module) => module.CoverTarget))

export interface ShotLook {
  filter: string
  mirrored: boolean
  fit: PictureFit
}
interface Taken {
  key: number
  url: string
  item: GalleryItem
  text: string
  /** Where on the screen the picture was, for the way into the card. */
  from: ShotRect
}

const stageButton = 'press min-h-[38px] whitespace-nowrap rounded-pill px-[clamp(6px,1.6vw,13px)] text-small font-medium text-stage-ink ring-1 ring-inset ring-white/20 transition-colors duration-[var(--dur-fast)] hover:bg-white/15 outline-none focus-visible:ring-2 focus-visible:ring-white'

export function usePlayerShot({ video, stage, look, about, below }: { video: () => HTMLVideoElement | null; stage: RefObject<HTMLDivElement | null>; look: ShotLook; /** What the picture is called and where it is from. */ about: () => { name: string; from: string }; /** The frame is too low for the card: it stands underneath. */ below: boolean }) {
  const [cropping, setCropping] = useState(false)
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const [taken, setTaken] = useState<Taken | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [flash, setFlash] = useState(0)
  const [covering, setCovering] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const busy = useRef(false)
  const wasPlaying = useRef(false)
  const thumb = useRef<HTMLImageElement>(null)

  const show = (next: Taken | null) =>
    setTaken((old) => {
      if (old) URL.revokeObjectURL(old.url)
      return next
    })
  useEffect(() => () => show(null), [])

  const save = async (part: ShotRect | undefined, from: ShotRect) => {
    const node = video()
    if (!node || busy.current) return
    busy.current = true
    setProblem(null)
    setSaid(null)
    try {
      const blob = await shotOfVideo(node, look, part)
      if (!blob) return setProblem('Dort steht gerade kein Bild.')
      setFlash((value) => value + 1)
      haptic('success')
      const { name, from: origin } = about()
      const id = await addImage(SCREENSHOTS, blob, `${name}${part ? ' - Ausschnitt' : ''}.jpg`, origin)
      const inDrive = driveReadable()
      if (inDrive) void syncGalleryWithDrive()
      show({
        key: Date.now(),
        url: URL.createObjectURL(blob),
        item: { id, name, createdAt: Date.now(), blob: async () => blob, thumb: blob, from: origin },
        text: inDrive ? 'In der Galerie, auch in Drive' : 'In der Galerie',
        from,
      })
    } catch (error) {
      setProblem(
        error instanceof ShotRefused
          ? 'Der Anbieter dieses Streams gibt das Bild nicht her. Aus einer Datei auf diesem Gerät geht es.'
          : error instanceof VaultClosedError
            ? error.message
            : 'Das Bild liess sich nicht speichern.',
      )
    } finally {
      busy.current = false
    }
  }

  const take = () => {
    const node = video()
    if (node) void save(undefined, node.getBoundingClientRect())
  }
  const crop = () => {
    const node = video()
    if (!node?.videoWidth) return
    // What is being framed must not run away.
    wasPlaying.current = !node.paused
    node.pause()
    setProblem(null)
    show(null)
    setDrag(null)
    setCropping(true)
  }
  const stopCrop = useCallback(() => {
    setCropping(false)
    setDrag(null)
    if (wasPlaying.current) void video()?.play().catch(() => undefined)
    // `video` reads a ref; it is the same function in every sense that matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const takeCrop = async (rect: ShotRect) => {
    const node = video()
    const frame = stage.current?.getBoundingClientRect()
    if (!node || !frame) return stopCrop()
    const part = sourceRect(rect, node.getBoundingClientRect(), frame, { width: node.videoWidth, height: node.videoHeight }, look.fit, look.mirrored)
    if (!part) setProblem('Dort liegt kein Bild — nichts aufgenommen.')
    else await save(part, rect)
    stopCrop()
  }
  useEffect(() => {
    if (!cropping) return undefined
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      stopCrop()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [cropping, stopCrop])

  // The picture goes from where it stood into its card: one movement of one element, on the compositor.
  useLayoutEffect(() => {
    const node = thumb.current
    if (!node || !taken || calm()) return
    const to = node.getBoundingClientRect()
    if (!to.width || !to.height) return
    const { from } = taken
    node.animate(
      [
        { transform: `translate(${from.left + from.width / 2 - (to.left + to.width / 2)}px, ${from.top + from.height / 2 - (to.top + to.height / 2)}px) scale(${from.width / to.width}, ${from.height / to.height})`, borderRadius: '2px' },
        { transform: 'none', borderRadius: '8px' },
      ],
      { duration: 460, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    )
  }, [taken])
  // It leaves on its own, but not from under a hand.
  const held = useRef(false)
  useEffect(() => {
    if (!taken && !problem) return undefined
    const timer = window.setInterval(() => {
      if (held.current || covering) return
      show(null)
      setProblem(null)
      setSaid(null)
    }, 8000)
    return () => window.clearInterval(timer)
  }, [taken, problem, covering])

  const rect = drag ? { left: Math.min(drag.x0, drag.x1), top: Math.min(drag.y0, drag.y1), width: Math.abs(drag.x1 - drag.x0), height: Math.abs(drag.y1 - drag.y0) } : null
  const shutter = flash > 0 ? <span key={flash} aria-hidden className="shutter pointer-events-none absolute inset-0 z-30 bg-white" /> : null

  const layer = (
    <>
      {shutter}
      {cropping ? (
        <div
          data-player-crop
          aria-label="Ausschnitt aufziehen"
          className="absolute inset-0 z-40 cursor-crosshair touch-none bg-black/25"
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => {
            event.stopPropagation()
            event.currentTarget.setPointerCapture(event.pointerId)
            setDrag({ x0: event.clientX, y0: event.clientY, x1: event.clientX, y1: event.clientY })
          }}
          onPointerMove={(event) => drag && setDrag({ ...drag, x1: event.clientX, y1: event.clientY })}
          onPointerUp={(event) => {
            if (!drag) return
            const drawn = { left: Math.min(drag.x0, event.clientX), top: Math.min(drag.y0, event.clientY), width: Math.abs(event.clientX - drag.x0), height: Math.abs(event.clientY - drag.y0) }
            setDrag(null)
            if (drawn.width >= 16 && drawn.height >= 16) void takeCrop(drawn)
          }}
          onPointerCancel={() => setDrag(null)}
        >
          {rect ? <span className="pointer-events-none fixed rounded-[3px] border-2 border-stage-accent shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" style={rect} /> : null}
          <p role="status" className={`dock absolute inset-x-0 bottom-[14px] m-0 flex max-w-none justify-center px-[12px] ${drag ? 'pointer-events-none opacity-0' : ''}`}>
            <span className="flex flex-wrap items-center justify-center gap-x-[12px] gap-y-[6px] rounded-card bg-stage/95 py-[6px] pl-[16px] pr-[6px] text-small text-stage-ink ring-1 ring-inset ring-white/15">
              Ausschnitt aufziehen
              <button type="button" className={stageButton} onPointerDown={(event) => event.stopPropagation()} onClick={stopCrop} title="Abbrechen (Esc)">
                Abbrechen
              </button>
            </span>
          </p>
        </div>
      ) : null}
    </>
  )

  const actions = (
    <>
      <button type="button" className={stageButton} onClick={crop}>
        Ausschnitt
      </button>
      <button type="button" className={stageButton} onClick={() => setCovering(true)}>
        Als Cover …
      </button>
      <button
        type="button"
        className={stageButton}
        onClick={() => {
          if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
          video()?.pause()
          useSession.getState().setPanel('gallery')
        }}
      >
        Galerie
      </button>
    </>
  )
  const card =
    (taken || problem) && !cropping ? (
      <div
        data-player-shot
        onPointerEnter={() => (held.current = true)}
        onPointerLeave={() => (held.current = false)}
        onFocusCapture={() => (held.current = true)}
        onBlurCapture={() => (held.current = false)}
        className={`flex flex-wrap items-center gap-x-[14px] gap-y-[10px] rounded-card bg-stage p-[10px] text-stage-ink ${below ? 'w-full' : 'absolute bottom-[96px] right-[14px] z-30 max-w-[min(480px,calc(100%-28px))] ring-1 ring-inset ring-white/15'}`}
      >
        {taken ? <img key={taken.key} ref={thumb} src={taken.url} alt="Aufgenommenes Bild" className="relative z-10 max-h-[92px] w-[clamp(84px,26%,132px)] shrink-0 rounded-[8px] object-contain" /> : null}
        <div className="flex min-w-0 flex-1 flex-col gap-[8px]">
          <p role={problem ? 'alert' : 'status'} className="m-0 max-w-none text-small font-medium leading-[1.4] text-stage-ink">
            {problem ?? said ?? taken?.text}
          </p>
          {taken && !below ? <div className="flex flex-wrap gap-[6px]">{actions}</div> : null}
        </div>
        <button type="button" aria-label="Schliessen" onClick={() => (show(null), setProblem(null), setSaid(null))} className="press grid size-[36px] shrink-0 place-items-center self-start rounded-pill text-stage-muted outline-none hover:bg-white/10 hover:text-stage-ink focus-visible:ring-2 focus-visible:ring-white">
          <svg viewBox="0 0 16 16" aria-hidden className="size-[13px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
          </svg>
        </button>
        {taken && below ? <div className="grid w-full grid-cols-3 gap-[6px]">{actions}</div> : null}
        {covering && taken ? <CoverTarget open item={taken.item} onClose={() => setCovering(false)} onDone={(done) => setSaid(done.said)} /> : null}
      </div>
    ) : null

  return { take, crop, cropping, layer, card }
}
