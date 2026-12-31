/**
 * Comick in the app: the sign-in in a window of its own, and the requests to
 * Comick made here, not by the page.
 *
 * The page of the app is served from 127.0.0.1, which Comick's app has not
 * been told about: the redirect it knows is the website's (…/comick.html), and
 * a request from an origin that is not the website's is Comick's to refuse.
 * So the sign-in window goes to Comick with the website's redirect and is
 * stopped when it is about to load it — the code and the state are read from
 * that address and the page is never loaded — and the requests to Comick leave
 * from here, to two hosts only.
 */

import { BrowserWindow, session } from 'electron'

import { comickAddress, KEPT_HEADERS, METHODS, readRedirect, redirectBase } from './comick-rules.mjs'
import { send } from './net.mjs'

export function createComick({ getWindow, openExternal, log = () => undefined }) {
  let open = null

  /** The sign-in window: Comick's page, then the redirect, caught. */
  function signIn({ url, redirect }) {
    const base = redirectBase(redirect)
    if (!comickAddress(url) || !base) return Promise.resolve({ error: 'invalid' })
    if (open) {
      open.focus()
      return Promise.resolve({ error: 'busy' })
    }
    return new Promise((resolve) => {
      // In memory only: nothing of this sign-in stays on the disk but what Sondra keeps itself.
      const ses = session.fromPartition(`sondra-comick-${Date.now()}`)
      // A page of somebody else's: no camera, no microphone, no place, no notice, and nothing laid onto the disk. Without
      // these Electron says yes to all of it.
      ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
      ses.setPermissionCheckHandler(() => false)
      ses.setDevicePermissionHandler(() => false)
      ses.on('will-download', (event) => event.preventDefault())
      const parent = getWindow() ?? undefined
      const win = new BrowserWindow({
        parent,
        modal: Boolean(parent),
        width: 520,
        height: 760,
        autoHideMenuBar: true,
        title: 'Comick',
        webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false },
      })
      open = win
      let done = false
      const finish = (answer) => {
        if (done) return
        done = true
        open = null
        resolve(answer)
        if (!win.isDestroyed()) win.destroy()
      }
      const catchRedirect = (address) => {
        const answer = readRedirect(address, base)
        if (answer) finish(answer)
        return Boolean(answer)
      }
      ses.webRequest.onBeforeRequest({ urls: [`${base}*`] }, (details, callback) => {
        callback({ cancel: true })
        catchRedirect(details.url)
      })
      win.webContents.on('will-redirect', (event, address) => {
        if (catchRedirect(address)) event.preventDefault()
      })
      win.webContents.on('will-navigate', (event, address) => {
        if (catchRedirect(address)) event.preventDefault()
        else if (!/^https:/i.test(address)) event.preventDefault()
      })
      // A provider's own window (a „continue with …“ button) opens in this one.
      win.webContents.setWindowOpenHandler(({ url: target }) => {
        if (/^https:/i.test(target) && !catchRedirect(target)) void win.loadURL(target)
        return { action: 'deny' }
      })
      win.on('closed', () => finish({ cancelled: true }))
      win.loadURL(url).catch((failure) => {
        // Cancelling the redirect makes the load of it fail; that is the way it was meant to end.
        if (!done) log(`Comick-Anmeldung: ${failure?.code ?? failure?.message ?? failure}`)
      })
    })
  }

  /** One request to Comick, answered with its status and text. */
  async function request({ url, method = 'GET', headers = {}, body } = {}) {
    if (!comickAddress(url)) return { error: 'invalid' }
    const verb = String(method).toUpperCase()
    if (!METHODS.has(verb)) return { error: 'invalid' }
    const kept = {}
    for (const [name, value] of Object.entries(headers ?? {})) {
      if (KEPT_HEADERS.has(name.toLowerCase()) && typeof value === 'string') kept[name] = value
    }
    try {
      const answer = await send(verb, url, { headers: kept, body: typeof body === 'string' ? body : undefined, readBody: 4_000_000, idle: 30_000 })
      return { status: answer.status, text: answer.text }
    } catch (failure) {
      // Never the address (it is only Comick's) — but nothing of the headers either.
      log(`Comick: Anfrage gescheitert (${failure?.code ?? failure?.message ?? 'Fehler'})`)
      return { error: 'network' }
    }
  }

  return {
    handle(action, args) {
      const [options] = args
      if (action === 'signin') return signIn(options ?? {})
      if (action === 'fetch') return request(options ?? {})
      if (action === 'cancel') {
        if (open && !open.isDestroyed()) open.close()
        return Promise.resolve({ ok: true })
      }
      if (action === 'browser') {
        if (!comickAddress(options?.url)) return Promise.resolve({ error: 'invalid' })
        void openExternal(String(options.url))
        return Promise.resolve({ ok: true })
      }
      return Promise.resolve({ error: 'unknown' })
    },
  }
}
