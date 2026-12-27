/**
 * The working surface: tool switcher, the tool, and the machine readout folded
 * away underneath it.
 */

import { useEffect, useRef, useState, type CSSProperties } from 'react'

import { ErrorBoundary } from './ErrorBoundary'
import { detectCapabilities, hasWebGpuAdapter, suggestedThreads } from '../lib/capabilities'
import { onServiceConnection, serviceConnection, type ServiceConnection } from '../lib/serviceState'
import { ffmpegBoot, loadFfmpeg, onFfmpegBoot, onFfmpegStatus, type FfmpegBoot, type FfmpegStatus } from '../lib/ffmpegClient'
import { formatBytes } from '../lib/format'
import type { ResolvedTheme } from '../lib/theme'
import { FETCH_LIGHT } from '../lib/desktop'
import { usePlans } from '../lib/downloadPlan'
import { later } from '../lib/later'
import { useSession, type PanelId } from '../state/store'
/*
 * Each tool is its own chunk, fetched when it is opened. The start screen used
 * to wait for all eleven — some 620 KB of script, parsed before the first
 * tile could be drawn. Once the page has settled the rest come down in the
 * background, so opening a tool later does not wait on the network either.
 */
const FolderPanel = later(() => import('./panels/FolderPanel').then((m) => m.FolderPanel))
const SafePanel = later(() => import('./panels/SafePanel').then((m) => m.SafePanel))
const DevicesPanel = later(() => import('./panels/DevicesPanel').then((m) => m.DevicesPanel))
const DownloaderPanel = later<{ hidden?: boolean }>(() => import('./panels/DownloaderPanel').then((m) => m.DownloaderPanel))
const MerklistePanel = later(() => import('./panels/MerklistePanel').then((m) => m.MerklistePanel))
const CalendarPanel = later(() => import('./panels/CalendarPanel').then((m) => m.CalendarPanel))
const LesenPanel = later(() => import('./panels/LesenPanel').then((m) => m.LesenPanel))
const GalleryPanel = later(() => import('./panels/GalleryPanel').then((m) => m.GalleryPanel))
const ConverterPanel = later(() => import('./panels/ConverterPanel').then((m) => m.ConverterPanel))
const AudioEditorPanel = later(() => import('./panels/AudioEditorPanel').then((m) => m.AudioEditorPanel))
const VideoPanel = later(() => import('./panels/VideoPanel').then((m) => m.VideoPanel))
const ImagePanel = later(() => import('./panels/ImagePanel').then((m) => m.ImagePanel))
const StemsPanel = later(() => import('./panels/StemsPanel').then((m) => m.StemsPanel))
const NormalizePanel = later(() => import('./panels/NormalizePanel').then((m) => m.NormalizePanel))
const SamplerPanel = later(() => import('./panels/SamplerPanel').then((m) => m.SamplerPanel))
const HarmonyPanel = later(() => import('./panels/HarmonyPanel').then((m) => m.HarmonyPanel))
const MicPanel = later(() => import('./panels/MicPanel').then((m) => m.MicPanel))
const SubtitlesPanel = later(() => import('./panels/SubtitlesPanel').then((m) => m.SubtitlesPanel))
const ScreenPanel = later(() => import('./panels/ScreenPanel').then((m) => m.ScreenPanel))
const PhoneMirrorPanel = later(() => import('./panels/PhoneMirrorPanel').then((m) => m.PhoneMirrorPanel))
const MixPanel = later(() => import('./panels/MixPanel').then((m) => m.MixPanel))
const PlayerPanel = later<{ hidden?: boolean }>(() => import('./panels/PlayerPanel').then((m) => m.PlayerPanel))

const TOOLS = [
  FolderPanel,
  SafePanel,
  DevicesPanel,
  DownloaderPanel,
  MerklistePanel,
  CalendarPanel,
  LesenPanel,
  GalleryPanel,
  ConverterPanel,
  AudioEditorPanel,
  VideoPanel,
  ImagePanel,
  StemsPanel,
  NormalizePanel,
  SamplerPanel,
  HarmonyPanel,
  MicPanel,
  SubtitlesPanel,
  ScreenPanel,
  MixPanel,
  PlayerPanel,
]

/** Fetches every tool's chunk once the page is idle — not on a phone (`FETCH_LIGHT`). */
function usePrefetchTools() {
  useEffect(() => {
    if (FETCH_LIGHT) return
    // Not the phone mirror, which is missing from the list on purpose: it is the
    // one tool with a large library of its own (USB, ADB, a video decoder), used
    // rarely and on one kind of desktop.
    const load = () => TOOLS.forEach((tool) => tool.ahead())
    let idle: number | null = null
    const timer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(load, { timeout: 4000 })
      else load()
    }, 1500)
    return () => {
      window.clearTimeout(timer)
      if (idle !== null) window.cancelIdleCallback(idle)
    }
  }, [])
}

