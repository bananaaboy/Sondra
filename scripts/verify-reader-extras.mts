/**
 * Verification for Sondra 1.3.6 reader extras:
 *   - Auto-margin trim detection (`src/lib/readerTrim.ts`)
 *   - Device trim preference (`src/lib/readerDevice.ts`)
 *   - Page bookmarks CRUD, sorting & lookup (`src/lib/mangaSeries.ts`)
 *   - Bookmark sync merge with conflict resolution & tombstones (`src/lib/lesenMerge.ts`)
 *   - SQLite roundtrip & durable `lesenStore` persistence (`src/lib/lesenStore.ts`)
 */

import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

// Stub localStorage and durable app file store before importing app modules.
const store = new Map<string, string>()
const g = globalThis as unknown as Record<string, unknown>
g.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
}

const { createDurable } = await import('../desktop/durable.mjs')
const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sondra-reader-extras-'))
const durable = createDurable({ dataDir })
g.window = { sondraApp: { durable: (action: string, ...args: unknown[]) => durable.handle(action, args) } }

const { detectTrimInsets, hasTrim, trimmedRatio, TRIM_MAX_EDGE, ZERO_TRIM } = await import('../src/lib/readerTrim')
const { readReaderDevice, setReaderDevice } = await import('../src/lib/readerDevice')
const {
  activeBookmarks,
  bookmarkId,
  findSeriesBookmark,
  listSeriesBookmarks,
  mergePageBookmarks,
  prefsOf,
  reloadSeriesPrefs,
  removeSeriesBookmark,
  setSeriesBookmark,
  setSeriesPrefs,
  updateSeriesBookmarkNote,
} = await import('../src/lib/mangaSeries')
const { emptyLesen, lesenFromTables, lesenKey, lesenToTables, mergeLesen, readLesenFile } = await import('../src/lib/lesenMerge')
const { lesenStep } = await import('../src/lib/lesenDrive')
const { getLesen, hydrateLesen } = await import('../src/lib/lesenStore')
const { deserializeSondraSqlite, serializeSondraSqlite } = await import('../src/lib/sqlite')

let failures = 0
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : `  erwartet ${JSON.stringify(expected)}, war ${JSON.stringify(actual)}`}`)
}

function checkRange(label: string, value: number, min: number, max: number) {
  const ok = value >= min && value <= max
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : `  erwartet [${min}, ${max}], war ${value}`}`)
}

/** Builds a synthetic RGBA image with a background fill and an optional inner content rectangle. */
function makePage(
  width: number,
  height: number,
  bg: [number, number, number],
  content?: { x0: number; y0: number; x1: number; y1: number; color: [number, number, number] },
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i += 1) {
    buf[i * 4] = bg[0]
    buf[i * 4 + 1] = bg[1]
    buf[i * 4 + 2] = bg[2]
    buf[i * 4 + 3] = 255
  }
  if (content) {
    for (let y = content.y0; y < content.y1; y += 1) {
      for (let x = content.x0; x < content.x1; x += 1) {
        const off = (y * width + x) * 4
        buf[off] = content.color[0]
        buf[off + 1] = content.color[1]
        buf[off + 2] = content.color[2]
        buf[off + 3] = 255
      }
    }
  }
  return buf
}

/* -- 1. Auto-margin trim detection -------------------------------------------------------------------- */

{
  // White scan margins on all four sides (12% top/bottom, 15% left/right on 200x200).
  const whiteMargins = makePage(200, 200, [252, 252, 252], { x0: 30, y0: 24, x1: 170, y1: 176, color: [60, 60, 60] })
  const inset = detectTrimInsets(whiteMargins, 200, 200)
  check('Trim: weisse Ränder erkannt', hasTrim(inset), true)
  checkRange('Trim: weisser oberer Rand mit Luft', inset.top, 0.09, 0.115)
  checkRange('Trim: weisser unterer Rand mit Luft', inset.bottom, 0.09, 0.115)
  checkRange('Trim: weisser linker Rand mit Luft', inset.left, 0.12, 0.145)
  checkRange('Trim: weisser rechter Rand mit Luft', inset.right, 0.12, 0.145)
  check('Trim: Seitenverhältnis passt sich sauber an', trimmedRatio(1, inset) < 1, true)
}

