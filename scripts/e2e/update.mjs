// From an old version to this one (1.3.13): what 1.3.12 left on the device lay readable — the lists, the sign-ins, the
// gallery, the last session, the covers of „Lesen“, the key a mirrored phone knows this computer by — and its service
// worker kept whatever `/api/stream` had passed on. After the first start all of it is sealed with this device's key,
// Sondra reads everything as before, and the old caches are gone. Then: the key is lost, comes back, is lost for good.
// The old state is laid down on a page of the same address that runs none of Sondra (`lizenz.html`).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { wordsOnDisk } from './disk.mjs'
import { BASE, OUT, check, finish, harmless, launch, launchProfile } from './lib.mjs'

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sondra-update-'))
const errors = []
let context, page
const open = async () => {
  context = await launchProfile(profile, { viewport: { width: 1280, height: 900 } })
  page = context.pages()[0] ?? (await context.newPage())
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
}
const close = async () => {
  await context.close()
  await new Promise((resolve) => setTimeout(resolve, 500))
}
await open()

/** Words that stand in the old state and must not be readable anywhere afterwards. */
const SECRETS = ['Frieren', 'Berserk', 'geheimes-token', 'Mein Bild', 'Urlaubsfilm', 'ADB-SCHLUESSEL']

/** Everything of this address as it lies there: `localStorage` past the shim, every database, every blob. */
const readable = () =>
  page.evaluate(async (secrets) => {
    const found = []
    const look = (where, text) => {
      for (const word of secrets) if (text.includes(word)) found.push(`${where}: ${word}`)
    }
    for (const key of Object.keys(localStorage)) look(key, `${key} ${localStorage[key]}`)
    const walk = async (where, value) => {
      if (typeof value === 'string') look(where, value)
      else if (value instanceof Blob) look(where, new TextDecoder('latin1').decode(await value.arrayBuffer()))
      else if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) look(where, new TextDecoder('latin1').decode(value))
      else if (value && typeof value === 'object' && !(value instanceof CryptoKey)) for (const [name, inner] of Object.entries(value)) await walk(`${where}.${name}`, inner)
    }
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise((resolve) => {
        const request = indexedDB.open(name)
        // Sondra may have deleted it since it was listed: looking must not make it again.
        request.onupgradeneeded = () => request.transaction.abort()
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => resolve(null)
      })
      if (!db) continue
      for (const store of db.objectStoreNames) {
        const all = await new Promise((resolve) => {
          const rows = []
          const request = db.transaction(store).objectStore(store).openCursor()
          request.onsuccess = () => {
            const at = request.result
            if (!at) return resolve(rows)
            rows.push([String(at.key), at.value])
            at.continue()
          }
          request.onerror = () => resolve(rows)
        })
        for (const [key, value] of all) {
          look(`${name}/${store}`, key)
          await walk(`${name}/${store}/${key.slice(0, 12)}`, value)
        }
      }
      db.close()
    }
    return found
  }, SECRETS)
const until = async (test, ms = 30_000) => {
  const end = Date.now() + ms
  let last = await test()
  while (!last && Date.now() < end) {
    await page.waitForTimeout(400)
    last = await test()
  }
  return last
}

