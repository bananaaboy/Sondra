/**
 * Verifies the gallery additions (`src/lib/gallery.ts`):
 * favorites toggle & persistence, timestamp merge (`mergeGalleryMeta`), key promotion,
 * slideshow step/progress logic, pinch-zoom & pan clamp math, and `GalleryEditLink` / `saveEditedToGallery`.
 *
 *   npx esbuild scripts/verify-gallery-extras.mts --bundle --platform=node --format=esm --log-level=warning --external:node-unrar-js --external:pdfjs-dist --external:*?url --outfile=node_modules/.verify-gallery-extras.mjs && node node_modules/.verify-gallery-extras.mjs
 */

class MemoryStorage {
  #map = new Map<string, string>()
  get length() {
    return this.#map.size
  }
  key(index: number) {
    return [...this.#map.keys()][index] ?? null
  }
  getItem(key: string) {
    return this.#map.has(key) ? this.#map.get(key)! : null
  }
  setItem(key: string, value: string) {
    this.#map.set(key, String(value))
  }
  removeItem(key: string) {
    this.#map.delete(key)
  }
  clear() {
    this.#map.clear()
  }
}

/* -- Minimal in-memory IndexedDB stub for `saveEditedToGallery` tests ----------------------------------- */

function createMemoryIndexedDb() {
  const stores = new Map<string, Map<string, Record<string, unknown>>>()
  const ensureStore = (name: string) => {
    let store = stores.get(name)
    if (!store) {
      store = new Map()
      stores.set(name, store)
    }
    return store
  }

  const makeReq = <T,>(result: T) => {
    const req: { result: T; onsuccess?: () => void; onerror?: () => void } = { result }
    queueMicrotask(() => req.onsuccess?.())
    return req
  }

  const db = {
    createObjectStore(name: string) {
      ensureStore(name)
      return { createIndex: () => ({}) }
    },
    transaction(names: string[]) {
      for (const name of names) ensureStore(name)
      const tx: {
        oncomplete?: () => void
        onerror?: () => void
        onabort?: () => void
        error?: unknown
        objectStore: (name: string) => unknown
      } = {
        objectStore(name: string) {
          const map = ensureStore(name)
          return {
            getAll: () => makeReq([...map.values()]),
            get: (key: string) => makeReq(map.get(key)),
            put: (value: Record<string, unknown>) => {
              map.set(String(value.id), value)
              return makeReq(value.id)
            },
            delete: (key: string) => {
              map.delete(key)
              return makeReq(undefined)
            },
            index: (field: string) => ({
              getAll: (range: { value?: unknown }) =>
                makeReq([...map.values()].filter((entry) => entry[field] === range?.value)),
            }),
          }
        },
      }
      queueMicrotask(() => queueMicrotask(() => tx.oncomplete?.()))
      return tx
    },
  }

  return {
    stores,
    idb: {
      open() {
        const req: { result: typeof db; onupgradeneeded?: () => void; onsuccess?: () => void; onerror?: () => void } = {
          result: db,
        }
        queueMicrotask(() => {
          req.onupgradeneeded?.()
          req.onsuccess?.()
        })
        return req
      },
    },
    keyRange: {
      only: (value: unknown) => ({ value }),
    },
  }
}

const storage = new MemoryStorage()
const fakeDb = createMemoryIndexedDb()
;(globalThis as { localStorage?: unknown }).localStorage = storage
;(globalThis as { indexedDB?: unknown }).indexedDB = fakeDb.idb
;(globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = fakeDb.keyRange

const gallery = await import('../src/lib/gallery')

let failures = 0
let passed = 0
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) passed += 1
  else failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : `  erwartet ${JSON.stringify(expected)}, war ${JSON.stringify(actual)}`}`)
}

function approx(label: string, actual: number, expected: number, eps = 0.01) {
  const ok = Number.isFinite(actual) && Math.abs(actual - expected) <= eps
  if (ok) passed += 1
  else failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : `  erwartet ~${expected}, war ${actual}`}`)
}

/* -- 1. Favorites toggle, keys, persistence & notifications --------------------------------------------- */

