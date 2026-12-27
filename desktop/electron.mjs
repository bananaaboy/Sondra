/**
 * Sondra as an installed Windows app: its own window, its own entry in the
 * start menu, no browser in between.
 *
 * The window is Electron's Chromium pointed at `server.mjs` on 127.0.0.1. A
 * local server rather than a `file://` page or a custom protocol, for two
 * reasons: the two API functions need a real HTTP endpoint, and the isolation
 * headers (and with them SharedArrayBuffer and multi-threaded FFmpeg) come for
 * free from the same code the website already runs.
 *
 * The port is fixed where possible because the port is part of the origin,
 * and the origin is what the page's storage — theme, connected service,
 * cached FFmpeg core — is filed under. A random port every start would begin
 * every session from nothing.
 *
 * `SONDRA_SMOKE=<file>` makes the app load once, write what it saw to that
 * file, and quit. The Windows CI job uses it to test the installed app.
 */

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { app, BrowserWindow, desktopCapturer, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerSaveBlocker, safeStorage, screen, session, shell, Tray } from 'electron'

import { createAnytype } from './anytype.mjs'
import { createBackground } from './background.mjs'
import { createPower } from './power.mjs'
import { createPush } from './push.mjs'
import { createWebdav } from './webdav.mjs'
import { createComick } from './comick.mjs'
import { createDurable } from './durable.mjs'
import { createStorageRewrite } from './storage.mjs'
import { createGoogleDrive, DRIVE_READ_SCOPE } from './googleDrive.mjs'
import { discordRpc } from './discord.mjs'
import { startDownloader } from './downloader.mjs'
import { createJsonFile, createSealer } from './files.mjs'
import { sameOrigin } from './origin.mjs'
import { systemProgram } from './programs.mjs'
import { createPictureKey, turnedPicture } from './pictures.mjs'
import { offerFile, startServer } from './server.mjs'
import { setupUpdates } from './updater.mjs'

/**
 * Installed from the Microsoft Store (an MSIX package). The Store signs,
 * hosts and updates it; the app's own updater and fetching yt-dlp would both
 * be things the Store does not allow, so both stay off in this build.
 */
const IN_STORE = process.windowsStore === true
/**
 * The portable build (electron-builder's „portable“ target): one .exe that
 * unpacks itself into a temporary folder on every start and runs from there.
 * Its launcher says where the .exe itself lies.
 */
const PORTABLE_EXE_DIR = IN_STORE ? null : (process.env.PORTABLE_EXECUTABLE_DIR ?? null)
/**
 * Its own port beside the installed app's: both may run at once, each with
 * its own data folder, and the second would otherwise take a random port —
 * a new origin, and with it an empty Merkliste, on every start.
 */
const PORT = PORTABLE_EXE_DIR ? 47198 : 47199

/**
 * The portable build keeps everything in „Sondra-Daten“ next to the .exe, so
 * it travels with the file — on a USB stick to another computer — and leaves
 * nothing in the profile. Where that folder cannot be written (a read-only
 * share, a protected folder), it uses a folder of its own in %APPDATA%, still
 * apart from the installed app. Set before the single-instance lock, which
 * Electron files under this folder too.
 */
function portableData() {
  if (!PORTABLE_EXE_DIR) return null
  const beside = path.join(PORTABLE_EXE_DIR, 'Sondra-Daten')
  try {
    fs.mkdirSync(beside, { recursive: true })
    const probe = path.join(beside, '.schreibprobe')
    fs.writeFileSync(probe, '')
    fs.rmSync(probe, { force: true })
    return beside
  } catch {
    return path.join(app.getPath('appData'), 'Sondra Portabel')
  }
}
const PORTABLE_DATA = portableData()
if (PORTABLE_DATA) app.setPath('userData', PORTABLE_DATA)
const SMOKE = process.env.SONDRA_SMOKE
/** Tests answer the app's questions in advance: `yes` or `no`. */
const ANSWER = process.env.SONDRA_ASK

/**
 * One Sondra at a time: a second start brings the first window forward
 * instead of fighting it for the port.
 *
 * `exit`, not `quit`: `quit` only asks, and the rest of this file went on
 * running in the second copy — it started its own server on a fallback port
 * and began opening a window before the request to quit caught up with it.
 */
const primary = app.requestSingleInstanceLock()
if (!primary) app.exit(0)

// „Geräte“: Chromium hides this computer's local addresses behind a random
// „….local“ name that the other device has to resolve over multicast —
// which phones often cannot, so a transfer to this computer found its way
// only every few tries. Only Sondra's own page runs in this window.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns')

let window = null
/** Where Sondra's own page lives once the server is up; everything that asks for something is compared with it. */
let pageOrigin = null

/** The system's own store, as the parts below want it. */
const vault = {
  encrypt: (text) => safeStorage.encryptString(text),
  decrypt: (data) => safeStorage.decryptString(data),
  canEncrypt: () => safeStorage.isEncryptionAvailable(),
}
const sealer = createSealer(vault)

/** What the downloads remember (folder, network adapter, browser for the sign-in), one file for all who ask. */
let downloadSettingsFile = null
const downloadSettings = () => (downloadSettingsFile ??= createJsonFile(path.join(app.getPath('userData'), 'herunterladen.json'), sealer, log))

/**
 * A door for the page: only its main frame, only on Sondra's own address. Whatever else might ever be shown in this
 * app — a frame, a second window, a page a link led to — gets no answer.
 */
