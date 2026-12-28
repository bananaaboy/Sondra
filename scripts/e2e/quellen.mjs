// „Quellen“ in „Lesen“, as the Android app shows it — with a stand-in for the app (`SondraNative`):
// nothing built in, a store added by its address with its key shown first, an extension installed,
// one tile per extension whatever its languages, the languages chosen once for every list, one search
// over all sources, a title kept and read straight from its source (`/__app/quellen/seite`) without
// downloading, „Migrieren …“ to another source with what was read going along by number, chapters
// downloaded with one failing and „Erneut versuchen“, and the library reading what lies on the phone
// (`/__app/mihon/…` with Range, served here). An app before 1.2.12 answers `rejected`:
// the page says to update. On the website without the app there is no „Quellen“ at all.
// The real extension on a real Android is android/launch-check.sh (QuellenProbe).
import { deflateSync } from 'node:zlib'

import { BASE, OUT, check, create as driveCreate, drive as fakeDrive, files as driveFiles, finish, harmless, launch } from './lib.mjs'

/* -- A real PNG and a real CBZ ---------------------------------------------------------------------- */
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}
const png = (w, h, [r, g, b]) => {
  const row = Buffer.alloc(1 + w * 3)
  for (let x = 0; x < w; x += 1) row.set([r, g, b], 1 + x * 3)
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const raw = Buffer.concat(Array.from({ length: h }, () => row))
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const zip = (entries) => {
  const parts = []
  const central = []
  let offset = 0
  for (const [name, data] of entries) {
    const n = Buffer.from(name)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc32(data), 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(n.length, 26)
    parts.push(local, n, data)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(20, 4)
    c.writeUInt16LE(20, 6)
    c.writeUInt32LE(crc32(data), 16)
    c.writeUInt32LE(data.length, 20)
    c.writeUInt32LE(data.length, 24)
    c.writeUInt16LE(n.length, 28)
    c.writeUInt32LE(offset, 42)
    central.push(c, n)
    offset += 30 + n.length + data.length
  }
  const dir = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, dir, end])
}
const CBZ = zip(Array.from({ length: 4 }, (_, i) => [`${String(i + 1).padStart(3, '0')}.png`, png(300, 450, [60 + i * 40, 90, 140])]))
const COVER = png(200, 300, [30, 110, 90])
const KEY = '9add655a78e96c4ec7a53ef89dccb557cb5d767489fac5e785d671a5a75d4da2'