{
  // Black scan margins on all four sides (10% top, 14% bottom, 12% left, 16% right).
  const blackMargins = makePage(200, 200, [8, 8, 8], { x0: 24, y0: 20, x1: 168, y1: 172, color: [190, 190, 190] })
  const inset = detectTrimInsets(blackMargins, 200, 200)
  check('Trim: schwarze Ränder erkannt', hasTrim(inset), true)
  checkRange('Trim: schwarzer oberer Rand', inset.top, 0.075, 0.095)
  checkRange('Trim: schwarzer unterer Rand', inset.bottom, 0.115, 0.135)
  checkRange('Trim: schwarzer linker Rand', inset.left, 0.095, 0.115)
  checkRange('Trim: schwarzer rechter Rand', inset.right, 0.135, 0.155)
}

{
  // Pillarboxed page: margins only on left and right.
  const pillar = makePage(200, 200, [255, 255, 255], { x0: 28, y0: 0, x1: 172, y1: 200, color: [40, 40, 40] })
  const inset = detectTrimInsets(pillar, 200, 200)
  check('Trim: nur seitliche Ränder — oben und unten bleiben 0', [inset.top, inset.bottom], [0, 0])
  checkRange('Trim: seitlicher linker Rand', inset.left, 0.11, 0.135)
  checkRange('Trim: seitlicher rechter Rand', inset.right, 0.11, 0.135)
}

{
  // Full-bleed artwork touching all four edges -> zero trim.
  const fullBleed = makePage(200, 200, [110, 110, 110])
  check('Trim: kein Rand bei vollflächiger Seite', detectTrimInsets(fullBleed, 200, 200), ZERO_TRIM)
}

{
  // Completely white and completely black separator pages -> zero trim.
  const allWhite = makePage(200, 200, [255, 255, 255])
  const allBlack = makePage(200, 200, [0, 0, 0])
  check('Trim: komplett weisse Zwischenseite bleibt unbeschnitten', detectTrimInsets(allWhite, 200, 200), ZERO_TRIM)
  check('Trim: komplett schwarze Zwischenseite bleibt unbeschnitten', detectTrimInsets(allBlack, 200, 200), ZERO_TRIM)
}

{
  // Near-empty page with only a tiny central mark -> zero trim.
  const nearlyEmpty = makePage(200, 200, [255, 255, 255], { x0: 95, y0: 95, x1: 105, y1: 105, color: [20, 20, 20] })
  check('Trim: fast leere Seite bleibt unbeschnitten', detectTrimInsets(nearlyEmpty, 200, 200), ZERO_TRIM)
}

{
  // Safety cap: huge 30% margins on left/right (content is 40% wide) must cap at TRIM_MAX_EDGE (0.22).
  const hugeMargins = makePage(200, 200, [255, 255, 255], { x0: 60, y0: 60, x1: 140, y1: 140, color: [50, 50, 50] })
  const inset = detectTrimInsets(hugeMargins, 200, 200)
  check('Trim: Sicherheits-Cap pro Kante greift bei 22 %', [inset.top, inset.right, inset.bottom, inset.left], [TRIM_MAX_EDGE, TRIM_MAX_EDGE, TRIM_MAX_EDGE, TRIM_MAX_EDGE])
}

{
  // Speech-bubble / thin-line guard: a 2px dark stroke at y=16 inside a white margin must not be clipped.
  const withThinLine = makePage(200, 200, [255, 255, 255], { x0: 30, y0: 40, x1: 170, y1: 170, color: [50, 50, 50] })
  for (let x = 90; x < 94; x += 1) {
    const off = (16 * 200 + x) * 4
    withThinLine[off] = 20
    withThinLine[off + 1] = 20
    withThinLine[off + 2] = 20
  }
  const inset = detectTrimInsets(withThinLine, 200, 200)
  check('Trim: dünne Kontur im oberen Bereich stoppt Beschnitt rechtzeitig', inset.top <= 16 / 200, true)
}

