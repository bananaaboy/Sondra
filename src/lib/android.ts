/**
 * The Android app (`android/`), as far as the page is concerned: Sondra in
 * the app's own WebView, and the app's parts a page cannot do itself.
 *
 * The app hands this page — and only https://sondra.lizge.ch — one object,
 * `SondraNative` (androidx.webkit's WebMessageListener). A message is JSON
 * with an `id` and a `type`; the answer comes back with the same `id`. What
 * goes through it:
 *
 *   sign-in  Google's sign-in for Drive, the website's own (`lib/googleDrive.ts`),
 *            opened by the app in the browser — Google refuses it in a
 *            WebView — and its answer handed back here; the code is
 *            exchanged by the website's function, as on the website
 *   opened   films and songs shared with Sondra or opened with it, as
 *            addresses on this site the app serves once
 *   save     a file into Downloads/Sondra, in pieces (a WebView cannot save
 *            a `blob:` address)
 *   theme    the theme the page shows, for the system bars
 *   ytdlp    downloading as the Windows app does: yt-dlp on the phone
 *            (`YtDlp.java`) — what is behind an address, a download with its
 *            progress as `ytdlp` events, cancelling
 *   update   in-app auto updater for Android APK releases
 *   wake-lock keeps the screen illuminated during playback and downloads
 *   quellen  extensions written for Mihon, run by the app (`lib/quellen.ts`):
 *            stores, extensions, browsing a source, chapters into
 *            Download/Sondra/Lesen, with `quellen-job` events
 */

import type { OpenedFile, UpdateState } from './desktop'

interface NativePort {
  postMessage(message: string): void
  onmessage: ((event: { data: string }) => void) | null
}

declare global {
  interface Window {
    SondraNative?: NativePort
  }
}

type Answer = Record<string, unknown>

const port: NativePort | null = typeof window !== 'undefined' ? (window.SondraNative ?? null) : null
const waiting = new Map<string, (answer: unknown) => void>()
const openedListeners = new Set<() => void>()
const signInListeners = new Set<(closed: boolean) => void>()
const updateListeners = new Set<(state: UpdateState) => void>()
const ytdlpListeners = new Set<(event: YtdlpEvent) => void>()
const quellenListeners = new Set<(job: unknown) => void>()
const quellenDriveListeners = new Set<() => void>()
let ids = 0

if (port) {
  port.onmessage = (event) => {
    let message: { id?: string; answer?: unknown; event?: string; state?: UpdateState }
    try {
      message = JSON.parse(String(event.data))
    } catch {
      return
    }
    if (message.event === 'opened') {
      for (const listener of openedListeners) listener()
      return
    }
    if (message.event === 'sign-in' || message.event === 'sign-in-closed') {
      for (const listener of signInListeners) listener(message.event === 'sign-in-closed')
      return
    }
    if (message.event === 'ytdlp') {
      for (const listener of ytdlpListeners) listener(message as unknown as YtdlpEvent)
      return
    }
    if (message.event === 'quellen-job') {
      for (const listener of quellenListeners) listener((message as { job?: unknown }).job)
      return
    }
    // 1.2.18: a chapter on its way to Drive wants the page's Drive access (`drive-token`).
    if (message.event === 'quellen-drive') {
      for (const listener of quellenDriveListeners) listener()
      return
    }
    // 1.2.22: where the page must leave room (cutout, rounded corners, gesture edges), in CSS pixels.
    if (message.event === 'insets') {
      applyEdges(message as unknown as Edges)
      return
    }
    if (message.event === 'update' && message.state) {
      for (const listener of updateListeners) listener(message.state)
      return
    }
    const done = message.id ? waiting.get(message.id) : undefined
    if (!done) return
    waiting.delete(message.id!)
    done(message.answer)
  }
}

/** What the page keeps clear at each side, as the app measured it (`MainActivity.noteEdges`). */
interface Edges {
  top?: number
  right?: number
  bottom?: number
  left?: number
}

/** The edges as CSS variables (`--app-edge-*`), read by `--edge-*` in theme.css. */
function applyEdges(edges: Edges) {
  if (typeof document === 'undefined') return
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const value = Number(edges[side])
    document.documentElement.style.setProperty(`--app-edge-${side}`, `${Number.isFinite(value) && value > 0 ? Math.min(value, 120) : 0}px`)
  }
}

/** A message the app needs no answer to (`theme`, `haptic`): sent and forgotten. Nothing outside the app. */
export function sendToApp(message: Record<string, unknown>): void {
  port?.postMessage(JSON.stringify(message))
}