/** What stands in a tool's place for the moment its chunk is on its way. */
function ToolLoading() {
  return <Loading>Werkzeug wird geladen …</Loading>
}
import { FileDrop } from './FileDrop'
import { Home } from './Home'
import { FamilySwitch } from './FamilySwitch'
import { RestoreOffer } from './RestoreOffer'
import { PANELS } from './panelMeta'
import { ToolHead } from './PageHead'
import { Loading, ShapeMark } from './ShapeArt'
import { VaultGate } from './VaultGate'
import { Button } from './ui/primitives'

/* -------------------------------------------------------------------------- */
/* Machine readout                                                             */
/* -------------------------------------------------------------------------- */

/**
 * What this browser can do, and what the app has been doing.
 *
 * Both of these used to be full-width cards sitting under every tool on every
 * screen — a permanent reference table and an empty log, between the work and
 * the bottom of the page. Neither is needed while working and both are needed
 * when something goes wrong, which is the definition of a disclosure.
 */
function MachineRow() {
  const [open, setOpen] = useState<'system' | 'log' | null>(null)
  const [webgpu, setWebgpu] = useState<boolean | null>(null)
  const [service, setService] = useState<ServiceConnection>(serviceConnection)
  const [ffmpeg, setFfmpeg] = useState<FfmpegStatus>({ loaded: false, multiThreaded: false, threads: 1 })
  const [boot, setBoot] = useState<FfmpegBoot>(ffmpegBoot)
  const logs = useSession((state) => state.logs)
  const clearLogs = useSession((state) => state.clearLogs)
  const caps = detectCapabilities()

  useEffect(() => {
    void hasWebGpuAdapter().then(setWebgpu)
  }, [])
  // The core can be loaded from any panel, so the row listens rather than polls.
  useEffect(() => onFfmpegStatus(setFfmpeg), [])
  // Thirty megabytes: the row says how far they are, and when they did not come.
  useEffect(() => onFfmpegBoot(setBoot), [])
  // Same for the extraction service: answered here, on every tab, rather than
  // only inside the panel that happens to own the connection.
  useEffect(() => onServiceConnection(setService), [])

  const entries = [
    {
      label: 'Mehrkern-Rechnen',
      value: ffmpeg.native ? 'nativ aktiv' : caps.crossOriginIsolated ? 'aktiv' : 'aus',
      note: ffmpeg.native
        ? `Natives FFmpeg nutzt alle ${caps.cores} Kerne direkt`
        : caps.crossOriginIsolated
          ? `FFmpeg darf ${suggestedThreads(caps)} von ${caps.cores} Kernen nutzen`
          : 'FFmpeg läuft auf einem Kern und ist damit langsamer',
    },
    {
      label: 'Grafikkarte',
      value: webgpu === null ? 'wird geprüft' : webgpu ? 'nutzbar' : 'nicht nutzbar',
      note: 'Beschleunigt das Trennen von Spuren',
    },
    {
      label: 'Direkt speichern',
      value: caps.fileSystemAccess ? 'möglich' : 'nicht möglich',
      note: caps.fileSystemAccess
        ? 'Große Downloads gehen direkt auf die Festplatte'
        : 'Downloads laufen erst durch den Arbeitsspeicher',
    },
    {
      label: 'Dienst für Portale',
      value: service.info ? 'verbunden' : service.searching ? 'wird gesucht' : 'aus',
      note: service.info
        ? `${(service.endpoint ?? '').replace(/^https?:\/\//, '').replace(/\/$/, '')} · ${
            service.info.services.includes('youtube') ? 'YouTube geht' : 'ohne YouTube'
          }`
        : service.searching
          ? 'wartet auf eine Instanz auf diesem Rechner'
          : 'nur für YouTube und ähnliche Portale nötig',
    },
    {
      label: 'FFmpeg',
      value: ffmpeg.native
        ? 'Nativ (Windows-App)'
        : ffmpeg.loaded
          ? ffmpeg.multiThreaded
            ? 'WebAssembly (mehrfädig)'
            : 'WebAssembly (einfädig)'
          : 'WebAssembly (noch nicht geladen)',
      note: ffmpeg.native
        ? `Natives System-FFmpeg (${ffmpeg.nativePath ? ffmpeg.nativePath.split(/[\\/]/).pop() : 'ffmpeg.exe'}) · ${caps.cores} Kerne${
            ffmpeg.loaded
              ? ` · WebAssembly (${ffmpeg.multiThreaded ? `${ffmpeg.threads} Threads` : 'einfädig'}) als Rückfall bereit`
              : ''
          }`
        : ffmpeg.loaded
          ? ffmpeg.multiThreaded
            ? `WebAssembly im Browser · mehrfädig, ${ffmpeg.threads} Threads`
            : 'WebAssembly im Browser · einfädig (1 Thread)'
          : 'WebAssembly im Browser · wird beim ersten Umwandeln geholt',
    },
  ]

  const ffmpegBarText = ffmpeg.native
    ? `FFmpeg: Nativ (${ffmpeg.nativePath ? ffmpeg.nativePath.split(/[\\/]/).pop() : 'System'})`
    : ffmpeg.loaded
      ? ffmpeg.multiThreaded
        ? `FFmpeg: WebAssembly (mehrfädig · ${ffmpeg.threads} Threads)`
        : 'FFmpeg: WebAssembly (einfädig)'
      : boot.state === 'loading'
        ? `FFmpeg wird geladen${boot.receivedBytes > 0 ? ` · ${formatBytes(boot.receivedBytes)}${boot.totalBytes ? ` von ${formatBytes(boot.totalBytes)}` : ''}` : ''} …`
        : boot.state === 'error'
          ? 'FFmpeg liess sich nicht laden'
          : 'FFmpeg: WebAssembly (Bereitschaft)'

  const tab = (id: 'system' | 'log', label: string, count?: number) => (
    <button
      type="button"
      onClick={() => setOpen((value) => (value === id ? null : id))}
      aria-expanded={open === id}
      className={`press flex items-center gap-[8px] rounded-pill px-[12px] py-[6px] text-small ${
        open === id ? 'bg-ink text-on-ink' : 'text-muted hover:bg-panel-soft hover:text-ink'
      }`}
    >
      {label}
      {count ? (
        <span
          className={`value rounded-pill px-[8px] text-micro ${
            open === id ? 'bg-on-ink/20' : 'bg-panel-mid text-ink'
          }`}
        >
          {count}
        </span>
      ) : null}
    </button>
  )

  return (
    <div className="mt-[4px]">
      <div className="flex flex-wrap items-center gap-[8px] border-t border-line pt-[12px]">
        <span className="mr-[4px] flex items-center gap-[8px] text-small text-muted">
          <ShapeMark shape="cookie7" tint="bg-panel-strong" />
          Unter der Haube
        </span>
        {tab('system', 'Dieses Gerät')}
        {tab('log', 'Protokoll', logs.length)}
        <span className="ml-auto text-small text-muted" title={boot.state === 'error' ? (boot.error ?? undefined) : undefined} data-ffmpeg-row>
          {ffmpegBarText}
        </span>
        {!ffmpeg.loaded && !ffmpeg.native && boot.state !== 'loading' ? (
          // What went wrong stands in the row beside it (`boot`).
          <Button size="sm" variant="ghost" onClick={() => void loadFfmpeg().catch(() => undefined)}>
            {boot.state === 'error' ? 'Erneut versuchen' : 'FFmpeg jetzt laden'}
          </Button>
        ) : null}
      </div>

      {open === 'system' ? (
        <dl className="rise mt-[12px] grid gap-[16px] rounded-card bg-raised p-[16px] ring-1 ring-inset ring-line sm:grid-cols-2 lg:grid-cols-3">
          {entries.map((entry) => (
            <div key={entry.label} className="flex flex-col gap-[2px]">
              <dt className="text-small font-semibold text-muted">
                {entry.label}
              </dt>
              <dd className="text-body text-ink">{entry.value}</dd>
              <p className="text-small leading-[1.45] text-muted">{entry.note}</p>
            </div>
          ))}
        </dl>
      ) : null}

      {open === 'log' ? (
        <div className="rise mt-[12px] rounded-card bg-raised p-[16px] ring-1 ring-inset ring-line">
          {logs.length === 0 ? (
            <p className="text-small text-muted">Noch keine Einträge.</p>
          ) : (
            <>
              <div className="mb-[12px] flex justify-end">
                <button
                  type="button"
                  onClick={clearLogs}
                  className="press rounded-nav text-small text-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  Leeren
                </button>
              </div>
              <ol className="flex max-h-[260px] flex-col gap-[8px] overflow-y-auto font-mono text-small leading-[1.5]">
                {logs
                  .slice()
                  .reverse()
                  .map((line) => (
                    <li key={line.id} className="flex gap-[12px]">
                      <span className="value shrink-0 text-muted">
                        {new Date(line.at).toLocaleTimeString('de-DE')}
                      </span>
                      <span className="shrink-0 text-ink">{line.scope}</span>
                      <span className={line.level === 'error' ? 'text-ink' : 'text-prose/85'}>
                        {line.message}
                      </span>
                    </li>
                  ))}
              </ol>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Empty states                                                                */
/* -------------------------------------------------------------------------- */

/**
 * What a tool shows before it has anything to work on.
 *
 * Five panels used to answer this question five times over, and each of them
 * twice on the same screen: a drop zone in the middle, a second one in the
 * sidebar, and the library saying "nothing loaded" underneath. Three ways to do
 * one thing, surrounded by settings for material that did not exist.
 */
function NothingLoaded({ panel, label, summary }: { panel: PanelId; label: string; summary: string }) {
  const setPanel = useSession((state) => state.setPanel)

  return (
    <div className="rise flex flex-col gap-[20px]">
      {/* The head of every page (1.3.7): the tool's shapes, its name and what it does. */}
      <ToolHead panel={panel} title={label} line={summary} />
      {/* The whole width: words on the left, the place to drop on the right
          (2.12.2026 — a 560px column in the middle left most of a desk bare). */}
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-[20px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-[40px]">
        <div className="flex flex-col items-start gap-[12px]">
          <p className="text-body leading-[1.55] text-prose">
            Dafür braucht es erst eine Datei. Alles, was Sie hinzufügen, bleibt auf diesem Gerät.
          </p>
          <p className="text-small text-prose">
            Keine Datei zur Hand?{' '}
            <button
              type="button"
              onClick={() => setPanel('downloader')}
              className="press rounded-nav text-ink underline underline-offset-2"
            >
              Über eine Adresse herunterladen
            </button>
          </p>
        </div>

        <div className="w-full">
          <FileDrop />
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */

export function Dashboard({ theme }: { theme: ResolvedTheme }) {
  usePrefetchTools()
  const panel = useSession((state) => state.panel)
  const hasAssets = useSession((state) => state.assets.length > 0)
  const current = PANELS.find((entry) => entry.id === panel)
  // The tabs stand in a row, so a tool to the right of the last one comes in
  // from the right, and one to the left from the left. Settled while
  // rendering: the entrance starts with this very render.
  const travel = useRef({ panel, from: 0 })
  if (travel.current.panel !== panel) {
    const before = PANELS.findIndex((entry) => entry.id === travel.current.panel)
    const after = PANELS.findIndex((entry) => entry.id === panel)
    travel.current = { panel, from: before < 0 || after < 0 ? 0 : after > before ? 1 : -1 }
  }
  // The player and the downloader stay mounted once opened — a film or a
  // download goes on behind another tool — but not before: mounted from the
  // start they parsed 800 KB of script on every visit, the player with
  // hls.js, for a page that only showed the start screen.
  const [opened, setOpened] = useState(() => new Set([panel]))
  useEffect(() => {
    setOpened((seen) => (seen.has(panel) ? seen : new Set(seen).add(panel)))
  }, [panel])
  // A planned download starts behind any tool (1.3.10), and stays once it began.
  const planned = usePlans((state) => state.start !== null)
  useEffect(() => {
    if (planned) setOpened((seen) => (seen.has('downloader') ? seen : new Set(seen).add('downloader')))
  }, [planned])
  const keepDownloader = opened.has('downloader') || panel === 'downloader'
  const keepPlayer = opened.has('player') || panel === 'player'

  // The start screen and the downloader never wait for a file: one is the menu
  // and the other is how files arrive. The three editors open on their own
  // drop zone, which is a better empty state than a generic one.
  const ready =
    hasAssets ||
    panel === 'start' ||
    panel === 'folder' ||
    panel === 'devices' ||
    panel === 'downloader' ||
    panel === 'merkliste' ||
    panel === 'calendar' ||
    panel === 'reader' ||
    panel === 'gallery' ||
    panel === 'safe' ||
    panel === 'video' ||
    panel === 'images' ||
    panel === 'audio' ||
    panel === 'mic' ||
    panel === 'screen' ||
    panel === 'phone' ||
    panel === 'mix' ||
    panel === 'player'

  return (
    <section
      id="studio"
      className="shell flex flex-col gap-[16px] pb-[16px] pt-[24px] sm:pt-[32px]"
      style={{ '--enter-x': `${travel.current.from * 20}px` } as CSSProperties}
    >
      <RestoreOffer />

      {/* Outside the keyed panel: switching between the views of a family
          keeps the switch where it is while the view comes in. */}
      <FamilySwitch />

      {/* Keyed on the panel so every switch replays the entrance rather than
          swapping content in place, which reads as a jump. */}
      {panel === 'player' || panel === 'downloader' ? null : (
        <div key={panel} role="tabpanel" aria-label={current?.label} className="panel-root rise flex min-w-0 flex-col gap-[16px]">
          {!ready ? (
            <NothingLoaded panel={panel} label={current?.label ?? ''} summary={current?.summary ?? ''} />
          ) : (
            <ErrorBoundary panel={panel}>
              <>
                {panel === 'start' ? <Home /> : null}
                {panel === 'folder' ? (
                  <VaultGate area="folder">
                    <FolderPanel waiting={<ToolLoading />} />
                  </VaultGate>
                ) : null}

                {panel === 'merkliste' ? (
                  <VaultGate what="„Serien“">
                    <MerklistePanel waiting={<ToolLoading />} />
                  </VaultGate>
                ) : null}
                {panel === 'calendar' ? (
                  <VaultGate what="Der Kalender">
                    <CalendarPanel waiting={<ToolLoading />} />
                  </VaultGate>
                ) : null}
                {panel === 'reader' ? (
                  <VaultGate what="„Lesen“">
                    <LesenPanel waiting={<ToolLoading />} />
                  </VaultGate>
                ) : null}
                {panel === 'safe' ? <SafePanel waiting={<ToolLoading />} /> : null}
                {panel === 'gallery' ? (
                  <VaultGate area="gallery">
                    <GalleryPanel waiting={<ToolLoading />} />
                  </VaultGate>
                ) : null}
                {panel === 'devices' ? (
                  <VaultGate area="devices">
                    <DevicesPanel waiting={<ToolLoading />} />
                  </VaultGate>
                ) : null}
                {panel === 'converter' ? <ConverterPanel waiting={<ToolLoading />} /> : null}
                {panel === 'audio' ? <AudioEditorPanel waiting={<ToolLoading />} /> : null}
                {panel === 'video' ? <VideoPanel waiting={<ToolLoading />} /> : null}
                {panel === 'images' ? <ImagePanel waiting={<ToolLoading />} /> : null}
                {panel === 'stems' ? <StemsPanel waiting={<ToolLoading />} /> : null}
                {panel === 'normalize' ? <NormalizePanel waiting={<ToolLoading />} /> : null}
                {panel === 'sampler' ? <SamplerPanel waiting={<ToolLoading />} theme={theme} /> : null}
                {panel === 'harmony' ? <HarmonyPanel waiting={<ToolLoading />} /> : null}
                {panel === 'mic' ? <MicPanel waiting={<ToolLoading />} /> : null}
                {panel === 'subtitles' ? <SubtitlesPanel waiting={<ToolLoading />} /> : null}
                {panel === 'screen' ? <ScreenPanel waiting={<ToolLoading />} /> : null}
                {panel === 'mix' ? <MixPanel waiting={<ToolLoading />} /> : null}
                {panel === 'phone' ? (
                  <VaultGate area="phone">
                    <PhoneMirrorPanel waiting={<ToolLoading />} />
                  </VaultGate>
                ) : null}
              </>
            </ErrorBoundary>
          )}
        </div>
      )}

      {/* The downloader lives outside the tool panels list: it has a floating minibar
          when another tool is open so downloads continue uninterrupted. */}
      <div
        role={panel === 'downloader' ? 'tabpanel' : undefined}
        aria-label={panel === 'downloader' ? current?.label : undefined}
        className={panel === 'downloader' ? 'panel-root rise flex min-w-0 flex-col gap-[16px]' : 'contents'}
      >
        {keepDownloader ? (
          <ErrorBoundary panel="downloader">
            <DownloaderPanel hidden={panel !== 'downloader'} />
          </ErrorBoundary>
        ) : null}
      </div>

      {/* The player lives outside the tool panels list: it has a floating minibar
          when another tool is open so playback continues uninterrupted. */}
      <div
        role={panel === 'player' ? 'tabpanel' : undefined}
        aria-label={panel === 'player' ? current?.label : undefined}
        className={panel === 'player' ? 'panel-root rise flex min-w-0 flex-col gap-[16px]' : 'contents'}
      >
        {keepPlayer ? (
          <ErrorBoundary panel="player">
            <PlayerPanel hidden={panel !== 'player'} />
          </ErrorBoundary>
        ) : null}
      </div>

      <MachineRow />
    </section>
  )
}