/* -- The stand-in for the app ----------------------------------------------------------------------- */
function bridge({ key, cbzSize, coverSize, cbz, cover, old, version, ready, place, legacySwitch, settingsFail }) {
  const send = (data) => setTimeout(() => window.SondraNative.onmessage?.({ data: JSON.stringify(data) }), 5)
  const state = { stores: [], installed: [], kept: [], jobs: [], asked: [], failedOnce: ready === true, refused: [], fresh: true, inDrive: [] }
  // From 1.2.16 the app keeps where chapters go, how many at once and the limit; 1.2.15 and before do not.
  const hasSettings = !['1.2.12', '1.2.15'].includes(version)
  // From 1.2.17: „Nur Drive“ picked on purpose takes older chapters along, and new chapters come as a notice.
  const is117 = hasSettings && version !== '1.2.16'
  // From 1.2.18: under „Nur Drive“ a chapter asked for with `direct` goes straight to Drive with the page's access
  // (`drive-token`) — nothing on the phone. The stand-in uploads it itself, as the app does (`DriveDirect`).
  const is118 = is117 && version !== '1.2.17'
  // From 1.2.19: the list is checked against the phone (`verify`) and Drive (`drive-state`), chapters can be deleted.
  const is119 = is118 && version !== '1.2.18'
  // From 1.2.20: up to eight chapters at once, and a title opened from its web address (`open-url`).
  const is120 = is119 && version !== '1.2.19'
  // A link shared with Sondra from the browser waits here until the page takes it (`opened`, as `Bridge.received`).
  state.shared = []
  state.immersive = []
  // Phone files that are gone without the list knowing (deleted by hand, a new install): as MediaStore would answer.
  state.phoneGone = []
  state.deleted = []
  state.access = null
  state.tokens = []
  state.wanted = 0
  state.everPhone = false
  state.notices = []
  state.extra = 0
  state.settings = { place: place ?? 'drive', chapters: 2, pages: 4, limitMb: 0 }
  if (place) state.fresh = false
  if (legacySwitch) localStorage.setItem('sondra:quellen:nach-drive', legacySwitch)
  window.__quellen = state
  const offers = [
    { name: 'Beispielquelle', pkg: 'ext.de.beispiel', lang: 'de', nsfw: false, langs: ['de'] },
    { name: 'Example Source', pkg: 'ext.en.example', lang: 'en', nsfw: false, langs: ['en'] },
    { name: 'Source exemple', pkg: 'ext.fr.exemple', lang: 'fr', nsfw: false, langs: ['fr'] },
    // One extension, four languages — as Mihon's „all“ extensions: one tile, not four.
    { name: 'Mangaquelle', pkg: 'ext.all.manga', lang: 'all', nsfw: false, langs: ['de', 'en', 'fr', 'ja'] },
    { name: 'Erwachsene Quelle', pkg: 'ext.de.adult', lang: 'de', nsfw: true, langs: ['de'] },
  ].map((o) => ({ ...o, icon: '', version: '1.4.2', versionCode: 2, supported: true, installed: null, sources: o.langs.map((lang) => ({ name: o.name, lang })) }))
  const store = { indexUrl: 'https://store.example/index.min.json', name: 'Beispiel-Store', badge: '', signingKey: key, website: 'https://store.example' }
  const isMq = (source) => String(source).startsWith('ext.all.manga')
  // The same story in Mangaquelle names its chapters otherwise: migrating matches them by number.
  const chaptersOf = (source) =>
    isMq(source)
      ? [1, 2, 3, 4].map((n) => ({ url: `/mq/c/${n}`, name: `Ch. ${n}`, scanlator: '', number: n, date: Date.UTC(2026, 10, n), kept: false })).reverse()
      : Array.from({ length: 3 + state.extra }, (_, i) => i + 1).map((n) => ({ url: `/c/${n}`, name: `Kapitel ${n}`, scanlator: 'Gruppe', number: n, date: Date.UTC(2026, 10, n), kept: false })).reverse()
  // As newer extensions (source-api 1.6): the chapter's id lives in `memo`, and a chapter handed back without it
  // is refused with „Refresh the chapter list“ — the error a real phone showed until the memo went with every chapter.
  const memoed = version !== '1.2.12'
  const withMemo = (chapter) => (memoed ? { ...chapter, memo: JSON.stringify({ id: chapter.url }) } : chapter)
  const memoMissing = (chapter) => memoed && chapter.memo !== JSON.stringify({ id: chapter.url })
  const manga = (source, n) =>
    isMq(source) ? { url: `/mq/${n}`, title: n === 1 ? 'Sternenpfad' : `Manga ${n}`, thumbnail: `https://img.example/mq${n}.png` } : { url: `/m/${n}`, title: n === 1 ? 'Sternenpfad' : `Titel ${n}`, thumbnail: `https://img.example/${n}.png` }
  const bytesOf = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  const FOLDER = 'application/vnd.google-apps.folder'
  let folderTurn = Promise.resolve()
  // As `DriveDirect`: wait for the page's access (asking it once), the folders below `Sondra/Lesen/downloads`
  // found or made one lookup at a time, a resumable upload, the list naming the chapter as in Drive only.
  const toDrive = async (job, dir) => {
    for (let i = 0; i < 40 && state.access?.linked !== false && !(state.access?.token && state.access?.folder); i += 1) {
      if (i === 0) {
        state.wanted += 1
        send({ event: 'quellen-drive' })
        send({ event: 'quellen-job', job: { ...job, state: 'running', detail: 'drive-wait' } })
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    const fail = (error, detail = null) => {
      Object.assign(job, { state: 'failed', error, detail })
      send({ event: 'quellen-job', job: { ...job } })
    }
    if (state.access?.linked === false) return fail('drive-signin')
    if (!state.access?.token || !state.access?.folder) return fail('drive-wait')
    const auth = { Authorization: `Bearer ${state.access.token}` }
    try {
      let parent = state.access.folder
      let release
      const turn = folderTurn
      folderTurn = new Promise((resolve) => (release = resolve))
      await turn
      try {
        for (const part of dir.split('/')) {
          const q = `name = '${part.replace(/'/g, "\\'")}' and mimeType = '${FOLDER}' and '${parent}' in parents and trashed = false`
          const found = await (await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,size)`, { headers: auth })).json()
          parent =
            found.files?.[0]?.id ??
            (await (await fetch('https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: part, mimeType: FOLDER, parents: [parent] }) })).json()).id
        }
      } finally {
        release()
      }
      const upload = async (name, bytes, mime) => {
        const opened = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size', {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(bytes.length) },
          body: JSON.stringify({ name, mimeType: mime, parents: [parent] }),
        })
        if (!opened.ok) throw new Error(`Drive HTTP ${opened.status}`)
        const done = await fetch(opened.headers.get('Location'), { method: 'PUT', headers: { 'Content-Range': `bytes 0-${bytes.length - 1}/${bytes.length}` }, body: bytes })
        if (!done.ok) throw new Error(`Drive HTTP ${done.status}`)
        return Number((await done.json()).size)
      }
      send({ event: 'quellen-job', job: { ...job, state: 'running', detail: 'drive-up', page: 4, pages: 4 } })
      const held = await upload(`${job.chapter}.cbz`, bytesOf(cbz), 'application/vnd.comicbook+zip')
      if (held !== cbzSize) throw new Error(`In Drive kam ${held} von ${cbzSize} Bytes an`)
      state.kept.push({ path: `downloads/${dir}/${job.chapter}.cbz`, size: held, at: Date.now(), phone: false, drive: true, keepOnPhone: false })
      if (!state.kept.some((k) => k.path === `downloads/${dir}/cover.jpg`)) {
        state.kept.push({ path: `downloads/${dir}/cover.jpg`, size: await upload('cover.jpg', bytesOf(cover), 'image/jpeg'), at: Date.now(), phone: false, drive: true, keepOnPhone: false })
      }
    } catch (error) {
      return fail('drive', String(error.message ?? error))
    }
    Object.assign(job, { state: 'done', page: 4, pages: 4, error: null, detail: null, where: `Drive: Sondra/Lesen/downloads/${dir}/${job.chapter}.cbz` })
    send({ event: 'quellen-job', job: { ...job } })
  }
  const finishLater = (job, at, dir) => {
    setTimeout(() => send({ event: 'quellen-job', job: { ...job, state: 'running', page: 2, pages: 4 } }), at)
    setTimeout(() => {
      if (is118 && job.direct && state.settings.place === 'drive') return void toDrive(job, dir)
      // As a phone that lost its connection once: the third chapter fails the first time.
      if (job.chapter === 'Kapitel 3' && !state.failedOnce) {
        state.failedOnce = true
        // As the real app 1.2.13 sends it: the exception itself as `error` (from 1.2.14: `network` + `detail`).
        Object.assign(job, { state: 'failed', error: 'SocketTimeoutException: timeout' })
        return send({ event: 'quellen-job', job: { ...job } })
      }
      // As the app: the limit is checked before a chapter is written; reached, the chapter fails with `limit`.
      const limit = state.settings.limitMb * 1024 * 1024
      if (hasSettings && limit > 0 && used() + cbzSize > limit) {
        Object.assign(job, { state: 'failed', error: 'limit', detail: `${used()}/${limit}` })
        return send({ event: 'quellen-job', job: { ...job } })
      }
      // As the real app lists them (`MihonFolder`): `downloads/<Quelle>/<Titel>/<Kapitel>.cbz`.
      const flags = hasSettings ? { phone: true, drive: false, keepOnPhone: state.settings.place !== 'drive' } : {}
      state.everPhone = true
      state.kept.push({ path: `downloads/${dir}/${job.chapter}.cbz`, size: cbzSize, at: Date.now(), ...flags })
      if (!state.kept.some((k) => k.path === `downloads/${dir}/cover.jpg`)) state.kept.push({ path: `downloads/${dir}/cover.jpg`, size: coverSize, at: Date.now(), ...flags })
      Object.assign(job, { state: 'done', page: 4, pages: 4, error: null, where: `Sondra/Lesen/downloads/${dir}/${job.chapter}.cbz` })
      send({ event: 'quellen-job', job: { ...job } })
    }, at + 500)
  }
  const used = () => state.kept.filter((k) => k.phone !== false).reduce((sum, k) => sum + k.size, 0)
  const settingsJson = () => {
    const freeable = state.kept.filter((k) => k.phone !== false && k.drive)
    const stuck = is117 ? { stuck: 0 } : {}
    const direct = is118 ? { direct: true } : {}
    const checks = is119 ? { check: true } : {}
    const newer = is120 ? { maxChapters: 8, openUrl: true } : {}
    return { ok: true, ...state.settings, fresh: state.fresh, used: used(), freeable: freeable.reduce((sum, k) => sum + k.size, 0), freeableCount: freeable.length, ...stuck, ...direct, ...checks, ...newer }
  }
  if (ready) {
    state.stores = [{ indexUrl: 'https://store.example/index.min.json', name: 'Beispiel-Store', badge: '', signingKey: key, website: 'https://store.example' }]
    state.installed = [{ pkg: 'ext.de.beispiel', name: 'Beispielquelle', version: '1.4.2', versionCode: 2, lang: 'de', nsfw: false, sources: [{ id: 'ext.de.beispiel.de', name: 'Beispielquelle', lang: 'de', latest: true, browsable: true }] }]
  }
  const handle = (m) => {
    state.asked.push(m.action)
    if (!hasSettings && ['settings', 'set-settings', 'in-drive', 'free-phone'].includes(m.action)) return { ok: false, error: 'rejected' }
    if (!is117 && m.action === 'notify-new') return { ok: false, error: 'rejected' }
    if (!is118 && m.action === 'drive-token') return { ok: false, error: 'rejected' }
    if (!is119 && ['verify', 'drive-state', 'delete'].includes(m.action)) return { ok: false, error: 'rejected' }
    if (!is120 && m.action === 'open-url') return { ok: false, error: 'rejected' }
    // A phone that fails once in a while: the settings cannot be read (until 1.2.17 the page then took the old switch).
    if (settingsFail && m.action === 'settings') return { ok: false, error: 'failed', detail: 'busy' }
    if (version === '1.2.12' && ['pages', 'download-retry', 'download-clear'].includes(m.action)) return { ok: false, error: 'rejected' }
    switch (m.action) {
      case 'status':
        return { ok: true, stores: state.stores, installed: state.installed, broken: {}, jobs: state.jobs }
      case 'inspect':
        return m.url.startsWith('https://') ? { ok: true, store, count: offers.length, nsfw: 1 } : { ok: false, error: 'not-https' }
      case 'add-store':
        if (m.key !== store.signingKey) return { ok: false, error: 'key-changed' }
        state.stores = [store]
        return { ok: true, store }
      case 'catalogue':
        return { ok: true, extensions: offers.map((o) => ({ ...o, installed: state.installed.find((i) => i.pkg === o.pkg)?.versionCode ?? null })) }
      case 'install': {
        const o = offers.find((x) => x.pkg === m.pkg)
        const ext = {
          pkg: o.pkg,
          name: o.name,
          version: o.version,
          versionCode: o.versionCode,
          lang: o.lang,
          nsfw: o.nsfw,
          sources: o.langs.map((lang) => ({ id: `${o.pkg}.${lang}`, name: o.name, lang, latest: true, browsable: true })),
        }
        state.installed.push(ext)
        return { ok: true, extension: ext }
      }
      case 'browse':
        if (m.query) return { ok: true, mangas: m.source.startsWith('ext.en.example') ? [] : [manga(m.source, 1)], hasNext: false }
        return { ok: true, mangas: [1, 2, 3].map((n) => manga(m.source, n)), hasNext: false }
      // As `QuellenBridge.openUrl`: the installed source of that site (here Beispielquelle at beispiel.example) finds
      // the title from the address's path; a chapter's address names the chapter too.
      case 'open-url': {
        state.opened = (state.opened ?? []).concat(m.url)
        let url
        try {
          url = new URL(m.url)
        } catch {
          return { ok: false, error: 'not-an-address' }
        }
        const host = url.hostname.replace(/^(www|m)\./, '')
        const source = state.installed.flatMap((ext) => ext.sources).find((item) => item.id.startsWith('ext.de.beispiel'))
        if (host !== 'beispiel.example' || !source) return { ok: false, error: 'url-no-source' }
        const found = /^\/m\/(\d+)(?:\/kapitel-(\d+))?\/?$/.exec(url.pathname)
        if (!found || found[1] !== '1') return { ok: false, error: 'url-not-found' }
        const answer = handle({ action: 'manga', source: source.id, url: '/m/1' })
        return { ...answer, source: source.id, chapter: found[2] ? `/c/${found[2]}` : null, how: 'path' }
      }
      case 'manga': {
        const dir = `downloads/Beispielquelle (DE)/${manga(m.source, 1).title}`
        return {
          ok: true,
          manga: { ...manga(m.source, 1), author: 'A. Autorin', description: 'Eine Geschichte.', genre: 'Abenteuer' },
          // 1.2.19: the title's folder, and per chapter where it would lie and whether Drive holds it.
          ...(is119 ? { dir } : {}),
          chapters: chaptersOf(m.source).map(withMemo).map((c) => {
            const kept = state.kept.find((k) => (k.phone !== false || k.drive) && k.path.endsWith(`/${c.name}.cbz`))
            // 1.2.13 names where a kept chapter lies; 1.2.12 did not. 1.2.16 says whether on the phone or only in Drive.
            return {
              ...c,
              kept: Boolean(kept),
              ...(kept && version !== '1.2.12' ? { path: kept.path } : {}),
              ...(kept && hasSettings ? { where: kept.phone !== false ? 'phone' : 'drive' } : {}),
              ...(is119 ? { file: kept?.path ?? `${dir}/${c.name}.cbz`, drive: Boolean(kept?.drive) } : {}),
            }
          }),
        }
      }
      // As `MihonFolder.verify`: the list against what lies on the phone.
      case 'verify': {
        let fixed = 0
        state.kept = state.kept.filter((k) => {
          if (!k.path.startsWith(m.prefix) || k.phone === false || !state.phoneGone.includes(k.path)) return true
          fixed += 1
          if (!k.drive) return false
          k.phone = false
          return true
        })
        return { ok: true, fixed, added: 0 }
      }
      // As `MihonFolder.driveState`: what the page found in Drive under the prefix.
      case 'drive-state': {
        // A test can let a chapter reach Drive after the page read Drive and before its answer arrives.
        if (state.landDuringCheck) {
          state.kept.push({ ...state.landDuringCheck, at: Date.now() })
          state.lastInDrive = Date.now()
          state.landDuringCheck = null
        }
        const held = new Map(m.files.map((f) => [f.path, f.size]))
        const late = (state.lastInDrive ?? 0) >= (m.asOf ?? Infinity)
        let changed = 0
        state.kept = state.kept.filter((k) => {
          if (!k.path.startsWith(m.prefix)) return true
          const there = held.has(k.path)
          if (Boolean(k.drive) === there) return true
          if (!there && (late || k.at >= (m.asOf ?? Infinity))) return true
          changed += 1
          if (there) {
            k.drive = true
            return true
          }
          k.drive = false
          return k.phone !== false
        })
        for (const [path, size] of held) {
          if (state.kept.some((k) => k.path === path)) continue
          state.kept.push({ path, size, at: Date.now(), phone: false, drive: true, keepOnPhone: false })
          changed += 1
        }
        return { ok: true, changed }
      }
      // As `MihonFolder.delete`: phone copies away, Drive marks off, entries on neither dropped; the cover goes when
      // no chapter of its title is left on the phone.
      case 'delete': {
        let deleted = 0
        for (const k of state.kept) {
          if (!m.paths.includes(k.path)) continue
          if (m.phone && k.phone !== false) {
            k.phone = false
            state.deleted.push(k.path)
            deleted += 1
          }
          if (m.drive && k.drive) k.drive = false
        }
        for (const k of state.kept) {
          if (!k.path.endsWith('/cover.jpg') || k.phone === false) continue
          const dir = k.path.slice(0, -'cover.jpg'.length)
          if (!state.kept.some((c) => c.path.startsWith(dir) && c.path.endsWith('.cbz') && c.phone !== false)) {
            k.phone = false
            state.deleted.push(k.path)
          }
        }
        state.kept = state.kept.filter((k) => k.phone !== false || k.drive)
        return { ok: true, deleted, failed: [] }
      }
      case 'pages':
        if (memoMissing({ url: m.chapter, memo: m.memo })) {
          state.refused.push(m.chapter)
          return { ok: false, error: 'source', detail: 'IllegalStateException: Refresh the chapter list' }
        }
        return { ok: true, count: 3 }
      case 'download': {
        m.chapters.forEach((c, i) => {
          const job = { id: `j${state.jobs.length + 1}`, source: m.source, title: m.title, chapter: c.name, url: c.url, state: 'queued', page: 0, pages: 0, error: null, where: null }
          // Kept on the job (not sent to the page), as the app keeps it for a retry.
          Object.defineProperty(job, 'direct', { value: Boolean(m.direct), enumerable: false })
          state.jobs.push(job)
          // As the app: each chapter is announced when it joins the queue.
          send({ event: 'quellen-job', job: { ...job } })
          if (memoMissing(c)) {
            state.refused.push(c.url)
            Object.assign(job, { state: 'failed', error: 'source', detail: 'IllegalStateException: Refresh the chapter list' })
            return send({ event: 'quellen-job', job: { ...job } })
          }
          // As the app from 1.2.16: `chapters` at once.
          finishLater(job, 400 + Math.floor(i / (hasSettings ? state.settings.chapters : 1)) * 700, `Beispielquelle (DE)/${m.title}`)
        })
        return { ok: true, added: m.chapters.length }
      }
      case 'download-retry': {
        const again = state.jobs.filter((job) => job.state === 'failed' && (!m.job || job.id === m.job))
        again.forEach((job, i) => {
          Object.assign(job, { state: 'queued', page: 0, pages: 0, error: null })
          send({ event: 'quellen-job', job: { ...job } })
          finishLater(job, 300 + i * 700, `Beispielquelle (DE)/${job.title}`)
        })
        return { ok: true, again: again.length }
      }
      case 'download-clear':
        state.jobs = state.jobs.filter((job) => job.state === 'queued' || job.state === 'running')
        return { ok: true }
      case 'download-cancel':
        return { ok: true }
      case 'kept':
        return { ok: true, files: state.kept }
      case 'settings':
        return settingsJson()
      case 'set-settings': {
        state.fresh = false
        for (const field of ['place', 'chapters', 'pages', 'limitMb']) if (m[field] !== undefined) state.settings[field] = m[field]
        // As the app: pages per chapter up to 10 from 1.2.19, up to 8 before.
        state.settings.pages = Math.min(state.settings.pages, is119 ? 10 : 8)
        // … and chapters up to 8 from 1.2.20, up to 4 before.
        state.settings.chapters = Math.min(state.settings.chapters, is120 ? 8 : 4)
        // As the app from 1.2.17: „Nur Drive“ chosen holds for every chapter; what Drive holds leaves the phone now.
        let removed = 0
        if (is117 && m.place === 'drive') {
          for (const k of state.kept) {
            k.keepOnPhone = false
            if (k.phone !== false && k.drive) {
              k.phone = false
              if (k.path.endsWith('.cbz')) removed += 1
            }
          }
        }
        return { ...settingsJson(), ...(is117 ? { removed } : {}) }
      }
      case 'drive-token':
        state.access = { token: m.token || null, folder: m.folder || null, linked: m.linked !== false, expiresAt: m.expiresAt ?? 0 }
        state.tokens.push({ token: m.token || null, folder: m.folder || null, linked: m.linked !== false })
        return { ok: true }
      case 'notify-new':
        state.notices.push({ title: m.title, text: m.text })
        return { ok: true, posted: true }
      case 'in-drive': {
        const entry = state.kept.find((k) => k.path === m.path)
        if (!entry) return { ok: false, error: 'not-found' }
        if (entry.size !== m.size) return { ok: false, error: 'size' }
        state.inDrive.push(m.path)
        entry.drive = true
        // As the app: only written under „Nur Drive“ and still „Nur Drive“ now.
        const removed = entry.phone !== false && entry.keepOnPhone === false && state.settings.place === 'drive'
        if (removed) entry.phone = false
        return { ok: true, removed }
      }
      case 'free-phone': {
        const gone = state.kept.filter((k) => k.phone !== false && k.drive)
        gone.forEach((k) => (k.phone = false))
        return { ok: true, count: gone.length, bytes: gone.reduce((sum, k) => sum + k.size, 0) }
      }
      default:
        return { ok: false, error: 'source' }
    }
  }
  window.SondraNative = {
    onmessage: null,
    postMessage(raw) {
      const m = JSON.parse(raw)
      const reply = (answer) => send({ id: m.id, answer })
      if (m.type === 'quellen') reply(old ? { ok: false, error: 'rejected' } : handle(m))
      else if (m.type === 'opened') reply(state.shared.splice(0))
      else if (m.type === 'immersive') (state.immersive.push(Boolean(m.on)), reply({ ok: true }))
      // 1.2.22: the phone's edges — a cutout at the top, rounded corners, gesture strips at the sides and the foot.
      else if (m.type === 'insets') reply({ top: 34, right: 22, bottom: 30, left: 22 })
      else reply({ ok: false, error: 'rejected' })
    },
  }
}

const browser = await launch()
const errors = []
const ONLINE_PAGE = png(320, 480, [200, 120, 60])
const setUp = async (options) => {
  // A Swiss German browser: the sources start in German and English.
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', locale: 'de-CH' })
  await context.addInitScript(bridge, { key: KEY, cbzSize: CBZ.length, coverSize: COVER.length, cbz: CBZ.toString('base64'), cover: COVER.toString('base64'), ...options })
  const ranges = []
  const online = []
  const misses = []
  const served = []
  await context.route('**/__app/quellen/bild**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: COVER }))
  await context.route('**/__app/quellen/seite**', (route) => {
    online.push(route.request().url())
    return route.fulfill({ status: 200, contentType: 'image/png', body: ONLINE_PAGE })
  })
  await context.route('**/__app/mihon/**', (route) => {
    const url = decodeURIComponent(new URL(route.request().url()).pathname)
    // As the app (`QuellenBridge.kept`): only a path exactly as on its list — `downloads/<Quelle>/…` —, anything else is 404.
    const wanted = url.slice('/__app/mihon/'.length)
    if (!/^downloads\/(?!downloads\/)[^/]+\/[^/]+\/[^/]+$/.test(wanted)) {
      misses.push(wanted)
      return route.fulfill({ status: 404, body: '' })
    }
    served.push(wanted)
    if (url.endsWith('cover.jpg')) return route.fulfill({ status: 200, contentType: 'image/png', body: COVER })
    const range = route.request().headers().range
    const match = range && /bytes=(\d+)-(\d+)/.exec(range)
    if (!match) return route.fulfill({ status: 200, contentType: 'application/zip', body: CBZ })
    ranges.push(range)
    const [start, end] = [Number(match[1]), Math.min(Number(match[2]), CBZ.length - 1)]
    return route.fulfill({
      status: 206,
      contentType: 'application/zip',
      headers: { 'Content-Range': `bytes ${start}-${end}/${CBZ.length}` },
      body: CBZ.subarray(start, end + 1),
    })
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  return { context, page, ranges, online, misses, served }
}

/* -- The app, from nothing to a chapter read ------------------------------------------------------- */
{
  const { context, page, ranges, online, misses } = await setUp({ old: false, version: '1.2.17' })
  await page.goto(`${BASE}#lesen`)
  const panel = page.locator('[role="tabpanel"]')
  const switcher = panel.locator('[data-lesen-switch]')
  await switcher.waitFor({ timeout: 15_000 })
  check('In der App: „Bibliothek“ und „Quellen“ über „Lesen“', (await switcher.getByRole('button').allInnerTexts()).join('|') === 'Bibliothek|Quellen')
  await switcher.getByRole('button', { name: 'Quellen' }).click()
  await panel.getByText('Noch kein Store').waitFor({ timeout: 10_000 })
  check('Nichts eingebaut: ohne Store steht nur das Feld für eine Adresse', (await panel.locator('[data-offer]').count()) === 0)
  await page.screenshot({ path: `${OUT}quellen-leer.png` })

  const field = panel.getByRole('textbox', { name: 'Adresse des Stores' })
  await field.fill('https://store.example')
  await panel.getByRole('button', { name: 'Prüfen' }).click()
  const trust = panel.locator('[data-store-trust]')
  await trust.waitFor({ timeout: 5_000 })
  const shownKey = (await trust.locator('[data-store-key]').innerText()).replace(/\s/g, '')
  check('Vor dem Vertrauen steht der Schlüssel des Stores, ganz', shownKey === KEY, shownKey)
  check('… in Courier (was die Maschine eingetragen hat)', (await trust.locator('[data-store-key]').evaluate((el) => getComputedStyle(el).fontFamily)).includes('Courier'))
  check('Gesagt wird, dass Erweiterungen mit Sondras Rechten laufen', await trust.getByText(/mit denselben Rechten wie Sondra/).isVisible())
  check('Noch nichts hinzugefügt, solange nicht bestätigt', !(await page.evaluate(() => window.__quellen.asked.includes('add-store'))))
  await page.screenshot({ path: `${OUT}quellen-vertrauen.png` })
  await trust.getByRole('button', { name: 'Vertrauen und hinzufügen' }).click()

  const offer = (pkg) => panel.locator(`[data-offer="${pkg}"]`)
  await offer('ext.de.beispiel').waitFor({ timeout: 5_000 })
  check('Ein neuer Store öffnet bei „Erweiterungen“', (await panel.locator('[data-quellen-teil] [aria-pressed="true"]').innerText()).startsWith('Erweiterungen'))
  check('Der Katalog zeigt die Sprachen des Browsers und Englisch', (await offer('ext.en.example').count()) === 1 && (await offer('ext.fr.exemple').count()) === 0)
  check('Erweiterungen für Erwachsene sind zuerst verborgen', (await offer('ext.de.adult').count()) === 0)
  check('Eine Erweiterung mit vier Sprachen ist eine Zeile', (await offer('ext.all.manga').innerText()).includes('4 Sprachen'))
  await offer('ext.de.beispiel').getByRole('button', { name: 'Installieren' }).click()
  await offer('ext.de.beispiel').getByRole('button', { name: 'Entfernen' }).waitFor({ timeout: 5_000 })
  await offer('ext.all.manga').getByRole('button', { name: 'Installieren' }).click()
  await offer('ext.all.manga').getByRole('button', { name: 'Entfernen' }).waitFor({ timeout: 5_000 })
  check('Installiert: im Katalog steht „Entfernen“, Installiertes zuerst', (await panel.locator('[data-offer]').first().getAttribute('data-offer')) !== 'ext.en.example')
  await page.screenshot({ path: `${OUT}quellen-katalog.png` })

  await panel.locator('[data-quellen-teil]').getByRole('button', { name: 'Quellen' }).click()
  const tile = (name) => panel.locator(`[data-source-tile="${name}"]`)
  await tile('Beispielquelle').waitFor({ timeout: 5_000 })
  check('Eine Kachel je Anbieter: zwei Erweiterungen, zwei Kacheln', (await panel.locator('[data-source-tile]').count()) === 2)
  check('… die mit vier Sprachen nennt die gewählten', (await tile('Mangaquelle').innerText()).includes('Deutsch, Englisch'), await tile('Mangaquelle').innerText())
  check('Der Satz „nicht lokal“ steht auf panel-cool', await panel.getByText(/Quellen holen Titel und Seiten direkt/).evaluate((el) => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)'))
  check('„Gemerkt“ ist zuerst leer und sagt, wozu es da ist', await panel.locator('[data-quellen-gemerkt]').getByText(/ohne etwas herunterzuladen/).isVisible())
  await page.screenshot({ path: `${OUT}quellen-kacheln.png` })

  // Languages: only English — the German-only source goes, the one with English stays.
  const languages = async (...names) => {
    await panel.locator('[data-quellen-sprachen]').getByRole('button', { name: 'Ändern' }).click()
    const dialog = page.locator('dialog[open]')
    for (const name of names) await dialog.getByRole('button', { name, exact: true }).click()
    await dialog.getByRole('button', { name: 'Fertig' }).click()
  }
  await languages('Deutsch')
  await page.waitForTimeout(200)
  check('Sprachen: nur Englisch — die deutsche Quelle fällt weg', (await panel.locator('[data-source-tile]').count()) === 1 && (await tile('Mangaquelle').count()) === 1)
  check('… und die Zeile sagt es', (await panel.locator('[data-quellen-sprachen]').innerText()).includes('Englisch') && !(await panel.locator('[data-quellen-sprachen]').innerText()).includes('Deutsch'))
  await languages('Deutsch')

  await tile('Mangaquelle').click()
  const langPills = panel.locator('[data-source-langs]')
  await langPills.waitFor({ timeout: 5_000 })
  check('Die Quelle nennt ihre Sprachen als Pillen, die anderen dahinter', (await langPills.innerText()).includes('Weitere Sprachen (2)'), await langPills.innerText())
  await panel.locator('[data-manga="Sternenpfad"]').waitFor({ timeout: 5_000 })
  check('Die Quelle zeigt ihre Titel mit Bild', (await panel.locator('[data-manga] img').count()) === 3)
  await page.waitForFunction(() => [...document.querySelectorAll('[data-manga] img')].every((img) => img.complete && img.naturalWidth > 0), null, { timeout: 5_000 }).catch(() => undefined)
  check('Die Bilder kommen über die App (/__app/quellen/bild)', await page.evaluate(() => [...document.querySelectorAll('[data-manga] img')].every((img) => img.naturalWidth > 0 && img.src.includes('/__app/quellen/bild'))))
  await page.screenshot({ path: `${OUT}quellen-titel.png` })
  await panel.locator('[data-back]').click()

  // One search over every source.
  await panel.getByRole('searchbox', { name: 'In allen Quellen suchen' }).fill('Sternenpfad')
  await panel.getByRole('button', { name: 'Suchen', exact: true }).click()
  const search = panel.locator('[data-quellen-suche]')
  await search.waitFor({ timeout: 5_000 })
  await page.waitForFunction(() => document.querySelectorAll('[data-search-row] [data-manga]').length >= 3, null, { timeout: 8_000 }).catch(() => undefined)
  const rows = await search.locator('[data-search-row]').evaluateAll((all) => all.map((row) => row.getAttribute('data-search-row')))
  check('Die Suche fragt jede Quelle in den gewählten Sprachen', ['Beispielquelle (DE)', 'Mangaquelle (DE)', 'Mangaquelle (EN)'].every((name) => rows.includes(name)) && !rows.some((name) => name.includes('(FR)')), rows.join(', '))
  check('… und zeigt, wo es den Titel gibt', (await search.locator('[data-search-row] [data-manga="Sternenpfad"]').count()) === 3)
  await page.screenshot({ path: `${OUT}quellen-suche.png` })

  // Kept and read straight from the source, without downloading.
  await search.locator('[data-search-row="Beispielquelle (DE)"] [data-manga="Sternenpfad"]').click()
  await panel.locator('[data-chapter="Kapitel 1"]').waitFor({ timeout: 5_000 })
  check('Der Titel nennt seine Kapitel', (await panel.locator('[data-chapter]').count()) === 3)
  await panel.locator('[data-keep]').click()
  check('„Merken“ merkt, ohne etwas zu laden', (await panel.locator('[data-keep]').getAttribute('aria-pressed')) === 'true' && !(await page.evaluate(() => window.__quellen.asked.includes('download'))))
  await panel.locator('[data-read-next]').click()
  await page.waitForFunction(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.complete && img.naturalWidth === 320), null, { timeout: 10_000 }).catch(() => undefined)
  check('„Lesen“ öffnet das Kapitel direkt aus der Quelle', await page.evaluate(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.naturalWidth === 320)))
  check('… Seite für Seite über die App (/__app/quellen/seite), ohne Download', online.length > 0 && !(await page.evaluate(() => window.__quellen.asked.includes('download'))), online[0] ?? '')
  await page.screenshot({ path: `${OUT}quellen-online.png` })
  await page.keyboard.press('Escape')
  await page.locator('img[data-shot]').first().waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)
  // 1.3.15: a tick on the row, what lies before it, „Bis hier gelesen“ for one chosen chapter — and the way back.
  const readRows = () => panel.locator('[data-chapter]').evaluateAll((all) => all.filter((row) => /gelesen/.test(row.textContent ?? '')).map((row) => row.getAttribute('data-chapter')).sort().join('|'))
  await panel.getByRole('button', { name: 'Kapitel 2 als gelesen markieren' }).click()
  check('Ein Haken an der Zeile: Kapitel 2 ist gelesen', (await readRows()) === 'Kapitel 2', await readRows())
  await panel.locator('[data-marked]').getByRole('button', { name: 'Auch alles davor' }).click()
  check('… „Auch alles davor“ nimmt Kapitel 1 mit', (await readRows()) === 'Kapitel 1|Kapitel 2', await readRows())
  await panel.locator('[data-marked]').getByRole('button', { name: 'Rückgängig' }).click()
  await panel.getByRole('button', { name: 'Kapitel 2 als ungelesen markieren' }).click()
  check('… und zurück', (await readRows()) === '', await readRows())
  await panel.getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name: 'Kapitel auswählen' }).click()
  await panel.locator('[data-chapter="Kapitel 3"] [data-read-chapter]').click()
  await panel.locator('[data-bulk-dock]').getByRole('button', { name: 'Bis hier gelesen' }).click()
  check('Ein Kapitel ausgewählt: „Bis hier gelesen“ markiert alle drei', (await readRows()) === 'Kapitel 1|Kapitel 2|Kapitel 3' && (await panel.locator('[data-chosen]').count()) === 0, await readRows())
  await panel.locator('[data-bulk-said]').getByRole('button', { name: 'Rückgängig' }).click()
  await panel.getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name: 'Tracking (Comick) …' }).click()
  check('„Tracking“ gibt es auch in „Quellen“ (ohne Anmeldung führt es zu ihr)', /Melden Sie sich bei Comick an/.test((await page.locator('dialog[open]').textContent()) ?? ''))
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('dialog[open]'))
  await panel.getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name: 'Alle als gelesen markieren' }).click()
  await page.waitForTimeout(200)
  check('Von Hand gelesen: die Kapitel tragen den Punkt', (await panel.locator('[data-chapter]').filter({ hasText: 'gelesen' }).count()) === 3)

  await panel.locator('[data-back]').click()
  const shelf = panel.locator('[data-quellen-gemerkt]')
  await shelf.locator('[data-book="Sternenpfad"]').waitFor({ timeout: 5_000 })
  check('Gemerkt steht oben bei den Quellen', (await shelf.locator('[data-book]').count()) === 1)

  // Migrate: another source for the same story, what was read goes along by number.
  await shelf.locator('[data-book="Sternenpfad"]').click()
  await panel.locator('[data-chapter="Kapitel 1"]').waitFor({ timeout: 5_000 })
  await panel.getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name: 'Migrieren …' }).click()
  await search.getByRole('heading', { name: '„Sternenpfad“ migrieren' }).waitFor({ timeout: 5_000 })
  await page.waitForFunction(() => document.querySelectorAll('[data-search-row="Mangaquelle (DE)"] [data-manga]').length > 0, null, { timeout: 8_000 })
  await search.locator('[data-search-row="Mangaquelle (DE)"] [data-manga="Sternenpfad"]').click()
  const migrateDialog = page.locator('[data-migrate-dialog]')
  await migrateDialog.getByText('4 Kapitel').waitFor({ timeout: 5_000 })
  check('Migrieren sagt vorher, was dort liegt (nach Nummer)', await migrateDialog.getByText('3 von 3 gelesenen Kapiteln gibt es dort').isVisible())
  await page.screenshot({ path: `${OUT}quellen-migrieren.png` })
  await migrateDialog.getByRole('button', { name: 'Migrieren', exact: true }).click()
  await panel.getByText(/Migriert nach Mangaquelle \(DE\) — 3 gelesene Kapitel übernommen/).waitFor({ timeout: 5_000 })
  await panel.locator('[data-chapter="Ch. 1"]').waitFor({ timeout: 5_000 })
  check('Nach dem Migrieren: das Gelesene steht bei der neuen Quelle', (await panel.locator('[data-chapter]').filter({ hasText: 'gelesen' }).count()) === 3)
  check('… und es geht beim nächsten Kapitel weiter', (await panel.locator('[data-read-next]').innerText()).includes('Weiterlesen: Ch. 4'))
  check('… und gemerkt ist der Titel jetzt dort', (await panel.locator('[data-keep]').getAttribute('aria-pressed')) === 'true')
  await panel.locator('[data-back]').click()
  await shelf.locator('[data-book="Sternenpfad"]').waitFor({ timeout: 5_000 })
  // `textContent`: a tile's `innerText` is empty until its first frame (`content-visibility`).
  check('Gemerkt: einmal, bei der neuen Quelle', (await shelf.locator('[data-book]').count()) === 1 && ((await shelf.locator('[data-book]').textContent()) ?? '').includes('Mangaquelle'), (await shelf.locator('[data-book]').allTextContents()).join(' | '))

  // Download, one chapter fails, „Erneut versuchen“.
  await tile('Beispielquelle').click()
  await panel.locator('[data-manga="Sternenpfad"]').click()
  await panel.locator('[data-chapter="Kapitel 1"]').waitFor({ timeout: 5_000 })
  await panel.getByRole('button', { name: 'Alle laden (3)' }).click()
  const jobs = page.locator('[data-quellen-jobs]')
  await jobs.getByText(/Lädt \d Kapitel/).waitFor({ timeout: 3_000 })
  check('Unten steht, was lädt', await jobs.isVisible())
  const twoAtOnce = await page
    .waitForFunction(() => document.querySelector('[data-quellen-jobs]')?.textContent?.includes('und 1 weitere'), null, { timeout: 3_000 })
    .then(() => true)
    .catch(() => false)
  check('Zwei Kapitel laden gleichzeitig (Vorgabe), die Leiste nennt beide', twoAtOnce)
  await page.screenshot({ path: `${OUT}quellen-laden.png` })
  await jobs.locator('[data-jobs-summary]').waitFor({ timeout: 8_000 })
  check('Ein Kapitel scheitert: die Leiste sagt es', (await jobs.locator('[data-jobs-summary]').innerText()).includes('2 geladen, 1 nicht geladen'))
  const reason = await jobs.locator('[data-jobs-reason]').innerText()
  check('… mit dem Grund (auch wie 1.2.13 ihn sendet)', reason.includes('Kapitel 3: Die Seite antwortete nicht (Zeitüberschreitung)'), reason)
  await page.screenshot({ path: `${OUT}quellen-fehler.png` })
  await jobs.getByRole('button', { name: 'Erneut versuchen' }).click()
  await page.waitForFunction(() => document.querySelector('[data-jobs-summary]')?.textContent?.includes('3 Kapitel geladen'), null, { timeout: 8_000 }).catch(() => undefined)
  check('„Erneut versuchen“ lädt das gescheiterte Kapitel', (await jobs.locator('[data-jobs-summary]').innerText()).includes('3 Kapitel geladen'))
  // The bar says it a moment before the list of the title has read the app's list again.
  await page.waitForFunction(() => [...document.querySelectorAll('[data-where]')].filter((el) => el.textContent?.includes('✓ Auf dem Handy')).length === 3, null, { timeout: 5_000 }).catch(() => undefined)
  check('Fertig: alle drei Kapitel stehen als „Auf dem Handy“', (await panel.getByText('✓ Auf dem Handy').count()) === 3)
  check('Die Kapitel gingen der Reihe nach an die App', (await page.evaluate(() => window.__quellen.jobs.map((j) => j.chapter).join(','))) === 'Kapitel 1,Kapitel 2,Kapitel 3')
  check(
    'Jedes Kapitel ging mit der Notiz der Quelle (memo) zurück — ohne sie: „Refresh the chapter list“',
    (await page.evaluate(() => window.__quellen.refused.length)) === 0,
    (await page.evaluate(() => window.__quellen.refused.join(', '))) || '',
  )

  // A downloaded chapter, opened on its title's page, is read from the phone — not from the source again.
  const onlineBefore = online.length
  const rangesBefore = ranges.length
  await panel.locator('[data-chapter="Kapitel 2"] [data-read-chapter]').click()
  await page.waitForFunction(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.complete && img.naturalWidth === 300), null, { timeout: 10_000 }).catch(() => undefined)
  check('Ein geladenes Kapitel liest die Titelseite vom Handy (CBZ mit Range)', ranges.length > rangesBefore && online.length === onlineBefore, `${ranges.length - rangesBefore} Range, ${online.length - onlineBefore} online`)
  await page.keyboard.press('Escape')
  await page.locator('img[data-shot]').first().waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)

  await jobs.getByRole('button', { name: 'In „Lesen“ öffnen' }).click()
  await panel.getByText('Aus „Quellen“ geladen').waitFor({ timeout: 8_000 })
  check('Die Bibliothek liest, was auf dem Handy liegt', await panel.getByText('Sternenpfad').first().isVisible())
  await page.screenshot({ path: `${OUT}quellen-bibliothek.png` })
  await page.locator('main div.group:has(> button.rounded-card)', { hasText: 'Sternenpfad' }).first().locator('button.rounded-card').click()
  const chapterList = page.locator('section[aria-label="Kapitel"]')
  await chapterList.waitFor({ timeout: 8_000 })
  // Read online before: the downloaded chapters count as read too — one place for what was read.
  check('Online Gelesenes gilt auch für das Heruntergeladene', (await chapterList.locator('li').filter({ hasText: 'gelesen' }).count()) === 3)
  await chapterList.locator('li').first().locator('button').first().click()
  await page.waitForFunction(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.complete && img.naturalWidth === 300), null, { timeout: 10_000 }).catch(() => undefined)
  check('Ein Kapitel vom Handy öffnet im Leser', await page.evaluate(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.naturalWidth === 300)))
  check('Das CBZ wurde mit Range gelesen, nicht ganz geholt', ranges.length > 0, ranges.slice(0, 3).join(' '))
  check('Die Seite fragt die App nach genau den Pfaden ihrer Liste (`downloads/…`)', misses.length === 0, misses.slice(0, 3).join(' '))
  await page.screenshot({ path: `${OUT}quellen-leser.png` })
  await page.keyboard.press('Escape')
  await page.locator('img[data-shot]').first().waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)

  // „Migrieren …“ also from a series of the library.
  await panel.getByRole('button', { name: 'Mehr', exact: true }).last().click()
  await page.getByRole('button', { name: 'Migrieren …' }).click()
  await panel.locator('[data-quellen-suche]').getByRole('heading', { name: '„Sternenpfad“ migrieren' }).waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('„Migrieren …“ auf einer Serie der Bibliothek führt zur Suche in den Quellen', await panel.locator('[data-quellen-suche]').getByRole('heading', { name: '„Sternenpfad“ migrieren' }).isVisible().catch(() => false))

  // On a phone: nothing runs over the edge.
  await page.setViewportSize({ width: 390, height: 844 })
  await panel.locator('[data-back]').click()
  await panel.getByRole('heading', { name: 'Ihre Quellen' }).waitFor({ timeout: 8_000 })
  await page.waitForTimeout(400)
  check('Handy: nichts läuft über den Rand', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  // Without Drive, „Nur Google Drive“ (the default) keeps everything on the phone until Drive is there.
  const ablage = panel.locator('[data-quellen-ablage]')
  check('Vorgabe ist „Nur Google Drive“', (await ablage.getAttribute('data-quellen-ablage')) === 'drive' && (await ablage.innerText()).includes('Nur Google Drive'))
  check('Ohne Drive sagt die Seite, dass die Kapitel bis dahin auf dem Handy bleiben', await ablage.getByText(/bis dahin bleiben geladene Kapitel auf dem Handy/).isVisible())
  check(
    'Ohne Drive bleibt alles auf dem Handy, nichts gilt als in Drive',
    await page.evaluate(() => window.__quellen.inDrive.length === 0 && window.__quellen.kept.every((k) => k.phone === true)),
  )
  await page.screenshot({ path: `${OUT}quellen-handy.png` })
  await context.close()
}


