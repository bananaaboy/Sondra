// „Herunterladen“ in the Android app (1.3.16), with a stand-in for the app (`SondraNative`): yt-dlp on the phone for a
// portal and for a playlist, a film in pieces handed to the app instead of into the page's memory, the row that says
// where it went, a lost „done“, cancelling, an encrypted stream refused — and an app before 1.3.16, which would end at
// the first yt-dlp and is therefore never asked for it.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []

const open = async (version, { prefs } = {}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
    userAgent: `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36 SondraAndroid/${version}`,
  })
  await context.addInitScript(
    ({ prefs }) => {
      if (prefs && !sessionStorage.getItem('seeded')) {
        localStorage.setItem('sondra:download_prefs', JSON.stringify(prefs))
        sessionStorage.setItem('seeded', '1')
      }
      const app = (window.__app = { asked: [], jobs: {}, count: 0, loseDone: false })
      const port = {
        onmessage: null,
        postMessage(raw) {
          const m = JSON.parse(raw)
          app.asked.push(m)
          const send = (data) => setTimeout(() => port.onmessage?.({ data: JSON.stringify(data) }), 5)
          const reply = (answer) => send({ id: m.id, answer })
          const tell = (job, event) => {
            app.jobs[job] = { event: 'ytdlp', job, ...event }
            if (!(event.status === 'done' && app.loseDone)) send(app.jobs[job])
          }
          app.tell = tell
          if (m.type === 'ytdlp-info') {
            if (/playlist/.test(m.url)) reply({ ok: true, title: 'Drei Lieder', entries: [1, 2, 3].map((n) => ({ url: `https://www.youtube.com/watch?v=lied${n}`, title: `Lied ${n}` })) })
            else reply({ ok: true, title: 'Ein Film im Netz', uploader: 'Kanal', duration: 754, thumbnail: '', extractor: 'youtube', video: true, heights: [1080, 720, 360] })
          } else if (m.type === 'ytdlp-download') {
            const job = `j${(app.count += 1)}`
            reply({ ok: true, job })
            tell(job, { status: 'running', progress: 0 })
            setTimeout(() => app.jobs[job].status === 'running' && tell(job, { status: 'running', progress: 42, eta: 30 }), 300)
            if (!/haengt/.test(m.url + (m.title ?? ''))) {
              setTimeout(
                () =>
                  app.jobs[job].status === 'running' &&
                  tell(job, { status: 'done', name: m.name ?? 'Ein Film im Netz.mp4', savedPath: m.keep === false ? undefined : `Downloads/Sondra/${m.subFolder ? `${m.subFolder}/` : ''}${m.name ?? 'Ein Film im Netz.mp4'}`, bytes: 734003200 }),
                1500,
              )
            }
          } else if (m.type === 'ytdlp-state') reply({ ok: true, jobs: m.job ? [app.jobs[m.job]].filter(Boolean) : Object.values(app.jobs) })
          else if (m.type === 'ytdlp-cancel') {
            reply({ ok: true })
            tell(m.job, { status: 'cancelled' })
          } else if (m.type === 'opened') reply([])
          else if (m.type === 'update-state') reply({ status: 'current', version: '1.3.16', channel: 'apk' })
          else reply({ ok: false, error: 'rejected' })
        },
      }
      window.SondraNative = port
    },
    { prefs: prefs ?? null },
  )
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  await page.route('http://localhost:9000/**', (route) => route.abort())
  await page.route('http://127.0.0.1:9000/**', (route) => route.abort())
  const resolved = []
  await page.route('**/api/resolve', async (route) => {
    const url = String((route.request().postDataJSON() ?? {}).url ?? '')
    resolved.push(url)
    if (!/aniworld|youtube/.test(url)) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'not-found', message: 'Nichts da' }) })
    const locked = /episode-2/.test(url)
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        source: 'aniworld',
        kind: 'direct',
        title: 'Overgeared S01E0' + (locked ? 2 : 1),
        author: null,
        durationSeconds: 1440,
        thumbnail: null,
        streams: [{ id: 'hls', label: '1080p', hasVideo: true, hasAudio: true, width: 1920, height: 1080, ext: 'm3u8', mime: 'application/vnd.apple.mpegurl', bytes: null, token: locked ? 'zu' : 'offen' }],
      }),
    })
  })
  const pieces = []
  await page.route('**/api/stream?**', (route) => {
    const token = new URL(route.request().url()).searchParams.get('t')
    pieces.push(token)
    return route.fulfill({
      contentType: 'application/vnd.apple.mpegurl',
      body: `#EXTM3U\n#EXT-X-TARGETDURATION:10\n${token === 'zu' ? '#EXT-X-KEY:METHOD=AES-128,URI="/api/stream?t=schluessel"\n' : ''}#EXTINF:10,\n/api/stream?t=stueck\n#EXT-X-ENDLIST\n`,
    })
  })
  await page.goto(`${BASE}#herunterladen`)
  const field = page.locator('#studio-url, input[type="url"], form input').first()
  await field.waitFor()
  const look = async (address) => {
    await field.fill(address)
    await page.getByRole('button', { name: 'Nachsehen', exact: true }).click()
  }
  const asked = (type) => page.evaluate((type) => window.__app.asked.filter((m) => m.type === type), type)
  return { context, page, look, asked, resolved, pieces }
}