const page = {
  handle(channel, answer) {
    ipcMain.handle(channel, (event, ...args) => {
      const frame = event.senderFrame
      if (!frame || event.sender !== window?.webContents || frame !== event.sender.mainFrame || !sameOrigin(frame.url, pageOrigin)) {
        log(`Abgewiesen: ${channel} kam nicht von der eigenen Seite`)
        throw new Error('nicht erlaubt')
      }
      return answer(event, ...args)
    })
  },
}

/**
 * Sondra's own log, `sondra.log` in the app's data folder
 * (%APPDATA%\Sondra on Windows). A desktop app has no console anyone reads,
 * and a start that fails with one line in a dialog is otherwise a guess.
 */
function logFile() {
  return path.join(app.getPath('userData'), 'sondra.log')
}

function log(message) {
  // The log is what people send along when something fails: addresses say what somebody watches and loads, so they stay out.
  const told = String(message).replace(/https?:\/\/(?!127\.0\.0\.1|localhost|github\.com\/(?:yt-dlp|bananaaboy)\/)[^\s"'“”„)]+/gi, '[Adresse]')
  try {
    fs.appendFileSync(logFile(), `${new Date().toISOString()}  +${Math.round(performance.now())} ms  ${told}\n`)
  } catch {
    // Logging must never be the reason the app fails.
  }
}

/** Whether something is being done for the first time in this data folder; the note stays. */
function firstTime(name) {
  const marker = path.join(app.getPath('userData'), name)
  if (fs.existsSync(marker)) return false
  try {
    fs.mkdirSync(path.dirname(marker), { recursive: true })
    fs.writeFileSync(marker, '')
  } catch {
    // Then it is done again next time.
  }
  return true
}

/** Keep the log to one session's worth once it grows past a megabyte. */
function trimLog() {
  try {
    // Until 1.3.12 names of opened files and addresses of videos were written down.
    if (firstTime('protokoll-geleert-1.3.13')) fs.rmSync(logFile(), { force: true })
    if (fs.statSync(logFile()).size > 1_000_000) fs.writeFileSync(logFile(), '')
  } catch {
    // No log yet.
  }
}

const escapeHtml = (text) =>
  String(text).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char])

/**
 * What the window shows when the page will not load: the reason, where the
 * log is, and a way to try again — instead of a dialog and a vanished app.
 */
function failurePage(reason, retryUrl) {
  const dark = nativeTheme.shouldUseDarkColors
  const [ground, ink, prose] = dark ? ['#0a110d', '#c3f4d0', '#e4ede6'] : ['#f2eee4', '#0f3e1c', '#162019']
  const html = `<!doctype html><html lang="de"><meta charset="utf-8"><title>Sondra Studio</title>
<body style="margin:0;background:${ground};color:${prose};font:16px/1.55 system-ui,sans-serif">
<main style="max-width:560px;padding:64px 32px">
<h1 style="color:${ink};font-size:24px;margin:0 0 12px">Sondra konnte die Oberfläche nicht laden</h1>
<p style="margin:0 0 16px">${escapeHtml(reason)}</p>
<p style="margin:0 0 24px">Einzelheiten stehen im Protokoll:<br><code>${escapeHtml(logFile())}</code></p>
<p style="margin:0"><a href="${escapeHtml(retryUrl)}" style="color:${ink}">Erneut versuchen</a></p>
</main></body></html>`
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}

/**
 * Files Windows passed on the command line: „Öffnen mit Sondra“, a file
 * dropped on the icon or the shortcut. Anything that is not an existing file
 * (flags, the executable itself) is ignored.
 */
function filesIn(argv, cwd = process.cwd()) {
  const found = []
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue
    const file = path.resolve(cwd, arg)
    if (file === process.execPath) continue
    try {
      if (fs.statSync(file).isFile()) found.push(file)
    } catch {
      // Not a path.
    }
  }
  return found
}

/** Opened before the page could take them; handed over when it asks. */
let waitingFiles = filesIn(process.argv)

// „Öffnen mit Sondra“ starts the app in the folder of the file, and Windows looks for programs there before anywhere
// else. Sondra asks for its helpers by their full path (`programs.mjs`); this keeps their helpers from it as well.
process.env.NoDefaultCurrentDirectoryInExePath = '1'
try {
  fs.mkdirSync(app.getPath('userData'), { recursive: true })
  process.chdir(app.getPath('userData'))
} catch {
  // Then the search by full path alone has to do.
}

function describeFiles(files) {
  return files.map((file) => {
    let size = null
    try {
      size = fs.statSync(file).size
    } catch {
      // Gone since; the fetch will say so.
    }
    return { name: path.basename(file), size, url: offerFile(file) }
  })
}

/** The screen or window the page picked for its next getDisplayMedia. */
let capturePick = null

page.handle('sondra:capture-sources', async () => {
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } })
  return sources
    // Sondra's own window would record itself recording.
    .filter((source) => !(window && source.id === window.getMediaSourceId()))
    .map((source) => ({
      id: source.id,
      name: source.name,
      kind: source.id.startsWith('screen:') ? 'screen' : 'window',
      thumbnail: source.thumbnail.isEmpty() ? null : source.thumbnail.toDataURL(),
    }))
})

page.handle('sondra:capture-pick', (_event, id, audio) => {
  capturePick = typeof id === 'string' ? { id, audio: Boolean(audio) } : null
  return true
})

/**
 * The Merkliste's link to Anytype (desktop/anytype.mjs), made on first use:
 * the page asks for one action at a time and never sees the key.
 */