/* -- What 1.3.12 left ------------------------------------------------------------------------------------------------ */
await page.goto(`${BASE}lizenz.html`)
await page.evaluate(async () => {
  const put = (key, value) => localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value))
  const now = Date.now()
  put('sondra:theme', 'light')
  put('sondra:saved_links', [{ id: 'm1', title: 'Frieren', url: '', status: 'watching', seasons: [{ number: 1, episodes: 28 }], season: 1, episode: 5, watched: { 1: [1, 2, 3, 4] }, updatedAt: now }])
  put('sondra:lesen:stand', { 'berserk\u0000Kapitel 1': { page: 3, pages: 20, read: false, at: now, title: 'Berserk' } })
  put('sondra:comick', { access: 'geheimes-token-comick', refresh: 'geheimes-token-2', expiresAt: now + 3600_000 })
  put('sondra:drive:token', { token: 'geheimes-token-drive', expiresAt: now - 1000 })
  put('sondra:abspielen:stellen', { 'Frieren S01E05.mkv|1234': 600 })
  const make = (name, version, build, fill) =>
    new Promise((resolve, reject) => {
      const request = indexedDB.open(name, version)
      request.onupgradeneeded = () => build(request.result)
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction([...db.objectStoreNames], 'readwrite')
        fill(tx)
        tx.oncomplete = () => (db.close(), resolve())
        tx.onerror = () => reject(tx.error)
      }
    })
  const canvas = new OffscreenCanvas(60, 90)
  const paint = canvas.getContext('2d')
  paint.fillStyle = '#c33'
  paint.fillRect(0, 0, 60, 90)
  const picture = await canvas.convertToBlob({ type: 'image/png' })
  // Bytes behind the picture's end: every reader ignores them, and here they show whether the file lies readable.
  const marked = new Blob([picture, 'Mein Bild'], { type: 'image/png' })
  await make(
    'sondra-galerie',
    1,
    (db) => (db.createObjectStore('folders', { keyPath: 'id' }), db.createObjectStore('images', { keyPath: 'id' }).createIndex('folder', 'folder')),
    (tx) => {
      tx.objectStore('folders').put({ id: 'screenshots', name: 'Screenshots', kind: 'app', createdAt: 0 })
      tx.objectStore('images').put({ id: 'b1', folder: 'screenshots', name: 'Mein Bild.png', blob: marked, thumb: marked, width: 60, height: 90, createdAt: now, from: 'Berserk' })
    },
  )
  await make(
    'sondra-sitzung',
    1,
    (db) => (db.createObjectStore('assets', { keyPath: 'key' }).createIndex('session', 'session'), db.createObjectStore('sessions', { keyPath: 'id' })),
    (tx) => {
      tx.objectStore('sessions').put({ id: 's1', updatedAt: now, activeAssetId: 'a1', count: 1, bytes: 20 })
      tx.objectStore('assets').put({ key: 's1/a1', session: 's1', id: 'a1', name: 'Urlaubsfilm.txt', mime: 'text/plain', kind: 'other', sizeBytes: 20, durationSeconds: null, origin: 'import', createdAt: now, order: 0, bytes: new Blob(['Urlaubsfilm, Zeile 1']) })
    },
  )
  await make(
    'sondra-lesen-cache',
    2,
    (db) => ['scans', 'covers', 'dates'].forEach((name) => db.createObjectStore(name)),
    (tx) => {
      tx.objectStore('scans').put({ paths: ['Berserk/Kapitel 1.cbz'], truncated: false, at: now }, 'device:Manga')
      tx.objectStore('covers').put({ blob: marked, at: now }, 'Berserk')
    },
  )
  await make('sondra-lesen-daten', 1, (db) => db.createObjectStore('werte'), (tx) => tx.objectStore('werte').put({ value: '{"alt":"Berserk"}', at: now - 5000 }, 'sondra:lesen:serien'))
  await make('Tango', 1, (db) => db.createObjectStore('Authentication', { autoIncrement: true }), (tx) => tx.objectStore('Authentication').add(new TextEncoder().encode('ADB-SCHLUESSEL')))
  const old = await caches.open('sondra-v1.3.12')
  await old.put('/api/stream?u=film', new Response('<script>alert(1)</script>', { headers: { 'Content-Type': 'text/html' } }))
  await (await caches.open('transformers-cache')).put('/modell', new Response('Modell'))
})
check('Der Stand von 1.3.12 liegt da, lesbar', new Set((await readable()).map((entry) => entry.split(': ')[1])).size === SECRETS.length, String(await readable()).slice(0, 300))

await close()
const databases = () => wordsOnDisk(path.join(profile, 'Default', 'IndexedDB'), SECRETS)
check('… auch in den Dateien des Browsers', new Set(databases().map((entry) => entry.split(': ')[1])).size >= 4, databases().join(' · ').slice(0, 300))
await open()

