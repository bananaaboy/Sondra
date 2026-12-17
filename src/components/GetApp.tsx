/**
 * „App herunterladen" — where the header's privacy chip used to be.
 *
 * The chip said „Lokal · 1 Ausnahme" on every screen. That Sondra is local
 * goes without saying by now, and the one exception is announced loudly where
 * it happens, in the downloader. The header's spot goes to the thing people
 * actually came looking for up there: the app.
 *
 * Two devices, two tabs, the one in hand first. Each has one way in ink —
 * the setup on Windows, the APK on Android — and beside it the second best:
 * the Microsoft Store, or how an APK gets installed. The rest of Windows
 * (the website as an app, the portable build, the setup for the other
 * processor) stands as rows between lines underneath. The earlier version
 * put six tiles of four sizes and a 76 px wordmark into one sheet, Android as
 * a footnote row — „nicht gut designed“.
 *
 * 3.12.2026, drawn anew: each device has a picture (`LaptopArt`, `PhoneArt`),
 * the main way beside it as three things it does and one large button, the
 * second best as a quiet link under it; the other ways (Windows) and the
 * install steps (Android) as tiles in a row beneath.
 *
 * 15.12.2026, in the shapes of the lock and the settings („wenn man Sondra herunterladen will, das soll auch das neue
 * Design bekommen“): the head is the shapes with the mark, the device is drawn as three layers with its sign
 * (`DeviceArt`, the laptop and phone pictures are gone), ticks and step numbers stand in shapes, the other ways carry a
 * mark that takes its shape under the pointer. No rings: a tint gives a tile its edge.
 */

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'

import {
  ANDROID_APK,
  IN_ANDROID_APP,
  IN_DESKTOP_APP,
  ON_ANDROID,
  MICROSOFT_STORE,
  WINDOWS_PORTABLE,
  WINDOWS_PORTABLE_ARM64,
  WINDOWS_SETUP,
  WINDOWS_SETUP_ARM64,
  onWindowsArm,
} from '../lib/desktop'
import { useBrowserInstall } from '../lib/install'
import { shapePath, type ShapeName } from '../lib/shapes'
import { Mark } from './AppShell'
import { ShapeArt, ShapeMark, TouchMark } from './ShapeArt'

function DownloadIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={`${className} shrink-0`} fill="none" aria-hidden>
      <path
        d="M8 2.5v7.5M4.8 6.8 8 10l3.2-3.2M3 13h10"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function StoreIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={`${className} shrink-0`} fill="none" aria-hidden>
      <path d="M3.5 6.5h13l-1 10h-11z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M7 6.5V5a3 3 0 0 1 6 0v1.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M7.5 9.5h2v2h-2zM10.5 9.5h2v2h-2zM7.5 12.5h2v2h-2zM10.5 12.5h2v2h-2z" fill="currentColor" />
    </svg>
  )
}

function SetupIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={`${className} shrink-0`} fill="none" aria-hidden>
      <path d="M4 3.5h8l4 4v9H4z M12 3.5v4h4" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M10 9v5M7.8 11.8 10 14l2.2-2.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** A USB stick: the portable build runs from wherever the file lies. */
function StickIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={`${className} shrink-0`} fill="none" aria-hidden>
      <rect x="5.5" y="7.5" width="9" height="10" rx="2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M7.5 7.5v-5h5v5" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M9 4.6h.01M11 4.6h.01" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

/** A phone: the Android robot would be Google's mark, not what the tile is about. */
function PhoneIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={`${className} shrink-0`} fill="none" aria-hidden>
      <rect x="5.5" y="2.5" width="9" height="15" rx="2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8.8 15h2.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

function WindowIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={`${className} shrink-0`} fill="none" aria-hidden>
      <rect x="3" y="4" width="14" height="12" rx="2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M3 7.5h14" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="5.4" cy="5.8" r="0.7" fill="currentColor" />
    </svg>
  )
}

const CHECK_SHAPES: ShapeName[] = ['cookie9', 'flower', 'clover']

function Check({ index = 0 }: { index?: number }) {
  return (
    <ShapeMark shape={CHECK_SHAPES[index % CHECK_SHAPES.length]} tint="bg-ink" className="mt-[1px] size-[22px]">
      <svg viewBox="0 0 16 16" className="size-[12px] text-on-ink" fill="none" aria-hidden>
        <path d="M4 8.4l2.6 2.6L12 5.4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </ShapeMark>
  )
}

