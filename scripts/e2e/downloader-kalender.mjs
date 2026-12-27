// End-to-end verification of 1.3.11 features:
// 1. Downloader: expandable Seasons + Filme accordion, lazy season loading,
//    and automatic outdated Merkliste link repair (`s.to` / `/anime/stream/` → canonical).
// 2. Merkliste: rich link auto-fill on paste, Ongoing/Hiatus/Upcoming statuses +
//    release window & return date synced to Kalender, and „Anpassungen zurücksetzen“
//    preserving 100% of watch progress.
// 3. Kalender: ongoing milestones, release calendar import by URL, data selection
//    (series, languages, displayed fields), manual „Aktualisieren“, and automatic
//    background refresh whenever Sondra reopens.
// Captures Desktop (1440×900 Light + Dark) and Mobile (390×844) screenshots.

import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []

const pad2 = (n) => String(n).padStart(2, '0')
const todayDate = new Date()
const todayYmd = `${todayDate.getFullYear()}-${pad2(todayDate.getMonth() + 1)}-${pad2(todayDate.getDate())}`
const todayWeekday = (todayDate.getDay() + 6) % 7

// Inline SVG poster so cover rendering never depends on external network during E2E
const POSTER_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="#0b4a22"/><circle cx="100" cy="115" r="52" fill="#e6f2ea"/><text x="100" y="220" text-anchor="middle" fill="#e6f2ea" font-family="sans-serif" font-size="22" font-weight="700">OVERGEARED</text></svg>',
  )

const openCtx = async ({ viewport = { width: 1440, height: 900 }, list, feeds, theme, touch = false } = {}) => {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', hasTouch: touch })
  await context.addInitScript(
    ({ list, feeds, theme }) => {
      try {
        if (!sessionStorage.getItem('seeded-1311')) {
          if (list) localStorage.setItem('sondra:saved_links', JSON.stringify(list))
          if (feeds) localStorage.setItem('sondra:kalender:quellen', JSON.stringify(feeds))
          if (theme) localStorage.setItem('sondra:theme', theme)
          sessionStorage.setItem('seeded-1311', '1')
        }
      } catch {}
    },
    { list: list ?? null, feeds: feeds ?? null, theme: theme ?? null },
  )
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  return { context, page }
}

const savedList = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sondra:saved_links') ?? '[]'))