{
  // Colored background border (tinted panel) must not be mistaken for a white scan margin.
  const pastelBorder = makePage(200, 200, [255, 224, 224], { x0: 30, y0: 30, x1: 170, y1: 170, color: [50, 50, 50] })
  check('Trim: farbiger Rand wird nicht abgeschnitten', detectTrimInsets(pastelBorder, 200, 200), ZERO_TRIM)
}

{
  // Invalid/tiny inputs never throw.
  check('Trim: ungültige Grösse liefert 0', detectTrimInsets(new Uint8ClampedArray(16), 2, 2), ZERO_TRIM)
}

/* -- 2. Device trimMargins preference ----------------------------------------------------------------- */

{
  check('Gerät: Ränder abschneiden ist standardmässig aus', readReaderDevice().trimMargins, false)
  setReaderDevice({ trimMargins: true })
  check('Gerät: Ränder abschneiden lässt sich einschalten', readReaderDevice().trimMargins, true)
  setReaderDevice({ trimMargins: false })
  check('Gerät: Ränder abschneiden lässt sich ausschalten', readReaderDevice().trimMargins, false)
}

/* -- 3. Page bookmarks CRUD & sorting ----------------------------------------------------------------- */

{
  store.clear()
  reloadSeriesPrefs()
  const bm1 = setSeriesBookmark('Frieren', 'Chapter 12', 4, '  Erste Begegnung  ')
  check('Lesezeichen: ID ist normiert und stabil', bm1.id, bookmarkId('Chapter 12', 4))
  check('Lesezeichen: Notiz wird getrimmt gespeichert', bm1.note, 'Erste Begegnung')
  check('Lesezeichen: auf aktueller Seite auffindbar', findSeriesBookmark('Frieren', 'chapter 12', 4)?.id, bm1.id)
  check('Lesezeichen: auf anderer Seite nicht vorhanden', findSeriesBookmark('Frieren', 'Chapter 12', 5), null)

  const bm2 = setSeriesBookmark('Frieren', 'Chapter 3', 10)
  const bm3 = setSeriesBookmark('Frieren', 'Chapter 12', 1, 'Anfang der Szene')
  const chapters = [{ title: 'Chapter 3' }, { title: 'Chapter 12' }]
  const sortedByChapter = listSeriesBookmarks('Frieren', chapters)
  check(
    'Lesezeichen: mit Kapitelliste nach Lese-Reihenfolge sortiert',
    sortedByChapter.map((b) => `${b.chapter}#${b.page}`),
    ['Chapter 3#10', 'Chapter 12#1', 'Chapter 12#4'],
  )

  const updated = updateSeriesBookmarkNote('Frieren', bm1.id, 'Neue Notiz')
  check('Lesezeichen: Notiz aktualisiert und Zeitstempel erhöht', [updated?.note, (updated?.updatedAt ?? 0) > bm1.updatedAt], ['Neue Notiz', true])
  const cleared = updateSeriesBookmarkNote('Frieren', bm1.id, '   ')
  check('Lesezeichen: leere Notiz entfernt das Feld', 'note' in (cleared ?? {}), false)

  check('Lesezeichen: Entfernen gibt true zurück', removeSeriesBookmark('Frieren', bm2.id), true)
  check('Lesezeichen: zweites Entfernen gibt false zurück', removeSeriesBookmark('Frieren', bm2.id), false)
  check('Lesezeichen: entferntes fehlt in aktiver Liste', listSeriesBookmarks('Frieren', chapters).map((b) => b.id), [bm3.id, bm1.id])
  const rawTombstone = prefsOf('Frieren').bookmarks?.find((b) => b.id === bm2.id)
  check('Lesezeichen: Tombstone bleibt mit deletedAt erhalten', typeof rawTombstone?.deletedAt, 'number')

  // Re-adding a previously deleted bookmark resurrects it cleanly with a newer timestamp.
  const resurrected = setSeriesBookmark('Frieren', 'Chapter 3', 10, 'Wieder gemerkt')
  check('Lesezeichen: neu gesetztes nach Löschung ist aktiv', [resurrected.deletedAt, resurrected.note, resurrected.updatedAt > (rawTombstone?.deletedAt ?? 0)], [undefined, 'Wieder gemerkt', true])
  check('Lesezeichen: Entfernen über Kapitel+Seite funktioniert', removeSeriesBookmark('Frieren', 'chapter 3', 10), true)
  check('Lesezeichen: nach Kapitel+Seite-Entfernen nicht mehr aktiv', findSeriesBookmark('Frieren', 'Chapter 3', 10), null)
}