check('Schlüssel für Drive-Bild nutzt driveId', gallery.galleryItemKey({ id: 'loc-1', driveId: 'drv-42', name: 'Strand.png' }), 'drive:drv-42')
check('Schlüssel für lokales App-Bild nutzt local:id', gallery.galleryItemKey({ id: 'loc-2', name: 'Foto.jpg', folderKind: 'app' }), 'local:loc-2')
check(
  'Schlüssel für Geräte-Ordner nutzt device:id',
  gallery.galleryItemKey({ id: 'dev-1/Urlaub/001.jpg', name: 'Urlaub/001.jpg', folderKind: 'device' }),
  'device:dev-1/Urlaub/001.jpg',
)

let notifyCount = 0
const unsub = gallery.onGalleryMetaChange(() => {
  notifyCount += 1
})

const driveItem = { id: 'a1', driveId: 'drv-1', name: 'Sonne.png', folderId: 'screenshots', folderKind: 'app' as const }
const deviceItem = { id: 'dev-9/2026/Berg.jpg', name: '2026/Berg.jpg', folderId: 'dev-9', folderKind: 'device' as const }

check('Unmarkiertes Bild ist kein Favorit', gallery.isGalleryFavorite(driveItem), false)
check('toggleGalleryFavorite setzt Stern auf true', gallery.toggleGalleryFavorite(driveItem, 1000), true)
check('isGalleryFavorite erkennt gesetzten Favorit', gallery.isGalleryFavorite(driveItem), true)
check('Favorit wird in localStorage gespeichert', JSON.parse(storage.getItem(gallery.GALLERY_META_KEY) ?? '{}').items?.['drive:drv-1'], {
  favorite: true,
  favoriteAt: 1000,
})
check('Lokales Umschalten feuert Change-Notification', notifyCount, 1)

check('Geräte-Ordner-Bild lässt sich ebenfalls favorisieren', gallery.toggleGalleryFavorite(deviceItem, 1100), true)
check('Geräte-Ordner-Favorit ist aktiv', gallery.isGalleryFavorite(deviceItem), true)
check('toggleGalleryFavorite entfernt Stern wieder', gallery.toggleGalleryFavorite(driveItem, 1500), false)
check('Entfernter Favorit behält Tombstone mit neuerem Timestamp', gallery.readGalleryMeta().items['drive:drv-1'], {
  favorite: false,
  favoriteAt: 1500,
})

// Reloading from localStorage preserves state.
gallery.useGalleryMeta.setState(gallery.emptyGalleryMeta(), true)
check('Nach Zurücksetzen im Speicher ist Favorit temporär false', gallery.isGalleryFavorite(deviceItem), false)
gallery.reloadGalleryMeta()
check('reloadGalleryMeta stellt Favoriten aus localStorage wieder her', gallery.isGalleryFavorite(deviceItem), true)

// Alias lookup & key promotion when an offline image gets a Drive id.
gallery.setGalleryFavorite({ id: 'offline-7', name: 'Skizze.png', folderKind: 'app' }, true, 2000)
check('Alias-Suche erkennt Offline-Favorit auch schon mit neuem driveId', gallery.isGalleryFavorite({ id: 'offline-7', driveId: 'drv-7' }), true)
check('promoteGalleryMetaKey überführt local-Schlüssel nach drive-Schlüssel', gallery.promoteGalleryMetaKey('local:offline-7', 'drive:drv-7'), true)
check('Alter local-Schlüssel ist nach Promotion entfernt', gallery.readGalleryMeta().items['local:offline-7'], undefined)
check('Neuer drive-Schlüssel trägt den Favoriten-Stand', gallery.readGalleryMeta().items['drive:drv-7'], { favorite: true, favoriteAt: 2000 })

// Remote apply must NOT fire local change notification (avoids sync feedback loop).
const beforeRemoteApply = notifyCount
gallery.applyGalleryMeta(gallery.readGalleryMeta(), { notifyLocal: false })
check('Remote applyGalleryMeta löst keine lokale Change-Notification aus', notifyCount, beforeRemoteApply)
unsub()

/* -- 2. Timestamp merge (`mergeGalleryMeta`) ------------------------------------------------------------ */

const localMeta = gallery.parseGalleryMeta({
  version: 1,
  updatedAt: 3000,
  items: {
    'drive:keep-local': { favorite: false, favoriteAt: 3000 },
    'drive:take-remote': { favorite: true, favoriteAt: 1000 },
    'drive:tie': { favorite: false, favoriteAt: 2000 },
    'device:only-local': { favorite: true, favoriteAt: 1500 },
  },
})