/** The device as the shapes draw it (15.12.2026, „soll auch das neue Design bekommen“): three layers, the device's sign
 * in the middle, two small shapes beside it; a pointer over the block turns the layers and gives the core its shape. */
const DEVICE_ART: Record<Platform, { shapes: [ShapeName, ShapeName, ShapeName]; hover: ShapeName; satellites: [ShapeName, ShapeName] }> = {
  windows: { shapes: ['cookie9', 'clover', 'squircle'], hover: 'cookie4', satellites: ['gem', 'cookie5'] },
  android: { shapes: ['flower', 'cookie7', 'squircle'], hover: 'burst', satellites: ['clover', 'gem'] },
}
function DeviceArt({ platform }: { platform: Platform }) {
  const art = DEVICE_ART[platform]
  const layer = (shape: ShapeName, size: string, tint: string, turn: string, delay: number, extra = '') => (
    <span
      className={`shape-in shape-morph absolute ${tint} ${turn} ${extra}`}
      style={{ width: size, height: size, clipPath: shapePath(shape), animationDelay: `${delay}ms` } as CSSProperties}
    />
  )
  return (
    <span aria-hidden data-get-app-art={platform} className="relative grid aspect-square h-full max-h-[200px] place-items-center">
      {layer(art.shapes[0], '100%', 'bg-canvas', 'rotate-[8deg] group-hover:rotate-[-8deg] group-hover:scale-[1.04]', 0)}
      {layer(art.shapes[1], '72%', 'bg-panel-mid', 'rotate-[-12deg] group-hover:rotate-[14deg]', 60)}
      <span
        className="shape-in shape-morph absolute bg-ink [clip-path:var(--core)] group-hover:[clip-path:var(--core-hover)] group-hover:scale-[1.06]"
        style={{ width: '46%', height: '46%', '--core': shapePath(art.shapes[2]), '--core-hover': shapePath(art.hover), animationDelay: '120ms' } as CSSProperties}
      />
      {platform === 'windows' ? <WindowIcon className="relative h-[20%] w-[20%] text-on-ink" /> : <PhoneIcon className="relative h-[20%] w-[20%] text-on-ink" />}
      <span className="absolute -right-[4%] top-[6%]">
        <ShapeMark shape={art.satellites[0]} tint="bg-ink" className="size-[34px] transition-transform duration-500 group-hover:-translate-y-[6px]">
          <DownloadIcon className="h-[14px] w-[14px] text-on-ink" />
        </ShapeMark>
      </span>
      <span className="absolute -left-[2%] bottom-[8%]">
        <ShapeMark shape={art.satellites[1]} tint="bg-panel-mid" className="size-[26px] transition-transform duration-500 group-hover:translate-x-[-6px]" />
      </span>
    </span>
  )
}

/**
 * The one way that fits this device (3.12.2026): its picture on a tint on one
 * side, and on the other what it is, the facts as the machine writes them,
 * three things it does, and one large button — plus, under it, the second
 * best as a quiet link.
 */
function MainWay({
  art,
  title,
  facts,
  points,
  href,
  onClick,
  action,
  aside,
}: {
  art: ReactNode
  title: string
  facts: string
  points: string[]
  href: string
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void
  action: string
  aside?: ReactNode
}) {
  return (
    <div className="grid grid-cols-1 items-center gap-[20px] md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] md:gap-[28px]">
      <div className="rise group grid aspect-[320/210] w-full place-items-center overflow-hidden rounded-card bg-panel-soft p-[24px] max-md:hidden">
        {art}
      </div>
      <div className="flex min-w-0 flex-col gap-[14px]">
        <div className="flex flex-col gap-[4px]">
          <h3 className="m-0 text-heading-sm font-semibold tracking-[-0.02em] text-ink">{title}</h3>
          <p className="value m-0 text-small text-prose">{facts}</p>
        </div>
        <ul className="m-0 flex max-w-none list-none flex-col gap-[8px] p-0">
          {points.map((point, index) => (
            <li key={point} className="flex max-w-none items-start gap-[10px] text-body text-ink">
              <Check index={index} />
              <span>{point}</span>
            </li>
          ))}
        </ul>
        <a
          href={href}
          rel="noopener"
          onClick={onClick}
          className="press group mt-[4px] inline-flex w-full items-center justify-center gap-[10px] rounded-nav bg-ink px-[22px] py-[14px] text-body font-semibold text-on-ink hover:bg-ink-hover sm:w-auto sm:self-start"
        >
          <DownloadIcon className="h-[18px] w-[18px] transition-transform duration-[var(--dur-fast)] group-hover:translate-y-[2px]" />
          {action}
        </a>
        {aside}
      </div>
    </div>
  )
}

