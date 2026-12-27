/**
 * The one door from Sondra's page into the app around it: the version, the
 * updater, files Windows opened with Sondra, the screens and windows there
 * are to record, the Merkliste's link to Anytype (one action at a time,
 * never the key) and the sign-in to Google Drive (an access token when asked,
 * never the refresh token) and the WebDAV folder for downloads (configure, test,
 * forget — never the password) and what may follow a finished download (shut
 * down or hibernate Windows, named, never a command) and notices on the
 * phone (ntfy, Telegram or Pushover: configure, test, send — never a secret
 * back) and what „Lesen“ keeps (places, stars, covers: files of the app's own) and Comick (its sign-in window and requests to its two hosts)
 * and going on with the window closed (the choice, and a count of what runs). Nothing else of Electron or Node reaches the page.
 */

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('sondraApp', {
  updateState: () => ipcRenderer.invoke('sondra:update-state'),
  checkForUpdates: () => ipcRenderer.invoke('sondra:update-check'),
  installUpdate: () => ipcRenderer.invoke('sondra:update-install'),
  takeOpenedFiles: () => ipcRenderer.invoke('sondra:take-files'),
  captureSources: () => ipcRenderer.invoke('sondra:capture-sources'),
  pickCaptureSource: (id, audio) => ipcRenderer.invoke('sondra:capture-pick', id, audio),
  anytype: (action, ...args) => ipcRenderer.invoke('sondra:anytype', action, ...args),
  drive: (action, ...args) => ipcRenderer.invoke('sondra:drive', action, ...args),
  driveRead: (action, ...args) => ipcRenderer.invoke('sondra:drive-read', action, ...args),
  deviceKey: (action, value) => ipcRenderer.invoke('sondra:device-key', action, value),
  storage: (action, entries) => ipcRenderer.invoke('sondra:storage', action, entries),
  durable: (action, ...args) => ipcRenderer.invoke('sondra:durable', action, ...args),
  comick: (action, ...args) => ipcRenderer.invoke('sondra:comick', action, ...args),
  webdav: (action, ...args) => ipcRenderer.invoke('sondra:webdav', action, ...args),
  power: (action) => ipcRenderer.invoke('sondra:power', action),
  push: (action, ...args) => ipcRenderer.invoke('sondra:push', action, ...args),
  setDiscordPresence: (activity) => ipcRenderer.invoke('sondra:discord-presence', activity),
  setDiscordEnabled: (enabled) => ipcRenderer.invoke('sondra:discord-enabled', enabled),
  setAlwaysOnTop: (flag) => ipcRenderer.invoke('sondra:always-on-top', flag),
  isAlwaysOnTop: () => ipcRenderer.invoke('sondra:is-always-on-top'),
  focusWindow: () => ipcRenderer.invoke('sondra:focus'),
  notify: (title, body) => ipcRenderer.invoke('sondra:notify', title, body),
  getDownloadDir: () => ipcRenderer.invoke('sondra:get-download-dir'),
  pickDownloadDir: () => ipcRenderer.invoke('sondra:pick-download-dir'),
  setDownloadDir: (dir) => ipcRenderer.invoke('sondra:set-download-dir', dir),
  setProgressBar: (progress) => ipcRenderer.invoke('sondra:set-progress-bar', progress),
  setPowerSaveBlocker: (active) => ipcRenderer.invoke('sondra:power-save-blocker', active),
  onOpenedFiles: (callback) => {
    const listener = (_event, files) => callback(files)
    ipcRenderer.on('sondra:files', listener)
    return () => ipcRenderer.removeListener('sondra:files', listener)
  },
  onUpdate: (callback) => {
    const listener = (_event, state) => callback(state)
    ipcRenderer.on('sondra:update', listener)
    return () => ipcRenderer.removeListener('sondra:update', listener)
  },
  onWindowState: (callback) => {
    const listener = (_event, state) => callback(state)
    ipcRenderer.on('sondra:window-state', listener)
    return () => ipcRenderer.removeListener('sondra:window-state', listener)
  },
  // Going on beside the clock with the window closed (1.3.10): the choice, and what is running.
  background: (action, value) => ipcRenderer.invoke('sondra:background', action, value),
  // Whether the page locks itself after a while, and that it has drawn after coming back (1.3.9).
  privacy: (action, on) => ipcRenderer.send('sondra:privacy', action, on),
  onMediaAction: (callback) => {
    const listener = (_event, action) => callback(action)
    ipcRenderer.on('sondra:media-action', listener)
    return () => ipcRenderer.removeListener('sondra:media-action', listener)
  },
})