const remoteMeta = gallery.parseGalleryMeta({
  version: 1,
  updatedAt: 2500,
  items: {
    'drive:keep-local': { favorite: true, favoriteAt: 1200 },
    'drive:take-remote': { favorite: false, favoriteAt: 2500 },
    'drive:tie': { favorite: true, favoriteAt: 2000 },
    'drive:only-remote': { favorite: true, favoriteAt: 2200 },
  },
})

const merged = gallery.mergeGalleryMeta(localMeta, remoteMeta)
check('Merge: älterer Remote-Stand überschreibt neueres lokales Entfernen nie', merged.items['drive:keep-local'], { favorite: false, favoriteAt: 3000 })
check('Merge: neuerer Remote-Stand gewinnt über älteren lokalen Stand', merged.items['drive:take-remote'], { favorite: false, favoriteAt: 2500 })
check('Merge: gleicher Timestamp bevorzugt deterministisch favorite=true', merged.items['drive:tie'], { favorite: true, favoriteAt: 2000 })
check('Merge: rein lokale Einträge bleiben erhalten', merged.items['device:only-local'], { favorite: true, favoriteAt: 1500 })
check('Merge: neue Remote-Einträge werden übernommen', merged.items['drive:only-remote'], { favorite: true, favoriteAt: 2200 })
check('Merge: updatedAt ist das Maximum aller Zeitstempel', merged.updatedAt, 3000)
check('parseGalleryMeta fängt kaputtes JSON sauber ab', gallery.parseGalleryMeta('{kaputt'), gallery.emptyGalleryMeta())
check('sameGalleryMeta erkennt Gleichheit unabhängig von Schlüsselreihenfolge', gallery.sameGalleryMeta(merged, gallery.mergeGalleryMeta(remoteMeta, localMeta)), true)

const syncable = gallery.driveSyncableMeta(merged)
check('driveSyncableMeta filtert rein lokale/Geräte-Schlüssel aus', Object.keys(syncable.items).sort(), [
  'drive:keep-local',
  'drive:only-remote',
  'drive:take-remote',
  'drive:tie',
])
check('GALLERY_META_FILE ist .sondra-galerie.json', gallery.GALLERY_META_FILE, '.sondra-galerie.json')

// Local toggle without explicit timestamp always beats a future-clocked remote entry.
const futureStamp = Date.now() + 60_000
gallery.applyGalleryMeta(
  gallery.parseGalleryMeta({
    version: 1,
    updatedAt: futureStamp,
    items: { 'drive:skew': { favorite: true, favoriteAt: futureStamp } },
  }),
  { notifyLocal: false },
)
gallery.toggleGalleryFavorite({ id: 'skew-local', driveId: 'skew' })
const afterSkew = gallery.readGalleryMeta().items['drive:skew']
check('Lokales Umschalten schlägt Uhr-Abweichung eines anderen Geräts', afterSkew?.favorite === false && (afterSkew?.favoriteAt ?? 0) > futureStamp, true)

/* -- 3. Slideshow step & progress logic ----------------------------------------------------------------- */

check('Diashow-Tempi sind 3, 5, 8, 12 Sekunden', [...gallery.SLIDESHOW_SECONDS], [3, 5, 8, 12])
check('Diashow: Schritt 0 -> 1 bei 3 Bildern', gallery.nextSlideshowIndex(0, 3), 1)
check('Diashow: Schritt 1 -> 2 bei 3 Bildern', gallery.nextSlideshowIndex(1, 3), 2)
check('Diashow: am Ende springt Schleife zurück auf 0', gallery.nextSlideshowIndex(2, 3, true), 0)
check('Diashow: ohne Schleife endet am letzten Bild mit null', gallery.nextSlideshowIndex(2, 3, false), null)
check('Diashow: leere Liste liefert null', gallery.nextSlideshowIndex(0, 0), null)
check('Diashow: Fortschritt bei halber Dauer ist 0.5', gallery.slideshowProgress(2500, 5), 0.5)
check('Diashow: Fortschritt wird auf [0, 1] begrenzt', [gallery.slideshowProgress(-50, 5), gallery.slideshowProgress(9999, 5)], [0, 1])