/* -- „Nur Google Drive“ with Drive: the phone copy goes only once Drive holds the chapter whole ---------------- */
const driveSignedIn = async (context, upload = (route) => fakeDrive(route)) => {
  // Each block starts with an empty Drive: a file of the same name and size counts as already there.
  driveFiles.clear()
  await context.route('https://www.googleapis.com/**', (route) => (route.request().url().includes('/upload/') || route.request().url().includes('/session/') ? upload(route) : fakeDrive(route)))
  await context.addInitScript(() => {
    if (sessionStorage.getItem('e2e:drive')) return
    sessionStorage.setItem('e2e:drive', '1')
    localStorage.setItem('sondra:drive', JSON.stringify({ linked: true, email: 'test@example.com', merkliste: false, lesen: false }))
    localStorage.setItem('sondra:drive:token', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 3600_000 }))
  })
}
const toTitle = async (page) => {
  await page.goto(`${BASE}#lesen`)
  const panel = page.locator('[role="tabpanel"]')
  await panel.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).click()
  await panel.locator('[data-source-tile="Beispielquelle"]').click()
  await panel.locator('[data-manga="Sternenpfad"]').click()
  await panel.locator('[data-chapter="Kapitel 1"]').waitFor({ timeout: 8_000 })
  return panel
}
const cbzInDrive = () => [...driveFiles.values()].filter((file) => file.name.endsWith('.cbz') && !file.trashed)
{
  const { context, page, served } = await setUp({ ready: true, version: '1.2.17' })
  await driveSignedIn(context)
  const panel = await toTitle(page)
  await panel.getByRole('button', { name: 'Alle laden (3)' }).click()
  await page.waitForFunction(() => window.__quellen.inDrive.filter((path) => path.endsWith('.cbz')).length === 3, null, { timeout: 15_000 }).catch(() => undefined)
  const inDrive = cbzInDrive()
  check('Nur Drive: alle drei Kapitel liegen ganz in Drive', inDrive.length === 3 && inDrive.every((file) => file.bytes.length === CBZ.length), inDrive.map((f) => `${f.name}:${f.bytes.length}`).join(' '))
  const parents = (file) => {
    const names = []
    for (let id = file.parents?.[0]; id && driveFiles.get(id); id = driveFiles.get(id).parents?.[0]) names.unshift(driveFiles.get(id).name)
    return names.join('/')
  }
  check('… unter „Sondra/Lesen/downloads/<Quelle>/<Titel>“', parents(inDrive[0] ?? {}) === 'Sondra/Lesen/downloads/Beispielquelle (DE)/Sternenpfad', parents(inDrive[0] ?? {}))
  const kept = await page.evaluate(() => window.__quellen.kept.filter((k) => k.path.endsWith('.cbz')))
  check('… und erst danach vom Handy entfernt', kept.length === 3 && kept.every((k) => k.phone === false && k.drive === true), JSON.stringify(kept))

  // Back on the title: „✓ In Drive“, and the chapter is read from Drive, not asked of the phone.
  await panel.locator('[data-back]').click()
  await panel.locator('[data-source-tile="Beispielquelle"]').click()
  await panel.locator('[data-manga="Sternenpfad"]').click()
  await panel.locator('[data-chapter="Kapitel 2"]').getByText('✓ In Drive').waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('Die Titelseite sagt „✓ In Drive“', (await panel.getByText('✓ In Drive').count()) === 3)
  const servedBefore = served.filter((p) => p.endsWith('.cbz')).length
  await panel.locator('[data-chapter="Kapitel 2"] [data-read-chapter]').click()
  await page.waitForFunction(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.complete && img.naturalWidth === 300), null, { timeout: 10_000 }).catch(() => undefined)
  check(
    'Ein Kapitel nur in Drive öffnet im Leser — aus Drive, nicht vom Handy',
    (await page.evaluate(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.naturalWidth === 300))) && served.filter((p) => p.endsWith('.cbz')).length === servedBefore,
  )
  await page.keyboard.press('Escape')
  await page.locator('img[data-shot]').first().waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)

  // „Lesen“ → „Mehr“: Sondra's own folder in Drive, with the sign-in of the header — no client ID asked.
  await panel.locator('[data-back]').click()
  await panel.locator('[data-lesen-switch]').getByRole('button', { name: 'Bibliothek' }).click()
  // 1.3.1: with Drive connected „Lesen“ reads „Sondra/Lesen“ by itself; „Mehr“ offers it only while another source is shown.
  await panel.getByText('Aus „Sondra/Lesen“ in Google Drive').waitFor({ timeout: 10_000 }).catch(() => undefined)
  const already = (await panel.getByText(/Sondra\/Lesen/).count()) > 0
  await panel.getByRole('button', { name: 'Mehr' }).first().click()
  const fromDrive = page.locator('[data-closes]').filter({ hasText: 'Aus Google Drive („Sondra/Lesen“)' })
  check('„Lesen“ liest „Sondra/Lesen“ von selbst (sonst steht es unter „Mehr“), nichts mit Client-ID', (already || (await fromDrive.count()) === 1) && (await page.getByRole('button', { name: /Ordner in Google Drive/ }).count()) === 0)
  if (already) {
    // Read earlier in this sitting, before the app put the chapters there: „Neue Kapitel suchen“ reads again.
    await panel.getByRole('button', { name: 'Mehr' }).first().click()
    await panel.locator('[data-lesen-refresh]').click()
    await panel.getByRole('button', { name: /Sternenpfad/ }).first().waitFor({ timeout: 10_000 }).catch(() => undefined)
  } else await fromDrive.click()
  await panel.getByText('Aus „Sondra/Lesen“ in Google Drive').waitFor({ timeout: 10_000 }).catch(() => undefined)
  check('… und liest die Kapitel, die die App dort ablegte', (await panel.getByRole('button', { name: /Sternenpfad/ }).count()) >= 1)
  await panel.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).click()

  // The settings: change place, at once, limit.
  const ablage = panel.locator('[data-quellen-ablage]')
  await ablage.getByRole('button', { name: 'Ändern' }).click()
  const dialog = page.locator('[data-quellen-ablage-fenster]')
  await dialog.waitFor({ timeout: 5_000 })
  check('Im Fenster: der Satz „verlässt dieses Gerät“', await dialog.getByText(/verlässt dieses Gerät/).isVisible())
  await page.screenshot({ path: `${OUT}quellen-speichern.png` })
  await dialog.getByRole('group', { name: 'Kapitel gleichzeitig', exact: true }).getByRole('button', { name: '3' }).click()
  await dialog.getByRole('group', { name: 'Speichergrenze' }).getByRole('button', { name: '2 GB' }).click()
  await dialog.getByRole('button', { name: /Handy und Drive/ }).click()
  await page.waitForFunction(() => window.__quellen.settings.place === 'both', null, { timeout: 3_000 }).catch(() => undefined)
  const set = await page.evaluate(() => window.__quellen.settings)
  check('Einstellungen gehen an die App', set.place === 'both' && set.chapters === 3 && set.limitMb === 2048, JSON.stringify(set))
  check('„Nur Handy“ hat keinen Satz zu Drive', await (async () => {
    await dialog.getByRole('button', { name: 'Nur Handy' }).click()
    await page.waitForTimeout(200)
    return (await dialog.getByText(/verlässt dieses Gerät/).count()) === 0
  })())
  await dialog.getByRole('button', { name: 'Fertig' }).click()
  check('Die Zeile nennt die Wahl', (await ablage.innerText()).includes('Nur Handy') && (await ablage.innerText()).includes('3 Kapitel gleichzeitig'))
  await context.close()
}