function ask<T>(type: string, fields: Record<string, unknown> = {}): Promise<T> {
  if (!port) return Promise.reject(new Error('Keine Android-App'))
  const id = `m${(ids += 1)}`
  return new Promise<T>((resolve) => {
    waiting.set(id, (answer) => resolve(answer as T))
    port.postMessage(JSON.stringify({ id, type, ...fields }))
  })
}

/** Pieces of a saved file: small enough for one message, big enough to be quick. */
const SAVE_PIECE = 1024 * 1024

function base64(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  }
  return btoa(text)
}

/** What yt-dlp on the phone found behind an address. */
export interface YtdlpInfo {
  title: string
  uploader: string
  /** Seconds; 0 when unknown. */
  duration: number
  thumbnail: string
  extractor: string
  /** Whether there is a picture at all (a song on SoundCloud has none). */
  video: boolean
  /** The heights the video comes in, highest first. */
  heights: number[]
  /** A playlist: its titles, each with an address of its own (1.3.16); then nothing else but `title` is there. */
  entries?: { url: string; title: string }[]
}

/** How a download on the phone goes. */
export interface YtdlpEvent {
  job: string
  status: 'running' | 'done' | 'error' | 'cancelled'
  /** What is being downloaded, as the app was told. */
  title?: string
  progress?: number
  /** Seconds left, -1 when unknown. */
  eta?: number
  name?: string
  savedPath?: string
  bytes?: number
  /** Where the page may fetch the finished file once, when it asked for that (`offer`). */
  offeredUrl?: string
  error?: string
}

/** A file being written into Downloads/Sondra, piece by piece. */
export interface AndroidSave {
  write: (bytes: Uint8Array) => Promise<void>
  /** Resolves with where it went. */
  close: () => Promise<string>
  abort: () => void
}

export interface AndroidBridge {
  /** Opens Google's sign-in in the browser; `rejected` from an app too old for it. */
  openSignIn: (url: string) => Promise<{ ok: boolean; error?: string }>
  /** Google's answer, once it is back in the app: the query of the address it came back with. */
  takeSignIn: () => Promise<string | null>
  /** The answer is there (false), or the browser was closed without one (true). */
  onSignIn: (callback: (closed: boolean) => void) => () => void
  takeOpenedFiles: () => Promise<OpenedFile[]>
  onOpenedFiles: (callback: () => void) => () => void
  /** Into Downloads/Sondra; resolves with where it went. */
  save: (blob: Blob, name: string, mime: string) => Promise<string>
  /** Direct-to-Disk background streaming download (0 MB RAM) */
  downloadDirect: (options: {
    url: string
    filename: string
    mime?: string
    subFolder?: string
  }) => Promise<{ ok: boolean; savedPath?: string; bytesWritten?: number; error?: string }>
  /** Lets multicast in while two devices connect (mDNS for WebRTC); false from an app too old for it. */
  multicast: (on: boolean) => Promise<boolean>
  /** Starts a file in Downloads/Sondra that is written as it arrives, not held whole first. */
  /** `dir`: a folder inside Downloads/Sondra for a file that came in a folder; an app before 1.1.23 saves it flat. */
  openSave: (name: string, mime: string, dir?: string) => Promise<AndroidSave>
  /** Auto-updater methods */
  updateState: () => Promise<UpdateState>
  checkForUpdates: () => Promise<UpdateState>
  downloadUpdate: () => Promise<UpdateState>
  installUpdate: () => Promise<boolean>
  onUpdate: (callback: (state: UpdateState) => void) => () => void
  /** Prevents screen dimming / device standby */
  setPowerSaveBlocker: (active: boolean) => Promise<boolean>
  setOrientation: (orientation: 'portrait' | 'landscape' | 'unspecified') => Promise<boolean>
  /** The reader is open: the system bars go (1.2.21); an older app answers `rejected`, which is ignored. */
  setImmersive: (on: boolean) => Promise<boolean>
  /** 1.2.22: the phone's fingerprint, for the PIN (`lib/vault.ts`). An app before 1.2.22 answers `rejected`. */
  fingerprint: (action: 'state' | 'enroll' | 'open' | 'forget', fields?: { key?: string; wrapped?: string }) => Promise<{ ok: boolean; state?: string; value?: string; error?: string; face?: boolean; finger?: boolean }>
  /** 1.3.13: this device's own key, wrapped by the Android Keystore (`lib/deviceKey.ts`); an older app answers `rejected`. */
  deviceKey: (action: 'wrap' | 'unwrap', value: string) => Promise<{ ok: boolean; value?: string; error?: string }>
  /**
   * yt-dlp on the phone. `null` from an app too old to have it (before 1.1.20),
   * which then downloads the website's way.
   */
  ytdlpInfo: (url: string) => Promise<({ ok: true } & YtdlpInfo) | { ok: false; error: string } | null>
  ytdlpDownload: (options: {
    url: string
    mode: 'video' | 'audio'
    /** Highest height wanted; 0 for the best there is. */
    height: number
    audioFormat: 'm4a' | 'mp3' | 'opus' | 'flac' | 'wav'
    title?: string
    /** The name of the file, instead of the title yt-dlp reads; its ending is the one the file really has. */
    name?: string
    /** Below Downloads/Sondra, „Serie/Staffel 1“. */
    subFolder?: string
    /** false: no copy in Downloads, only `offeredUrl`. */
    keep?: boolean
    /** The page wants to fetch the finished file (`offeredUrl`). */
    offer?: boolean
  }) => Promise<{ ok: boolean; job?: string; error?: string }>
  /** How the downloads of this run of the app stand, or the one named (1.3.16); an event can get lost. */
  ytdlpState: (job?: string) => Promise<YtdlpEvent[]>
  ytdlpCancel: (job: string) => Promise<void>
  onYtdlp: (callback: (event: YtdlpEvent) => void) => () => void
  /** „Quellen“ (`lib/quellen.ts`); an app before 1.2.12 answers `{ ok: false, error: 'rejected' }`. */
  quellen: (action: string, fields?: Record<string, unknown>) => Promise<Record<string, unknown>>
  /** What the widgets on the home screen say (1.3.10, `lib/widgets.ts`); an older app answers `rejected`. */
  widgets: (state: unknown) => Promise<{ ok: boolean; pin?: boolean }>
  /** Asks Android to put a widget on the home screen; Android asks the person. */
  pinWidget: (kind: 'next' | 'new') => Promise<boolean>
  onQuellenJob: (callback: (job: unknown) => void) => () => void
  /** The app asks for a Drive token or folder (1.2.18); an older app never does. */
  onQuellenDrive: (callback: () => void) => () => void
}