let anytype = null
page.handle('sondra:anytype', (_event, action, ...args) => {
  anytype ??= createAnytype({
    dataDir: app.getPath('userData'),
    ...vault,
    log,
  })
  return anytype.handle(String(action), args)
})

/**
 * „Danach herunterfahren“ (desktop/power.mjs): the page names `shutdown` or
 * `hibernate`, never a command; the countdown is the page's.
 */
const power = createPower({ log })
page.handle('sondra:power', (_event, action) => power.handle(String(action)))

/**
 * Notices on the phone (desktop/push.mjs): ntfy, Telegram or Pushover as the
 * person entered them. The secrets stay here, encrypted; the page configures,
 * tests and sends, and never reads one back.
 */
let push = null
page.handle('sondra:push', (_event, action, ...args) => {
  push ??= createPush({
    dataDir: app.getPath('userData'),
    ...vault,
    log,
  })
  return push.handle(String(action), args)
})

/**
 * The WebDAV folder downloads can go to (desktop/webdav.mjs): the page
 * configures, tests and forgets; the password stays here, encrypted, and the
 * app's own server does the sending. Made when first needed by either.
 */
let webdav = null
const webdavLink = () => {
  webdav ??= createWebdav({
    dataDir: app.getPath('userData'),
    ...vault,
    log,
  })
  return webdav
}
page.handle('sondra:webdav', (_event, action, ...args) => webdavLink().handle(String(action), args))

/**
 * Google Drive (desktop/googleDrive.mjs): the sign-in runs in the system's
 * browser, the refresh token stays here, the page gets an access token when
 * it asks and sends the files itself. The client comes in with the build
 * (scripts/build-desktop.mjs); without one the page says Drive is not set up.
 */
/* global SONDRA_GOOGLE_CLIENT_ID_BUILT, SONDRA_GOOGLE_CLIENT_SECRET_BUILT, SONDRA_GOOGLE_READ_CLIENT_ID_BUILT, SONDRA_GOOGLE_READ_CLIENT_SECRET_BUILT */
const GOOGLE_BUILT = {
  clientId: typeof SONDRA_GOOGLE_CLIENT_ID_BUILT === 'string' ? SONDRA_GOOGLE_CLIENT_ID_BUILT : '',
  clientSecret: typeof SONDRA_GOOGLE_CLIENT_SECRET_BUILT === 'string' ? SONDRA_GOOGLE_CLIENT_SECRET_BUILT : '',
}
/** The reader's second access (Drive read only, „Lesen“): its own client, its own key file. */
const GOOGLE_READ_BUILT = {
  clientId: typeof SONDRA_GOOGLE_READ_CLIENT_ID_BUILT === 'string' ? SONDRA_GOOGLE_READ_CLIENT_ID_BUILT : '',
  clientSecret: typeof SONDRA_GOOGLE_READ_CLIENT_SECRET_BUILT === 'string' ? SONDRA_GOOGLE_READ_CLIENT_SECRET_BUILT : '',
}
let googleDrive = null
let comickLink = null
/**
 * The page's own key (src/lib/deviceKey.ts), wrapped by the system and opened again. The page keeps what comes back;
 * it opens only in this Windows account on this computer. Not for the portable app: its folder travels.
 */
page.handle('sondra:device-key', (_event, action, value) => {
  if (PORTABLE_DATA || typeof value !== 'string' || value.length > 4096 || !vault.canEncrypt()) return { ok: false }
  try {
    if (action === 'wrap') return { ok: true, value: vault.encrypt(value).toString('base64') }
    if (action === 'unwrap') return { ok: true, value: vault.decrypt(Buffer.from(value, 'base64')) }
  } catch (failure) {
    log(`Geräteschlüssel: ${action === 'wrap' ? 'nicht abgelegt' : 'nicht zu öffnen'} (${failure?.message ?? failure})`)
  }
  return { ok: false }
})

/** The page's small storage, written anew once and after a change of the lock: `storage.mjs`. */
let storage = null
page.handle('sondra:storage', (_event, action, value) => {
  storage ??= createStorageRewrite({
    dataDir: app.getPath('userData'),
    origin: () => pageOrigin,
    // Without an origin: only when all of it goes does the browser begin a new file. The sign-in window for Comick has a
    // session of its own.
    clear: () => session.defaultSession.clearStorageData({ storages: ['localstorage'] }),
    flush: () => session.defaultSession.flushStorageData(),
    log,
  })
  return storage.handle(String(action), value)
})

let durable = null
page.handle('sondra:durable', (_event, action, ...args) => {
  durable ??= createDurable({ dataDir: app.getPath('userData'), log })
  return durable.handle(String(action), args)
})
page.handle('sondra:comick', (_event, action, ...args) => {
  comickLink ??= createComick({ getWindow: () => window, openExternal: (url) => shell.openExternal(url), log })
  return comickLink.handle(String(action), args)
})
let googleDriveRead = null
const focusWindow = () => {
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}
page.handle('sondra:drive-read', (_event, action, ...args) => {
  googleDriveRead ??= createGoogleDrive({
    dataDir: app.getPath('userData'),
    ...vault,
    openExternal: (url) => shell.openExternal(url),
    clientId: process.env.SONDRA_GOOGLE_READ_CLIENT_ID || GOOGLE_READ_BUILT.clientId || '',
    clientSecret: process.env.SONDRA_GOOGLE_READ_CLIENT_SECRET || GOOGLE_READ_BUILT.clientSecret || '',
    scope: DRIVE_READ_SCOPE,
    keyName: 'google-drive-lesen-schluessel.bin',
    focus: focusWindow,
    log,
  })
  return googleDriveRead.handle(String(action), args)
})
page.handle('sondra:drive', (_event, action, ...args) => {
  googleDrive ??= createGoogleDrive({
    dataDir: app.getPath('userData'),
    ...vault,
    openExternal: (url) => shell.openExternal(url),
    clientId: process.env.SONDRA_GOOGLE_CLIENT_ID || GOOGLE_BUILT.clientId || '',
    clientSecret: process.env.SONDRA_GOOGLE_CLIENT_SECRET || GOOGLE_BUILT.clientSecret || '',
    focus: () => {
      if (!window) return
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
    },
    log,
  })
  return googleDrive.handle(String(action), args)
})