/* -- 4. Pinch-zoom & pan clamp math --------------------------------------------------------------------- */

check('clampGalleryZoom begrenzt auf [1, 4]', [gallery.clampGalleryZoom(0.4), gallery.clampGalleryZoom(2.2), gallery.clampGalleryZoom(9), gallery.clampGalleryZoom(Number.NaN)], [1, 2.2, 4, 1])

const vp = { width: 800, height: 600 }
const fullContent = { width: 800, height: 600 }
const portraitContent = { width: 300, height: 600 }

check('clampGalleryPan bei 1x ist immer (0, 0)', gallery.clampGalleryPan({ x: 120, y: -80 }, 1, vp, fullContent), { x: 0, y: 0 })
check('clampGalleryPan bei 2x begrenzt auf ±400 / ±300', gallery.clampGalleryPan({ x: 900, y: -500 }, 2, vp, fullContent), { x: 400, y: -300 })
check('clampGalleryPan bei Hochformat-Bild (600px breit < 800px Viewport) hält x=0 und begrenzt y', gallery.clampGalleryPan({ x: 150, y: 450 }, 2, vp, portraitContent), { x: 0, y: 300 })

// Zooming around an off-center point keeps the focal point fixed under the pointer.
const zoomedOffCenter = gallery.zoomAroundPoint({ scale: 1, x: 0, y: 0 }, 2, { x: 500, y: 350 }, { x: 400, y: 300 }, vp, fullContent)
check('zoomAroundPoint zentriert Zoom auf den Zielpunkt', zoomedOffCenter, { scale: 2, x: -100, y: -50 })

// Two-finger pinch with spread + midpoint drag.
const pinched = gallery.pinchGalleryTransform(
  { scale: 1, x: 0, y: 0 },
  { x: 440, y: 320 },
  { x: 460, y: 310 },
  2,
  { x: 400, y: 300 },
  vp,
  fullContent,
)
approx('pinchGalleryTransform skaliert mit Faktor 2', pinched.scale, 2)
approx('pinchGalleryTransform hält Finger-Mitte in X stabil', pinched.x, -20)
approx('pinchGalleryTransform hält Finger-Mitte in Y stabil', pinched.y, -30)

const pinchedUnderMin = gallery.pinchGalleryTransform({ scale: 1.5, x: 50, y: -40 }, { x: 400, y: 300 }, { x: 410, y: 310 }, 0.3, { x: 400, y: 300 }, vp, fullContent)
check('Pinch unter 1x setzt sauber auf 1x und (0, 0) zurück', pinchedUnderMin, { scale: 1, x: 0, y: 0 })

// Double-tap toggles between 1x and 2.5x.
const doubleIn = gallery.toggleDoubleTapZoom({ scale: 1, x: 0, y: 0 }, { x: 450, y: 300 }, { x: 400, y: 300 }, vp, fullContent)
check('Doppel-Tipp wechselt von 1x auf 2,5x zentriert', doubleIn, { scale: 2.5, x: -75, y: 0 })
check('Zweiter Doppel-Tipp setzt sauber auf 1x zurück', gallery.toggleDoubleTapZoom(doubleIn, { x: 450, y: 300 }, { x: 400, y: 300 }, vp, fullContent), { scale: 1, x: 0, y: 0 })

// Step zoom for +/- keys and badge formatting.
check('stepGalleryZoom + und - durchlaufen die Zoom-Stufen', [gallery.stepGalleryZoom(1, 'in'), gallery.stepGalleryZoom(1.5, 'in'), gallery.stepGalleryZoom(2.5, 'out'), gallery.stepGalleryZoom(1, 'out')], [1.25, 2, 2, 1])
check('formatGalleryZoom formatiert Prozentanzeige', [gallery.formatGalleryZoom(1.5), gallery.formatGalleryZoom(2.5)], ['150 %', '250 %'])

/* -- 5. GalleryEditLink bridge & saveEditedToGallery ---------------------------------------------------- */

check('Anfangs ist kein GalleryEditLink gesetzt', gallery.getGalleryEditLink(), null)