/** The app's side of the page, or null on the website and in the Windows app. */
export const ANDROID_BRIDGE: AndroidBridge | null = port
  ? {
      openSignIn: (url) => ask<{ ok: boolean; error?: string }>('sign-in', { url }),
      takeSignIn: () => ask<string | null>('sign-in-result'),
      onSignIn: (callback) => {
        signInListeners.add(callback)
        return () => signInListeners.delete(callback)
      },
      quellen: (action, fields = {}) => ask<Record<string, unknown>>('quellen', { action, ...fields }),
      widgets: (state) => ask<{ ok: boolean; pin?: boolean }>('widgets', { state }),
      pinWidget: (kind) => ask<{ ok: boolean }>('widget-pin', { kind }).then((answer) => answer.ok === true),
      onQuellenJob: (callback) => {
        quellenListeners.add(callback)
        return () => quellenListeners.delete(callback)
      },
      onQuellenDrive: (callback) => {
        quellenDriveListeners.add(callback)
        return () => quellenDriveListeners.delete(callback)
      },
      takeOpenedFiles: () => ask<OpenedFile[]>('opened'),
      onOpenedFiles: (callback) => {
        openedListeners.add(callback)
        return () => openedListeners.delete(callback)
      },
      async save(blob, name, mime) {
        const begun = await ask<Answer>('save-begin', { name, mime })
        if (!begun.ok) throw new Error(String(begun.error ?? 'nicht gespeichert'))
        const handle = begun.handle
        try {
          for (let at = 0; at < blob.size; at += SAVE_PIECE) {
            const piece = new Uint8Array(await blob.slice(at, at + SAVE_PIECE).arrayBuffer())
            const written = await ask<Answer>('save-chunk', { handle, data: base64(piece) })
            if (!written.ok) throw new Error(String(written.error ?? 'nicht gespeichert'))
          }
        } catch (error) {
          port!.postMessage(JSON.stringify({ type: 'save-abort', handle }))
          throw error
        }
        const ended = await ask<Answer>('save-end', { handle })
        if (!ended.ok) throw new Error(String(ended.error ?? 'nicht gespeichert'))
        return String(ended.where ?? '')
      },
      multicast: (on) =>
        ask<Answer>('multicast', { on }).then(
          (answer) => answer.ok === true,
          () => false,
        ),
      async openSave(name, mime, dir) {
        const begun = await ask<Answer>('save-begin', { name, mime, ...(dir ? { dir } : {}) })
        if (!begun.ok) throw new Error(String(begun.error ?? 'nicht gespeichert'))
        const handle = begun.handle
        // Gathered to one piece per message: 64 KB from the network would be sixteen round trips.
        let held: Uint8Array[] = []
        let heldBytes = 0
        const flush = async () => {
          if (!heldBytes) return
          const piece = new Uint8Array(heldBytes)
          let at = 0
          for (const part of held) {
            piece.set(part, at)
            at += part.byteLength
          }
          held = []
          heldBytes = 0
          const written = await ask<Answer>('save-chunk', { handle, data: base64(piece) })
          if (!written.ok) throw new Error(String(written.error ?? 'nicht gespeichert'))
        }
        return {
          async write(bytes) {
            held.push(bytes)
            heldBytes += bytes.byteLength
            if (heldBytes >= SAVE_PIECE) await flush()
          },
          async close() {
            await flush()
            const ended = await ask<Answer>('save-end', { handle })
            if (!ended.ok) throw new Error(String(ended.error ?? 'nicht gespeichert'))
            return String(ended.where ?? 'Downloads/Sondra')
          },
          abort() {
            held = []
            heldBytes = 0
            port!.postMessage(JSON.stringify({ type: 'save-abort', handle }))
          },
        }
      },
      downloadDirect: (options) =>
        ask<{ ok: boolean; savedPath?: string; bytesWritten?: number; error?: string }>('direct-download', options),
      updateState: () => ask<UpdateState>('update-state'),
      checkForUpdates: () => ask<UpdateState>('update-check'),
      downloadUpdate: () => ask<UpdateState>('update-download'),
      installUpdate: () => ask<{ ok: boolean }>('update-install').then((r) => r.ok),
      onUpdate: (callback) => {
        updateListeners.add(callback)
        return () => updateListeners.delete(callback)
      },
      setPowerSaveBlocker: (active) => ask<{ ok: boolean }>('power-save-blocker', { active }).then((r) => r.ok),
      setOrientation: (orientation) => ask<{ ok: boolean }>('fullscreen-orientation', { orientation }).then((r) => r.ok),
      setImmersive: (on) => ask<{ ok: boolean }>('immersive', { on }).then((r) => r.ok),
      fingerprint: (action, fields = {}) => ask<{ ok: boolean; state?: string; value?: string; error?: string; face?: boolean; finger?: boolean }>('fingerprint', { action, ...fields }),
      deviceKey: (action, value) => ask<{ ok: boolean; value?: string; error?: string }>('device-key', { action, value }),
      async ytdlpInfo(url) {
        const answer = await ask<Answer>('ytdlp-info', { url })
        // An app before yt-dlp answers every unknown message „rejected“.
        if (!answer.ok && answer.error === 'rejected') return null
        return answer as unknown as ({ ok: true } & YtdlpInfo) | { ok: false; error: string }
      },
      ytdlpDownload: (options) => ask<{ ok: boolean; job?: string; error?: string }>('ytdlp-download', options),
      ytdlpState: (job) => ask<{ ok: boolean; jobs?: YtdlpEvent[] }>('ytdlp-state', job ? { job } : {}).then((r) => r.jobs ?? []),
      ytdlpCancel: (job) => ask<Answer>('ytdlp-cancel', { job }).then(() => undefined),
      onYtdlp: (callback) => {
        ytdlpListeners.add(callback)
        return () => ytdlpListeners.delete(callback)
      },
    }
  : null