page.handle('sondra:take-files', () => {
  const files = waitingFiles
  waitingFiles = []
  if (files.length > 0) log(`Geöffnet mit Sondra: ${files.length} ${files.length === 1 ? 'Datei' : 'Dateien'}`)
  return describeFiles(files)
})

page.handle('sondra:discord-presence', (_event, activity) => {
  discordRpc.setActivity(activity)
  return true
})

page.handle('sondra:discord-enabled', (_event, enabled) => {
  discordRpc.setEnabled(enabled)
  return true
})

// A click on a notice (a new episode) brings the window forward.
page.handle('sondra:focus', () => background.open())

page.handle('sondra:background', (_event, action, value) => background.handle(action, value))

page.handle('sondra:always-on-top', (_event, flag) => {
  if (window) {
    window.setAlwaysOnTop(Boolean(flag), 'floating')
    return window.isAlwaysOnTop()
  }
  return false
})

page.handle('sondra:is-always-on-top', () => {
  return window ? window.isAlwaysOnTop() : false
})

page.handle('sondra:notify', (_event, title, body) => notify(title, body))
function notify(title, body) {
  try {
    if (!Notification.isSupported()) return false
    const n = new Notification({
      title: String(title || 'Sondra Studio'),
      body: String(body || ''),
    })
    n.on('click', () => background.open())
    n.show()
    return true
  } catch {
    return false
  }
}

page.handle('sondra:get-download-dir', () => downloadSettings().read().downloadDir || path.join(app.getPath('downloads'), 'Sondra'))

page.handle('sondra:pick-download-dir', async () => {
  try {
    const res = window
      ? await dialog.showOpenDialog(window, {
          title: 'Zielordner für Direkt-Downloads wählen',
          properties: ['openDirectory', 'createDirectory'],
        })
      : await dialog.showOpenDialog({
          title: 'Zielordner für Direkt-Downloads wählen',
          properties: ['openDirectory', 'createDirectory'],
        })
    if (res.canceled || !res.filePaths?.[0]) return null
    const chosen = res.filePaths[0]
    downloadSettings().patch({ downloadDir: chosen })
    return chosen
  } catch {
    return null
  }
})

/**
 * A folder typed in rather than picked — a network path such as \\NAS\Medien\Anime
 * the picker does not list. It must be absolute and writable (made if it is
 * not there), or nothing is saved and the page is told why.
 */
page.handle('sondra:set-download-dir', (_event, wanted) => {
  try {
    const dir = String(wanted ?? '').trim()
    if (!dir || !path.isAbsolute(dir)) return { ok: false, reason: 'not-absolute' }
    fs.mkdirSync(dir, { recursive: true })
    fs.accessSync(dir, fs.constants.W_OK)
    downloadSettings().patch({ downloadDir: dir })
    return { ok: true, dir }
  } catch (failure) {
    return { ok: false, reason: 'unwritable', detail: String(failure?.message ?? failure) }
  }
})

let downloadPowerSaveId = null
page.handle('sondra:power-save-blocker', (_event, active) => {
  try {
    if (active) {
      if (downloadPowerSaveId === null || !powerSaveBlocker.isStarted(downloadPowerSaveId)) {
        downloadPowerSaveId = powerSaveBlocker.start('prevent-app-suspension')
      }
    } else {
      if (downloadPowerSaveId !== null && powerSaveBlocker.isStarted(downloadPowerSaveId)) {
        powerSaveBlocker.stop(downloadPowerSaveId)
        downloadPowerSaveId = null
      }
    }
    return true
  } catch {
    return false
  }
})

page.handle('sondra:set-progress-bar', (_event, progress) => {
  try {
    if (window && !window.isDestroyed()) {
      window.setProgressBar(typeof progress === 'number' && progress >= 0 ? progress : -1)
      return true
    }
    return false
  } catch {
    return false
  }
})

app.on('second-instance', (_event, argv, workingDirectory) => {
  const files = filesIn(argv, workingDirectory)
  if (files.length > 0 && window) {
    log(`Geöffnet mit Sondra (Fenster offen): ${files.length} ${files.length === 1 ? 'Datei' : 'Dateien'}`)
    window.webContents.send('sondra:files', describeFiles(files))
  } else if (files.length > 0) {
    waitingFiles.push(...files)
  }
  log('Zweiter Start: bringe das offene Fenster nach vorn.')
  // `show` as well as `focus` in there: a window that is hidden does not come back
  // from `focus` alone, and the second start then looked like nothing at all.
  background.open()
})