/* -- 4. Merge in lesenMerge.ts (conflict, concurrent edits, tombstones) & SQLite roundtrip ------------ */

{
  const local = emptyLesen()
  const remote = emptyLesen()
  const idA = bookmarkId('Kapitel 1', 2)
  const idB = bookmarkId('Kapitel 2', 7)
  const idC = bookmarkId('Kapitel 3', 0)

  local.series['berserk'] = {
    rating: 4,
    updatedAt: 100,
    bookmarks: [
      { id: idA, chapter: 'Kapitel 1', page: 2, note: 'Alt', createdAt: 50, updatedAt: 100 },
      { id: idB, chapter: 'Kapitel 2', page: 7, note: 'Nur lokal', createdAt: 60, updatedAt: 120 },
      { id: idC, chapter: 'Kapitel 3', page: 0, note: 'Wird gelöscht', createdAt: 70, updatedAt: 130 },
    ],
  }
  remote.series['berserk'] = {
    rating: 5,
    updatedAt: 250,
    bookmarks: [
      { id: idA, chapter: 'Kapitel 1', page: 2, note: 'Neu von drüben', createdAt: 50, updatedAt: 200 },
      { id: idC, chapter: 'Kapitel 3', page: 0, createdAt: 70, updatedAt: 220, deletedAt: 220 },
    ],
  }

  const mergedAB = mergeLesen(local, remote)
  const mergedBA = mergeLesen(remote, local)
  const activeAB = activeBookmarks(mergedAB.file.series['berserk'])
  const activeBA = activeBookmarks(mergedBA.file.series['berserk'])

  check('Merge: neuere Serien-Bewertung gewinnt', mergedAB.file.series['berserk'].rating, 5)
  check('Merge: Konflikt auf gleicher ID — neuere Notiz gewinnt', activeAB.find((b) => b.id === idA)?.note, 'Neu von drüben')
  check('Merge: nur lokales Lesezeichen bleibt trotz neuerer Remote-Serie erhalten', activeAB.find((b) => b.id === idB)?.note, 'Nur lokal')
  check('Merge: Tombstone aus Remote verhindert Wiederauftauchen', activeAB.find((b) => b.id === idC), undefined)
  check('Merge: Tombstone bleibt in beiden Richtungen wirksam', [activeAB.map((b) => b.id), activeBA.map((b) => b.id)], [activeBA.map((b) => b.id), activeBA.map((b) => b.id)])
  check('Merge: Schlüssel ist symmetrisch (kein Schreib-Pingpong)', lesenKey(mergedAB.file), lesenKey(mergedBA.file))

  const idempotent = mergeLesen(mergedAB.file, mergedAB.file)
  check('Merge: idempotent ohne Änderungen', [lesenKey(idempotent.file) === lesenKey(mergedAB.file), idempotent.received.series], [true, 0])

  // Newer remote series without any bookmarks must still preserve local bookmarks.
  const onlyLocalBm = emptyLesen()
  const newerRemoteNoBm = emptyLesen()
  onlyLocalBm.series['monster'] = {
    updatedAt: 100,
    bookmarks: [{ id: idA, chapter: 'Kapitel 1', page: 2, note: 'Bleibt da', createdAt: 90, updatedAt: 100 }],
  }
  newerRemoteNoBm.series['monster'] = { rating: 5, updatedAt: 500 }
  const mergedOneSide = mergeLesen(onlyLocalBm, newerRemoteNoBm)
  check('Merge: Lesezeichen bleiben erhalten wenn Gegenseite neuer aber ohne Lesezeichen ist', [mergedOneSide.file.series['monster']?.rating, activeBookmarks(mergedOneSide.file.series['monster']).length], [5, 1])

  // Re-adding after tombstone with a later timestamp wins over the older tombstone.
  const afterResurrect = mergePageBookmarks(
    [{ id: idC, chapter: 'Kapitel 3', page: 0, createdAt: 70, updatedAt: 220, deletedAt: 220 }],
    [{ id: idC, chapter: 'Kapitel 3', page: 0, note: 'Zurück', createdAt: 300, updatedAt: 300 }],
  )
  check('Merge: späteres Neu-Setzen schlägt älteren Tombstone', [afterResurrect?.[0]?.deletedAt, afterResurrect?.[0]?.note], [undefined, 'Zurück'])

  // JSON LesenFile roundtrip preserves bookmarks and tombstones.
  const parsedJson = readLesenFile(JSON.stringify(mergedAB.file))
  check('JSON: readLesenFile erhält Lesezeichen inkl. Tombstones', parsedJson?.series['berserk']?.bookmarks, mergedAB.file.series['berserk']?.bookmarks)

  // SQLite roundtrip preserves bookmarks and tombstones via `extra_json`.
  const sqliteBytes = serializeSondraSqlite({ items: [], removed: {}, lesen: lesenToTables(mergedAB.file) })
  const back = deserializeSondraSqlite(sqliteBytes).lesen
  const roundtripped = back ? lesenFromTables(back) : emptyLesen()
  check('SQLite: Lesezeichen inkl. Tombstones überstehen Roundtrip vollständig', roundtripped.series['berserk']?.bookmarks, mergedAB.file.series['berserk']?.bookmarks)

  // Drive sync step (`lesenStep`) applies remote bookmarks & tombstones into local store.
  store.clear()
  reloadSeriesPrefs()
  setSeriesBookmark('Berserk', 'Kapitel 3', 0, 'Lokal noch da')
  const synced = lesenStep(mergedAB.file)
  reloadSeriesPrefs()
  check('Drive: lesenStep übernimmt Remote-Lesezeichen', findSeriesBookmark('Berserk', 'Kapitel 1', 2)?.note, 'Neu von drüben')
  check('Drive: lesenStep meldet Änderung für Remote-Abgleich', synced.changed, true)
}