/** A further way, as a tile on a tint: icon, name, one sentence, its action at the foot. */
function OtherWay({ icon, shape, title, children, action }: { icon: ReactNode; shape: ShapeName; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <li className="group hover-still flex max-w-none flex-col gap-[8px] rounded-card bg-panel-soft p-[16px] text-ink transition-colors duration-200 hover:bg-panel-mid">
      <TouchMark shape={shape} size={40} tint="bg-canvas">
        {icon}
      </TouchMark>
      <span className="text-body font-semibold">{title}</span>
      <span className="text-small leading-[1.5] text-prose">{children}</span>
      {action ? <span className="mt-auto pt-[6px]">{action}</span> : null}
    </li>
  )
}

const SMALL_ACTION =
  'press inline-flex items-center gap-[8px] rounded-nav bg-canvas px-[14px] py-[8px] text-small font-semibold text-ink hover:bg-ink hover:text-on-ink'

type Platform = 'windows' | 'android'
const STEP_SHAPES: ShapeName[] = ['cookie9', 'clover', 'flower', 'gem']

function DefenderDialog({
  open,
  downloadUrl,
  portable,
  onClose,
}: {
  open: boolean
  downloadUrl: string
  /** The portable build: nothing is installed, the file starts as it is. */
  portable: boolean
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  if (!open) return null

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose()
      }}
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(580px,calc(100vw-32px))] overflow-y-auto rounded-[20px] shadow-2xl overflow-hidden bg-raised p-0 text-prose backdrop:bg-ink/60 backdrop:backdrop-blur-[3px] ring-1 ring-rule/40"
    >
      <div className="flex flex-col gap-[20px] p-[24px] sm:p-[32px]">
        <div className="flex items-start justify-between gap-[16px]">
          <h3 className="m-0 text-subheading font-semibold text-ink">
            Warum Windows warnt
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schliessen"
            className="press -mr-[8px] -mt-[4px] flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-pill text-muted hover:bg-panel-soft hover:text-ink"
          >
            <svg viewBox="0 0 16 16" className="h-[16px] w-[16px]" fill="none" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* What Windows will say, quoted — in the page's own face. It was a
            box in Windows blue, a colour this palette does not have. */}
        <figure className="m-0 flex flex-col gap-[4px] rounded-card bg-panel-soft p-[16px]">
          <blockquote className="m-0 text-body font-semibold text-ink">„Der Computer wurde durch Windows geschützt“</blockquote>
          <figcaption className="text-small text-prose">
            Microsoft Defender SmartScreen hat den Start einer unbekannten App verhindert.
          </figcaption>
        </figure>

        <p className="m-0 text-small leading-[1.55] text-prose">
          Die Warnung sagt nichts über den Inhalt der Datei. Windows kennt den Herausgeber nicht, weil die Datei nicht
          signiert ist — eine Signatur setzt ein kostenpflichtiges Zertifikat voraus. Neue, selten geladene Programme
          stuft SmartScreen deshalb vorsorglich als „unbekannt“ ein.
        </p>

        <div className="flex flex-col gap-[8px] border-t border-line pt-[12px]">
          <p className="m-0 text-small font-semibold text-ink">{portable ? 'So starten Sie Sondra' : 'So starten Sie die Installation'}</p>
          <ol className="m-0 list-decimal space-y-[4px] pl-[20px] text-small text-prose">
            <li>
              Im blauen Fenster auf <strong className="font-semibold text-ink">„Weitere Informationen“</strong> klicken.
            </li>
            <li>
              Danach unten rechts auf <strong className="font-semibold text-ink">„Trotzdem ausführen“</strong>.
            </li>
          </ol>
          <p className="m-0 text-small leading-[1.55] text-muted">
            Ist die intelligente App-Steuerung eingeschaltet, blockiert Windows unsignierte Programme ganz.
            {MICROSOFT_STORE ? (
              <>
                {' '}
                Dann installieren Sie Sondra über den{' '}
                <a href={MICROSOFT_STORE} target="_blank" rel="noreferrer" className="text-ink underline underline-offset-2">
                  Microsoft Store
                </a>
                .
              </>
            ) : null}
          </p>
        </div>

        <div className="mt-[8px] flex flex-wrap items-center gap-[12px]">
          <a
            href={downloadUrl}
            onClick={() => {
              setTimeout(onClose, 100)
            }}
            className="press inline-flex items-center gap-[8px] rounded-nav bg-ink px-[20px] py-[12px] text-body font-semibold text-on-ink hover:bg-ink-hover"
          >
            <DownloadIcon />
            {portable ? 'Portable laden' : 'Setup laden'}
          </a>
          <button
            type="button"
            onClick={onClose}
            className="press rounded-nav px-[16px] py-[12px] text-body text-ink ring-1 ring-inset ring-rule hover:bg-panel-soft"
          >
            Abbrechen
          </button>
        </div>
      </div>
    </dialog>
  )
}