/**
 * A GPU process that keeps dying leaves a window that paints nothing and then
 * closes. When it happens, the next starts run without hardware acceleration;
 * the page is 2D and the maths runs on the CPU either way.
 *
 * For a day, not for good. The marker used to stay forever, so one crash —
 * a driver update, a resume from sleep — left every later start drawing in
 * software, and the whole app felt slow for a reason nobody could see.
 */
const NO_GPU = () => path.join(app.getPath('userData'), 'ohne-gpu')
const NO_GPU_FOR_MS = 24 * 60 * 60 * 1000
let withoutGpu = false
try {
  const since = fs.statSync(NO_GPU()).mtimeMs
  if (Date.now() - since < NO_GPU_FOR_MS) {
    app.disableHardwareAcceleration()
    withoutGpu = true
  } else {
    fs.rmSync(NO_GPU(), { force: true })
  }
} catch {
  // No marker, or no data folder yet: first start.
}

app.on('child-process-gone', (_event, details) => {
  log(`Hilfsprozess beendet: ${details.type} · ${details.reason} (${details.exitCode})`)
  if (details.type === 'GPU' && details.reason !== 'clean-exit') {
    try {
      fs.mkdirSync(app.getPath('userData'), { recursive: true })
      fs.writeFileSync(NO_GPU(), 'Beim nächsten Start ohne Grafikbeschleunigung.\n')
    } catch {
      // Best effort; the log already says what happened.
    }
  }
})

process.on('uncaughtException', (failure) => log(`Unbehandelt: ${failure?.stack ?? failure}`))
process.on('unhandledRejection', (failure) => log(`Unbehandelt (Promise): ${failure?.stack ?? failure}`))

/** Links to anywhere but Sondra itself open in the default browser. */
function keepInside(contents, origin) {
  contents.setWindowOpenHandler(({ url, frameName }) => {
    // The phone mirror's own window (tab „Handy spiegeln“): an empty page of
    // Sondra's, filled by the opener. Nothing else is opened inside the app.
    if (frameName === 'sondra-handy' && (url === '' || url === 'about:blank')) {
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, minWidth: 220, minHeight: 360, title: 'Handy' } }
    }
    if (/^https?:/i.test(url) && !sameOrigin(url, origin)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, url) => {
    // As origins, not by how they begin: „http://127.0.0.1:47199@boese.example/“ begins the same.
    if (sameOrigin(url, origin)) return
    event.preventDefault()
    if (/^https?:/i.test(url)) void shell.openExternal(url)
  })
  // The phone's own window follows the same rule.
  contents.on('did-create-window', (child) => keepInside(child.webContents, origin))
}

// Nothing is ever embedded with rights of its own.
app.on('web-contents-created', (_event, contents) => contents.on('will-attach-webview', (event) => event.preventDefault()))

/**
 * The downloader service's two questions, as native dialogs: a web page can
 * cause one to appear but cannot answer it. One at a time.
 */
let asking = Promise.resolve()
function askOnce(options, answers) {
  const next = asking.then(async () => {
    if (ANSWER) return ANSWER === 'yes' ? answers[0] : null
    const { response } = window
      ? await dialog.showMessageBox(window, options)
      : await dialog.showMessageBox(options)
    return answers[response] ?? null
  })
  asking = next.catch(() => null)
  return next
}

const questions = {
  install: () =>
    askOnce(
      {
        type: 'question',
        title: 'Sondra Studio',
        message: 'yt-dlp laden?',
        detail:
          'Zum Herunterladen von Videoportalen braucht Sondra yt-dlp, ein freies Programm ' +
          '(github.com/yt-dlp/yt-dlp). Sondra lädt die offizielle Fassung einmal von dort, prüft ' +
          'sie gegen die veröffentlichte Prüfsumme und legt sie in ihren eigenen Ordner. Danach ' +
          'hält sie sich einmal pro Woche selbst aktuell.\n\n' +
          'Laden Sie nur herunter, was Sie herunterladen dürfen.',
        buttons: ['yt-dlp laden', 'Abbrechen'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      },
      [true, false],
    ).then(Boolean),
  // Tests never hand over a browser's sign-in, whatever they answer otherwise.
  signIn: () =>
    ANSWER ? Promise.resolve(null) : askOnce(
      {
        type: 'question',
        title: 'Sondra Studio',
        message: 'YouTube verlangt für dieses Video eine Anmeldung.',
        detail:
          'Sondra kann die Anmeldung aus einem Browser auf diesem Rechner übernehmen, in dem Sie ' +
          'bei YouTube angemeldet sind. Sie geht nur an YouTube und verlässt diesen Rechner sonst ' +
          'nicht. Am zuverlässigsten klappt es mit Firefox; bei Chrome und Edge verhindert Windows ' +
          'das Auslesen oft.',
        buttons: ['Firefox', 'Edge', 'Chrome', 'Nicht jetzt'],
        defaultId: 0,
        cancelId: 3,
        noLink: true,
      },
      ['firefox', 'edge', 'chrome', null],
    ),
}

/** Whether the page locks itself after a while: then its last picture is not shown again after minimising (1.3.9). */
const shield = { armed: false, timer: undefined }
ipcMain.on('sondra:privacy', (event, action, on) => {
  if (!window || event.sender !== window.webContents) return
  if (action === 'armed') shield.armed = on === true
  else if (action === 'painted' && window.isVisible() && !window.isMinimized()) {
    clearTimeout(shield.timer)
    if (window.getOpacity() < 1) window.setOpacity(1)
  }
})

/**
 * Windows brings a window back with its last picture. With locking after some minutes set, that picture stays
 * unseen until the page has drawn anew (src/lib/privacyCover.ts): what was on the screen, or the lock. The page
 * answers within a frame or two; should it not, the window must not stay invisible.
 */
function cover(gone) {
  clearTimeout(shield.timer)
  if (gone) {
    if (shield.armed) window?.setOpacity(0)
  } else if ((window?.getOpacity() ?? 1) < 1) shield.timer = setTimeout(() => window?.setOpacity(1), 1500)
}

/** The site's files beside the app archive (see scripts/build-desktop.mjs). */
const siteRoot = () => process.env.SONDRA_APP_DIR ?? path.join(process.resourcesPath, 'site')

/** Sondra beside the clock once its window is closed (1.3.10). */
const background = createBackground({
  file: createJsonFile(path.join(app.getPath('userData'), 'hintergrund.json'), sealer, (message) => log(message)),
  window: () => window,
  icon: () => {
    const size = Math.round(16 * screen.getPrimaryDisplay().scaleFactor)
    return nativeImage.createFromPath(path.join(siteRoot(), 'icon-192.png')).resize({ width: size, height: size, quality: 'best' })
  },
  Tray,
  Menu,
  dialog,
  powerSaveBlocker,
  notify,
  quit: () => app.quit(),
  onHidden: cover,
  log,
})

/** Settle `promise`, or give up waiting after `ms` — whichever comes first. */
function within(promise, ms) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve('timeout'), ms))])
}