// Provide unified desktop/app bridge for AppUpdate component and power save blocker on Android
if (port && typeof window !== 'undefined' && !window.sondraApp) {
  window.sondraApp = {
    updateState: () => ask<UpdateState>('update-state'),
    checkForUpdates: () => ask<UpdateState>('update-check'),
    // The app fetches the APK itself and opens Android's installer; through
    // the browser, Chrome holds an APK at 99 % until „Trotzdem herunterladen“.
    downloadUpdate: () => ask<UpdateState>('update-download'),
    installUpdate: () => ask<{ ok: boolean }>('update-install').then((r) => r.ok),
    onUpdate: (callback) => {
      updateListeners.add(callback)
      return () => updateListeners.delete(callback)
    },
    setPowerSaveBlocker: (active) => ask<{ ok: boolean }>('power-save-blocker', { active }).then((r) => r.ok),
  }
}

/** Tells the app which theme the page shows, now and whenever it changes. */
function followTheme(): void {
  if (!port || typeof document === 'undefined') return
  const root = document.documentElement
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  let last: boolean | null = null
  const send = () => {
    const chosen = root.getAttribute('data-theme')
    const dark = chosen ? chosen === 'dark' : media.matches
    if (dark === last) return
    last = dark
    port.postMessage(JSON.stringify({ type: 'theme', dark }))
  }
  send()
  new MutationObserver(send).observe(root, { attributes: true, attributeFilter: ['data-theme'] })
  media.addEventListener('change', send)
}

followTheme()

// The edges as they are now; later changes (reading, full screen, turning the phone) come as `insets` events.
if (port) void ask<Edges>('insets').then(applyEdges, () => undefined)