const installResolveMock = async (page, tracker = { calendarCalls: 0, lazySeasons: [] }) => {
  await page.route('http://localhost:9000/**', (route) => route.abort())
  await page.route('http://127.0.0.1:9000/**', (route) => route.abort())
  await page.route('**/api/resolve', async (route) => {
    const body = route.request().postDataJSON() ?? {}
    const url = String(body.url ?? '')

    if (body.calendar) {
      tracker.calendarCalls += 1
      const isSecond = tracker.calendarCalls > 1
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'calendar',
          provider: 'aniworld',
          providerLabel: 'AniWorld',
          sourceUrl: 'https://aniworld.to/animekalender',
          fetchedAt: Date.now(),
          entries: [
            {
              id: 'ani:og-sub',
              date: todayYmd,
              time: '18:00',
              title: 'Overgeared',
              seriesKey: 'overgeared',
              season: 1,
              episode: isSecond ? 13 : 12,
              langCode: 'ger_sub',
              langLabel: 'Deutsch Sub',
              released: false,
              url: `https://aniworld.to/anime/overgeared/staffel-1/episode-${isSecond ? 13 : 12}`,
              seriesUrl: 'https://aniworld.to/anime/overgeared',
              coverUrl: POSTER_SVG,
            },
            {
              id: 'ani:og-dub',
              date: todayYmd,
              time: '19:00',
              title: 'Overgeared',
              seriesKey: 'overgeared',
              season: 1,
              episode: 12,
              langCode: 'ger_dub',
              langLabel: 'Deutsch',
              released: true,
              url: 'https://aniworld.to/anime/overgeared/staffel-1/episode-12',
              seriesUrl: 'https://aniworld.to/anime/overgeared',
              coverUrl: POSTER_SVG,
            },
            {
              id: 'ani:frieren-sub',
              date: todayYmd,
              time: '20:30',
              title: 'Frieren',
              seriesKey: 'frieren',
              season: 2,
              episode: 4,
              langCode: 'ger_sub',
              langLabel: 'Deutsch Sub',
              released: false,
              url: 'https://aniworld.to/anime/frieren/staffel-2/episode-4',
              seriesUrl: 'https://aniworld.to/anime/frieren',
              coverUrl: POSTER_SVG,
            },
          ],
          series: [
            { key: 'frieren', title: 'Frieren', seriesUrl: 'https://aniworld.to/anime/frieren', coverUrl: POSTER_SVG, count: 1, languages: ['ger_sub'] },
            { key: 'overgeared', title: 'Overgeared', seriesUrl: 'https://aniworld.to/anime/overgeared', coverUrl: POSTER_SVG, count: 2, languages: ['ger_sub', 'ger_dub'] },
          ],
        }),
      })
    }

    if (body.checkUpdates) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'updates',
          seriesTitle: 'Overgeared',
          canonicalUrl: 'https://aniworld.to/anime/overgeared',
          coverUrl: POSTER_SVG,
          description: 'Shin Youngwoo findet in Satisfy die legendäre Klasse des Schmieds.',
          genres: ['Action', 'Fantasy', 'Abenteuer'],
          yearStart: 2026,
          isOngoing: true,
          ageRating: 'FSK 12',
          ratingPercent: 97,
          episodeDuration: 24,
          maxSeason: 2,
          maxEpisode: 12,
          hasMovies: true,
          seasons: [
            { number: 1, episodes: 12 },
            { number: 2, episodes: 12 },
            { number: 0, episodes: 2 },
          ],
          checkedAt: Date.now(),
        }),
      })
    }

    if (url.endsWith('/staffel-0')) {
      tracker.lazySeasons.push('staffel-0')
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'playlist',
          source: 'aniworld',
          title: 'Overgeared - Filme',
          seriesTitle: 'Overgeared',
          canonicalUrl: 'https://aniworld.to/anime/overgeared',
          seasonNumber: 0,
          hasMovies: true,
          items: [
            { title: 'Overgeared - Film 1 - Der legendäre Schmied', url: 'https://aniworld.to/anime/overgeared/staffel-0/episode-1', seasonNumber: 0, episodeNumber: 1 },
            { title: 'Overgeared - Film 2 - Das Reich', url: 'https://aniworld.to/anime/overgeared/staffel-0/episode-2', seasonNumber: 0, episodeNumber: 2 },
          ],
        }),
      })
    }

    if (url.endsWith('/staffel-2')) {
      tracker.lazySeasons.push('staffel-2')
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'playlist',
          source: 'aniworld',
          title: 'Overgeared - Staffel 2',
          seriesTitle: 'Overgeared',
          canonicalUrl: 'https://aniworld.to/anime/overgeared',
          seasonNumber: 2,
          items: [
            { title: 'Overgeared - S02E01 - Neue Schmiede', url: 'https://aniworld.to/anime/overgeared/staffel-2/episode-1', seasonNumber: 2, episodeNumber: 1 },
          ],
        }),
      })
    }

    if (url.includes('aniworld.to/anime/overgeared')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'playlist',
          source: 'aniworld',
          title: 'Overgeared - Staffel 1',
          seriesTitle: 'Overgeared',
          canonicalUrl: 'https://aniworld.to/anime/overgeared',
          coverUrl: POSTER_SVG,
          description: 'Shin Youngwoo findet in Satisfy die legendäre Klasse des Schmieds.',
          genres: ['Action', 'Fantasy', 'Abenteuer'],
          yearStart: 2026,
          isOngoing: true,
          ageRating: 'FSK 12',
          ratingPercent: 97,
          hasMovies: true,
          seasonNumber: 1,
          availableLanguages: [
            { key: 3, code: 'ger_sub', label: 'Deutsch Sub' },
            { key: 1, code: 'ger_dub', label: 'Deutsch' },
            { key: 2, code: 'eng_sub', label: 'Englisch Sub' },
          ],
          seasons: [
            { number: 1, label: 'Staffel 1', url: 'https://aniworld.to/anime/overgeared/staffel-1', isMovies: false, episodes: 12 },
            { number: 2, label: 'Staffel 2', url: 'https://aniworld.to/anime/overgeared/staffel-2', isMovies: false, episodes: 12 },
            { number: 0, label: 'Filme', url: 'https://aniworld.to/anime/overgeared/staffel-0', isMovies: true, episodes: 2 },
          ],
          items: [
            { title: 'Overgeared - S01E01 - Der Anfang', url: 'https://aniworld.to/anime/overgeared/staffel-1/episode-1', seasonNumber: 1, episodeNumber: 1 },
            { title: 'Overgeared - S01E02 - Das erste Schwert', url: 'https://aniworld.to/anime/overgeared/staffel-1/episode-2', seasonNumber: 1, episodeNumber: 2 },
          ],
        }),
      })
    }

    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ message: 'Not mocked' }) })
  })
}