async function open() {
  trimLog()
  log(`Start ${app.getVersion()} · ${process.platform} ${process.arch} · Electron ${process.versions.electron}${IN_STORE ? ' · Microsoft Store' : ''}${PORTABLE_DATA ? ` · portabel, Daten in ${PORTABLE_DATA}` : ''}`)
  if (withoutGpu) log('Ohne Grafikbeschleunigung, weil die GPU in den letzten 24 Stunden abgestürzt ist.')

  // The default menu is English and mostly developer tools; the page carries
  // its own navigation.
  Menu.setApplicationMenu(null)

  // The window comes first and is visible at once, in the theme's canvas
  // colour. It used to wait, hidden, for the page to finish loading; a load
  // that hung left an invisible Sondra running, and every later start handed
  // over to it and ended — which looked like the app opening nothing.
  window = new BrowserWindow({
    title: 'Sondra Studio',
    width: 1280,
    height: 860,
    minWidth: 360,
    minHeight: 480,
    show: !SMOKE,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0a110d' : '#f2eee4',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The version and the updater, and nothing else, for the page.
      preload: path.join(app.getAppPath(), 'preload.cjs'),
    },
  })

  log('Fenster offen')

  // The page decides what a minimised window means („Beim Minimieren pausieren“); it only has to be told.
  window.on('minimize', () => {
    cover(true)
    window?.webContents.send('sondra:window-state', 'minimized')
  })
  window.on('restore', () => {
    window?.webContents.send('sondra:window-state', 'restored')
    cover(false)
  })
  // Closed: Sondra ends, or goes on beside the clock (desktop/background.mjs).
  window.on('close', (event) => {
    if (!SMOKE && !ANSWER) background.onClose(event)
  })
  window.webContents.on('will-prevent-unload', (event) => background.onHeldBack(event))
  if (!SMOKE && !ANSWER) background.start()

  try {
    globalShortcut.register('MediaPlayPause', () => {
      window?.webContents.send('sondra:media-action', 'toggle')
    })
    globalShortcut.register('MediaNextTrack', () => {
      window?.webContents.send('sondra:media-action', 'next')
    })
    globalShortcut.register('MediaPreviousTrack', () => {
      window?.webContents.send('sondra:media-action', 'prev')
    })
    globalShortcut.register('MediaStop', () => {
      window?.webContents.send('sondra:media-action', 'stop')
    })
  } catch (err) {
    log(`Globale Medientasten konnten nicht registriert werden: ${err?.message ?? err}`)
  }

  // Updates only for the installed Windows app, and never in a test run —
  // a test must not replace the build it is testing. The page's update
  // control is there either way and says so.
  setupUpdates({
    log,
    ipcMain: page,
    window: () => window,
    version: app.getVersion(),
    enabled: app.isPackaged && process.platform === 'win32' && !IN_STORE && !SMOKE && !ANSWER && process.env.SONDRA_UPDATES !== 'off',
    channel: IN_STORE ? 'store' : PORTABLE_DATA ? 'portable' : 'setup',
  })

  // The page title is written for a browser tab; the window is "Sondra
  // Studio", as in the Store and the Start menu.
  window.on('page-title-updated', (event) => event.preventDefault())
  window.webContents.on('did-finish-load', () => log(`Geladen: ${window?.webContents.getURL().slice(0, 60)}`))
  window.on('closed', () => {
    window = null
  })

  // Earlier builds shipped the site's service worker, which then sat between
  // this window and the local server. This build does not ship it; whatever a
  // previous install registered — and the ~90 MB it cached — goes here. Not
  // worth a hang, though: after a few seconds the start goes on without it.
  // Once is enough; a marker keeps every later start from doing it again.
  const swDone = path.join(app.getPath('userData'), 'service-worker-entfernt')
  if (!fs.existsSync(swDone)) {
    try {
      const cleared = await within(
        session.defaultSession.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] }),
        4000,
      )
      if (cleared === 'timeout') log('Service Worker entfernen dauert zu lange, weiter ohne.')
      else {
        log('Alte Service Worker entfernt')
        fs.mkdirSync(path.dirname(swDone), { recursive: true })
        fs.writeFileSync(swDone, '')
      }
    } catch (failure) {
      log(`Service Worker nicht entfernt: ${failure?.message ?? failure}`)
    }
  }

  const root = siteRoot()
  const pictureKey = createPictureKey()
  const { url } = await startServer({ root, port: PORT, pictureKey, dataDir: app.getPath('userData'), webdav: webdavLink(), settings: downloadSettings(), onError: (message) => log(`Server: ${message}`) })
  // Readable from before 1.3.13, and only opened by its own part once that is used: reading it is what seals it.
  for (const name of ['anytype.json', 'push.json']) createJsonFile(path.join(app.getPath('userData'), name), sealer, log).read()
  const origin = url.replace(/\/$/, '')
  pageOrigin = origin
  log(`Server auf ${url}`)

  // Pictures from other addresses never reach the browser's readable cache (pictures.mjs); what an earlier version let
  // it keep goes once, in the background.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['https://*/*'], types: ['image'] }, (details, callback) => {
    const redirectURL = turnedPicture(details.url, origin, pictureKey)
    callback(redirectURL ? { redirectURL } : {})
  })
  const cacheDone = path.join(app.getPath('userData'), 'bilder-zwischenspeicher-geleert')
  if (!fs.existsSync(cacheDone)) {
    void session.defaultSession
      .clearCache()
      .then(() => {
        fs.writeFileSync(cacheDone, '')
        log('Zwischenspeicher mit Bildern von früher geleert')
      })
      .catch((failure) => log(`Zwischenspeicher nicht geleert: ${failure?.message ?? failure}`))
  }

  // The service the downloader talks to — started here, so nobody has to run
  // a script for it. Waited for only briefly — opening a port is instant, and
  // the page looks for the service again whenever it was not there yet.
  if (process.env.SONDRA_DOWNLOADER !== 'off') {
    await within(
      startDownloader({ dataDir: app.getPath('userData'), origin, log: (message) => log(message), ask: questions, fetchesTool: !IN_STORE, settings: downloadSettings() }).then(
        (service) => log(service ? `Dienst zum Herunterladen auf ${service.url}` : 'Port 9000 belegt: die Seite nutzt den Dienst, der dort läuft.'),
      ),
      1500,
    )
  }

  // Permissions (microphone, clipboard, notifications) only for Sondra's own
  // page, never for anything it might end up framing.
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback, details) => {
    callback(sameOrigin(details.requestingUrl, origin))
  })
  session.defaultSession.setPermissionCheckHandler((_contents, _permission, requestingOrigin, details) =>
    sameOrigin(requestingOrigin || details.securityOrigin || details.requestingUrl, origin),
  )

  // Screen recording. A browser shows its own picker for getDisplayMedia;
  // Electron has none, so the page lists the screens and windows through the
  // preload, the user picks one there, and this handler hands exactly that
  // source over when the page asks. Nothing is chosen on the page's behalf:
  // without a pick the request is refused.
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    const pick = capturePick
    capturePick = null
    try {
      if (!pick || !sameOrigin(request.securityOrigin, origin)) throw new Error('keine Quelle gewählt')
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })
      const source = sources.find((entry) => entry.id === pick.id)
      if (!source) throw new Error('Quelle nicht mehr da')
      log(`Bildschirmaufnahme: ${source.id.startsWith('screen:') ? 'ein Bildschirm' : 'ein Fenster'}${pick.audio ? ' · mit Ton des Rechners' : ''}`)
      // Loopback is the whole system's sound; Windows has no per-window audio.
      callback(pick.audio && request.audioRequested ? { video: source, audio: 'loopback' } : { video: source })
    } catch (failure) {
      log(`Bildschirmaufnahme abgelehnt: ${failure?.message ?? failure}`)
      // An empty answer is a refusal; some Electron versions throw on it
      // after refusing, which is the same outcome.
      try {
        callback({})
      } catch {
        /* refused either way */
      }
    }
  })

  if (!window) return // closed while starting
  keepInside(window.webContents, origin)

  // Phone mirroring (tab „Handy spiegeln“) talks to the phone over WebUSB.
  // Electron has no device picker of its own: it asks here, which phone. The
  // event is the *session's*, not the window's — on the window nothing listens,
  // Electron then cancels the request at once, and the page says „Kein Handy
  // gewählt“ without ever showing a choice. The user always chooses, also with
  // one phone: nothing is picked on the page's behalf, and only for Sondra's
  // own page.
  const mirrorSession = window.webContents.session
  mirrorSession.setDevicePermissionHandler((details) => details.deviceType === 'usb' && sameOrigin(details.origin, origin))
  mirrorSession.on('select-usb-device', (event, details, callback) => {
    event.preventDefault()
    const devices = details.deviceList ?? []
    void (async () => {
      try {
        if (details.frame && !sameOrigin(details.frame.url, origin)) return callback()
        if (devices.length === 0) {
          await dialog.showMessageBox(window, {
            type: 'info',
            message: 'Es wurde kein Handy gefunden.',
            detail:
              'Schalten Sie am Handy „USB-Debugging“ ein, verbinden Sie es mit einem Datenkabel und entsperren Sie es. ' +
              'Läuft auf diesem Rechner adb oder Android Studio, beenden Sie es: es kann nur ein Programm zugleich auf das Handy zugreifen.',
            buttons: ['OK'],
            noLink: true,
          })
          return callback()
        }
        const names = devices.map((device) => {
          const name = device.productName || device.manufacturerName || 'Handy'
          const tail = device.serialNumber ? ` · …${String(device.serialNumber).slice(-4)}` : ''
          return `${name}${tail}`
        })
        const { response } = await dialog.showMessageBox(window, {
          type: 'question',
          message: 'Welches Handy soll gespiegelt werden?',
          detail: 'Das Handy muss entsperrt sein und „USB-Debugging“ eingeschaltet haben.',
          buttons: [...names, 'Abbrechen'],
          cancelId: names.length,
          defaultId: 0,
          noLink: true,
        })
        if (response < devices.length) callback(devices[response].deviceId)
        else callback()
      } catch (failure) {
        log(`USB-Auswahl: ${failure?.message ?? failure}`)
        callback()
      }
    })()
  })

  const contents = window.webContents
  contents.on('did-fail-load', (_event, code, description, failedUrl, isMainFrame) => {
    log(`Laden fehlgeschlagen: ${code} ${description} · ${failedUrl}${isMainFrame ? ' (Seite)' : ''}`)
  })
  contents.on('render-process-gone', (_event, details) => {
    log(`Seitenprozess beendet: ${details.reason} (${details.exitCode})`)
    if (details.reason !== 'clean-exit' && window) void load()
  })
  contents.on('console-message', (event) => {
    if (event.level === 'error') log(`Seite: ${event.message}`)
    // The page's own notes for this log — sound, for one.
    else if (event.message.startsWith('[Sondra] ')) log(event.message.slice(9))
  })

  if (SMOKE) {
    contents.once('did-finish-load', async () => {
      await new Promise((resolve) => setTimeout(resolve, 4000))
      const seen = await contents.executeJavaScript(
        `({ isolated: crossOriginIsolated, heading: document.querySelector('h1,h2')?.textContent ?? null,
            tools: document.querySelectorAll('section button').length,
            key: JSON.parse(localStorage['sondra:geraeteschluessel'] ?? 'null')?.kind ?? null,
            plain: Object.keys(localStorage).filter((name) => name.startsWith('sondra:') && !/^§[GS]/.test(localStorage[name]) && !['sondra:theme', 'sondra:geraeteschluessel'].includes(name)).join(' ') })`,
      )
      fs.writeFileSync(SMOKE, JSON.stringify({ url, ...seen, userData: app.getPath('userData') }))
      app.exit(0)
    })
  }

  /**
   * Load the page, a few times if need be. A first navigation can fail for
   * reasons that are gone a moment later — a virus scanner holding a file,
   * the loopback interface still settling after resume — and giving up on the
   * first one made a passing hiccup look like a broken install.
   */
  async function load() {
    let last = null
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (!window) return
      try {
        await window.loadURL(url)
        return
      } catch (failure) {
        last = failure
        log(`Versuch ${attempt}: ${failure?.message ?? failure}`)
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt))
      }
    }
    if (SMOKE) {
      fs.writeFileSync(SMOKE, JSON.stringify({ error: String(last?.message ?? last) }))
      app.exit(1)
      return
    }
    if (!window) return
    await window.loadURL(failurePage(String(last?.message ?? last), url))
    window.show()
  }

  await load()

}