/* -- A portal: yt-dlp on the phone, and what is said ----------------------------------------------------------------- */
{
  const { context, page, look, asked, resolved } = await open('1.3.16')
  check('Kein Hinweis auf eine alte App', (await page.locator('[data-phone-outdated]').count()) === 0)
  await look('https://www.youtube.com/watch?v=abc')
  await page.getByText('Ein Film im Netz').first().waitFor()
  check('Ein Portal geht an yt-dlp der App, nicht an den Dienst der Website', (await asked('ytdlp-info')).length === 1 && resolved.length === 0)
  await page.evaluate(() => (window.__app.loseDone = true))
  await page.getByRole('button', { name: 'Auf das Telefon laden' }).click()
  const row = page.getByText('Downloads/Sondra/Ein Film im Netz.mp4')
  await row.waitFor({ timeout: 10_000 }).catch(() => undefined)
  check('Geht die Meldung „fertig“ verloren, fragt die Seite nach und sagt, wo die Datei liegt', await row.isVisible())
  await page.screenshot({ path: `${OUT}laden-handy-portal.png` })
  // A new page while the app still works: the job is there again.
  await page.evaluate(() => window.__app.asked.splice(0))
  check('Nichts läuft über den Rand', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  await context.close()
}

/* -- A playlist: its titles, each one loaded by the app -------------------------------------------------------------- */
{
  const { context, page, look, asked } = await open('1.3.16', { prefs: { deliveryMode: 'save_only' } })
  await look('https://www.youtube.com/playlist?list=drei')
  await page.getByText('Lied 3').first().waitFor()
  await page.getByRole('button', { name: /alle.*laden|laden.*alle|3 .*laden/i }).first().click()
  await page.locator('p', { hasText: '● Downloads/Sondra/' }).nth(2).waitFor({ timeout: 25_000 }).catch(() => undefined)
  const started = await asked('ytdlp-download')
  check('Eine Playlist: jeder Titel wird von der App geladen', started.length === 3 && started.every((m) => /watch\?v=lied\d/.test(m.url)), JSON.stringify(started.map((m) => m.url)))
  check('Jede Zeile sagt, wo ihre Datei liegt', (await page.locator('p', { hasText: '● Downloads/Sondra/' }).count()) === 3)
  await page.screenshot({ path: `${OUT}laden-handy-liste.png`, fullPage: true })
  await context.close()
}

/* -- An episode in pieces: to the app, not into the page ------------------------------------------------------------- */
{
  const { context, page, look, asked, pieces } = await open('1.3.16')
  await look('https://aniworld.to/anime/stream/overgeared/staffel-1/episode-1')
  await page.getByText('Overgeared S01E01').first().waitFor()
  await page.getByRole('button', { name: 'Laden', exact: true }).first().click()
  await page.locator('[data-saved-at]').waitFor({ timeout: 15_000 }).catch(() => undefined)
  const [order] = await asked('ytdlp-download')
  check('Ein Film in Stücken geht an die App, mit der Adresse des eigenen Dienstes', Boolean(order) && order.url === `${BASE}api/stream?t=offen`, JSON.stringify(order))
  check('Die App bekommt einen Dateinamen und behält die Datei in Downloads', Boolean(order) && /\.mp4$/.test(order.name) && order.keep === true, JSON.stringify(order))
  check('Kein Stück davon ging durch die Seite', !pieces.includes('stueck'), JSON.stringify(pieces))
  check('Danach steht da, wohin gespeichert wurde', /Downloads\/Sondra\//.test((await page.locator('[data-saved-at]').textContent().catch(() => '')) ?? ''))
  await page.screenshot({ path: `${OUT}laden-handy-folge.png` })

  await look('https://aniworld.to/anime/stream/overgeared/staffel-1/episode-2')
  await page.getByText('Overgeared S01E02').first().waitFor()
  await page.getByRole('button', { name: 'Laden', exact: true }).first().click()
  await page.getByText('AES-verschlüsselt').first().waitFor({ timeout: 10_000 }).catch(() => undefined)
  check('Ein verschlüsselter Stream wird abgelehnt, bevor die App ihn bekommt', (await asked('ytdlp-download')).length === 1 && (await page.getByText('AES-verschlüsselt').first().isVisible()))
  check('Den Schlüssel hat niemand geholt', !pieces.includes('schluessel'))
  await context.close()
}

/* -- Cancelling ------------------------------------------------------------------------------------------------------ */
{
  const { context, page, look, asked } = await open('1.3.16')
  await look('https://www.youtube.com/watch?v=haengt')
  await page.getByText('Ein Film im Netz').first().waitFor()
  await page.getByRole('button', { name: 'Auf das Telefon laden' }).click()
  await page.getByText('42 %').first().waitFor({ timeout: 5_000 }).catch(() => undefined)
  await page.getByRole('button', { name: 'Abbrechen' }).first().click()
  await page.waitForTimeout(300)
  check('Abbrechen sagt es der App und der Seite', (await asked('ytdlp-cancel')).length === 1 && (await page.getByText('Abgebrochen').first().isVisible()))
  await context.close()
}

/* -- An app that would end at yt-dlp --------------------------------------------------------------------------------- */
{
  const { context, page, look, asked, resolved } = await open('1.3.15')
  check('Eine App vor 1.3.16: die Seite sagt, dass sie aktualisiert werden muss', await page.locator('[data-phone-outdated]').isVisible())
  await look('https://www.youtube.com/watch?v=abc')
  await page.waitForTimeout(1200)
  const touched = (await page.evaluate(() => window.__app.asked.map((m) => m.type))).filter((type) => type.startsWith('ytdlp'))
  check('Sie wird nie nach yt-dlp gefragt, daran stürzte sie ab', touched.length === 0 && resolved.length === 1, JSON.stringify({ touched, resolved }))
  await page.screenshot({ path: `${OUT}laden-handy-alt.png` })
  await context.close()
}

check('Keine Fehler auf der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