/* -- The first start of this version ---------------------------------------------------------------------------------- */
await page.goto(`${BASE}#merkliste`)
let panel = page.locator('[role="tabpanel"]')
await panel.getByText('Frieren').first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('Nach dem Update: die Merkliste ist da, ohne Frage', await panel.getByText('Frieren').first().isVisible())
const lying = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('sondra:') && !/^§[GS]\d:/.test(localStorage[key])))
check('… im Speicher des Browsers liegt sofort alles verschlüsselt', lying.every((key) => ['sondra:theme', 'sondra:geraeteschluessel'].includes(key)), lying.join(', '))
check('… und der Schlüssel dazu nur eingewickelt', await page.evaluate(() => { const record = JSON.parse(localStorage['sondra:geraeteschluessel']); return record.kind === 'browser' && record.wrapped.length > 60 }))
const left = await until(async () => (await readable()).length === 0, 40_000).then(readable)
check('… nach dem Start auch alles daneben: Galerie, Sitzung, Lesen, der Schlüssel fürs Handy', left.length === 0, left.slice(0, 8).join(' · '))
check('… die alte Ablage für den Handy-Schlüssel ist weg, der Schlüssel nicht', Boolean(await until(() => page.evaluate(async () => !(await indexedDB.databases()).some(({ name }) => name === 'Tango') && atob(JSON.parse(localStorage.getItem('sondra:spiegeln:schluessel') ?? '[""]')[0]) === 'ADB-SCHLUESSEL'))))
const cached = await until(() => page.evaluate(async () => { const names = await caches.keys(); return !names.includes('sondra-v1.3.12') && names }))
check('… was der alte Service Worker behielt, ist gelöscht — das Sprachmodell nicht', Array.isArray(cached) && cached.includes('transformers-cache'), String(cached))
check('… und nichts von „/api/“ ist wieder dazugekommen', await page.evaluate(async () => { for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) if (request.url.includes('/api/')) return false; return true }))

await page.goto(`${BASE}#galerie`)
await panel.locator('img').first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('Die Galerie zeigt ihr Bild', await panel.locator('img').first().evaluate((image) => image.complete && image.naturalWidth > 0).catch(() => false))
await page.goto(BASE)
const again = page.getByRole('button', { name: 'Wiederherstellen' }).first()
await again.waitFor({ timeout: 20_000 }).catch(() => undefined)
await again.click().catch(() => undefined)
check('Die letzte Sitzung lässt sich wiederherstellen', Boolean(await until(() => page.evaluate(async () => { const asset = window.__useSession.getState().assets[0]; if (!asset) return false; const bytes = asset.bytes ?? (asset.source && new Uint8Array(await asset.source.arrayBuffer())); return asset.name === 'Urlaubsfilm.txt' && new TextDecoder().decode(bytes) === 'Urlaubsfilm, Zeile 1' }), 10_000)))
check('Angemeldet bleibt, wer es war', await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:comick')).access === 'geheimes-token-comick'))

/* -- Not only gone from what the browser shows, but from its files --------------------------------------------------- */
// `localStorage` takes the browser some minutes or a few starts longer (`src/lib/sweep.ts`); its files are not asked here.
check('Sondra räumt nach dem Versiegeln auch die Dateien auf', Boolean(await until(() => page.evaluate(() => JSON.parse(localStorage['sondra:geraeteschluessel']).swept === true), 60_000)))
// The browser does its part in the background.
await page.waitForTimeout(2000)
await close()
check('In den Datenbank-Dateien des Browsers steht nichts Lesbares mehr', databases().length === 0, databases().join(' · ').slice(0, 400))
await open()
await page.goto(`${BASE}#merkliste`)
panel = page.locator('[role="tabpanel"]')
await panel.getByText('Frieren').first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('… und Sondra liest danach alles wie zuvor', await panel.getByText('Frieren').first().isVisible())

/* -- The key does not open: nothing is written over ------------------------------------------------------------------- */
const store = (work, value) =>
  page.evaluate(
    ([work, value]) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('sondra-geraeteschluessel', 1)
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('huelle', 'readwrite')
          const box = tx.objectStore('huelle')
          if (work === 'away') {
            const read = box.get('schluessel')
            read.onsuccess = () => (box.put(read.result, 'beiseite'), box.delete('schluessel'))
          } else {
            const read = box.get('beiseite')
            read.onsuccess = () => box.put(read.result, 'schluessel')
          }
          tx.oncomplete = () => (db.close(), resolve(value))
        }
      }),
    [work, value],
  )