/* -- A Drive upload that fails: nothing leaves the phone ---------------------------------------------------- */
{
  const { context, page } = await setUp({ ready: true, version: '1.2.17' })
  let uploads = false
  await driveSignedIn(context, (route) => (uploads ? fakeDrive(route) : route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"message":"kaputt"}}' })))
  const panel = await toTitle(page)
  await panel.getByRole('button', { name: 'Alle laden (3)' }).click()
  await page.locator('[data-jobs-summary]').waitFor({ timeout: 10_000 })
  await page.waitForTimeout(1_500)
  check(
    'Scheitert das Senden nach Drive, bleibt jedes Kapitel auf dem Handy',
    await page.evaluate(() => window.__quellen.inDrive.length === 0 && window.__quellen.kept.every((k) => k.phone === true)),
  )
  check('… und steht als „✓ Auf dem Handy“', (await panel.getByText('✓ Auf dem Handy').count()) === 3)

  // Geladen unter „Nur Drive“, dann „Handy und Drive“ gewählt, bevor Drive sie hat: sie bleiben auf dem Handy.
  uploads = true
  await panel.locator('[data-back]').click()
  await panel.locator('[data-quellen-ablage]').getByRole('button', { name: 'Ändern' }).click()
  await page.locator('[data-quellen-ablage-fenster]').getByRole('button', { name: /Handy und Drive/ }).click()
  await page.waitForFunction(() => window.__quellen.inDrive.filter((path) => path.endsWith('.cbz')).length === 3, null, { timeout: 15_000 }).catch(() => undefined)
  check(
    'Nach dem Wechsel zu „Handy und Drive“: in Drive und trotzdem auf dem Handy',
    await page.evaluate(() => {
      const cbz = window.__quellen.kept.filter((k) => k.path.endsWith('.cbz'))
      return cbz.length === 3 && cbz.every((k) => k.drive === true && k.phone === true)
    }),
    JSON.stringify(await page.evaluate(() => window.__quellen.kept.map((k) => [k.path.split('/').pop(), k.phone, k.drive]))),
  )
  await context.close()
}