/* -- 1. Downloader: Expandable Seasons & Filme + Outdated Link Auto-Repair -- */
{
  const outdatedSeries = {
    id: 'og-old',
    url: 'https://aniworld.to/anime/stream/overgeared/staffel-1/episode-1',
    title: 'Overgeared',
    language: 'auto',
    season: 1,
    episode: 2,
    mode: 'video',
    audioFormat: 'mp3',
    videoPref: 'untouched',
    audioPref: 'high',
    autoTranscribe: false,
    updatedAt: Date.now() - 10_000,
    status: 'watching',
    seasons: [{ number: 1, episodes: 12, watched: [1] }],
  }
  const tracker = { calendarCalls: 0, lazySeasons: [] }
  const { context, page } = await openCtx({ list: [outdatedSeries] })
  await installResolveMock(page, tracker)

  await page.goto(`${BASE}#herunterladen`)
  await page.locator('#download-address').waitFor({ timeout: 15_000 })
  await page.locator('#download-address').fill('https://aniworld.to/anime/overgeared')
  await page.getByRole('button', { name: 'Nachsehen', exact: true }).click()

  await page.locator('[data-series-seasons-view]').waitFor({ timeout: 10_000 })
  check('Downloader: Serien-Ansicht mit Staffeln & Filme erscheint', (await page.locator('[data-series-seasons-view]').count()) === 1)
  check('Downloader: Staffel 1 ist direkt ausgeklappt mit Episoden', (await page.getByText('Der Anfang').count()) >= 1)

  // Verify outdated Merkliste URL was automatically repaired!
  const repaired = await savedList(page)
  const og = repaired.find((x) => x.id === 'og-old')
  check('Veralteter Merkliste-Link (/anime/stream/) wurde beim Laden automatisch aktualisiert', og?.url === 'https://aniworld.to/anime/overgeared/staffel-1/episode-1', og?.url)

  // Expand Filme tab lazily
  await page.locator('[data-series-seasons]').getByRole('button', { name: /Filme/ }).first().click()
  await page.getByText('Der legendäre Schmied').waitFor({ timeout: 8_000 })
  check('Downloader: Filme-Tab klappt auf und lädt Filme nach', tracker.lazySeasons.includes('staffel-0') && (await page.getByText('Das Reich').count()) >= 1)

  await page.screenshot({ path: `${OUT}1311-downloader-desktop-light.png` })

  // Dark mode screenshot of Downloader seasons view
  await page.evaluate(() => {
    document.documentElement.classList.add('dark')
    document.documentElement.dataset.theme = 'dark'
  })
  await page.waitForTimeout(150)
  await page.screenshot({ path: `${OUT}1311-downloader-desktop-dark.png` })

  // Mobile 390px overflow check + screenshot
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => {
    document.documentElement.classList.remove('dark')
    document.documentElement.dataset.theme = 'light'
  })
  await page.waitForTimeout(150)
  check('Downloader mobil (390px): kein horizontaler Überlauf', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  await page.screenshot({ path: `${OUT}1311-downloader-mobile.png`, fullPage: true })

  await context.close()
}