function registerSondraProjectIcon() {
  // The portable build writes nothing into the registry: it runs from a
  // temporary copy that is gone once it closes.
  if (process.platform !== 'win32' || IN_STORE || PORTABLE_DATA || SMOKE || !app.isPackaged) return
  const exe = process.execPath
  const entries = [
    ['HKCU\\Software\\Classes\\.sondra', '/ve', '/d', 'Sondra.Projekt', '/f'],
    ['HKCU\\Software\\Classes\\Sondra.Projekt', '/ve', '/d', 'Sondra-Projekt', '/f'],
    ['HKCU\\Software\\Classes\\Sondra.Projekt\\DefaultIcon', '/ve', '/d', `${exe},0`, '/f'],
    ['HKCU\\Software\\Classes\\Sondra.Projekt\\shell\\open\\command', '/ve', '/d', `"${exe}" "%1"`, '/f'],
    ['HKCU\\Software\\Classes\\.sondra-liste', '/ve', '/d', 'Sondra.Liste', '/f'],
    ['HKCU\\Software\\Classes\\Sondra.Liste', '/ve', '/d', 'Geteilte Serien (Sondra)', '/f'],
    ['HKCU\\Software\\Classes\\Sondra.Liste\\DefaultIcon', '/ve', '/d', `${exe},0`, '/f'],
    ['HKCU\\Software\\Classes\\Sondra.Liste\\shell\\open\\command', '/ve', '/d', `"${exe}" "%1"`, '/f'],
  ]
  for (const args of entries) {
    execFile(systemProgram('reg.exe'), ['add', ...args], { windowsHide: true }, () => {})
  }
}

app.setAppUserModelId('ch.lizge.sondra')

if (primary) app.whenReady().then(() => {
  registerSondraProjectIcon()
  return open().catch((failure) => {
    const message = String(failure?.message ?? failure)
    log(`Start fehlgeschlagen: ${failure?.stack ?? failure}`)
    if (SMOKE) fs.writeFileSync(SMOKE, JSON.stringify({ error: message }))
    else dialog.showErrorBox('Sondra konnte nicht starten', `${message}\n\nProtokoll: ${logFile()}`)
    app.exit(1)
  })
})

app.on('before-quit', () => background.quitting())

app.on('will-quit', () => {
  background.end()
  globalShortcut.unregisterAll()
})

app.on('window-all-closed', () => app.quit())