/* -- 1.2.18: „Nur Google Drive“ — straight to Drive, nothing ever on the phone -------------------------------- */
{
  const { context, page, served } = await setUp({ ready: true })
  await driveSignedIn(context)
  const panel = await toTitle(page)
  await page.waitForFunction(() => window.__quellen.tokens.some((t) => t.token && t.folder), null, { timeout: 10_000 }).catch(() => undefined)
  const first = await page.evaluate(() => window.__quellen.tokens[0] ?? null)
  check('Beim Start bekommt die App den Drive-Zugang der Seite und den Ordner „Sondra/Lesen/downloads“', first?.token === 'tok' && driveFiles.get(first?.folder)?.name === 'downloads', JSON.stringify(first))
  // The app lost it (a restart) and asks: the page answers.
  const before = await page.evaluate(() => {
    window.__quellen.access = null
    window.SondraNative.onmessage({ data: JSON.stringify({ event: 'quellen-drive' }) })
    return window.__quellen.tokens.length
  })
  await page.waitForFunction((n) => window.__quellen.tokens.length > n && window.__quellen.access?.token, before, { timeout: 5_000 }).catch(() => undefined)
  check('Fragt die App nach dem Zugang, antwortet die Seite', await page.evaluate((n) => window.__quellen.tokens.length > n && window.__quellen.access?.token === 'tok', before))
  await panel.getByRole('button', { name: 'Alle laden (3)' }).click()
  await page.waitForFunction(() => window.__quellen.kept.filter((k) => k.path.endsWith('.cbz')).length === 3, null, { timeout: 15_000 }).catch(() => undefined)
  const inDrive = cbzInDrive()
  check('Direkt nach Drive: alle drei Kapitel liegen ganz in Drive', inDrive.length === 3 && inDrive.every((file) => file.bytes.length === CBZ.length), inDrive.map((f) => `${f.name}:${f.bytes.length}`).join(' '))
  const parents = (file) => {
    const names = []
    for (let id = file.parents?.[0]; id && driveFiles.get(id); id = driveFiles.get(id).parents?.[0]) names.unshift(driveFiles.get(id).name)
    return names.join('/')
  }
  const titleFolders = [...driveFiles.values()].filter((f) => f.name === 'Sternenpfad').length
  check('… unter „Sondra/Lesen/downloads/<Quelle>/<Titel>“, ein Ordner je Titel', parents(inDrive[0] ?? {}) === 'Sondra/Lesen/downloads/Beispielquelle (DE)/Sternenpfad' && titleFolders === 1, `${parents(inDrive[0] ?? {})} · ${titleFolders}`)
  check(
    '… und nichts davon lag je auf dem Handy',
    await page.evaluate(() => !window.__quellen.everPhone && window.__quellen.kept.every((k) => k.phone === false && k.drive === true) && !window.__quellen.asked.includes('in-drive')),
  )
  await panel.locator('[data-back]').click()
  await panel.locator('[data-source-tile="Beispielquelle"]').click()
  await panel.locator('[data-manga="Sternenpfad"]').click()
  await panel.locator('[data-chapter="Kapitel 2"]').getByText('✓ In Drive').waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('Die Titelseite sagt „✓ In Drive“', (await panel.getByText('✓ In Drive').count()) === 3)
  await panel.locator('[data-chapter="Kapitel 2"] [data-read-chapter]').click()
  await page.waitForFunction(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.complete && img.naturalWidth === 300), null, { timeout: 10_000 }).catch(() => undefined)
  check('… und liest es aus Drive', (await page.evaluate(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.naturalWidth === 300))) && !served.some((p) => p.endsWith('.cbz')))
  await page.keyboard.press('Escape')
  await page.locator('img[data-shot]').first().waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)
  await panel.locator('[data-back]').click()
  await panel.locator('[data-quellen-ablage]').getByRole('button', { name: 'Ändern' }).click()
  const dialog = page.locator('[data-quellen-ablage-fenster]')
  check('Das Fenster sagt: auf dem Handy liegt nichts davon', await dialog.getByText(/auf dem Handy liegt nichts davon/).isVisible())
  await page.screenshot({ path: `${OUT}quellen-direkt.png` })
  await context.close()
}

/* -- 1.2.18 without Drive, and with a Drive that refuses: the chapter fails, nothing on the phone ----------------- */
{
  const { context, page } = await setUp({ ready: true })
  const panel = await toTitle(page)
  await panel.locator('[data-chapter="Kapitel 1"]').getByRole('button', { name: 'Laden' }).click()
  const said = await panel
    .locator('[data-chapter="Kapitel 1"]')
    .getByText(/Google Drive ist nicht angemeldet/)
    .waitFor({ timeout: 8_000 })
    .then(() => true)
    .catch(() => false)
  check('Ohne Drive-Anmeldung: das Kapitel sagt, dass Drive fehlt', said)
  check('… und nichts liegt auf dem Handy', await page.evaluate(() => window.__quellen.kept.length === 0 && !window.__quellen.everPhone))
  await panel.locator('[data-back]').click()
  const line = panel.locator('[data-quellen-ohne-drive]')
  await line.waitFor({ timeout: 5_000 }).catch(() => undefined)
  check('Die Zeile unter „Speichern“ sagt, dass ohne Drive nichts lädt', /lädt Sondra bis dahin nichts/.test(await line.innerText().catch(() => '')), await line.innerText().catch(() => 'keine Zeile'))
  await context.close()
}
{
  const { context, page } = await setUp({ ready: true })
  await driveSignedIn(context, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"message":"kaputt"}}' }))
  const panel = await toTitle(page)
  await panel.locator('[data-chapter="Kapitel 1"]').getByRole('button', { name: 'Laden' }).click()
  const said = await panel
    .locator('[data-chapter="Kapitel 1"]')
    .getByText(/Drive nahm das Kapitel nicht an/)
    .waitFor({ timeout: 8_000 })
    .then(() => true)
    .catch(() => false)
  check('Nimmt Drive nichts an: das Kapitel sagt es', said)
  check('… und auch dann liegt nichts auf dem Handy', await page.evaluate(() => window.__quellen.kept.length === 0 && !window.__quellen.everPhone))
  await context.close()
}

/* -- The limit: reached, the chapter is not loaded, and the page says why ----------------------------------- */
{
  const { context, page } = await setUp({ ready: true, place: 'phone' })
  // A limit just over one chapter and its cover (the stand-in counts bytes like the app).
  await context.addInitScript((mb) => {
    window.__quellen.settings.limitMb = mb
  }, (CBZ.length + COVER.length + 100) / 1024 / 1024)
  const panel = await toTitle(page)
  await panel.locator('[data-chapter="Kapitel 1"]').getByRole('button', { name: 'Laden' }).click()
  await panel.locator('[data-chapter="Kapitel 1"]').getByText('✓ Auf dem Handy').waitFor({ timeout: 8_000 }).catch(() => undefined)
  await panel.locator('[data-chapter="Kapitel 2"]').getByRole('button', { name: 'Laden' }).click()
  const said = await panel
    .locator('[data-chapter="Kapitel 2"]')
    .getByText(/Speichergrenze/)
    .waitFor({ timeout: 8_000 })
    .then(() => true)
    .catch(() => false)
  check('Grenze erreicht: das Kapitel sagt „Speichergrenze“', said)
  await context.close()
}

/* -- „Nur Handy“ and a settings answer that fails: nothing goes to Drive (until 1.2.17 it did) --------------- */
{
  const { context, page } = await setUp({ ready: true, place: 'phone', settingsFail: true })
  await driveSignedIn(context)
  const panel = await toTitle(page)
  await panel.locator('[data-chapter="Kapitel 1"]').getByRole('button', { name: 'Laden' }).click()
  await panel.locator('[data-chapter="Kapitel 1"]').getByText(/✓/).waitFor({ timeout: 8_000 }).catch(() => undefined)
  await page.waitForTimeout(1_500)
  check('Nur Handy: auch wenn die App die Einstellungen nicht sagen kann, geht nichts nach Drive', cbzInDrive().length === 0 && (await page.evaluate(() => !window.__quellen.asked.includes('in-drive'))))
  await context.close()
}