/* -- 2. Merkliste: Auto-Fill from Link + Ongoing/Hiatus + Reset Customizations -- */
{
  const { context, page } = await openCtx()
  await installResolveMock(page)

  await page.goto(`${BASE}#merkliste`)
  await page.getByRole('heading', { name: 'Serien', exact: true }).waitFor({ timeout: 15_000 })
  await page.getByRole('button', { name: /Serie hinzufügen|Hinzufügen/ }).first().click()

  const dialog = page.locator('dialog[open]')
  await dialog.waitFor({ timeout: 8_000 })
  await dialog.locator('#serie-name').fill('https://aniworld.to/anime/overgeared')
  // Wait for auto-fill metadata to complete (setMetaNote('Übernommen: ...'))
  await dialog.getByText(/Übernommen:/).first().waitFor({ timeout: 10_000 })
  await dialog.getByRole('button', { name: 'Hinzufügen', exact: true }).click()
  await page.waitForTimeout(500)

  const afterAdd = await savedList(page)
  const created = afterAdd[0]
  check(
    'Merkliste: Link-Auto-Fill füllt Titel, Cover, Genres, Beschreibung, Staffeln + Filme & Status „Laufend“',
    Boolean(created) &&
      created.title === 'Overgeared' &&
      created.status === 'ongoing' &&
      created.tags?.includes('Action') &&
      created.seasons?.some((s) => s.number === 0 && s.episodes === 2) &&
      Boolean(created.cover),
    JSON.stringify({
      title: created?.title,
      status: created?.status,
      tags: created?.tags,
      seasons: created?.seasons?.map((s) => `${s.number}:${s.episodes}`),
      hasCover: Boolean(created?.cover),
    }),
  )

  // Open Overgeared detail view, mark 2 episodes watched via real UI, then customize & set hiatus window in Bearbeiten
  await page.getByText('Overgeared').first().click()
  await page.getByRole('button', { name: /Folge 1 gesehen/ }).first().waitFor({ timeout: 8_000 })
  await page.getByRole('button', { name: /Folge 1 gesehen/ }).first().click()
  await page.getByRole('button', { name: /Folge 2 gesehen/ }).first().waitFor({ timeout: 5_000 })
  await page.getByRole('button', { name: /Folge 2 gesehen/ }).first().click()

  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).last().click()
  const editDialog = page.locator('dialog[open]')
  await editDialog.locator('[data-reset-from-link]').waitFor({ timeout: 8_000 })

  // Customize title, tags, and fill Erscheinungsplan & Hiatus window
  await editDialog.locator('input[aria-label="Name der Serie"]').fill('Mein Custom Overgeared')
  await editDialog.getByLabel('Tags, durch Komma getrennt').fill('Eigener Tag')
  await editDialog.getByLabel('Sendetag').selectOption(String(todayWeekday))
  await editDialog.getByLabel('Sendezeit').fill('18:00')
  await editDialog.locator('input[aria-label="Erscheint ab"]').fill(todayYmd)
  await editDialog.locator('input[aria-label="Läuft bis vor Pause"]').fill('2027-03-31')
  await editDialog.locator('input[aria-label="Geht weiter am"]').fill('2027-07-01')
  await editDialog.getByPlaceholder(/Cour 2/).fill('Cour 2')
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${OUT}1311-merkliste-edit-dialog.png` })

  // Close edit dialog and verify SeriesDetail shows customized title + Kalender summary line
  await page.keyboard.press('Escape')
  await page.locator('[data-airing-summary]').waitFor({ timeout: 8_000 })
  const beforeReset = await savedList(page)
  check('Merkliste: Serienseite zeigt Erscheinungsplan & Hiatus-Zusammenfassung', beforeReset[0]?.title === 'Mein Custom Overgeared' && (await page.locator('[data-airing-summary]').textContent())?.includes('Cour 2'))
  await page.screenshot({ path: `${OUT}1311-merkliste-detail-light.png` })

  // Reopen Bearbeiten and click „Anpassungen zurücksetzen“
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).last().click()
  await page.locator('[data-reset-from-link]').waitFor({ timeout: 8_000 })
  await page.locator('[data-reset-from-link]').click()
  await page.locator('[data-confirm-reset-from-link]').click()
  await page.waitForTimeout(600)

  const afterReset = await savedList(page)
  const resetItem = afterReset[0]
  check(
    'Merkliste: „Anpassungen zurücksetzen“ stellt Titel, Cover, Genres & Staffeln vom Link her und behält den gesamten Fortschritt',
    resetItem?.title === 'Overgeared' &&
      resetItem?.cover === POSTER_SVG &&
      resetItem?.tags?.includes('Fantasy') &&
      JSON.stringify(resetItem?.seasons?.find((s) => s.number === 1)?.watched) === JSON.stringify([1, 2]),
    JSON.stringify({ title: resetItem?.title, hasCover: resetItem?.cover === POSTER_SVG, tags: resetItem?.tags, s1: resetItem?.seasons?.find((s) => s.number === 1)?.watched }),
  )

  await context.close()
}

/* -- 3. Kalender: Import Release Calendar, Select Data, Refresh & Startup Auto-Refresh -- */
{
  const ongoingSeries = {
    id: 'og-cal',
    url: 'https://aniworld.to/anime/overgeared',
    title: 'Overgeared',
    language: 'auto',
    season: 1,
    episode: 4,
    mode: 'video',
    audioFormat: 'mp3',
    videoPref: 'untouched',
    audioPref: 'high',
    autoTranscribe: false,
    updatedAt: Date.now(),
    status: 'ongoing',
    airing: {
      weekday: todayWeekday,
      time: '17:30',
      from: todayYmd,
      until: '2027-03-31',
      returnDate: '2027-07-01',
      returnNote: 'Cour 2',
    },
  }
  const tracker = { calendarCalls: 0, lazySeasons: [] }
  const { context, page } = await openCtx({ list: [ongoingSeries] })
  await installResolveMock(page, tracker)

  await page.goto(`${BASE}#kalender`)
  await page.getByRole('heading', { name: 'Kalender' }).waitFor({ timeout: 15_000 })
  check('Kalender: Laufende Serie aus Merkliste erscheint automatisch mit Start-Meilenstein', (await page.getByText('Startet').count()) >= 1)

  // Import release calendar by URL
  await page.locator('[data-calendar-import]').click()
  await page.locator('[data-calendar-feed-url]').fill('https://aniworld.to/animekalender')
  await page.locator('[data-calendar-feed-fetch]').click()
  await page.locator('[data-calendar-feed-save]').waitFor({ timeout: 8_000 })

  // Switch to „Auswahl“, pick both Frieren & Overgeared, and toggle off Link
  await page.locator('dialog[open]').getByRole('button', { name: 'Auswahl', exact: true }).click()
  await page.locator('[data-feed-series-option="frieren"]').click()
  await page.locator('[data-feed-field="link"]').click()
  await page.screenshot({ path: `${OUT}1311-kalender-import-dialog.png` })

  await page.locator('[data-calendar-feed-save]').click()
  await page.waitForTimeout(400)

  const feedEntries = page.locator('[data-calendar-entry="feed"]')
  check('Kalender: importierte Release-Einträge erscheinen im Wochenraster', (await feedEntries.count()) >= 2, `count=${await feedEntries.count()}`)
  check('Kalender: Aktualisieren-Knopf ist sichtbar', (await page.locator('[data-calendar-refresh]').count()) === 1)

  await page.screenshot({ path: `${OUT}1311-kalender-desktop-light.png` })

  // Click manual Aktualisieren button -> fetches updated episode 13
  const callsBeforeRefresh = tracker.calendarCalls
  await page.locator('[data-calendar-refresh]').click()
  await page.waitForTimeout(500)
  check('Kalender: „Aktualisieren“ holt frische Daten vom Anbieter', tracker.calendarCalls > callsBeforeRefresh && (await page.getByText(/S01E13/).count()) >= 1)

  // Dark mode screenshot of Kalender
  await page.evaluate(() => {
    document.documentElement.classList.add('dark')
    document.documentElement.dataset.theme = 'dark'
  })
  await page.waitForTimeout(150)
  await page.screenshot({ path: `${OUT}1311-kalender-desktop-dark.png` })

  // Mobile 390px overflow check + screenshot
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => {
    document.documentElement.classList.remove('dark')
    document.documentElement.dataset.theme = 'light'
  })
  await page.waitForTimeout(150)
  check('Kalender mobil (390px): kein horizontaler Überlauf', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  await page.screenshot({ path: `${OUT}1311-kalender-mobile.png`, fullPage: true })

  // Reopen Sondra (full reload) -> verify startup auto-refresh fires without any user click!
  const callsBeforeReload = tracker.calendarCalls
  await page.reload()
  await page.getByRole('heading', { name: 'Kalender' }).waitFor({ timeout: 15_000 })
  await page.waitForTimeout(1200)
  check('Kalender: beim Neuöffnen von Sondra werden importierte Daten automatisch neu geladen', tracker.calendarCalls > callsBeforeReload, `before=${callsBeforeReload} after=${tracker.calendarCalls}`)

  await context.close()
}

check('Keine Fehler auf der Seite', errors.length === 0, errors.join('; '))
await browser.close()
finish()