/* -- 5. Durable persistence in lesenStore ------------------------------------------------------------- */

{
  store.clear()
  reloadSeriesPrefs()
  setSeriesPrefs('Vagabond', { status: 'reading' })
  setSeriesBookmark('Vagabond', 'Kapitel 88', 11, 'Schwertkampf im Regen')
  // The app's copy is written in the background: wait until it holds the bookmark (a fixed 60 ms was too short on
  // the slower Arm runner), at most five seconds.
  for (let waited = 0; waited < 5000; waited += 50) {
    const held = (await durable.handle('read', [])) as Record<string, unknown>
    if (JSON.stringify(held).includes('Schwertkampf im Regen')) break
    await new Promise((resolve) => setTimeout(resolve, 50))
  }

  const rawBefore = getLesen('sondra:lesen:serien')
  check('Store: Lesezeichen liegen in sondra:lesen:serien', Boolean(rawBefore?.includes('Schwertkampf im Regen')), true)

  // Clear localStorage completely and hydrate from the durable app store.
  store.clear()
  reloadSeriesPrefs()
  check('Store: nach Leeren von localStorage zunächst leer', listSeriesBookmarks('Vagabond'), [])

  const changed = await hydrateLesen()
  reloadSeriesPrefs()
  check('Store: hydrateLesen meldet wiederhergestellte Serien-Daten', changed.includes('sondra:lesen:serien'), true)
  const restored = findSeriesBookmark('Vagabond', 'Kapitel 88', 11)
  check('Store: Lesezeichen und Notiz sind nach Hydrierung vollständig zurück', [restored?.chapter, restored?.page, restored?.note], ['Kapitel 88', 11, 'Schwertkampf im Regen'])
}

await fs.rm(dataDir, { recursive: true, force: true })
if (failures > 0) {
  console.error(`\n${failures} Prüfung(en) fehlgeschlagen.`)
  process.exit(1)
}
console.log('\nLeser-Extras (Randbeschnitt & Lesezeichen): alles in Ordnung.')
process.exit(0)