/* -- „Nur Google Drive“ chosen later: chapters from before leave the phone too, once Drive holds them -------- */
for (const version of [undefined, '1.2.16']) {
  const { context, page } = await setUp({ ready: true, place: 'both', version })
  await driveSignedIn(context)
  const panel = await toTitle(page)
  await panel.getByRole('button', { name: 'Alle laden (3)' }).click()
  await page.waitForFunction(() => window.__quellen.inDrive.filter((path) => path.endsWith('.cbz')).length === 3, null, { timeout: 15_000 }).catch(() => undefined)
  await panel.locator('[data-back]').click()
  await panel.locator('[data-quellen-ablage]').getByRole('button', { name: 'Ändern' }).click()
  const dialog = page.locator('[data-quellen-ablage-fenster]')
  await dialog.getByRole('button', { name: /Nur Google Drive/ }).click()
  await page.waitForFunction(() => window.__quellen.settings.place === 'drive', null, { timeout: 3_000 }).catch(() => undefined)
  await page.waitForTimeout(300)
  const cbz = await page.evaluate(() => window.__quellen.kept.filter((k) => k.path.endsWith('.cbz')).map((k) => k.phone !== false))
  if (version === undefined) {
    check('„Nur Google Drive“ gewählt: auch die Kapitel von vorher gehen vom Handy (sie liegen in Drive)', cbz.length === 3 && cbz.every((phone) => !phone), JSON.stringify(cbz))
    check('… und das Fenster sagt es', await dialog.getByText('3 Kapitel vom Handy entfernt — sie liegen in Drive.').isVisible().catch(() => false), (await dialog.innerText()).slice(-600))
    check('… der Satz unter der Wahl nennt die Kapitel von vorher', await dialog.getByText(/auch (für )?Kapitel, die schon auf dem Handy liegen/).isVisible())
  } else {
    check('App 1.2.16: die Kapitel von vorher bleiben, wie bisher', cbz.length === 3 && cbz.every(Boolean), JSON.stringify(cbz))
    check('… und der Satz verspricht nichts, was sie nicht kann', (await dialog.getByText(/auch für Kapitel, die schon auf dem Handy liegen/).count()) === 0)
  }
  await context.close()
}

/* -- New chapters of kept titles, looked for by themselves --------------------------------------------- */
const seedBook = () => {
  if (sessionStorage.getItem('e2e:gemerkt')) return
  sessionStorage.setItem('e2e:gemerkt', '1')
  // Kept when the source had two chapters, last looked at long ago; the source has three now.
  const book = { source: 'ext.de.beispiel.de', sourceName: 'Beispielquelle (DE)', lang: 'de', url: '/m/1', title: 'Sternenpfad', thumbnail: null, added: 1, chapters: 2, checked: 1 }
  localStorage.setItem('sondra:lesen:quellen', JSON.stringify([book]))
  localStorage.setItem('sondra:lesen:quellen@', String(Date.now()))
}
const bookNow = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:quellen') ?? '[]')[0] ?? null)
for (const version of [undefined, '1.2.16']) {
  const { context, page } = await setUp({ ready: true, version })
  await context.addInitScript(seedBook)
  await page.goto(BASE)
  await page.locator('main').first().waitFor()
  // A minute after the start, or on coming back to the app — the latter here.
  await page.waitForTimeout(500)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('sondra:lesen:quellen') ?? '[]')[0]?.fresh ?? 0) > 0, null, { timeout: 15_000 }).catch(() => undefined)
  const first = await bookNow(page)
  const notices = await page.evaluate(() => window.__quellen.notices)
  if (version === undefined) {
    check('Von selbst gesucht: ein neues Kapitel gefunden', first?.fresh === 1 && first?.chapters === 2, JSON.stringify(first))
    check('… und als Meldung auf dem Handy', notices.length === 1 && notices[0].title === 'Sternenpfad: ein neues Kapitel', JSON.stringify(notices))
    // 1.3.3: as Mihon — the new chapter goes to the download queue by itself, and stands in „Neue Kapitel“.
    await page.waitForFunction(() => window.__quellen.jobs?.length > 0, null, { timeout: 8_000 }).catch(() => undefined)
    const jobs = await page.evaluate(() => window.__quellen.jobs.map((job) => job.chapter))
    check('Neues Kapitel von selbst in die Schlange (nur das neue)', JSON.stringify(jobs) === JSON.stringify(['Kapitel 3']), JSON.stringify(jobs))
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sondra:lesen:neu') ?? '[]').length > 0, null, { timeout: 5_000 }).catch(() => undefined)
    const listed = await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:neu') ?? '[]'))
    check('… und in „Neue Kapitel“ mit Datum der Quelle und Bild', listed.length === 1 && listed[0].chapter === 'Kapitel 3' && listed[0].queued === true && listed[0].date === Date.UTC(2026, 10, 3) && listed[0].book?.url === '/m/1', JSON.stringify(listed))
    // The manual check after it: still one new, not two (until 1.2.17 each round added it again).
    await page.goto(`${BASE}#lesen`)
    const panel = page.locator('[role="tabpanel"]')
    await panel.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).click()
    const shelf = panel.locator('[data-quellen-gemerkt]')
    await shelf.getByText('1 neu').waitFor({ timeout: 8_000 }).catch(() => undefined)
    check('„Gemerkt“ zeigt „1 neu“', (await shelf.getByText('1 neu', { exact: true }).count()) === 1)
    await shelf.getByRole('button', { name: 'Nach neuen Kapiteln suchen' }).click()
    await shelf.getByText('Ein neues Kapitel.').waitFor({ timeout: 8_000 }).catch(() => undefined)
    check('Noch einmal gesucht: weiter „1 neu“, nicht doppelt', (await bookNow(page))?.fresh === 1, JSON.stringify(await bookNow(page)))
    await page.evaluate(() => (window.__quellen.extra = 2))
    await shelf.getByRole('button', { name: 'Nach neuen Kapiteln suchen' }).click()
    await shelf.getByText('3 neue Kapitel.').waitFor({ timeout: 8_000 }).catch(() => undefined)
    check('Zwei weitere bei der Quelle: „3 neu“', (await bookNow(page))?.fresh === 3 && (await shelf.getByText('3 neu', { exact: true }).count()) === 1, JSON.stringify(await bookNow(page)))
    check('Von Hand gesucht: keine zweite Meldung', (await page.evaluate(() => window.__quellen.notices.length)) === 1)
    await page.waitForFunction(() => window.__quellen.jobs.length >= 3, null, { timeout: 5_000 }).catch(() => undefined)
    await page.waitForTimeout(300)
    const jobsNow = await page.evaluate(() => window.__quellen.jobs.map((job) => job.chapter))
    check('… die zwei neuen in die Schlange, Kapitel 3 nicht ein zweites Mal', JSON.stringify(jobsNow) === JSON.stringify(['Kapitel 3', 'Kapitel 4', 'Kapitel 5']), JSON.stringify(jobsNow))
    // Opened, the new ones are seen.
    await shelf.locator('[data-book="Sternenpfad"]').click()
    await panel.locator('[data-chapter="Kapitel 1"]').waitFor({ timeout: 8_000 })
    check('Geöffnet: nichts mehr neu', (await bookNow(page))?.fresh === 0 && (await bookNow(page))?.chapters === 5, JSON.stringify(await bookNow(page)))
  } else {
    check('App 1.2.16: von selbst gesucht, „neu“ steht trotzdem da', first?.fresh === 1, JSON.stringify(first))
    check('… gefragt nach einer Meldung, ohne Fehler, ohne Meldung', notices.length === 0 && (await page.evaluate(() => window.__quellen.asked.includes('notify-new'))))
  }
  await context.close()
}