const before = await page.evaluate(() => localStorage['sondra:saved_links'])
await store('away')
await page.reload()
const lost = page.locator('[data-geraeteschluessel="verloren"]')
await lost.waitFor({ timeout: 30_000 }).catch(() => undefined)
await page.screenshot({ path: `${OUT}schluessel-verloren.png` })
check('Schlüssel nicht zu öffnen: Sondra sagt es', (await lost.count()) === 1 && (await lost.getByText('Gelöscht ist nichts').count()) === 1)
check('… und schreibt nichts über das Verschlüsselte', (await page.evaluate(() => localStorage['sondra:saved_links'])) === before)
await store('back')
await lost.getByRole('button', { name: 'Erneut versuchen' }).click()
await page.goto(`${BASE}#merkliste`)
await panel.getByText('Frieren').first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('Ist er wieder da, öffnet „Erneut versuchen“ alles wie zuvor', await panel.getByText('Frieren').first().isVisible())
await store('away')
await page.reload()
await lost.waitFor({ timeout: 30_000 }).catch(() => undefined)
await lost.getByRole('button', { name: 'Hier neu anfangen …' }).click()
await lost.getByRole('button', { name: 'Löschen und neu anfangen' }).click()
const shown = page.locator('[role="tabpanel"]:visible')
await shown.first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('Für immer weg: auf Wunsch beginnt Sondra hier neu', (await lost.count()) === 0 && (await shown.count()) === 1 && (await shown.getByText('Frieren').count()) === 0)
check('… mit einem neuen Schlüssel', await page.evaluate(() => { localStorage.setItem('sondra:probe', 'x'); return /^§G/.test(localStorage['sondra:probe']) && localStorage.getItem('sondra:probe') === 'x' }))

await close()

/* -- The Android app: the page is new before the app is --------------------------------------------------------------- */
// The page of the app is the website, so it meets an app of 1.3.12 first — which knows nothing of a device's key — and
// the browser keeps it. Then the app is updated, and the phone's Keystore takes over (a stand-in here: it turns what
// it is given). Nothing may be lost on the way, nor lie under the old key any longer.
const browser = await launch()
const app = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' })
let keystore = false
const asked = []
await app.exposeFunction('__keystore', (action, value) => {
  asked.push(action)
  if (!keystore) return { ok: false, error: 'rejected' }
  return { ok: true, value: action === 'wrap' ? `handy:${[...value].reverse().join('')}` : [...value.slice(6)].reverse().join('') }
})
await app.addInitScript(() => {
  const port = {
    onmessage: null,
    async postMessage(raw) {
      const m = JSON.parse(raw)
      const answer = m.type === 'device-key' ? await window.__keystore(m.action, m.value) : m.type === 'opened' ? [] : { ok: false, error: 'rejected' }
      setTimeout(() => port.onmessage?.({ data: JSON.stringify({ id: m.id, answer }) }), 5)
    },
  }
  window.SondraNative = port
})
const phone = await app.newPage()
phone.on('pageerror', (e) => {
  if (!harmless(e)) errors.push(String(e))
})
const record = () => phone.evaluate(() => JSON.parse(localStorage['sondra:geraeteschluessel']))
await phone.goto(BASE)
await phone.evaluate(() => localStorage.setItem('sondra:saved_links', JSON.stringify([{ id: 'm1', title: 'Frieren', url: '', updatedAt: Date.now() }])))
await phone.goto(`${BASE}#merkliste`)
await phone.reload()
const phonePanel = phone.locator('[role="tabpanel"]')
await phonePanel.getByText('Frieren').filter({ visible: true }).first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('Android-App von 1.3.12 mit neuer Seite: verschlüsselt, der Browser hält den Schlüssel', (await record()).kind === 'browser' && asked.includes('wrap') && (await phone.evaluate(() => /^§G/.test(localStorage['sondra:saved_links']))))
keystore = true
await phone.reload()
await phonePanel.getByText('Frieren').filter({ visible: true }).first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('App aktualisiert: das Handy übernimmt den Schlüssel, die Merkliste ist da', (await record()).kind === 'android' && (await phonePanel.getByText('Frieren').filter({ visible: true }).first().isVisible()))
check('… und der Schlüssel des Browsers ist weg', !(await phone.evaluate(async () => (await indexedDB.databases()).some(({ name }) => name === 'sondra-geraeteschluessel'))))
await phone.reload()
await phonePanel.getByText('Frieren').filter({ visible: true }).first().waitFor({ timeout: 20_000 }).catch(() => undefined)
check('… und beim nächsten Start auch', (await record()).kind === 'android' && (await phonePanel.getByText('Frieren').filter({ visible: true }).first().isVisible()))
await browser.close()

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
fs.rmSync(profile, { recursive: true, force: true })
finish()