let failedNoLink = ''
try {
  await gallery.saveEditedToGallery(new Blob(['x'], { type: 'image/png' }), 'test.png', 'copy')
} catch (error) {
  failedNoLink = error instanceof Error ? error.message : String(error)
}
check('saveEditedToGallery ohne Link liefert klare Meldung ohne Eszett', failedNoLink.length > 0 && !failedNoLink.includes('\u00df'), true)

const urlaub = await gallery.createFolder('Urlaub')
const origId = await gallery.addImage(urlaub.id, new Blob(['original-bytes'], { type: 'image/png' }), 'Strand.png')
const origRecord = await gallery.getRecord(origId)
await gallery.putRecord({ ...origRecord!, driveId: 'drv-orig-1', syncedFolder: urlaub.id })
gallery.setGalleryFavorite({ id: origId, driveId: 'drv-orig-1' }, true, 5000)

const link: import('../src/lib/gallery').GalleryEditLink = {
  itemId: origId,
  folderId: urlaub.id,
  folderKind: 'app',
  folderName: urlaub.name,
  name: 'Strand.png',
  assetId: 'asset-42',
  driveId: 'drv-orig-1',
}
gallery.setGalleryEditLink(link)
check('getGalleryEditLink findet passenden Link über assetId', gallery.getGalleryEditLink('asset-42')?.itemId, origId)
check('getGalleryEditLink ignoriert fremde assetId', gallery.getGalleryEditLink('asset-other'), null)

let savedEvents = 0
const removedDriveIds: string[] = []
gallery.setGallerySavedListener(() => {
  savedEvents += 1
})
gallery.setRemovedListener((driveId) => {
  removedDriveIds.push(driveId)
})

const copyRes = await gallery.saveEditedToGallery(new Blob(['copy-bytes'], { type: 'image/webp' }), 'Strand (bearbeitet).webp', 'copy')
check('saveEditedToGallery(copy) legt neues Bild im selben App-Ordner an', copyRes.mode === 'copy' && copyRes.folderId === urlaub.id && copyRes.id !== origId && copyRes.name === 'Strand (bearbeitet).webp', true)
check('saveEditedToGallery(copy) benachrichtigt Listener', savedEvents, 1)

const replaceRes = await gallery.saveEditedToGallery(new Blob(['replaced-bytes'], { type: 'image/webp' }), 'Strand.webp', 'replace')
const replacedRecord = await gallery.getRecord(origId)
check('saveEditedToGallery(replace) behält Datensatz-ID und aktualisiert Namen', replaceRes.mode === 'replace' && replaceRes.id === origId && replacedRecord?.name === 'Strand.webp', true)
check('saveEditedToGallery(replace) leert alte driveId für sauberen Re-Upload', replacedRecord?.driveId, undefined)
check('saveEditedToGallery(replace) räumt alte Drive-Datei über Listener auf', removedDriveIds, ['drv-orig-1'])
check('saveEditedToGallery(replace) erhält Favoriten-Markierung über Drive-Wechsel', gallery.isGalleryFavorite({ id: origId }), true)

// Device folder link must never replace, always saves a copy into Screenshots.
gallery.setGalleryEditLink({
  itemId: 'dev-1/Kamera/IMG_01.jpg',
  folderId: 'dev-1',
  folderKind: 'device',
  folderName: 'Kamera',
  name: 'Kamera/IMG_01.jpg',
  assetId: 'asset-dev',
})
const deviceSave = await gallery.saveEditedToGallery(new Blob(['dev-edited'], { type: 'image/jpeg' }), 'IMG_01.jpg', 'replace')
check('Geräte-Ordner-Link fällt bei replace sicher auf Kopie in Screenshots zurück', { mode: deviceSave.mode, folderId: deviceSave.folderId }, { mode: 'copy', folderId: gallery.SCREENSHOTS })

gallery.clearGalleryEditLink('asset-wrong')
check('clearGalleryEditLink mit anderer assetId lässt aktiven Link bestehen', gallery.getGalleryEditLink('asset-dev')?.itemId, 'dev-1/Kamera/IMG_01.jpg')
gallery.clearGalleryEditLink('asset-dev')
check('clearGalleryEditLink mit passender assetId löscht den Link', gallery.getGalleryEditLink(), null)

console.log(`\n${passed} Prüfungen bestanden, ${failures} fehlgeschlagen.`)
if (failures > 0) process.exit(1)