/* -- 11.12.2026: „Alle neuen laden“ — loading by itself switched off, the button takes everything new that is not loaded ---- */
{
  const { context, page } = await setUp({ ready: true })
  await context.addInitScript(seedBook)
  await context.addInitScript(() => {
    if (sessionStorage.getItem('e2e:ohne-auto')) return
    sessionStorage.setItem('e2e:ohne-auto', '1')
    localStorage.setItem('sondra:lesen:neu-einstellungen', JSON.stringify({ onOpen: true, onlyFollowed: false, sources: true, autoDownload: false }))
    localStorage.setItem('sondra:lesen:neu-einstellungen@', String(Date.now()))
  })
  await page.goto(BASE)
  await page.locator('main').first().waitFor()
  await page.evaluate(() => (window.__quellen.extra = 2))
  await page.waitForTimeout(500)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('sondra:lesen:neu') ?? '[]').length === 3, null, { timeout: 15_000 }).catch(() => undefined)
  await page.waitForTimeout(400)
  check('Von selbst laden aus: drei neue Kapitel gefunden, keins in der Schlange', (await page.evaluate(() => window.__quellen.jobs.length)) === 0 && (await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:neu') ?? '[]').filter((entry) => !entry.queued).length)) === 3)
  await page.goto(`${BASE}#lesen`)
  const panel = page.locator('[role="tabpanel"]')
  await panel.locator('[data-new-chapters]').click({ timeout: 10_000 })
  const list = page.locator('[data-new-chapters-list]')
  const all = list.locator('[data-load-all-new]')
  check('„Neue Kapitel“ ist in der App auch ohne offene Bibliothek da, mit „Alle neuen laden“', (await all.count()) === 1)
  await page.screenshot({ path: `${OUT}quellen-alle-neuen.png` })
  await all.click()
  await list.locator('[data-load-all-note]').waitFor({ timeout: 15_000 }).catch(() => undefined)
  const jobs = await page.evaluate(() => window.__quellen.jobs.map((job) => job.chapter))
  check('„Alle neuen laden“: Kapitel 3, 4 und 5 in der Schlange, älteste zuerst', JSON.stringify(jobs) === JSON.stringify(['Kapitel 3', 'Kapitel 4', 'Kapitel 5']), JSON.stringify(jobs))
  check('… und die Liste sagt wie viele', /3 Kapitel aus 1 Titel/.test((await list.locator('[data-load-all-note]').textContent()) ?? ''))
  check('… danach steht der Knopf nicht mehr da (nichts mehr zu laden)', (await all.count()) === 0)
  // 1.3.4: what is in the queue is „neu geladen“, not „neu“ — one row for the series, its three chapters on it.
  await list.locator('[data-new-part="loaded"]').click()
  const loadedRow = list.locator('[data-new-group]').first()
  check('„Neu geladen“: eine Zeile für die Serie mit „wird geladen“ und den drei Kapiteln', (await list.locator('[data-new-group]').count()) === 1 && /wird geladen|geladen heute/.test(await loadedRow.innerText()) && (await loadedRow.locator('[data-new-chapter]').count()) === 3, await loadedRow.innerText().catch(() => ''))
  check('… „Neu“ zählt sie nicht', /^Neu\s*0/.test(await list.locator('[data-new-part="fresh"]').innerText()), await list.locator('[data-new-part="fresh"]').innerText())
  await loadedRow.locator('[data-new-seen]').click()
  check('„Gesehen“: die Zeile zählt nicht mehr und steht gefaltet unter „Gesehen“', (await list.locator('[data-new-group="unseen"]').count()) === 0 && (await list.locator('[data-new-seen-list]').count()) === 1 && /Neu geladen\s*0/.test(await list.locator('[data-new-part="loaded"]').innerText()))
  check('… und gemerkt', await page.evaluate(() => JSON.parse(localStorage.getItem('sondra:lesen:neu') ?? '[]').every((entry) => entry.seen === true)))
  await page.screenshot({ path: `${OUT}quellen-neu-gesehen.png` })
  await context.close()
}

/* -- 1.2.19: the list checked against phone and Drive, chapters deleted one by one and many at once ---------- */
{
  const { context, page } = await setUp({ ready: true, place: 'phone' })
  await driveSignedIn(context)
  // „Sondra/Lesen“ in Drive as the app would have filled it: Kapitel 2, Kapitel 3 and the cover.
  const folder = (name, parent) => driveCreate({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parent] }).id
  let at = folder('Sondra', 'root')
  for (const name of ['Lesen', 'downloads', 'Beispielquelle (DE)', 'Sternenpfad']) at = folder(name, at)
  const put = (name, bytes) => driveCreate({ name, mimeType: 'application/octet-stream', parents: [at] }, bytes)
  const k2 = put('Kapitel 2.cbz', CBZ)
  const k3 = put('Kapitel 3.cbz', CBZ)
  const cover = put('cover.jpg', COVER)
  const dir = 'downloads/Beispielquelle (DE)/Sternenpfad'
  await page.goto(`${BASE}#lesen`)
  // The list says: Kapitel 1 on the phone (it is gone), Kapitel 2 only in Drive (true), Kapitel 3 and the cover
  // only on the phone (Drive holds them too).
  await page.evaluate(
    ({ dir, cbz, cover }) => {
      const at = Date.now()
      window.__quellen.kept = [
        { path: `${dir}/Kapitel 1.cbz`, size: cbz, at, phone: true, drive: false, keepOnPhone: true },
        { path: `${dir}/Kapitel 2.cbz`, size: cbz, at, phone: false, drive: true, keepOnPhone: false },
        { path: `${dir}/Kapitel 3.cbz`, size: cbz, at, phone: true, drive: false, keepOnPhone: true },
        { path: `${dir}/cover.jpg`, size: cover, at, phone: true, drive: false, keepOnPhone: true },
      ]
      window.__quellen.phoneGone = [`${dir}/Kapitel 1.cbz`]
    },
    { dir, cbz: CBZ.length, cover: COVER.length },
  )
  const panel = page.locator('[role="tabpanel"]')
  await panel.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).click()
  await panel.locator('[data-quellen-pruefen]').click()
  const said = panel.locator('[data-quellen-geprueft]')
  await said.waitFor({ timeout: 10_000 }).catch(() => undefined)
  const keptNow = () => page.evaluate(() => window.__quellen.kept.map((k) => `${k.path.split('/').pop()}:${k.phone !== false ? 'H' : ''}${k.drive ? 'D' : ''}`).sort().join(' '))
  check('„Bibliothek aktualisieren“ berichtigt drei Einträge', (await said.textContent().catch(() => ''))?.includes('3 Einträge berichtigt.'), await said.textContent().catch(() => 'keine Zeile'))
  check('… das verschwundene Kapitel 1 ist weg, Kapitel 3 und das Cover gelten als in Drive', (await keptNow()) === 'Kapitel 2.cbz:D Kapitel 3.cbz:HD cover.jpg:HD', await keptNow())
  check('… und in Drive wurde dabei nichts angelegt', [...driveFiles.values()].filter((f) => f.mimeType === 'application/vnd.google-apps.folder').length === 5)

  await panel.locator('[data-source-tile="Beispielquelle"]').click()
  await panel.locator('[data-manga="Sternenpfad"]').click()
  const row = (n) => panel.locator(`[data-chapter="Kapitel ${n}"]`)
  await row(1).waitFor({ timeout: 8_000 })
  await row(3).getByRole('button', { name: /Handy und Drive/ }).waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('Titelseite: Kapitel 1 wieder zum Laden, 2 „In Drive“, 3 „Handy und Drive“', (await row(1).getByRole('button', { name: 'Laden' }).count()) === 1 && (await row(2).getByRole('button', { name: /✓ In Drive/ }).count()) === 1 && (await row(3).getByRole('button', { name: /✓ Handy und Drive/ }).count()) === 1)

  // Opening the title checks it once by itself (phone, then Drive): that check is let finish first.
  await page.waitForFunction(() => window.__quellen.asked.filter((a) => a === 'drive-state').length >= 2, null, { timeout: 10_000 }).catch(() => undefined)
  check('Die Titelseite prüft beim Öffnen von selbst (Handy und Drive)', (await page.evaluate(() => window.__quellen.asked.filter((a) => a === 'drive-state').length)) >= 2)
  await page.waitForTimeout(300)
  // Kapitel 2 left Drive meanwhile (in Drive itself): one chapter asked again.
  driveFiles.get(k2.id).trashed = true
  await row(2).getByRole('button', { name: /✓ In Drive/ }).click()
  await page.getByRole('button', { name: 'In Drive nachsehen' }).click()
  await row(2).getByRole('button', { name: 'Laden' }).waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('Ein Kapitel in Drive nachgesehen: Kapitel 2 ist nicht mehr dort und wieder zum Laden', (await row(2).getByRole('button', { name: 'Laden' }).count()) === 1 && (await said.textContent())?.includes('Kapitel 2: Ein Eintrag berichtigt.'), await said.textContent().catch(() => ''))

  // One chapter deleted from both places: Drive's bin, the phone, and the cover with the last chapter.
  await row(3).getByRole('button', { name: /✓ Handy und Drive/ }).click()
  await page.getByRole('button', { name: 'Löschen …' }).click()
  const dialog = page.locator('[data-quellen-loeschen]')
  await dialog.waitFor({ timeout: 5_000 })
  check('Der Dialog bietet Handy und Drive an', (await dialog.getByText('Vom Handy (ein Kapitel)').count()) === 1 && (await dialog.getByText('Aus Google Drive (ein Kapitel)').count()) === 1)
  await dialog.locator('[data-quellen-loeschen-ja]').click()
  await row(3).getByRole('button', { name: 'Laden' }).waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('Gelöscht: Kapitel 3 und das Cover in Drives Papierkorb', driveFiles.get(k3.id).trashed === true && driveFiles.get(cover.id).trashed === true)
  const deleted = await page.evaluate(() => window.__quellen.deleted)
  check('… vom Handy weg, das Cover mit dem letzten Kapitel, nichts mehr auf der Liste', deleted.includes(`${dir}/Kapitel 3.cbz`) && deleted.includes(`${dir}/cover.jpg`) && (await keptNow()) === '', `${deleted.join(', ')} | ${await keptNow()}`)

  // Many at once: two loaded again, chosen, deleted from the phone.
  await row(1).getByRole('button', { name: 'Laden' }).click()
  await row(2).getByRole('button', { name: 'Laden' }).click()
  await row(2).getByRole('button', { name: /Auf dem Handy/ }).waitFor({ timeout: 10_000 })
  await row(1).getByRole('button', { name: /Auf dem Handy/ }).waitFor({ timeout: 10_000 })
  await panel.locator('header').getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name: 'Kapitel auswählen' }).click()
  await row(1).locator('button').first().click()
  await row(2).locator('button').first().click()
  const dock = panel.locator('[data-bulk-dock]')
  check('Zwei gewählt, der Leser blieb zu', (await dock.getByText('2 ausgewählt').count()) === 1 && (await page.locator('img[data-shot]').count()) === 0)
  await dock.locator('[data-bulk="delete"]').click()
  await dialog.waitFor({ timeout: 5_000 })
  check('Der Dialog für zwei: nur das Handy, nichts in Drive', (await dialog.getByText('Vom Handy (2 Kapitel)').count()) === 1 && (await dialog.getByText(/Aus Google Drive/).count()) === 0)
  await dialog.locator('[data-quellen-loeschen-ja]').click()
  await row(2).getByRole('button', { name: 'Laden' }).waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('Beide gelöscht, die Auswahl ist zu', (await keptNow()) === '' && (await said.textContent())?.includes('2 Kapitel gelöscht.') && (await dock.count()) === 0, `${await keptNow()} | ${await said.textContent().catch(() => '')}`)

  // A chapter that reaches Drive while Drive is read keeps its mark (the listing was already stale).
  await page.evaluate((dir) => (window.__quellen.landDuringCheck = { path: `${dir}/Kapitel 1.cbz`, size: 1, phone: false, drive: true, keepOnPhone: false }), dir)
  await panel.locator('header').getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('button', { name: 'Stand prüfen (Handy und Drive)' }).click()
  await row(1).getByRole('button', { name: /✓ In Drive/ }).waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('Während der Prüfung in Drive angekommen: bleibt „In Drive“', (await row(1).getByRole('button', { name: /✓ In Drive/ }).count()) === 1 && (await keptNow()) === 'Kapitel 1.cbz:D', await keptNow())

  // 1.2.19: up to ten pages of a chapter at once.
  await panel.locator('[data-back]').click()
  await panel.locator('[data-quellen-ablage]').getByRole('button', { name: 'Ändern' }).click()
  const pagesAtOnce = page.locator('[data-quellen-ablage-fenster]').getByRole('group', { name: 'Seiten je Kapitel gleichzeitig' })
  await pagesAtOnce.getByRole('button', { name: '10', exact: true }).click()
  await page.waitForFunction(() => window.__quellen.settings.pages === 10, null, { timeout: 5_000 }).catch(() => undefined)
  await pagesAtOnce.locator('button[aria-pressed="true"]', { hasText: '10' }).waitFor({ timeout: 5_000 }).catch(() => undefined)
  check('Bis zu zehn Seiten je Kapitel gleichzeitig', (await page.evaluate(() => window.__quellen.settings.pages)) === 10 && (await pagesAtOnce.getByRole('button', { name: '10', exact: true }).getAttribute('aria-pressed')) === 'true')
  await context.close()
}

/* -- 1.2.20: a web address opens the title to read online; kept titles stand in the library; eight chapters ---- */
{
  const { context, page, online } = await setUp({ ready: true })
  await page.goto(`${BASE}#lesen`)
  const panel = page.locator('[role="tabpanel"]')
  await panel.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).click()
  const field = panel.getByRole('searchbox', { name: /In allen Quellen suchen/ })
  await field.waitFor({ timeout: 8_000 })
  // A chapter's address: the app finds the title from the path and the page reads that chapter at once, online.
  await field.fill('https://www.beispiel.example/m/1/kapitel-2')
  await field.press('Enter')
  await page.waitForFunction(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.complete && img.naturalWidth === 320), null, { timeout: 10_000 }).catch(() => undefined)
  const asked = await page.evaluate(() => window.__quellen.asked)
  check('Eine eingefügte Adresse öffnet das Kapitel direkt aus der Quelle', asked.includes('open-url') && (await page.evaluate(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.naturalWidth === 320))))
  const shownChapter = await page.locator('select[aria-label="Zu Kapitel springen"]').evaluate((select) => select.selectedOptions[0]?.textContent ?? '').catch(() => '')
  check('… genau das Kapitel der Adresse, ohne Download', shownChapter.includes('Kapitel 2') && online.some((url) => decodeURIComponent(url).includes('c=/c/2&i=0')) && !asked.includes('download'), shownChapter)
  // 1.2.21: reading in the app hides everything — the system bars as the reader opens, its own bar once reading moves.
  check('Der Leser bittet die App, die Systemleisten auszublenden', (await page.evaluate(() => window.__quellen.immersive)).join() === 'true', JSON.stringify(await page.evaluate(() => window.__quellen.immersive)))
  const closeButton = page.getByRole('dialog').getByRole('button', { name: 'Schliessen' })
  // 1.2.22: the edges the app reports stay clear — the bar under the cutout, the slider above the Home gesture.
  await page.waitForTimeout(700)
  const closeBox = await closeButton.boundingBox()
  const appSlider = page.getByRole('dialog').getByRole('slider', { name: 'Seite wählen' })
  const appSliderBox = await appSlider.boundingBox()
  const viewport = page.viewportSize()
  check(
    'Die Ränder des Handys bleiben frei: oben unter der Kamera, unten über der Gestenleiste, seitlich weg vom Zurück-Wischen',
    closeBox !== null && closeBox.y >= 34 && closeBox.x >= 22 && appSliderBox !== null && appSliderBox.y + appSliderBox.height <= viewport.height - 30 && appSliderBox.x >= 22,
    JSON.stringify({ closeBox, appSliderBox }),
  )
  // 1.3.1: read online, the chapter is queued for download from the reader itself — this one and the next ones.
  await page.locator('[data-reader-keep]').click()
  await page.locator('[data-reader-keep-menu]').getByRole('menuitem', { name: 'Dieses und die nächsten 4' }).click()
  await page.getByRole('dialog').getByText('werden geladen').or(page.getByRole('dialog').getByText('wird geladen')).first().waitFor({ timeout: 5_000 }).catch(() => undefined)
  const queued = await page.evaluate(() => window.__quellen.jobs?.map((job) => job.chapter) ?? null)
  check('Im Leser: „Laden“ reiht dieses und die nächsten Kapitel ein, gelesen wird weiter online', (await page.evaluate(() => window.__quellen.asked.includes('download'))) && (await page.getByRole('dialog').getByText(/werden geladen|wird geladen/).count()) === 1, JSON.stringify(queued))
  await page.evaluate(() => (window.__quellen.asked.length = 0))
  await page.waitForTimeout(400)
  // Held and drawn to the middle: the page follows, and the bar does not go away under the finger.
  await page.mouse.move(appSliderBox.x + 3, appSliderBox.y + appSliderBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(appSliderBox.x + appSliderBox.width / 2, appSliderBox.y + appSliderBox.height / 2, { steps: 8 })
  await page.waitForTimeout(400)
  await page.mouse.up()
  await page.waitForTimeout(1300)
  check('In der App: der Schieber nimmt die Seite mit, und die Leiste bleibt dabei stehen', (await appSlider.getAttribute('aria-valuenow').catch(() => null)) === '2' && (await closeButton.isVisible()), await appSlider.getAttribute('aria-valuenow').catch(() => 'weg'))
  await appSlider.blur()
  const barBefore = await closeButton.isVisible()
  await page.keyboard.press('PageDown')
  await page.waitForTimeout(900)
  check('… und blendet seine Leiste aus, sobald gelesen wird', barBefore && !(await closeButton.isVisible()))
  await page.keyboard.press('Escape')
  await page.locator('img[data-shot]').first().waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined)
  check('… und gibt die Systemleisten beim Schliessen zurück', (await page.evaluate(() => window.__quellen.immersive)).at(-1) === false)
  await panel.locator('[data-chapter="Kapitel 1"]').waitFor({ timeout: 5_000 })
  check('… und danach steht die Titelseite da', (await panel.locator('[data-chapter]').count()) === 3)
  await panel.locator('[data-keep]').click()
  await panel.locator('[data-back]').click()

  // A site without an installed extension: said, with the search as the way on.
  await field.waitFor({ timeout: 5_000 })
  await field.fill('https://unbekannt.example/titel/abc')
  await field.press('Enter')
  const address = panel.locator('[data-quellen-adresse]')
  await address.getByText(/keine Erweiterung/).waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('Eine Seite ohne Erweiterung: die Seite sagt es', await address.getByText(/keine Erweiterung/).isVisible())
  check('… und bietet die Suche an', (await address.getByRole('button', { name: /in allen Quellen suchen/ }).count()) === 1)

  // The kept title stands in the library on the phone, and a tap opens it in „Quellen“.
  await panel.locator('[data-lesen-switch]').getByRole('button', { name: 'Bibliothek' }).click()
  const kept = panel.locator('[data-lesen-gemerkt] [data-book="Sternenpfad"]')
  await kept.waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('Gemerkte Titel stehen in der Bibliothek der App', await kept.isVisible())
  await page.screenshot({ path: `${OUT}quellen-bibliothek-gemerkt.png` })
  await kept.click()
  await panel.locator('[data-chapter="Kapitel 1"]').waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('… ein Tipp öffnet den Titel in „Quellen“', (await panel.locator('[data-chapter]').count()) === 3 && !(await page.evaluate(() => window.__quellen.asked.includes('download'))))

  // A link shared from the browser („In Sondra lesen“) opens the title.
  await page.goto(`${BASE}#start`)
  await page.evaluate(() => {
    window.__quellen.asked.length = 0
    window.__quellen.shared.push({ link: 'https://beispiel.example/m/1' })
    window.SondraNative.onmessage({ data: JSON.stringify({ event: 'opened' }) })
  })
  await panel.locator('[data-chapter="Kapitel 1"]').waitFor({ timeout: 10_000 }).catch(() => undefined)
  check('Ein geteilter Link öffnet „Lesen“ → „Quellen“ mit dem Titel', page.url().endsWith('#lesen') && (await panel.locator('[data-chapter]').count()) === 3 && (await page.evaluate(() => window.__quellen.asked.includes('open-url'))), page.url())

  // Up to eight chapters at once.
  await panel.locator('[data-back]').click()
  await panel.locator('[data-quellen-ablage]').getByRole('button', { name: 'Ändern' }).click()
  const chaptersAtOnce = page.locator('[data-quellen-ablage-fenster]').getByRole('group', { name: 'Kapitel gleichzeitig', exact: true })
  await chaptersAtOnce.getByRole('button', { name: '8', exact: true }).click()
  await chaptersAtOnce.locator('button[aria-pressed="true"]', { hasText: '8' }).waitFor({ timeout: 5_000 }).catch(() => undefined)
  check('Bis zu acht Kapitel gleichzeitig', (await page.evaluate(() => window.__quellen.settings.chapters)) === 8)
  await context.close()
}