export const OPEN_GET_APP_EVENT = 'sondra:get-app'

export function openGetAppDialog() {
  window.dispatchEvent(new Event(OPEN_GET_APP_EVENT))
}

export function GetAppButton() {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [defender, setDefender] = useState<{ url: string; portable: boolean } | null>(null)
  // The device in hand comes first; the other is one click away.
  const [platform, setPlatform] = useState<Platform>(ON_ANDROID ? 'android' : 'windows')
  const browser = useBrowserInstall()
  /** Windows on Arm gets its own build as the main offer, the other one as a row. */
  const [arm, setArm] = useState(false)
  useEffect(() => {
    void onWindowsArm().then(setArm)
  }, [])

  useEffect(() => {
    const onOpen = () => setOpen(true)
    window.addEventListener(OPEN_GET_APP_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_GET_APP_EVENT, onOpen)
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  if (IN_DESKTOP_APP || IN_ANDROID_APP) return null

  const close = () => {
    setOpen(false)
    triggerRef.current?.focus()
  }
  const setup = arm ? WINDOWS_SETUP_ARM64 : WINDOWS_SETUP
  const otherSetup = arm ? WINDOWS_SETUP : WINDOWS_SETUP_ARM64
  const platforms: { id: Platform; label: string; icon: ReactNode }[] = [
    { id: 'windows', label: 'Windows', icon: <WindowIcon className="h-[13px] w-[13px]" /> },
    { id: 'android', label: 'Android', icon: <PhoneIcon className="h-[13px] w-[13px]" /> },
  ]
  if (ON_ANDROID) platforms.reverse()

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="press flex shrink-0 items-center gap-[8px] rounded-nav bg-panel-soft px-[12px] py-[8px] text-small text-ink hover:bg-panel-mid"
      >
        <DownloadIcon />
        {/* Below a desk the label shortens, the button stays; on the
            narrowest phone only the arrow is seen, the name is still read out. */}
        <span className="hidden lg:inline">App herunterladen</span>
        <span className="lg:hidden max-[359px]:sr-only">App</span>
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby="get-app-title"
        onClose={close}
        onClick={(event) => {
          // A click on the backdrop lands on the dialog element itself.
          if (event.target === dialogRef.current) close()
        }}
        className="m-auto max-h-[calc(100dvh-32px)] w-[min(980px,calc(100vw-32px))] overflow-y-auto overscroll-contain rounded-[20px] bg-raised p-0 text-prose shadow-2xl ring-1 ring-rule/40 backdrop:bg-ink/60 backdrop:backdrop-blur-[3px]"
      >
        <div className="flex flex-col gap-[22px] p-[20px] sm:p-[32px]">
          <div className="flex items-start justify-between gap-[16px]">
            <div className="flex items-center gap-[16px]">
              <span className="relative grid shrink-0 place-items-center" data-get-app-head>
                <ShapeArt shapes={['cookie9', 'flower', 'squircle']} className="size-[60px] sm:size-[76px]" />
                <Mark className="absolute h-[24%] w-[24%] text-on-ink" />
              </span>
              <div className="flex flex-col">
                <h2 id="get-app-title" className="m-0 text-subheading font-semibold text-ink sm:text-heading-sm">
                  Sondra als App
                </h2>
                <p className="text-small text-prose sm:text-body">Alle Werkzeuge im eigenen Fenster, ohne Browser drumherum.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Schliessen"
              className="press -mr-[8px] -mt-[4px] flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-pill text-prose hover:bg-panel-soft hover:text-ink"
            >
              <svg viewBox="0 0 16 16" className="h-[16px] w-[16px]" fill="none" aria-hidden>
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <div role="tablist" aria-label="Gerät" className="flex gap-[6px]">
            {platforms.map((entry) => {
              const on = platform === entry.id
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="tab"
                  id={`get-app-tab-${entry.id}`}
                  aria-selected={on}
                  aria-controls="get-app-ways"
                  onClick={() => setPlatform(entry.id)}
                  className={`press inline-flex items-center gap-[8px] rounded-pill py-[6px] pl-[6px] pr-[14px] text-small font-semibold transition-colors ${
                    on ? 'bg-ink text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'
                  }`}
                >
                  <ShapeMark shape={entry.id === 'windows' ? 'cookie9' : 'flower'} tint={on ? 'bg-on-ink' : 'bg-canvas'} className="size-[26px]">
                    <span className="text-ink">{entry.icon}</span>
                  </ShapeMark>
                  {entry.label}
                </button>
              )
            })}
          </div>

          <div id="get-app-ways" role="tabpanel" aria-labelledby={`get-app-tab-${platform}`} className="flex flex-col gap-[24px]">
            {platform === 'windows' ? (
              <>
                <MainWay
                  art={<DeviceArt platform="windows" />}
                  title="Sondra für Windows"
                  facts={arm ? 'Setup · .exe · Arm64 · Windows 10 und 11' : 'Setup · .exe · 130 MB · Windows 10 und 11'}
                  points={[
                    'Videoportale in voller Auflösung, mit yt-dlp auf diesem Rechner',
                    'Öffnet Filme und Musik direkt aus dem Explorer',
                    'Aktualisiert sich selbst',
                  ]}
                  href={setup}
                  onClick={(event) => {
                    event.preventDefault()
                    setDefender({ url: setup, portable: false })
                  }}
                  action="Für Windows herunterladen"
                  aside={
                    MICROSOFT_STORE ? (
                      <a
                        href={MICROSOFT_STORE}
                        target="_blank"
                        rel="noopener"
                        onClick={() => setTimeout(close, 0)}
                        className="press inline-flex items-center gap-[8px] self-start rounded-nav text-small font-medium text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink"
                      >
                        <StoreIcon className="h-[16px] w-[16px]" />
                        Lieber aus dem Microsoft Store — ohne Warnung von Windows
                      </a>
                    ) : (
                      <p className="m-0 text-small text-prose">Microsoft Store: bald verfügbar</p>
                    )
                  }
                />

                <section aria-labelledby="get-app-other" className="flex flex-col gap-[10px]">
                  <h3 id="get-app-other" className="m-0 flex items-center gap-[8px] text-body font-semibold text-ink">
                    <ShapeMark shape="clover" tint="bg-ink" className="size-[12px]" />
                    Andere Wege
                  </h3>
                  <ul className="m-0 grid max-w-none list-none grid-cols-1 gap-[8px] p-0 sm:grid-cols-3">
                    {/* The website as an app: no setup at all, and the one way
                        that works with Smart App Control while the setup is
                        unsigned. */}
                    <OtherWay
                      shape="cookie9"
                      icon={<WindowIcon className="h-[18px] w-[18px]" />}
                      title="Website als App"
                      action={
                        browser.available && !browser.installed ? (
                          <button type="button" onClick={() => void browser.install().then((done) => done && close())} className={SMALL_ACTION}>
                            Installieren
                          </button>
                        ) : undefined
                      }
                    >
                      {browser.installed
                        ? 'Ist installiert — Sondra steht im Startmenü.'
                        : browser.available
                          ? 'Ohne Setup, aus Edge oder Chrome. Läuft auch mit der intelligenten App-Steuerung.'
                          : 'In Edge oder Chrome: Menü ⋯ → Apps → „Sondra installieren“.'}
                    </OtherWay>
                    {/* One .exe, nothing installed, its data in „Sondra-Daten“
                        beside it — for a USB stick or a computer without rights
                        to install. */}
                    <OtherWay
                      shape="clover"
                      icon={<StickIcon className="h-[18px] w-[18px]" />}
                      title="Portabel"
                      action={
                        <a
                          href={arm ? WINDOWS_PORTABLE_ARM64 : WINDOWS_PORTABLE}
                          rel="noopener"
                          onClick={(event) => {
                            event.preventDefault()
                            setDefender({ url: arm ? WINDOWS_PORTABLE_ARM64 : WINDOWS_PORTABLE, portable: true })
                          }}
                          className={SMALL_ACTION}
                        >
                          <DownloadIcon />
                          Herunterladen
                        </a>
                      }
                    >
                      Eine .exe ohne Installation, auch vom USB-Stick. Die Daten liegen daneben in „Sondra-Daten“.
                    </OtherWay>
                    <OtherWay
                      shape="flower"
                      icon={<SetupIcon className="h-[18px] w-[18px]" />}
                      title={arm ? 'Für Intel und AMD' : 'Für Arm-Prozessoren'}
                      action={
                        <a
                          href={otherSetup}
                          rel="noopener"
                          onClick={(event) => {
                            event.preventDefault()
                            setDefender({ url: otherSetup, portable: false })
                          }}
                          className={SMALL_ACTION}
                        >
                          <DownloadIcon />
                          Herunterladen
                        </a>
                      }
                    >
                      {arm ? 'Das Setup für Rechner mit Intel- oder AMD-Prozessor.' : 'Das Setup für Rechner mit Snapdragon oder einem anderen Arm-Prozessor.'}
                    </OtherWay>
                  </ul>
                </section>

                <p className="m-0 max-w-[80ch] border-t border-line pt-[14px] text-small leading-[1.5] text-prose">
                  Setup und portable Fassung sind noch nicht signiert: Windows warnt beim ersten Start — „Weitere
                  Informationen“, dann „Trotzdem ausführen“. Mit der intelligenten App-Steuerung starten sie gar nicht; dann
                  den Store oder die Website als App nehmen.
                </p>
              </>
            ) : (
              <>
                <MainWay
                  art={<DeviceArt platform="android" />}
                  title="Sondra für Android"
                  facts="APK · ab Android 7"
                  points={[
                    'Lädt Videoportale direkt aufs Telefon, in voller Auflösung',
                    'Merkliste, Lesen und Ordner kommen über Google Drive mit',
                    'Neue Fassungen meldet und installiert die App selbst',
                  ]}
                  href={ANDROID_APK}
                  onClick={() => setTimeout(close, 100)}
                  action={ON_ANDROID ? 'Für Android herunterladen' : 'APK herunterladen'}
                />

                <section aria-labelledby="get-app-steps" className="flex flex-col gap-[10px]">
                  <h3 id="get-app-steps" className="m-0 flex items-center gap-[8px] text-body font-semibold text-ink">
                    <ShapeMark shape="cookie9" tint="bg-ink" className="size-[12px]" />
                    So installieren Sie sie
                  </h3>
                  <ol className="m-0 grid max-w-none list-none grid-cols-1 gap-[8px] p-0 sm:grid-cols-2 lg:grid-cols-4">
                    {[
                      ...(ON_ANDROID ? [] : [<>Auf dem Telefon <span className="value text-ink">sondra.lizge.ch</span> öffnen und hier „Android“ wählen.</>]),
                      <>
                        Bleibt der Download bei 100 % stehen: in Chromes Meldung oder unter „Downloads“ auf{' '}
                        <strong className="font-semibold text-ink">„Trotzdem herunterladen“</strong> tippen.
                      </>,
                      <>Die heruntergeladene Datei öffnen.</>,
                      <>Android fragt einmal, ob der Browser Apps installieren darf — erlauben.</>,
                    ].map((step, index) => (
                      <li key={index} className="flex max-w-none flex-col gap-[8px] rounded-card bg-panel-soft p-[16px]">
                        <ShapeMark shape={STEP_SHAPES[index % STEP_SHAPES.length]} tint="bg-ink" className="size-[32px]">
                          <span className="value text-small font-semibold text-on-ink">{index + 1}</span>
                        </ShapeMark>
                        <span className="text-small leading-[1.5] text-prose">{step}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              </>
            )}
          </div>
        </div>
      </dialog>

      <DefenderDialog
        open={Boolean(defender)}
        downloadUrl={defender?.url ?? ''}
        portable={defender?.portable ?? false}
        onClose={() => setDefender(null)}
      />
    </>
  )
}