/* -- An app of 1.2.19: no addresses, at most four chapters --------------------------------------------- */
{
  const { context, page } = await setUp({ ready: true, version: '1.2.19' })
  await page.goto(`${BASE}#lesen`)
  const panel = page.locator('[role="tabpanel"]')
  await panel.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).click()
  const field = panel.getByRole('searchbox', { name: /In allen Quellen suchen/ })
  await field.waitFor({ timeout: 8_000 })
  await field.fill('https://beispiel.example/m/1')
  await field.press('Enter')
  await panel.locator('[data-quellen-adresse]').getByText(/erst ab 1\.2\.20/).waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('App 1.2.19: eine Adresse sagt „erst ab 1.2.20“', await panel.locator('[data-quellen-adresse]').getByText(/erst ab 1\.2\.20/).isVisible())
  await panel.locator('[data-back]').click()
  await panel.locator('[data-quellen-ablage]').getByRole('button', { name: 'Ändern' }).click()
  const chaptersAtOnce = page.locator('[data-quellen-ablage-fenster]').getByRole('group', { name: 'Kapitel gleichzeitig', exact: true })
  await chaptersAtOnce.waitFor({ timeout: 5_000 })
  check('… und höchstens vier Kapitel gleichzeitig', (await chaptersAtOnce.getByRole('button', { name: '8', exact: true }).count()) === 0 && (await chaptersAtOnce.getByRole('button', { name: '4', exact: true }).count()) === 1)
  await context.close()
}

/* -- An app of 1.2.18: no checking, no deleting — nothing that would only answer „rejected“ ------------------ */
{
  const { context, page } = await setUp({ ready: true, place: 'phone', version: '1.2.18' })
  const panel = await toTitle(page)
  await panel.locator('[data-chapter="Kapitel 1"]').getByRole('button', { name: 'Laden' }).click()
  await panel.locator('[data-chapter="Kapitel 1"]').getByText('✓ Auf dem Handy').waitFor({ timeout: 8_000 })
  await panel.locator('header').getByRole('button', { name: 'Mehr', exact: true }).click()
  check('App 1.2.18: kein „Löschen“, kein „Stand prüfen“, der Stand ist kein Menü', (await page.getByRole('button', { name: /Geladene löschen|Stand prüfen/ }).count()) === 0 && (await panel.getByRole('button', { name: /Auf dem Handy/ }).count()) === 0)
  await page.keyboard.press('Escape')
  await panel.locator('[data-back]').click()
  await panel.locator('[data-quellen-ablage="phone"]').waitFor({ timeout: 8_000 })
  check('… und kein „Bibliothek aktualisieren“', (await panel.locator('[data-quellen-pruefen]').count()) === 0 && !(await page.evaluate(() => window.__quellen.asked.some((a) => ['verify', 'drive-state', 'delete'].includes(a)))))
  await context.close()
}

/* -- An app of 1.2.15: no settings — the old switch stays, and „Nur Handy“ from before is kept --------------- */
{
  const { context, page } = await setUp({ ready: true, version: '1.2.15', legacySwitch: '0' })
  await driveSignedIn(context)
  const panel = await toTitle(page)
  await panel.locator('[data-chapter="Kapitel 1"]').getByRole('button', { name: 'Laden' }).click()
  await panel.locator('[data-chapter="Kapitel 1"]').getByText('✓ Auf dem Handy').waitFor({ timeout: 8_000 })
  await page.waitForTimeout(1_000)
  check('App 1.2.15 mit „nicht nach Drive“: nichts geht nach Drive', cbzInDrive().length === 0 && (await page.evaluate(() => !window.__quellen.asked.includes('in-drive'))))
  await panel.locator('[data-back]').click()
  const old = panel.locator('[data-quellen-ablage="alt"]')
  await old.waitFor({ timeout: 5_000 }).catch(() => undefined)
  check('… die Seite zeigt den alten Schalter und sagt „ab Sondra 1.2.16“', (await old.count()) === 1 && (await old.getByText(/ab Sondra 1\.2\.16/).isVisible()))
  await context.close()
}

/* -- A 1.2.16 app the first time: the old „nicht nach Drive“ becomes „Nur Handy“ ---------------------------- */
{
  const { context, page } = await setUp({ ready: true, legacySwitch: '0' })
  await page.goto(`${BASE}#lesen`)
  const panel = page.locator('[role="tabpanel"]')
  await panel.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).click()
  await panel.locator('[data-quellen-ablage="phone"]').waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('Die frühere Wahl „nicht nach Drive“ wird „Nur Handy“', (await page.evaluate(() => window.__quellen.settings.place)) === 'phone')
  await context.close()
}

/* -- An app of 1.2.12 with this page: what it cannot do is said, what it can still works ------------- */
{
  const { context, page, ranges } = await setUp({ version: '1.2.12' })
  await page.goto(`${BASE}#lesen`)
  const panel = page.locator('[role="tabpanel"]')
  await panel.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).click()
  await panel.getByRole('textbox', { name: 'Adresse des Stores' }).fill('https://store.example')
  await panel.getByRole('button', { name: 'Prüfen' }).click()
  await panel.locator('[data-store-trust]').getByRole('button', { name: 'Vertrauen und hinzufügen' }).click()
  await panel.locator('[data-offer="ext.de.beispiel"]').getByRole('button', { name: 'Installieren' }).click()
  await panel.locator('[data-offer="ext.de.beispiel"]').getByRole('button', { name: 'Entfernen' }).waitFor({ timeout: 5_000 })
  await panel.locator('[data-quellen-teil]').getByRole('button', { name: 'Quellen' }).click()
  await panel.locator('[data-source-tile="Beispielquelle"]').click()
  await panel.locator('[data-manga="Sternenpfad"]').click()
  await panel.locator('[data-read-next]').click()
  await panel.getByText(/erst ab 1\.2\.13/).waitFor({ timeout: 5_000 }).catch(() => undefined)
  check('App 1.2.12: „Lesen“ aus der Quelle sagt, ab welcher Fassung es geht', await panel.getByText(/erst ab 1\.2\.13/).isVisible())
  check('… und nicht, die App kenne Quellen nicht', (await panel.getByText(/kennt Quellen noch nicht/).count()) === 0)
  await panel.locator('[data-chapter="Kapitel 1"]').getByRole('button', { name: 'Laden' }).click()
  await panel.locator('[data-chapter="Kapitel 1"]').getByText('✓ Auf dem Handy').waitFor({ timeout: 8_000 })
  await panel.locator('[data-chapter="Kapitel 1"] [data-read-chapter]').click()
  await page.waitForFunction(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.complete && img.naturalWidth === 300), null, { timeout: 10_000 }).catch(() => undefined)
  check('App 1.2.12: ein geladenes Kapitel öffnet trotzdem (vom Handy, ohne `path`)', ranges.length > 0 && (await page.evaluate(() => [...document.querySelectorAll('img[data-shot]')].some((img) => img.naturalWidth === 300))))
  await context.close()
}

/* -- An app before 1.2.12: says to update ------------------------------------------------------------ */
{
  const { context, page } = await setUp({ old: true })
  await page.goto(`${BASE}#lesen`)
  const panel = page.locator('[role="tabpanel"]')
  await panel.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).click()
  await panel.getByText(/kennt Quellen noch nicht/).waitFor({ timeout: 8_000 }).catch(() => undefined)
  check('Eine ältere App: die Seite sagt, dass Sondra aktualisiert werden muss', await panel.getByText(/kennt Quellen noch nicht/).isVisible())
  await context.close()
}

/* -- The website without the app: „Quellen“ only holds what was kept (1.3.17), nothing runs there --------------- */
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  // A kept title arrives with „Lesen“ (Drive), but the website cannot read from a source: the library shows only what lies there.
  await context.addInitScript(() => localStorage.setItem('sondra:lesen:quellen', JSON.stringify([{ source: 'ext.de.beispiel.de', sourceName: 'Beispielquelle (DE)', lang: 'de', url: '/m/1', title: 'Sternenpfad', thumbnail: null, added: 1, chapters: 2, checked: 1 }])))
  await page.goto(`${BASE}#lesen`)
  await page.locator('[role="tabpanel"]').getByRole('heading', { name: 'Lesen' }).waitFor({ timeout: 15_000 })
  check('Auf der Website stehen gemerkte Titel nicht in der Bibliothek', (await page.locator('[data-lesen-gemerkt]').count()) === 0)
  await page.locator('[data-lesen-switch]').getByRole('button', { name: 'Quellen' }).click()
  await page.locator('[data-book="Sternenpfad"]').waitFor({ timeout: 10_000 })
  check('… aber unter „Quellen“, ohne Erweiterungen und ohne Suche in Quellen', (await page.locator('[data-book]').count()) === 1 && !/Erweiterungen/.test((await page.locator('[role="tabpanel"][aria-label="Lesen"]').textContent()) ?? ''))
  await page.locator('[data-book="Sternenpfad"]').click()
  await page.locator('[data-kept-title="Sternenpfad"]').waitFor()
  check('… die Seite sagt, wo er sich lesen lässt', /Android-App/.test((await page.locator('[data-kept-title]').textContent()) ?? ''), await page.locator('[data-kept-title]').textContent())
  await context.close()
}
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  const page = await context.newPage()
  await page.goto(`${BASE}#lesen`)
  await page.locator('[role="tabpanel"]').getByRole('heading', { name: 'Lesen' }).waitFor({ timeout: 15_000 })
  check('Auf der Website, nichts gemerkt und kein Comick: kein Umschalter', (await page.locator('[data-lesen-switch]').count()) === 0)
  await context.close()
}

/* -- 1.3.15: a kept title and Comick — linked and taken over by itself, a tick goes there; one only looked at stays out ---- */
for (const kept of [true, false]) {
  const { context, page } = await setUp({ ready: true })
  const asked = []
  const entry = { status: 1, progress: { number: '2' }, rating: null }
  await context.route((url) => /(^|\.)comick\.dev$/.test(url.hostname), (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Content-Type': 'application/json' }
    if (url.hostname !== 'api.comick.dev') return route.abort()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    asked.push(`${request.method()} ${url.pathname}`)
    if (url.pathname.endsWith('/titles')) return route.fulfill({ status: 200, headers, body: JSON.stringify({ data: [{ hid: 'hid-stern', title: 'Sternenpfad', year: 2021, country: 'kr' }] }) })
    if (request.method() !== 'GET') Object.assign(entry, request.postDataJSON())
    return route.fulfill({ status: 200, headers, body: JSON.stringify({ data: { hid: 'hid-stern', ...entry } }) })
  })
  await context.addInitScript((kept) => {
    localStorage.setItem('sondra:comick', JSON.stringify({ clientId: 'c', access: 'a', refresh: 'r', expiresAt: Date.now() + 3600_000, user: 'leser' }))
    if (kept) localStorage.setItem('sondra:lesen:quellen', JSON.stringify([{ source: 'ext.de.beispiel.de', sourceName: 'Beispielquelle (DE)', lang: 'de', url: '/m/1', title: 'Sternenpfad', thumbnail: null, added: 1, chapters: 3, checked: Date.now() }]))
  }, kept)
  const panel = await toTitle(page)
  const read = panel.locator('[data-chapter]').filter({ hasText: 'gelesen' })
  if (kept) {
    const came = await page.waitForFunction(() => [...document.querySelectorAll('[data-chapter]')].filter((row) => /gelesen/.test(row.textContent ?? '')).length === 2, null, { timeout: 15_000 }).then(() => true, () => false)
    check('Ein gemerkter Titel holt sich von selbst, was bei Comick gelesen ist', came, `${await read.count()} · ${asked.join(', ')}`)
    await panel.getByRole('button', { name: 'Kapitel 3 als gelesen markieren' }).click()
    const until = Date.now() + 15_000
    while (entry.progress?.number !== '3' && Date.now() < until) await page.waitForTimeout(200)
    check('… und ein Haken hier kommt dort an', entry.progress?.number === '3', JSON.stringify(entry))
  } else {
    await page.waitForTimeout(3_000)
    check('Ein nur angesehener Titel fragt Comick nichts', asked.length === 0 && (await read.count()) === 0, asked.join(', '))
  }
  await context.close()
}

check('Keine Fehler auf der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
